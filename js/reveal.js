// 滚动进入动画：卡片和列表项滚到屏幕里时轻轻上浮 + 淡入，同一屏同时出现的几张错开依次出现。
// 内容是 JS 从 data/*.json 渲染出来的，所以用 MutationObserver 盯着 <main>，新出现的卡片自动接上。
// 用 CSS 的 translate 属性（不是 transform），这样不会和卡片悬停时的 transform 上浮打架。
// 系统开了"减弱动效"、或浏览器不支持 IntersectionObserver 时什么都不做，内容照常显示。
(function () {
  if (!("IntersectionObserver" in window) || !("MutationObserver" in window)) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  var SELECTOR = [
    ".devlog-card",
    ".review-card",
    ".placeholder-card:not(.portfolio-card)",
    ".rank-list li",
    ".guestbook-item",
  ].join(",");

  var STAGGER_MS = 70;
  var MAX_STAGGER = 6;

  var io = new IntersectionObserver(
    function (entries) {
      var shown = entries
        .filter(function (e) {
          return e.isIntersecting;
        })
        .sort(function (a, b) {
          return a.boundingClientRect.top - b.boundingClientRect.top;
        });
      shown.forEach(function (entry, i) {
        var el = entry.target;
        io.unobserve(el);
        el.style.setProperty("--reveal-delay", Math.min(i, MAX_STAGGER) * STAGGER_MS + "ms");
        el.classList.add("reveal-in");
        el.addEventListener("animationend", function done(ev) {
          if (ev.target !== el) return;
          el.removeEventListener("animationend", done);
          // 动画播完把临时 class 全部拿掉，不影响之后的悬停效果
          el.classList.remove("reveal", "reveal-in");
          el.style.removeProperty("--reveal-delay");
        });
      });
    },
    { threshold: 0.08, rootMargin: "0px 0px -6% 0px" }
  );

  function watch(el) {
    if (el.classList.contains("reveal")) return;
    el.classList.add("reveal");
    io.observe(el);
  }

  function scan(root) {
    if (root.nodeType !== 1) return;
    if (root.matches(SELECTOR)) watch(root);
    var found = root.querySelectorAll(SELECTOR);
    for (var i = 0; i < found.length; i++) watch(found[i]);
  }

  function start() {
    var main = document.querySelector("main");
    if (!main) return;
    scan(main);
    new MutationObserver(function (records) {
      records.forEach(function (r) {
        r.addedNodes.forEach(scan);
      });
    }).observe(main, { childList: true, subtree: true });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
