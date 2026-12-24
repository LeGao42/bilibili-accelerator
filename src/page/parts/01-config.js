  const VERSION = "0.6.0";
  const STORAGE_KEY = "biliAccelerator.config.v2";
  const LEGACY_KEY = "biliAccelerator.config.v1";
  // Per-host history of measured delivery, per region. It only orders the
  // hosts a race tries; nothing is ever picked from it without a race.
  const HISTORY_PREFIX = "biliAccelerator.hosts.v1.";
  // Rankings cached by 0.4.x. Nothing reads them any more.
  const LEGACY_RANK_PREFIX = "biliAccelerator.rank.";
  const BUTTON_ID = "bili-accelerator-button";
  const PANEL_ID = "bili-accelerator-panel";
  const IMMERSED_CLASS = "ba-immersed";
  const LIFTED_CLASS = "ba-lifted";
  // Where the viewer dragged the badge, and whether they hid it (core.normalizeBadge).
  const BADGE_KEY = "biliAccelerator.badge.v1";
  const OPEN_CLASS = "ba-open";
  const DRAGGING_CLASS = "ba-dragging";
  const DOCK_LEFT_CLASS = "ba-dock-left";
  const DOCK_RIGHT_CLASS = "ba-dock-right";
  const USER_HIDDEN_CLASS = "ba-user-hidden";
  // A press that travels less than this is a click, not a drag.
  const DRAG_THRESHOLD = 5;
  const REVEAL_HOTZONE = 150;
  const REVEAL_TIMEOUT = 2600;
  const STALL_GRACE_MS = 2500;
  const ENGINE_TICK_MS = 500;
  // After a synthetic timeout the player retries the same range at once. If
  // no retry shows up this soon, the technique isn't working in this browser
  // and the page stops using it.
  const RETRY_WINDOW_MS = 3000;
  // A request that fails on the active host sends its retry elsewhere for this
  // long, so taking over routing never disables the player's own failover.
  const AVOID_MS = 3000;
  const MANUAL_SPACING_MS = 10000;
  const VERDICT_NOTE_MS = 12000;
  const MAX_SESSIONS = 4;

  const nativeJsonParse = JSON.parse;
  const nativeFetch = root.fetch;
  const NativeXHR = root.XMLHttpRequest;

  let immersive = false;
  let revealTimer = null;
  let playerObserver = null;
  let observedContainer = null;
  let watchedVideo = null;
  let stallTimer = null;

  const state = {
    rewrites: [],
    rewriteCount: 0,
    lastSource: "",
    status: "idle",
    stalls: 0,
    switches: 0,
    races: 0,
    p2pBlocked: 0,
    // Distinct P2P/PCDN hosts kept out of playback, for the panel's count.
    p2pAvoided: {},
    liveHosts: [],
    installedAt: new Date().toISOString()
  };

  // ---- config -------------------------------------------------------------

  function loadConfig() {
    try {
      const stored = root.localStorage.getItem(STORAGE_KEY) ||
        root.localStorage.getItem(LEGACY_KEY);
      return core.normalizeConfig(stored ? JSON.parse(stored) : null);
    } catch (_) {
      return core.normalizeConfig();
    }
  }

  let config = loadConfig();

  function messageOrigin() {
    try {
      const o = root.location && root.location.origin;
      if (o && o !== "null") {
        return o;
      }
    } catch (_) {}
    return "*";
  }

  function notifyConfigSync(nextConfig) {
    if (typeof root.postMessage !== "function") {
      return;
    }
    try {
      root.postMessage({ __biliAccel: "config-save", config: Object.assign({}, nextConfig) }, messageOrigin());
    } catch (_) {
      // ignore in restricted sandboxes
    }
  }

  function saveConfig(nextConfig, opts) {
    config = core.normalizeConfig(nextConfig);
    try {
      root.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch (_) {
      // storage may be unavailable; in-memory config still applies.
    }
    if (config.mainlandOnly && typeof enforceMainlandOnSessions === "function") {
      enforceMainlandOnSessions();
    }
    if (!(opts && opts.fromBridge)) {
      notifyConfigSync(config);
    }
  }

  // ---- panel appearance ---------------------------------------------------

  // Curated four-color accent system keyed by core.ACCENT_KEYS, individually
  // tuned for light and dark surfaces so every palette holds crisp contrast
  // (including Graphite switching to luminous slate with dark ink in dark mode).
  const ACCENT_PRESETS = {
    bili: {
      light: { hex: "#00aeec", strong: "#0095cc", gradA: "#18b9f5", gradB: "#0098d4", on: "#ffffff", shadow: 0.34 },
      dark:  { hex: "#29baf2", strong: "#13a4de", gradA: "#3cc4f7", gradB: "#0c9bd4", on: "#ffffff", shadow: 0.36 }
    },
    pink: {
      light: { hex: "#fb7299", strong: "#e85983", gradA: "#ff88aa", gradB: "#f05d89", on: "#ffffff", shadow: 0.36 },
      dark:  { hex: "#ff7ca3", strong: "#f4628d", gradA: "#ff91b3", gradB: "#ec5886", on: "#ffffff", shadow: 0.38 }
    },
    emerald: {
      light: { hex: "#10a37f", strong: "#0c8a6b", gradA: "#1bb891", gradB: "#0d9473", on: "#ffffff", shadow: 0.32 },
      dark:  { hex: "#2ec99d", strong: "#1eb489", gradA: "#3fd6ab", gradB: "#1aa87f", on: "#0b1a15", shadow: 0.34 }
    },
    graphite: {
      light: { hex: "#334155", strong: "#1e293b", gradA: "#475569", gradB: "#273447", on: "#ffffff", shadow: 0.26 },
      dark:  { hex: "#94a3b8", strong: "#cbd5e1", gradA: "#a8b6c8", gradB: "#7c8ca3", on: "#0f172a", shadow: 0.28 }
    }
  };

  function resolveAccent(key, theme) {
    const entry = ACCENT_PRESETS[key] || ACCENT_PRESETS.bili;
    return entry[theme] || entry.light;
  }

  // Header theme-toggle glyphs; swapped by updateAppearanceControls per resolved theme.
  const SUN_SVG = "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path fill=\"currentColor\" d=\"M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0-13a1 1 0 0 1 1 1v1a1 1 0 1 1-2 0V5a1 1 0 0 1 1-1Zm0 14a1 1 0 0 1 1 1v1a1 1 0 1 1-2 0v-1a1 1 0 0 1 1-1ZM4 12a1 1 0 0 1 1-1h1a1 1 0 1 1 0 2H5a1 1 0 0 1-1-1Zm14 0a1 1 0 0 1 1-1h1a1 1 0 1 1 0 2h-1a1 1 0 0 1-1-1ZM6.3 6.3a1 1 0 0 1 1.4 0l.7.7a1 1 0 1 1-1.4 1.4l-.7-.7a1 1 0 0 1 0-1.4Zm9.3 9.3a1 1 0 0 1 1.4 0l.7.7a1 1 0 1 1-1.4 1.4l-.7-.7a1 1 0 0 1 0-1.4Zm1.4-9.3a1 1 0 0 1 0 1.4l-.7.7a1 1 0 1 1-1.4-1.4l.7-.7a1 1 0 0 1 1.4 0ZM7.7 15.6a1 1 0 0 1 0 1.4l-.7.7a1 1 0 0 1-1.4-1.4l.7-.7a1 1 0 0 1 1.4 0Z\"/></svg>";
  const MOON_SVG = "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path fill=\"currentColor\" d=\"M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z\"/></svg>";

  // Surface tokens per resolved theme; the accent tokens are layered on top.
  const SURFACES = {
    light: {
      "--ba-surface": "rgba(255,255,255,.96)", "--ba-card": "#f8fafc", "--ba-card-input": "#ffffff",
      "--ba-border": "rgba(15,23,42,.08)", "--ba-border-in": "rgba(15,23,42,.13)",
      "--ba-ink": "#17202a", "--ba-ink-strong": "#0f172a", "--ba-ink-mid": "#475569",
      "--ba-ink-soft": "#64748b", "--ba-ink-faint": "#94a3b8",
      "--ba-dot-bg": "#f1f5f9", "--ba-dot": "#94a3b8",
      "--ba-good-bg": "rgba(16,163,127,.11)", "--ba-good": "#10a37f",
      "--ba-warn-bg": "rgba(232,145,12,.12)", "--ba-warn": "#d97706",
      "--ba-slider-off": "#cbd5e1", "--ba-panel-shadow": "rgba(15,23,42,.16)",
      "--ba-chevron": "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%2364748b' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")"
    },
    dark: {
      "--ba-surface": "rgba(20,23,29,.96)", "--ba-card": "#1b2028", "--ba-card-input": "#151920",
      "--ba-border": "rgba(255,255,255,.08)", "--ba-border-in": "rgba(255,255,255,.14)",
      "--ba-ink": "#e8edf2", "--ba-ink-strong": "#f8fafc", "--ba-ink-mid": "#cbd5e1",
      "--ba-ink-soft": "#94a3b8", "--ba-ink-faint": "#64748b",
      "--ba-dot-bg": "#232933", "--ba-dot": "#64748b",
      "--ba-good-bg": "rgba(46,201,157,.14)", "--ba-good": "#2ec99d",
      "--ba-warn-bg": "rgba(245,158,11,.15)", "--ba-warn": "#f59e0b",
      "--ba-slider-off": "#374151", "--ba-panel-shadow": "rgba(0,0,0,.52)",
      "--ba-chevron": "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%2394a3b8' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")"
    }
  };

  // The speed canvas can't cheaply read CSS vars per frame, so applyTheme caches
  // the values it needs: accent for the line/fill, card for the endpoint halo.
  const speedPaint = { accent: "#00aeec", accentRgb: "0,174,236", card: "#f8fafc" };

  function resolveTheme() {
    if (config.theme === "light" || config.theme === "dark") {
      return config.theme;
    }
    try {
      return root.matchMedia && root.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark" : "light";
    } catch (_) {
      return "light";
    }
  }

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].join(",");
  }

  // Push the resolved accent + surface onto the shadow host as CSS custom
  // properties; the panel styles read them through var(). Custom properties
  // inherit across the shadow boundary, so setting them on the host is enough.
  function applyTheme() {
    const host = document.getElementById(BUTTON_ID);
    if (!host) {
      return;
    }
    const theme = resolveTheme();
    const accent = resolveAccent(config.accent, theme);
    const surface = SURFACES[theme] || SURFACES.light;
    Object.keys(surface).forEach(function (name) {
      host.style.setProperty(name, surface[name]);
    });
    // Native parts the panel doesn't draw itself (a scrollbar, a <select>'s
    // open list) follow the panel's theme rather than the page's.
    host.style.setProperty("color-scheme", theme);
    const rgb = hexToRgb(accent.hex);
    host.style.setProperty("--ba-accent", accent.hex);
    host.style.setProperty("--ba-accent-strong", accent.strong);
    host.style.setProperty("--ba-accent-on", accent.on);
    host.style.setProperty("--ba-grad-a", accent.gradA);
    host.style.setProperty("--ba-grad-b", accent.gradB);
    host.style.setProperty("--ba-accent-shadow", "rgba(" + rgb + "," + accent.shadow + ")");
    speedPaint.accent = accent.hex;
    speedPaint.accentRgb = rgb;
    speedPaint.card = surface["--ba-card"];
    drawSpeed();
    updateAppearanceControls();
  }

  function watchSystemTheme() {
    try {
      const mq = root.matchMedia("(prefers-color-scheme: dark)");
      const onChange = function () {
        if (config.theme === "system") {
          applyTheme();
        }
      };
      if (typeof mq.addEventListener === "function") {
        mq.addEventListener("change", onChange);
      } else if (typeof mq.addListener === "function") {
        mq.addListener(onChange);
      }
    } catch (_) {
      // matchMedia unavailable — system theme just won't live-update.
    }
  }

  // A two-option sliding toggle (the header language + theme pills share it).
  // Both cells are equal width, so the 50%-wide thumb slides exactly one cell.
  // Mounts with the active index already set, so it never animates on first
  // paint — only later taps slide. options: [{ html, value, label }].
  function createSegToggle(id, options, activeIndex, onSelect) {
    const seg = document.createElement("div");
    seg.className = "ba-seg";
    seg.id = id;
    seg.dataset.active = String(activeIndex);
    const thumb = document.createElement("span");
    thumb.className = "ba-seg-thumb";
    seg.appendChild(thumb);
    options.forEach(function (opt, i) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ba-seg-opt";
      btn.innerHTML = opt.html;
      btn.setAttribute("aria-pressed", i === activeIndex ? "true" : "false");
      if (opt.label) {
        btn.title = opt.label;
        btn.setAttribute("aria-label", opt.label);
      }
      btn.addEventListener("click", function () { onSelect(opt.value, i); });
      seg.appendChild(btn);
    });
    return seg;
  }

  function setSegActive(seg, index) {
    if (!seg) {
      return;
    }
    seg.dataset.active = String(index);
    seg.querySelectorAll(".ba-seg-opt").forEach(function (opt, i) {
      opt.setAttribute("aria-pressed", i === index ? "true" : "false");
    });
  }

  function regionKey() {
    try {
      return (Intl.DateTimeFormat().resolvedOptions().timeZone || "unknown") +
        "|" + (root.navigator && root.navigator.language || "");
    } catch (_) {
      return "unknown";
    }
  }

  function loadHistory() {
    try {
      const raw = root.localStorage.getItem(HISTORY_PREFIX + regionKey());
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed && typeof parsed === "object" && parsed.hosts && typeof parsed.hosts === "object"
        ? parsed
        : { hosts: {} };
    } catch (_) {
      return { hosts: {} };
    }
  }

  function saveHistory() {
    try {
      root.localStorage.setItem(HISTORY_PREFIX + regionKey(), JSON.stringify(engine.history));
    } catch (_) {
      // best effort; history only orders race contenders.
    }
  }

  function clearHistory() {
    engine.history = { hosts: {} };
    try {
      if (root.localStorage && typeof root.localStorage.removeItem === "function") {
        root.localStorage.removeItem(HISTORY_PREFIX + regionKey());
      } else if (root.localStorage && typeof root.localStorage.setItem === "function") {
        root.localStorage.setItem(HISTORY_PREFIX + regionKey(), JSON.stringify(engine.history));
      }
    } catch (_) {}
    engine.sessions.forEach(function (session) {
      session.failed = {};
      session.lost = {};
      session.cooldownMs = 0;
      session.nextRaceAt = 0;
    });
    return true;
  }

  function dropLegacyRankings() {
    try {
      const store = root.localStorage;
      const doomed = [];
      for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        if (key && key.indexOf(LEGACY_RANK_PREFIX) === 0) {
          doomed.push(key);
        }
      }
      doomed.forEach(function (key) { store.removeItem(key); });
    } catch (_) {}
  }

