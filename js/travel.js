// 旅行足迹星图：读 data/travel.json，在点阵世界地图上把去过的地方点亮、放上星星，按时间连成"星座"。
// 多数国家整片小点变暗金色、放一颗星；美国和日本整个国家点亮，但每个去过的城市各放一颗星；
// 中国、香港、澳门、台湾每个城市一颗星，并且只点亮城市周围一小团。
// “纯享版”开关（进页面默认打开）：不画连线、不显示地名和下面的名单；点一颗星显示名字，
// 再点一次打开卡片。地图上方有一行小提示教访客这么点，打开过一次卡片就不再出现。
// 地图可以拖动平移、用按钮或双指缩放；点星星或下面的名字弹出这个国家的卡片（照片点击看大图）。
// 依赖 i18n.js、lightbox.js、countries.js、cities.js、mapdots.js。
(function () {
  function reveal() {
    var main = document.querySelector("main");
    if (main) main.classList.remove("page-loading");
  }
  setTimeout(reveal, 4000);

  var NS = "http://www.w3.org/2000/svg";
  // 地图坐标：x = 经度 + 180，y = LAT_TOP - 纬度（等距圆柱投影，裁掉南极和北极顶部）
  var LAT_TOP = 83;
  var MAP_W = 360;
  var MAP_H = 141;
  var MIN_VIEW_W = 18;
  // 放大到视野小于这么多经度时，还叠在一起的星星在屏幕上稍微推开（东京和镰仓只差不到半度，
  // 光靠放大要放到只剩几个稀疏的点才分得开）
  var SPREAD_BELOW = 32;
  var SPREAD_GAP = 18; // 推开到至少隔多少像素 // 放到最大时视野有多少个经度宽
  var CITY_STARS = { CN: true, US: true, JP: true, HK: true, MO: true, TW: true }; // 每个城市一颗星
  var CITY_GLOW = { CN: true, HK: true, MO: true, TW: true }; // 只点亮城市周围，不点亮整个国家
  var PURE_KEY = "alaaa-travel-pure";
  var CITY_RADIUS = 3; // 城市周围点亮多大一圈（度）
  var DOT_STEP = 1.8;
  // 放大到视野小于这么多经度时换一套更密的点，不然陆地形状会看不出来
  var FINE_STEP = 0.9;
  var FINE_BELOW = 100;
  // 四角星，半径约 1
  var STAR_PATH =
    "M0,-1 C0.1,-0.32 0.32,-0.1 1,0 C0.32,0.1 0.1,0.32 0,1 C-0.1,0.32 -0.32,0.1 -1,0 C-0.32,-0.1 -0.1,-0.32 0,-1 Z";

  function svg(tag, attrs, parent) {
    var el = document.createElementNS(NS, tag);
    for (var k in attrs) el.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(el);
    return el;
  }

  function html(tag, className, text, parent) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text != null) el.textContent = text;
    if (parent) parent.appendChild(el);
    return el;
  }

  // 把预先算好的 [行, 起始列, 连续点数] 展开成一个个点，逐个交给 fn
  function eachDot(step, runs, fn) {
    for (var i = 0; i < runs.length; i += 3) {
      var y = step / 2 + runs[i] * step;
      for (var n = 0; n < runs[i + 2]; n++) fn(step / 2 + (runs[i + 1] + n) * step, y);
    }
  }

  // 同一组的小点拼成一条 path（每个点是一段长度为 0、圆头的线），一个元素就能画完几千个点。
  // 返回 base（普通陆地）、lit（去过的国家和城市）、byPlace（每颗星选中时要提亮的部分）
  function dotPaths(step, places) {
    var data = window.TRAVEL_DOTS[String(step)];
    var base = [];
    var lit = [];
    var byPlace = {};
    var wholeCountry = {}; // 整个点亮的国家
    var countryOwner = {}; // 整个国家只有一颗星的：选中时整片提亮
    var cityPlaces = [];
    places.forEach(function (p) {
      byPlace[p.key] = [];
      if (!CITY_GLOW[p.code]) {
        wholeCountry[p.code] = true;
        if (!CITY_STARS[p.code]) countryOwner[p.code] = p.key;
      }
      if (CITY_GLOW[p.code] ? p.glow : p.isCity) cityPlaces.push(p);
    });
    Object.keys(data).forEach(function (code) {
      var owner = countryOwner[code];
      eachDot(step, data[code], function (x, y) {
        var dot = "M" + x.toFixed(1) + " " + y.toFixed(1) + "h0";
        var isLit = !!wholeCountry[code];
        if (owner) {
          byPlace[owner].push(dot);
        } else {
          cityPlaces.forEach(function (c) {
            if (Math.hypot(x - c.x, y - c.y) > (c.radius || CITY_RADIUS)) return;
            if (CITY_GLOW[c.code]) isLit = true;
            else if (c.code !== code) return; // 整国点亮的城市只提亮本国的点
            byPlace[c.key].push(dot);
          });
        }
        (isLit ? lit : base).push(dot);
      });
    });
    var joined = {};
    Object.keys(byPlace).forEach(function (k) {
      joined[k] = byPlace[k].join("");
    });
    return { base: base.join(""), lit: lit.join(""), byPlace: joined };
  }

  // "2025"、"2025-7"、"2025.07" → "2025.07" 这种统一格式；认不出来就当没填
  function normDate(value) {
    var m = /^\s*(\d{4})(?:[-./](\d{1,2}))?/.exec(value == null ? "" : String(value));
    if (!m) return "";
    return m[2] ? m[1] + "." + ("0" + m[2]).slice(-2) : m[1];
  }

  // "北京、上海" 这样的城市栏里认得出哪些城市（只在按城市标星的地区里找）
  function findCities(code, trip) {
    var found = [];
    function add(token, column) {
      var name = token.trim().replace(/市$/, "").toLowerCase();
      if (!name) return;
      window.TRAVEL_CITIES.forEach(function (c) {
        if (c[0] === code && c[column].toLowerCase() === name && found.indexOf(c) < 0) found.push(c);
      });
    }
    var split = /[、，,\/+＋;；]+/;
    String(trip.cities || "").split(split).forEach(function (t) {
      add(t, 1);
    });
    if (!found.length) {
      String(trip.cities_en || "").split(split).forEach(function (t) {
        add(t, 2);
      });
    }
    return found;
  }

  // 把"一次旅行一条"的列表合并成一颗星一条（一般按国家，中国、美国、日本这些按城市），再排成星座的连线顺序：
  // 家乡排最前，其余按第一次去的时间，没填时间的放最后（保持后台里的顺序）
  function groupPlaces(list) {
    var byKey = {};
    var places = [];
    var en = i18n.lang === "en";
    (list || []).forEach(function (trip, order) {
      var code = trip && trip.country;
      var info = code && window.TRAVEL_COUNTRIES[code];
      if (!info) return;
      var countryName = en ? info[1] : info[0];
      var spots = [{ key: code, name: countryName, lat: info[2], lon: info[3], isCity: false }];
      if (CITY_STARS[code]) {
        var cities = findCities(code, trip);
        if (cities.length) {
          spots = cities.map(function (c) {
            return { key: code + ":" + c[1], name: en ? c[2] : c[1], lat: c[3], lon: c[4], radius: c[5], isCity: true };
          });
        }
      }
      var date = normDate(trip.date);
      spots.forEach(function (spot) {
        var place = byKey[spot.key];
        if (!place) {
          place = byKey[spot.key] = {
            key: spot.key,
            code: code,
            name: spot.name,
            countryName: countryName,
            isCity: spot.isCity,
            radius: spot.radius,
            // 中国大陆没认出地名时只放星星、不点亮周围（国家中心点并不是去过的地方）
            glow: spot.isCity || code !== "CN",
            lat: spot.lat,
            lon: spot.lon,
            x: spot.lon + 180,
            y: LAT_TOP - spot.lat,
            continent: info[4],
            home: false,
            first: "",
            order: order,
            trips: [],
          };
          places.push(place);
        }
        if (trip.home) place.home = true;
        if (date && (!place.first || date < place.first)) place.first = date;
        place.trips.push({ data: trip, date: date, order: order });
      });
    });

    function byDate(a, b, da, db) {
      if (da !== db) {
        if (!da) return 1;
        if (!db) return -1;
        return da < db ? -1 : 1;
      }
      return a.order - b.order;
    }
    places.forEach(function (p) {
      p.trips.sort(function (a, b) {
        return byDate(a, b, a.date, b.date);
      });
    });
    places.sort(function (a, b) {
      if (a.home !== b.home) return a.home ? -1 : 1;
      return byDate(a, b, a.first, b.first);
    });
    return places;
  }

  function build(container, places) {
    var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    var pure = true; // 默认纯享版，只有访客自己关掉过才记住"关"
    try {
      pure = localStorage.getItem(PURE_KEY) !== "0";
    } catch (e) {}

    var toolbar = html("div", "travel-toolbar", null, container);
    var stats = html("p", "travel-stats", null, toolbar);
    var pureBtn = html("button", "travel-pure-toggle", i18n.t("travel.pure"), toolbar);
    pureBtn.type = "button";
    pureBtn.title = i18n.t("travel.pureHint");
    pureBtn.hidden = !places.length;
    if (places.length) {
      var continents = {};
      var countries = {};
      places.forEach(function (p) {
        continents[p.continent] = true;
        countries[p.code] = true;
      });
      stats.textContent = i18n
        .t("travel.stats")
        .replace("{n}", Object.keys(countries).length)
        .replace("{c}", Object.keys(continents).length);
    } else {
      stats.textContent = i18n.t("travel.empty");
    }

    var frame = html("div", "travel-frame", null, container);
    var box = html("div", "travel-map", null, frame);
    var root = svg("svg", { role: "img", "aria-label": i18n.t("travel.mapLabel") }, box);
    var dots = svg("path", { class: "travel-dots" }, root);
    var litDots = svg("path", { class: "travel-dots-lit" }, root);
    var selectedDots = svg("path", { class: "travel-dots-selected" }, root);
    var dotCache = {};
    var dotStep = 0;
    function useDots(step) {
      if (step === dotStep) return;
      dotStep = step;
      if (!dotCache[step]) dotCache[step] = dotPaths(step, places); // 密的那套第一次放大时才计算
      dots.setAttribute("d", dotCache[step].base);
      litDots.setAttribute("d", dotCache[step].lit);
    }
    var lines = svg("g", { class: "travel-lines" }, root);
    var starLayer = svg("g", {}, root);

    // 星座只连知道先后顺序的地方（家乡和填了时间的）；没填时间的只亮星星，免得看起来像最后才去的
    var path = places.filter(function (p) {
      return p.home || p.first;
    });
    var segments = [];
    for (var i = 1; i < path.length; i++) {
      var seg = svg(
        "line",
        {
          x1: path[i - 1].x,
          y1: path[i - 1].y,
          x2: path[i].x,
          y2: path[i].y,
          pathLength: 1,
        },
        lines
      );
      // 进场时一段接一段画出来；总时长控制在几秒内
      seg.style.animationDelay = 0.4 + (i - 1) * Math.min(0.35, 3 / path.length) + "s";
      segments.push(seg);
    }

    places.forEach(function (p, idx) {
      var g = svg("g", { class: "travel-star" + (p.home ? " is-home" : "") }, starLayer);
      p.hit = svg("circle", { class: "travel-hit", r: 12 }, g);
      if (p.home) svg("circle", { class: "travel-home-ring", r: 8 }, g);
      svg("circle", { class: "travel-select-ring", r: 10 }, g);
      var shine = svg("g", { class: "travel-shine" }, g);
      p.star = svg("path", { d: STAR_PATH }, shine);
      shine.style.animationDelay = -((idx * 0.73) % 3.2) + "s";
      p.group = g;
      p.label = svg("text", { class: "travel-label", "text-anchor": "middle" }, g);
      p.label.textContent = p.name;
      g.addEventListener("click", function (e) {
        e.stopPropagation();
        if (dragMoved) return;
        if (selected !== p && zoomIntoCluster(p)) return;
        if (!pure) {
          select(p, true);
          showCardOnPhone();
          return;
        }
        // 纯享版：第一次点只显示名字，再点同一颗才打开卡片；地图不自动移动
        if (selected !== p) {
          tappedStar = true;
          select(p);
        } else if (card.hidden) {
          placeCard(p, view);
          openCard(p);
          showCardOnPhone();
        }
      });
    });

    var zoomBar = html("div", "travel-zoom", null, box);
    function zoomButton(text, key, fn) {
      var b = html("button", "", text, zoomBar);
      b.type = "button";
      b.setAttribute("aria-label", i18n.t(key));
      b.addEventListener("click", function (e) {
        e.stopPropagation();
        fn();
      });
      return b;
    }
    var zoomIn = zoomButton("+", "travel.zoomIn", function () {
      // 有选中的地方就对着它放大，不然放大几下它就被推出画面了
      var target = selected ? { cx: selected.x, cy: selected.y } : view;
      animateTo(target.cx, target.cy, view.w / 1.6);
    });
    var zoomOut = zoomButton("−", "travel.zoomOut", function () {
      animateTo(view.cx, view.cy, view.w * 1.6);
    });
    zoomButton("⟲", "travel.reset", function () {
      select(null);
      var home = initialView();
      animateTo(home.cx, home.cy, home.w);
      touched = false;
    });

    var hint = html("p", "travel-hint", null, box);
    var tappedStar = false;
    var openedCard = false;
    // 还没点过星星时教"点一颗"，点了第一次之后教"再点一次"，打开过卡片就收起来
    function updateHint() {
      var key = "";
      if (pure && places.length && !openedCard) {
        if (selected) key = "travel.hintAgain";
        else if (!tappedStar) key = "travel.hintTap";
      }
      hint.hidden = !key;
      if (key) hint.textContent = i18n.t(key);
    }

    var card = html("div", "travel-card", null, frame);
    card.hidden = true;
    card.setAttribute("aria-live", "polite");

    var chips = html("div", "travel-chips", null, container);
    places.forEach(function (p) {
      var chip = html("button", "travel-chip", null, chips);
      chip.type = "button";
      html("span", "travel-chip-star", p.home ? "✪" : "✦", chip).setAttribute("aria-hidden", "true");
      html("span", "", p.name, chip);
      if (p.home) html("span", "travel-chip-date", i18n.t("travel.home"), chip);
      else if (p.first) html("span", "travel-chip-date", p.first.slice(0, 4), chip);
      chip.setAttribute("aria-pressed", "false");
      chip.addEventListener("click", function () {
        select(p, true);
        var r = frame.getBoundingClientRect();
        if (r.top < 0 || r.top > window.innerHeight * 0.6) {
          frame.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
        }
      });
      p.chip = chip;
    });

    // ---------- 视野 ----------
    var size = { w: 0, h: 0 };
    var view = { cx: MAP_W / 2, cy: MAP_H / 2, w: MAP_W };
    var selected = null;
    var anim = null;
    var touched = false; // 访客还没动过地图时，尺寸一变就重新算默认视野

    function clamp(v) {
      v.w = Math.max(MIN_VIEW_W, Math.min(MAP_W, v.w));
      var h = (v.w * size.h) / size.w;
      v.cx = Math.max(v.w / 2, Math.min(MAP_W - v.w / 2, v.cx));
      v.cy = h >= MAP_H ? MAP_H / 2 : Math.max(h / 2, Math.min(MAP_H - h / 2, v.cy));
      return v;
    }

    // 默认不管电脑还是手机都看完整的世界地图，想看细节再放大
    function initialView() {
      return clamp({ cx: MAP_W / 2, cy: MAP_H / 2, w: MAP_W });
    }

    function isSmall() {
      return size.w <= 640;
    }

    // 算出每颗星实际画在哪（vx, vy）：平时就是真实位置，放得很大时把挤在一起的推开一点
    function spreadStars(unit) {
      places.forEach(function (p) {
        p.vx = p.x;
        p.vy = p.y;
      });
      if (view.w > SPREAD_BELOW) return;
      var gap = SPREAD_GAP * unit;
      for (var round = 0; round < 4; round++) {
        for (var i = 0; i < places.length; i++) {
          for (var j = i + 1; j < places.length; j++) {
            var a = places[i];
            var b = places[j];
            var dx = b.vx - a.vx;
            var dy = b.vy - a.vy;
            var dist = Math.hypot(dx, dy);
            if (dist >= gap) continue;
            var ux = dist ? dx / dist : 1;
            var uy = dist ? dy / dist : 0;
            var push = (gap - dist) / 2;
            a.vx -= ux * push;
            a.vy -= uy * push;
            b.vx += ux * push;
            b.vy += uy * push;
          }
        }
      }
    }

    function render() {
      if (!size.w) return;
      var h = (view.w * size.h) / size.w;
      var left = view.cx - view.w / 2;
      var top = view.cy - h / 2;
      var unit = view.w / size.w; // 屏幕上 1px 等于多少地图单位
      root.setAttribute("viewBox", left + " " + top + " " + view.w + " " + h);
      // 小点随缩放变大，但比地图放大得慢，放大后依然是"点阵"而不是一团团色块
      useDots(view.w < FINE_BELOW ? FINE_STEP : DOT_STEP);
      var spacing = dotStep / unit; // 相邻两个小点在屏幕上隔多少像素
      var px = Math.max(Math.min(1.5, spacing * 0.6), Math.min(5, spacing * 0.36));
      dots.style.strokeWidth = px * unit + "px";
      litDots.style.strokeWidth = (px + (isSmall() ? 0.15 : 0.3)) * unit + "px";
      selectedDots.style.strokeWidth = (px + 0.6) * unit + "px";
      selectedDots.setAttribute("d", (selected && dotCache[dotStep].byPlace[selected.key]) || "");
      spreadStars(unit);
      segments.forEach(function (s, n) {
        s.style.strokeWidth = 1 * unit + "px";
        s.setAttribute("x1", path[n].vx);
        s.setAttribute("y1", path[n].vy);
        s.setAttribute("x2", path[n + 1].vx);
        s.setAttribute("y2", path[n + 1].vy);
      });
      // 星星和文字保持固定的屏幕大小
      // 手机上看全图时星星缩小一些，放大后恢复
      var shrink = isSmall() && view.w > 150 ? 0.7 : 1;
      places.forEach(function (p) {
        p.group.setAttribute("transform", "translate(" + p.vx + " " + p.vy + ") scale(" + unit + ")");
        p.star.setAttribute("transform", "scale(" + (p.home ? 6.5 : 5.5) * shrink + ")");
      });
      layoutLabels(unit, left, top);
      zoomIn.disabled = view.w <= MIN_VIEW_W + 0.01;
      zoomOut.disabled = view.w >= MAP_W - 0.01;
    }

    // 名字挤在一起时只显示放得下的：选中的优先。默认放在星星下面；旁边紧挨着别的星时，
    // 优先放到背对它的那一侧，免得看起来像是别人的名字。上下左右都放不下就先藏起来
    var LABEL_SPOTS = [
      { x: 0, y: 18, anchor: "middle", dir: [0, 1] },
      { x: 0, y: -10, anchor: "middle", dir: [0, -1] },
      { x: 9, y: 4, anchor: "start", dir: [1, 0] },
      { x: -9, y: 4, anchor: "end", dir: [-1, 0] },
    ];

    function layoutLabels(unit, left, top) {
      var points = places.map(function (p) {
        return { p: p, x: (p.vx - left) / unit, y: (p.vy - top) / unit };
      });
      var taken = points.map(function (o) {
        return { l: o.x - 5, r: o.x + 5, t: o.y - 5, b: o.y + 5, owner: o.p };
      });
      points
        .slice()
        .sort(function (a, b) {
          return (b.p === selected) - (a.p === selected);
        })
        .forEach(function (me) {
          var p = me.p;
          if (pure && p !== selected) {
            p.label.style.display = "none";
            return;
          }
          var width = 0;
          for (var i = 0; i < p.name.length; i++) width += p.name.charCodeAt(i) > 255 ? 12 : 6.6;

          var neighbor = null;
          var best = 34; // 这么近（屏幕像素）才算紧挨着
          points.forEach(function (o) {
            var dist = Math.hypot(o.x - me.x, o.y - me.y);
            if (o !== me && dist < best) {
              best = dist;
              neighbor = o;
            }
          });
          var spots = LABEL_SPOTS.slice();
          if (neighbor) {
            var away = function (s) {
              return s.dir[0] * (me.x - neighbor.x) + s.dir[1] * (me.y - neighbor.y);
            };
            spots.sort(function (a, b) {
              return away(b) - away(a);
            });
          }

          function boxAt(s) {
            var x = me.x + s.x - (s.anchor === "middle" ? width / 2 : s.anchor === "end" ? width : 0);
            return { l: x, r: x + width, t: me.y + s.y - 10, b: me.y + s.y + 3, owner: null };
          }
          function isFree(s) {
            var rect = boxAt(s);
            return !taken.some(function (o) {
              return o.owner !== p && rect.l < o.r && rect.r > o.l && rect.t < o.b && rect.b > o.t;
            });
          }

          var spot = spots.filter(isFree)[0] || (p === selected ? spots[0] : null);
          p.label.style.display = spot ? "" : "none";
          if (!spot) return;
          taken.push(boxAt(spot));
          p.label.setAttribute("x", spot.x);
          p.label.setAttribute("y", spot.y);
          p.label.setAttribute("text-anchor", spot.anchor);
        });
    }

    function stopAnim() {
      if (anim) cancelAnimationFrame(anim);
      anim = null;
    }

    function animateTo(cx, cy, w) {
      stopAnim();
      touched = true;
      var to = clamp({ cx: cx, cy: cy, w: w });
      if (reduceMotion || document.hidden) {
        view = to;
        render();
        return;
      }
      var from = { cx: view.cx, cy: view.cy, w: view.w };
      var start = null;
      anim = requestAnimationFrame(function tick(now) {
        if (start === null) start = now;
        var t = Math.min(1, (now - start) / 550);
        var e = 1 - Math.pow(1 - t, 3);
        view = clamp({
          cx: from.cx + (to.cx - from.cx) * e,
          cy: from.cy + (to.cy - from.cy) * e,
          w: from.w + (to.w - from.w) * e,
        });
        render();
        anim = t < 1 ? requestAnimationFrame(tick) : null;
      });
    }

    // 让选中的星星看得清：旁边有挨得太近的星就放大到能分开；星星在视野外或被卡片挡住就挪过来
    function focusOn(p) {
      var nearest = Infinity;
      places.forEach(function (o) {
        if (o !== p) nearest = Math.min(nearest, Math.hypot(o.x - p.x, o.y - p.y));
      });
      var w = view.w;
      if (w > SPREAD_BELOW && isFinite(nearest) && (nearest / w) * size.w < 20) {
        w = Math.max(SPREAD_BELOW, Math.min(w, (nearest * size.w) / 28));
      }
      var h = (w * size.h) / size.w;
      var fx = (p.x - (view.cx - w / 2)) / w;
      var fy = (p.y - (view.cy - h / 2)) / h;
      var overlay = getComputedStyle(card).position === "absolute";
      var visible = fx > 0.08 && fx < 0.92 && fy > 0.1 && fy < 0.88;
      var cx = view.cx;
      var cy = view.cy;
      if (w !== view.w || !visible) {
        cx = p.x;
        cy = p.y;
      }
      animateTo(cx, cy, w);
      if (overlay) placeCard(p, clamp({ cx: cx, cy: cy, w: w }));
    }

    // 卡片放在星星的另一边，别盖住它
    function placeCard(p, at) {
      card.classList.toggle("is-left", (p.x - (at.cx - at.w / 2)) / at.w > 0.5);
    }

    // 手机上卡片在地图下面，滚一点让它露出来
    function showCardOnPhone() {
      if (getComputedStyle(card).position !== "absolute") {
        card.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "nearest" });
      }
    }

    function openCard(p) {
      fillCard(p);
      card.hidden = false;
      card.scrollTop = 0;
      openedCard = true;
      updateHint();
    }

    // 星星叠在一起点不准时（手机看全图的欧洲、东京和镰仓这种紧挨着的）：先一次放大到位，
    // 放大到这个程度后挤着的星星会被推开，所以最多点 3 下就能打开卡片（放大、看名字、开卡片）
    function zoomIntoCluster(p) {
      if (view.w <= SPREAD_BELOW) return false;
      // 手机上 12px 以内算挤在一起；鼠标点得准，6px 以内（几乎完全叠住）才算
      var reach = ((isSmall() ? 12 : 6) * view.w) / size.w;
      var crowded = places.some(function (o) {
        return o !== p && Math.hypot(o.vx - p.vx, o.vy - p.vy) <= reach;
      });
      if (!crowded) return false;
      select(null);
      animateTo(p.x, p.y, SPREAD_BELOW - 2); // 对着点到的那颗放大，它一定还在画面里
      return true;
    }

    function fillCard(p) {
      card.textContent = "";
      var close = html("button", "travel-card-close", "×", card);
      close.type = "button";
      close.setAttribute("aria-label", i18n.t("travel.close"));
      close.addEventListener("click", function () {
        var chip = p.chip;
        select(null);
        chip.focus({ preventScroll: true });
      });
      html("h2", "", p.name, card);
      var meta = [i18n.t("travel.continent." + p.continent)];
      if (p.isCity && p.countryName !== p.name) meta.unshift(p.countryName);
      if (p.home) meta.unshift(i18n.t("travel.home"));
      html("p", "travel-card-meta", meta.join(" · "), card);

      p.trips.forEach(function (trip) {
        var cities = i18n.f(trip.data, "cities") || "";
        var note = i18n.f(trip.data, "note") || "";
        var photos = (trip.data.photos || []).filter(Boolean);
        // 什么都没填、或者只剩一个和标题一样的地名时，就不用再列一遍
        if (!trip.date && !note && !photos.length && (!cities || cities === p.name)) return;
        var block = html("div", "travel-trip", null, card);
        var head = [trip.date, cities].filter(Boolean).join(" · ");
        if (head) html("p", "travel-trip-head", head, block);
        if (note) html("p", "travel-trip-note", note, block);
        if (photos.length) {
          var row = html("div", "travel-photos", null, block);
          var alt = [p.name, cities].filter(Boolean).join(" · ");
          photos.forEach(function (src, n) {
            var b = html("button", "", null, row);
            b.type = "button";
            b.setAttribute("aria-label", i18n.t("lightbox.open"));
            var img = html("img", "", null, b);
            img.src = src;
            img.alt = alt;
            img.loading = "lazy";
            b.addEventListener("click", function () {
              lightbox.open(photos, n, alt);
            });
          });
        }
      });
    }

    function select(p, focus) {
      selected = p;
      places.forEach(function (o) {
        o.group.classList.toggle("is-selected", o === p);
        o.chip.classList.toggle("is-selected", o === p);
        o.chip.setAttribute("aria-pressed", o === p ? "true" : "false");
      });
      if (!p) {
        card.hidden = true;
        updateHint();
        render();
        return;
      }
      starLayer.appendChild(p.group); // 选中的画在最上面
      if (pure) {
        card.hidden = true;
        updateHint();
        render();
        return;
      }
      openCard(p);
      if (focus) focusOn(p);
      render();
    }

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && selected && !document.querySelector(".lightbox")) select(null);
    });

    // ---------- 拖动与双指缩放 ----------
    var pointers = {};
    var dragMoved = false;
    var gesture = null;

    function pointerList() {
      return Object.keys(pointers).map(function (k) {
        return pointers[k];
      });
    }

    function startGesture() {
      var list = pointerList();
      if (!list.length) {
        gesture = null;
        return;
      }
      var a = list[0];
      var b = list[1] || a;
      gesture = {
        two: list.length > 1,
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        dist: Math.hypot(a.x - b.x, a.y - b.y),
        view: { cx: view.cx, cy: view.cy, w: view.w },
      };
    }

    root.addEventListener("pointerdown", function (e) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      stopAnim();
      touched = true;
      if (!pointerList().length) dragMoved = false;
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      startGesture();
    });

    root.addEventListener("pointermove", function (e) {
      if (!pointers[e.pointerId] || !gesture) return;
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      var list = pointerList();
      var a = list[0];
      var b = list[1] || a;
      var mx = (a.x + b.x) / 2;
      var my = (a.y + b.y) / 2;
      if (!dragMoved) {
        var moved = Math.hypot(mx - gesture.x, my - gesture.y);
        if (!gesture.two && moved < 6) return;
        dragMoved = true;
        try {
          root.setPointerCapture(e.pointerId);
        } catch (err) {}
        box.classList.add("is-dragging");
      }
      var start = gesture.view;
      var rect = root.getBoundingClientRect();
      var w = start.w;
      if (gesture.two && gesture.dist > 0) {
        w = start.w * (gesture.dist / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)));
        w = Math.max(MIN_VIEW_W, Math.min(MAP_W, w));
      }
      // 手指按住的那个地图位置跟着手指走（双指缩放时以两指中点为中心）
      var u0 = start.w / size.w;
      var u1 = w / size.w;
      var anchorX = start.cx + (gesture.x - rect.left - size.w / 2) * u0;
      var anchorY = start.cy + (gesture.y - rect.top - size.h / 2) * u0;
      view = clamp({
        cx: anchorX - (mx - rect.left - size.w / 2) * u1,
        cy: anchorY - (my - rect.top - size.h / 2) * u1,
        w: w,
      });
      render();
    });

    function endPointer(e) {
      if (!pointers[e.pointerId]) return;
      delete pointers[e.pointerId];
      startGesture();
      if (!gesture) {
        box.classList.remove("is-dragging");
        // 拖完松手可能补发一次 click，下一轮事件循环再清标记
        setTimeout(function () {
          dragMoved = false;
        }, 0);
      }
    }
    window.addEventListener("pointerup", endPointer);
    window.addEventListener("pointercancel", endPointer);

    root.addEventListener("click", function () {
      if (!dragMoved && selected) select(null);
    });

    // 按住 Ctrl/⌘ 滚轮（触控板双指捏合也走这里）缩放；普通滚轮留给页面滚动
    root.addEventListener(
      "wheel",
      function (e) {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        stopAnim();
        touched = true;
        var rect = root.getBoundingClientRect();
        var dx = e.clientX - rect.left - size.w / 2;
        var dy = e.clientY - rect.top - size.h / 2;
        var u0 = view.w / size.w;
        var w = Math.max(MIN_VIEW_W, Math.min(MAP_W, view.w * Math.exp(e.deltaY * 0.01)));
        var u1 = w / size.w;
        view = clamp({ cx: view.cx + dx * (u0 - u1), cy: view.cy + dy * (u0 - u1), w: w });
        render();
      },
      { passive: false }
    );

    function applyPure() {
      container.classList.toggle("is-pure", pure);
      pureBtn.setAttribute("aria-pressed", pure ? "true" : "false");
      updateHint();
    }
    pureBtn.addEventListener("click", function () {
      pure = !pure;
      try {
        localStorage.setItem(PURE_KEY, pure ? "1" : "0");
      } catch (e) {}
      applyPure();
      select(null);
    });
    applyPure();

    function measure() {
      var w = root.clientWidth || box.clientWidth;
      var h = root.clientHeight || box.clientHeight;
      if (!w || !h || (w === size.w && h === size.h)) return;
      size = { w: w, h: h };
      view = touched ? clamp(view) : initialView();
      render();
    }
    measure();
    if ("ResizeObserver" in window) new ResizeObserver(measure).observe(box);
    else window.addEventListener("resize", measure);

    if (!places.length) {
      zoomBar.hidden = true;
      chips.hidden = true;
    }
  }

  fetch("data/travel.json")
    .then(function (res) {
      if (!res.ok) throw new Error("HTTP " + res.status);
      return res.json();
    })
    .then(function (data) {
      var introEl = document.getElementById("page-intro");
      if (introEl && i18n.f(data, "intro")) introEl.textContent = i18n.f(data, "intro");

      var container = document.getElementById("travel-root");
      if (!container) return;
      container.textContent = "";
      build(container, groupPlaces(data.places));
    })
    .catch(function () {
      // 加载失败时保留页面里"内容暂时加载失败"的提示
    })
    .finally(reveal);
})();
