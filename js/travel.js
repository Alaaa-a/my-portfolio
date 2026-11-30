// 旅行足迹星图：读 data/travel.json，在点阵世界地图上把去过的国家点成星星，按时间连成"星座"。
// 地图可以拖动平移、用按钮或双指缩放；点星星或下面的名字弹出这个国家的卡片（照片点击看大图）。
// 依赖 i18n.js、lightbox.js、countries.js、worldmap.js。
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
  var MIN_VIEW_W = 28; // 放到最大时视野有多少个经度宽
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

  function inRing(x, y, r) {
    var inside = false;
    for (var i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      if (
        r[i + 1] > y !== r[j + 1] > y &&
        x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]
      ) {
        inside = !inside;
      }
    }
    return inside;
  }

  // 所有陆地小点拼成一条 path（每个点是一段长度为 0、圆头的线），一个元素就能画完几千个点
  function dotPath(step) {
    var d = "";
    function hit(rings, lon, lat) {
      for (var i = 0; i < rings.length; i++) if (inRing(lon, lat, rings[i])) return true;
      return false;
    }
    for (var y = step / 2; y < MAP_H; y += step) {
      for (var x = step / 2; x < MAP_W; x += step) {
        var lon = x - 180;
        var lat = LAT_TOP - y;
        if (hit(window.TRAVEL_LAND, lon, lat) && !hit(window.TRAVEL_WATER, lon, lat)) {
          d += "M" + x.toFixed(1) + " " + y.toFixed(1) + "h0";
        }
      }
    }
    return d;
  }

  // "2025"、"2025-7"、"2025.07" → "2025.07" 这种统一格式；认不出来就当没填
  function normDate(value) {
    var m = /^\s*(\d{4})(?:[-./](\d{1,2}))?/.exec(value == null ? "" : String(value));
    if (!m) return "";
    return m[2] ? m[1] + "." + ("0" + m[2]).slice(-2) : m[1];
  }

  // 把"一次旅行一条"的列表按国家合并成一颗星一条，再排成星座的连线顺序：
  // 家乡排最前，其余按第一次去的时间，没填时间的放最后（保持后台里的顺序）
  function groupPlaces(list) {
    var byCode = {};
    var places = [];
    (list || []).forEach(function (trip, order) {
      var code = trip && trip.country;
      var info = code && window.TRAVEL_COUNTRIES[code];
      if (!info) return;
      var place = byCode[code];
      if (!place) {
        place = byCode[code] = {
          code: code,
          name: i18n.lang === "en" ? info[1] : info[0],
          lat: info[2],
          lon: info[3],
          x: info[3] + 180,
          y: LAT_TOP - info[2],
          continent: info[4],
          home: false,
          first: "",
          order: order,
          trips: [],
        };
        places.push(place);
      }
      if (trip.home) place.home = true;
      var date = normDate(trip.date);
      if (date && (!place.first || date < place.first)) place.first = date;
      place.trips.push({ data: trip, date: date, order: order });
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

    var stats = html("p", "travel-stats", null, container);
    if (places.length) {
      var continents = {};
      places.forEach(function (p) {
        continents[p.continent] = true;
      });
      stats.textContent = i18n
        .t("travel.stats")
        .replace("{n}", places.length)
        .replace("{c}", Object.keys(continents).length);
    } else {
      stats.textContent = i18n.t("travel.empty");
    }

    var frame = html("div", "travel-frame", null, container);
    var box = html("div", "travel-map", null, frame);
    var root = svg("svg", { role: "img", "aria-label": i18n.t("travel.mapLabel") }, box);
    var dots = svg("path", { class: "travel-dots" }, root);
    var dotCache = {};
    var dotStep = 0;
    function useDots(step) {
      if (step === dotStep) return;
      dotStep = step;
      if (!dotCache[step]) dotCache[step] = dotPath(step); // 密的那套第一次放大时才计算
      dots.setAttribute("d", dotCache[step]);
    }
    var lines = svg("g", { class: "travel-lines" }, root);
    var starLayer = svg("g", {}, root);

    var segments = [];
    for (var i = 1; i < places.length; i++) {
      var seg = svg(
        "line",
        {
          x1: places[i - 1].x,
          y1: places[i - 1].y,
          x2: places[i].x,
          y2: places[i].y,
          pathLength: 1,
        },
        lines
      );
      // 进场时一段接一段画出来；总时长控制在几秒内
      seg.style.animationDelay = 0.4 + (i - 1) * Math.min(0.35, 3 / places.length) + "s";
      segments.push(seg);
    }

    places.forEach(function (p, idx) {
      var g = svg("g", { class: "travel-star" + (p.home ? " is-home" : "") }, starLayer);
      p.hit = svg("circle", { class: "travel-hit", r: 13 }, g);
      if (p.home) svg("circle", { class: "travel-home-ring", r: 11 }, g);
      svg("circle", { class: "travel-select-ring", r: 15 }, g);
      var shine = svg("g", { class: "travel-shine" }, g);
      svg("path", { d: STAR_PATH, transform: "scale(" + (p.home ? 9 : 8) + ")" }, shine);
      shine.style.animationDelay = -((idx * 0.73) % 3.2) + "s";
      p.group = g;
      p.label = svg("text", { class: "travel-label", "text-anchor": "middle" }, g);
      p.label.textContent = p.name;
      g.addEventListener("click", function (e) {
        e.stopPropagation();
        if (dragMoved) return;
        select(p, true);
        // 手机上卡片在地图下面，滚一点让它露出来
        if (getComputedStyle(card).position !== "absolute") {
          card.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "nearest" });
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
      animateTo(view.cx, view.cy, view.w / 1.6);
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

    // 宽屏看全图；手机上地图框比较高，放大到铺满高度，横向对准足迹的中心，左右可以拖
    function initialView() {
      var fillW = (MAP_H * size.w) / size.h;
      var w = size.w > 640 ? MAP_W : Math.min(MAP_W, Math.max(fillW, 150));
      var cx = MAP_W / 2;
      if (w < MAP_W && places.length) {
        var sum = 0;
        places.forEach(function (p) {
          sum += p.x;
        });
        cx = sum / places.length;
      }
      return clamp({ cx: cx, cy: MAP_H / 2, w: w });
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
      var px = Math.max(1.6, Math.min(5, (dotStep / unit) * 0.36));
      dots.style.strokeWidth = px * unit + "px";
      segments.forEach(function (s) {
        s.style.strokeWidth = 1 * unit + "px";
      });
      // 星星和文字保持固定的屏幕大小
      places.forEach(function (p) {
        p.group.setAttribute("transform", "translate(" + p.x + " " + p.y + ") scale(" + unit + ")");
      });
      layoutLabels(unit, left, top);
      zoomIn.disabled = view.w <= MIN_VIEW_W + 0.01;
      zoomOut.disabled = view.w >= MAP_W - 0.01;
    }

    // 名字挤在一起时只显示放得下的：选中的和家乡优先；星星下面放不下就试上面，再不行就先藏起来
    function layoutLabels(unit, left, top) {
      var taken = places.map(function (p) {
        var sx = (p.x - left) / unit;
        var sy = (p.y - top) / unit;
        return { l: sx - 7, r: sx + 7, t: sy - 7, b: sy + 7, owner: p };
      });
      var ordered = places.slice().sort(function (a, b) {
        return (b === selected) - (a === selected);
      });
      ordered.forEach(function (p) {
        var sx = (p.x - left) / unit;
        var sy = (p.y - top) / unit;
        var half = 0;
        for (var i = 0; i < p.name.length; i++) half += p.name.charCodeAt(i) > 255 ? 6 : 3.3;
        var placed = [23, -14].some(function (dy) {
          var rect = { l: sx - half, r: sx + half, t: sy + dy - 11, b: sy + dy + 3 };
          var clash = taken.some(function (o) {
            return o.owner !== p && rect.l < o.r && rect.r > o.l && rect.t < o.b && rect.b > o.t;
          });
          if (clash && !(p === selected && dy === 23)) return false;
          rect.owner = null;
          taken.push(rect);
          p.label.setAttribute("y", dy);
          return true;
        });
        p.label.style.display = placed ? "" : "none";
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
      if (isFinite(nearest) && (nearest / w) * size.w < 26) {
        w = Math.max(MIN_VIEW_W, Math.min(w, (nearest * size.w) / 34));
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
      if (overlay) {
        // 卡片放在星星的另一边
        var to = clamp({ cx: cx, cy: cy, w: w });
        card.classList.toggle("is-left", (p.x - (to.cx - to.w / 2)) / to.w > 0.5);
      }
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
      if (p.home) meta.unshift(i18n.t("travel.home"));
      html("p", "travel-card-meta", meta.join(" · "), card);

      p.trips.forEach(function (trip) {
        var cities = i18n.f(trip.data, "cities") || "";
        var note = i18n.f(trip.data, "note") || "";
        var photos = (trip.data.photos || []).filter(Boolean);
        if (!trip.date && !cities && !note && !photos.length) return;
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
        render();
        return;
      }
      starLayer.appendChild(p.group); // 选中的画在最上面
      fillCard(p);
      card.hidden = false;
      card.scrollTop = 0;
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
