/* Indian Box Office — Watch Trailer (website).
   Buttons are server-rendered with data-trailer-id / data-title / data-year.
   The YouTube iframe is created only when a button is tapped (nothing preloaded);
   closing clears it immediately so audio/video stop. Films without a known ID
   open a YouTube search in a new tab. */
(function () {
  "use strict";

  var YT_ID = /^[A-Za-z0-9_-]{11}$/;
  var box = null;
  var isOpen = false;

  function ensureBox() {
    if (box) return box;
    box = document.createElement("div");
    box.id = "ibo-trailer";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", "Trailer");
    box.innerHTML =
      '<div class="ibo-tr-backdrop"></div>' +
      '<div class="ibo-tr-panel">' +
        '<div class="ibo-tr-bar"><span class="ibo-tr-title"></span>' +
        '<button type="button" class="ibo-tr-x" aria-label="Close trailer">\u2715</button></div>' +
        '<div class="ibo-tr-frame"></div>' +
        '<a class="ibo-tr-yt" href="#" target="_blank" rel="noopener">Open in YouTube</a>' +
      '</div>';
    document.body.appendChild(box);
    box.querySelector(".ibo-tr-backdrop").addEventListener("click", closeTrailer);
    box.querySelector(".ibo-tr-x").addEventListener("click", closeTrailer);
    return box;
  }

  function openTrailer(youtubeId, title) {
    var el = ensureBox();
    el.querySelector(".ibo-tr-title").textContent = title || "Trailer";
    el.querySelector(".ibo-tr-yt").setAttribute("href", "https://www.youtube.com/watch?v=" + youtubeId);
    var frame = el.querySelector(".ibo-tr-frame");
    frame.textContent = "";
    var iframe = document.createElement("iframe");
    iframe.setAttribute("allow", "autoplay; encrypted-media; picture-in-picture; fullscreen");
    iframe.setAttribute("allowfullscreen", "");
    iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
    iframe.setAttribute("title", title || "Trailer");
    iframe.src = "https://www.youtube-nocookie.com/embed/" + youtubeId + "?autoplay=1&rel=0&playsinline=1";
    frame.appendChild(iframe);
    el.classList.add("on");
    isOpen = true;
    document.body.style.overflow = "hidden";
    var x = el.querySelector(".ibo-tr-x");
    if (x) x.focus();
  }

  function closeTrailer() {
    if (!isOpen || !box) return;
    var frame = box.querySelector(".ibo-tr-frame");
    var iframe = frame.querySelector("iframe");
    if (iframe) iframe.src = "about:blank"; // stop audio/video immediately
    frame.textContent = "";
    box.classList.remove("on");
    isOpen = false;
    document.body.style.overflow = "";
  }

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeTrailer();
  });

  // Capture phase: run before the surrounding card link can navigate.
  document.addEventListener("click", function (e) {
    var btn = e.target && e.target.closest ? e.target.closest(".ibo-trailer-btn") : null;
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    var id = btn.getAttribute("data-trailer-id") || "";
    var title = btn.getAttribute("data-title") || "";
    var year = btn.getAttribute("data-year") || String(new Date().getFullYear());
    if (YT_ID.test(id)) {
      openTrailer(id, title);
    } else {
      var q = encodeURIComponent(title + " " + year + " official trailer");
      window.open("https://www.youtube.com/results?search_query=" + q, "_blank", "noopener");
    }
  }, true);
})();
