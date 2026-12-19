  // ---- immersive badge handling ------------------------------------------

  function setBadgeHidden(hidden) {
    const host = document.getElementById(BUTTON_ID);
    if (!host) {
      return;
    }
    host.classList.toggle(IMMERSED_CLASS, hidden);
  }

  function panelIsOpen() {
    const host = document.getElementById(BUTTON_ID);
    return !!(host && host.shadowRoot && host.shadowRoot.querySelector(".ba-panel.open"));
  }

  // The video just moved to another server: one ring leaves the badge and the
  // bolt flickers. The panel is usually closed at that moment, so this is the
  // only sign of it. Skipped where it would not be seen, or is not wanted.
  function zapBadge() {
    const host = document.getElementById(BUTTON_ID);
    const badge = host && host.shadowRoot && host.shadowRoot.querySelector(".ba-toggle");
    if (!badge || !badge.classList || document.hidden || prefersReducedMotion() ||
        host.classList.contains(IMMERSED_CLASS)) {
      return;
    }
    // Dropping the class and reading layout restarts a zap still in flight.
    badge.classList.remove("ba-zap");
    void badge.offsetWidth;
    badge.classList.add("ba-zap");
  }

  function revealBadge() {
    setBadgeHidden(false);
    if (revealTimer) {
      clearTimeout(revealTimer);
    }
    revealTimer = setTimeout(function () {
      if (immersive && !panelIsOpen()) {
        setBadgeHidden(true);
      }
    }, REVEAL_TIMEOUT);
  }

  function setImmersive(next) {
    if (next === immersive) {
      return;
    }
    immersive = next;
    if (revealTimer) {
      clearTimeout(revealTimer);
      revealTimer = null;
    }
    setBadgeHidden(immersive && !panelIsOpen());
  }

  // Live rooms run a different player: no .bpx-player-container, no data-screen,
  // nothing detectScreenMode() can read (checked against a real room — a live
  // page has zero bpx-* elements). Without this the badge sits permanently over
  // the chat column.
  //
  // Kept separate from detectScreenMode() on purpose. That function answers
  // "what screen mode is the player in", and answering "web" for a live page
  // would also satisfy the setLifted() test below, nudging the badge to
  // bottom:84px on every live page as a side effect.
  function isLivePage() {
    const host = root.location && typeof root.location.hostname === "string"
      ? root.location.hostname.toLowerCase()
      : "";
    return host === "live.bilibili.com" || host === "live.bilibili.tv";
  }

  function detectScreenMode() {
    const container = document.querySelector(".bpx-player-container");
    if (container) {
      const mode = container.getAttribute("data-screen");
      if (mode) {
        return mode;
      }
    }
    if (document.querySelector(".mode-webscreen")) {
      return "web";
    }
    return "normal";
  }

  function setLifted(lifted) {
    const host = document.getElementById(BUTTON_ID);
    if (host) {
      host.classList.toggle(LIFTED_CLASS, lifted);
    }
  }

  function refreshImmersive() {
    const mode = detectScreenMode();
    setLifted(mode === "web" || mode === "full" || mode === "wide");
    setImmersive(mode === "web" || mode === "full" || isLivePage());
  }

  function ensurePlayerObserver() {
    const container = document.querySelector(".bpx-player-container");
    if (container && container !== observedContainer) {
      if (playerObserver) {
        playerObserver.disconnect();
      }
      observedContainer = container;
      playerObserver = new MutationObserver(refreshImmersive);
      playerObserver.observe(container, {
        attributes: true,
        attributeFilter: ["data-screen", "class"]
      });
    }
    refreshImmersive();
    watchVideo();
  }

  // The badge can be dragged anywhere, so the hot zone that brings it back is
  // measured from wherever it is rather than from the bottom-right corner.
  function handlePointerMove(event) {
    if (!immersive || badge.hidden) {
      return;
    }
    const host = document.getElementById(BUTTON_ID);
    if (!host || typeof host.getBoundingClientRect !== "function") {
      return;
    }
    const r = host.getBoundingClientRect();
    const dx = Math.max(r.left - event.clientX, 0, event.clientX - r.right);
    const dy = Math.max(r.top - event.clientY, 0, event.clientY - r.bottom);
    if (dx < REVEAL_HOTZONE && dy < REVEAL_HOTZONE) {
      revealBadge();
    }
  }

  // ---- badge position, docking and hiding --------------------------------

  function loadBadge() {
    try {
      const stored = root.localStorage.getItem(BADGE_KEY);
      return core.normalizeBadge(stored ? JSON.parse(stored) : null);
    } catch (_) {
      return core.normalizeBadge();
    }
  }

  let badge = loadBadge();
  // installUi() points this at the panel's own close.
  let closeBadgePanel = function () {};

  function saveBadge(next) {
    badge = core.normalizeBadge(next);
    try {
      root.localStorage.setItem(BADGE_KEY, JSON.stringify(badge));
    } catch (_) {
      // storage may be unavailable; the position still holds for this page.
    }
  }

  // The box position:fixed offsets are measured in: the window less its
  // scrollbars. innerWidth counts the scrollbar, and measuring `right` from it
  // shifted a badge dropped on the right half by the scrollbar's width.
  function viewportSize() {
    const el = document.documentElement;
    return {
      w: (el && el.clientWidth) || root.innerWidth || 0,
      h: (el && el.clientHeight) || root.innerHeight || 0
    };
  }

  // Inline offsets on the host beat the stylesheet's :host rules, so a badge
  // the viewer placed stays put in every screen mode; one they never moved is
  // left to the stylesheet, which lifts it clear of the player controls.
  function applyBadgePosition() {
    const host = document.getElementById(BUTTON_ID);
    if (!host || !host.style) {
      return;
    }
    const vp = viewportSize();
    const b = core.clampBadge(badge, vp.w, vp.h);
    host.classList.toggle(USER_HIDDEN_CLASS, b.hidden);
    host.classList.toggle(DOCK_LEFT_CLASS, b.docked && b.side === "left");
    host.classList.toggle(DOCK_RIGHT_CLASS, b.docked && b.side === "right");
    if (!b.custom) {
      host.style.left = "";
      host.style.right = "";
      host.style.top = "";
      host.style.bottom = "";
      return;
    }
    host.style.top = "auto";
    host.style.bottom = b.y + "px";
    host.style.left = b.side === "left" ? b.x + "px" : "auto";
    host.style.right = b.side === "right" ? b.x + "px" : "auto";
  }

  function placePanel(panel, host) {
    const vp = viewportSize();
    if (!vp.w || !vp.h || !panel.style || typeof host.getBoundingClientRect !== "function") {
      return;
    }
    const place = core.panelPlacement(host.getBoundingClientRect(), vp.w, vp.h,
      Math.min(340, vp.w - 36));
    panel.style.left = place.offsetX + "px";
    panel.style.right = "auto";
    panel.style.top = place.up ? "auto" : "48px";
    panel.style.bottom = place.up ? "48px" : "auto";
    panel.style.maxHeight = place.maxHeight + "px";
  }

  function setBadgeUserHidden(hidden) {
    if (hidden) {
      closeBadgePanel();
    }
    saveBadge(Object.assign({}, badge, { hidden: !!hidden }));
    applyBadgePosition();
    if (!hidden) {
      if (immersive) {
        revealBadge();
      }
      zapBadge();
    }
  }

  // Alt+B (Option+B) brings a hidden badge back, and hides a shown one. Read
  // off event.code because Option+B types a symbol on a Mac keyboard.
  function handleBadgeHotkey(event) {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
        event.code !== "KeyB" || event.repeat) {
      return;
    }
    const target = event.target;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName || ""))) {
      return;
    }
    event.preventDefault();
    setBadgeUserHidden(!badge.hidden);
  }

  function installBadgeWatch() {
    if (typeof root.addEventListener !== "function") {
      return;
    }
    // Capture, so a player that swallows key events can't keep it hidden.
    root.addEventListener("keydown", handleBadgeHotkey, true);
    root.addEventListener("resize", function () {
      applyBadgePosition();
      const host = document.getElementById(BUTTON_ID);
      const panel = host && host.shadowRoot && host.shadowRoot.querySelector(".ba-panel.open");
      if (panel) {
        placePanel(panel, host);
      }
    });
  }

  function installImmersiveWatch() {
    document.addEventListener("mousemove", handlePointerMove, { passive: true });
    document.addEventListener("fullscreenchange", refreshImmersive);
    document.addEventListener("webkitfullscreenchange", refreshImmersive);
    document.addEventListener("visibilitychange", onVisibilityChange);
    ensurePlayerObserver();
    setInterval(ensurePlayerObserver, 1500);
  }

