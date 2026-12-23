(function popup() {
  "use strict";

  const api = typeof browser !== "undefined" ? browser : chrome;
  const STORE_KEY = "biliAcceleratorConfig";
  const enabled = document.getElementById("enabled");

  const ACCENTS = {
    bili:     { light: ["#00aeec", "#ffffff"], dark: ["#29baf2", "#ffffff"] },
    pink:     { light: ["#fb7299", "#ffffff"], dark: ["#ff7ca3", "#ffffff"] },
    emerald:  { light: ["#10a37f", "#ffffff"], dark: ["#2ec99d", "#0b1a15"] },
    graphite: { light: ["#334155", "#ffffff"], dark: ["#94a3b8", "#0f172a"] }
  };

  const STRINGS = {
    en: {
      title: "Bilibili Accelerator",
      accelTitle: "Acceleration",
      accelNote: "Speed up slow videos",
      hint: "Open a Bilibili video and tap the ⚡ in the corner for live status and settings",
      langTitle: "Language"
    },
    zh: {
      title: "Bilibili Accelerator",
      accelTitle: "加速",
      accelNote: "为慢视频提速",
      hint: "打开任意 B 站视频，点击角落的 ⚡ 查看实时状态与设置",
      langTitle: "语言"
    }
  };

  let lang = "en";
  let theme = "system";
  let accent = "bili";

  function resolvedTheme() {
    if (theme === "light" || theme === "dark") {
      return theme;
    }
    try {
      return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    } catch (_) {
      return "light";
    }
  }

  function applyAppearance() {
    const mode = resolvedTheme();
    const entry = ACCENTS[accent] || ACCENTS.bili;
    const pair = entry[mode] || entry.light;
    const root = document.documentElement;
    root.dataset.theme = mode;
    root.style.setProperty("--p-accent", pair[0]);
    root.style.setProperty("--p-accent-on", pair[1]);
  }

  function applyLang() {
    const s = STRINGS[lang] || STRINGS.en;
    document.querySelectorAll("[data-i18n]").forEach(function (el) {
      el.textContent = s[el.dataset.i18n];
    });
    document.querySelectorAll(".lang-btn").forEach(function (b) {
      b.classList.toggle("active", b.dataset.lang === lang);
    });
  }

  function syncFromConfig(config) {
    const cfg = config || {};
    enabled.checked = cfg.enabled !== false;
    lang = cfg.lang === "zh" ? "zh" : "en";
    theme = cfg.theme === "light" || cfg.theme === "dark" ? cfg.theme : "system";
    accent = ACCENTS[cfg.accent] ? cfg.accent : "bili";
    applyLang();
    applyAppearance();
  }

  function getConfig(cb) {
    if (!api.storage || !api.storage.sync) {
      cb({});
      return;
    }
    api.storage.sync.get(STORE_KEY, function (data) {
      cb((data && data[STORE_KEY]) || {});
    });
  }

  function setConfig(patch) {
    if (!api.storage || !api.storage.sync) {
      return;
    }
    getConfig(function (config) {
      api.storage.sync.set({ [STORE_KEY]: Object.assign({}, config, patch) });
    });
  }

  getConfig(syncFromConfig);

  try {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    if (mq && typeof mq.addEventListener === "function") {
      mq.addEventListener("change", function () {
        if (theme === "system") {
          applyAppearance();
        }
      });
    }
  } catch (_) {}

  if (api.storage && api.storage.onChanged) {
    api.storage.onChanged.addListener(function (changes, area) {
      if (area === "sync" && changes[STORE_KEY] && changes[STORE_KEY].newValue) {
        syncFromConfig(changes[STORE_KEY].newValue);
      }
    });
  }

  enabled.addEventListener("change", function () {
    setConfig({ enabled: enabled.checked });
  });

  document.querySelectorAll(".lang-btn").forEach(function (b) {
    b.addEventListener("click", function () {
      if (lang === b.dataset.lang) {
        return;
      }
      lang = b.dataset.lang;
      applyLang();
      setConfig({ lang: lang });
    });
  });
})();
