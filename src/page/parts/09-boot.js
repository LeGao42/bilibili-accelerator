  root.BiliAccelerator = {
    getConfig: function () { return Object.assign({}, config); },
    setConfig: function (next) {
      saveConfig(Object.assign({}, config, next || {}));
      syncControlsFromConfig();
      // applyLang() re-renders the status too, and re-translates the panel when
      // `lang` changed; the panel's own 中/EN toggle would otherwise see the
      // language already set and leave it half translated.
      applyLang();
      applyTheme();
      return this.getConfig();
    },
    getStats: function () { return JSON.parse(JSON.stringify(state)); },
    getDiagnostics: function () { return buildDiagnostics(); },
    rewriteUrl: function (url) { return core.rewriteUrl(url, rewriteConfig()); },
    retest: function () { return retest(); },
    clearHistory: function () { return clearHistory(); },
    // A way back for a viewer who hid the badge and forgot Alt+B.
    showBadge: function () { setBadgeUserHidden(false); },
    hideBadge: function () { setBadgeUserHidden(true); },
    resetBadge: function () { saveBadge(core.DEFAULT_BADGE); applyBadgePosition(); }
  };

  dropLegacyRankings();
  patchJsonParse();
  patchFetch();
  patchXHR();
  patchGlobalPlayInfo("__playinfo__");
  patchGlobalPlayInfo("__INITIAL_STATE__");
  patchGlobalPlayInfo("__NEPTUNE_IS_MY_WAIFU__"); // live room initial state
  installP2PGuard();
  installConfigBridge();

  function bootstrapUi() {
    installUi();
    installBadgeWatch();
    installImmersiveWatch();
    installSpeedMeter();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootstrapUi, { once: true });
  } else {
    bootstrapUi();
  }

  console.info("[BiliAccelerator] installed", root.BiliAccelerator.getConfig());
