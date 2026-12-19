(function injectBiliAccelerator() {
  "use strict";

  const api = typeof browser !== "undefined" ? browser : chrome;
  const runtime = api.runtime;
  const STORE_KEY = "biliAcceleratorConfig";
  const SYNC_FIELDS = [
    "enabled", "lang", "accent", "theme", "mode", "selection", "pcdnHost",
    "mcdnStrategy", "rewriteAkamai", "portHeuristic", "stallRecovery",
    "p2pGuard", "multiSource", "mainlandOnly"
  ];
  let lastSyncedJson = "";

  function targetOrigin() {
    try {
      const origin = window.location && window.location.origin;
      if (origin && origin !== "null") {
        return origin;
      }
    } catch (_) {}
    return "*";
  }

  function pickSyncConfig(raw) {
    if (!raw || typeof raw !== "object") {
      return null;
    }
    const clean = {};
    let hasAny = false;
    for (let i = 0; i < SYNC_FIELDS.length; i += 1) {
      const k = SYNC_FIELDS[i];
      if (Object.prototype.hasOwnProperty.call(raw, k) && raw[k] !== undefined) {
        clean[k] = raw[k];
        hasAny = true;
      }
    }
    return hasAny ? clean : null;
  }

  function postToPage(message) {
    window.postMessage(message, targetOrigin());
  }

  // Inject the page-context script that does the actual rewriting. It runs in
  // the page world so it can patch fetch/XHR/JSON.parse and window globals.
  const script = document.createElement("script");
  script.src = runtime.getURL("bili-accelerator.page.js");
  script.async = false;
  script.onload = function removeScript() {
    script.remove();
    pushConfig();
  };
  (document.documentElement || document.head).appendChild(script);

  // Bridge synced settings (set from the toolbar popup or another tab) into
  // the page world.
  function pushConfig() {
    if (!api.storage || !api.storage.sync) {
      return;
    }
    api.storage.sync.get(STORE_KEY, function (data) {
      const config = pickSyncConfig(data && data[STORE_KEY]);
      if (config) {
        lastSyncedJson = JSON.stringify(config);
        postToPage({ __biliAccel: "config", config: config });
      }
    });
  }

  // Re-push on load milestones in case the page listener wasn't ready yet.
  document.addEventListener("DOMContentLoaded", pushConfig);
  setTimeout(pushConfig, 800);

  // Persist changes made inside the in-page ⚡ panel back into storage.sync so
  // the toolbar popup and future page loads never revert the viewer's choices.
  window.addEventListener("message", function (event) {
    if (event.source !== window) {
      return;
    }
    const expected = targetOrigin();
    if (expected !== "*" && event.origin && event.origin !== expected) {
      return;
    }
    const data = event.data;
    if (!data || data.__biliAccel !== "config-save" || !api.storage || !api.storage.sync) {
      return;
    }
    const next = pickSyncConfig(data.config);
    if (!next) {
      return;
    }
    const serialized = JSON.stringify(next);
    if (serialized === lastSyncedJson) {
      return;
    }
    lastSyncedJson = serialized;
    api.storage.sync.set({ [STORE_KEY]: next });
  });

  // Cache status of the page's media responses, from the background worker,
  // for the page engine (see background.js).
  if (runtime.onMessage) {
    runtime.onMessage.addListener(function (message) {
      if (message && message.__biliAccel === "cache" && typeof message.url === "string") {
        postToPage({ __biliAccel: "cache", url: message.url, verdict: message.verdict });
      }
    });
  }

  if (api.storage && api.storage.onChanged) {
    api.storage.onChanged.addListener(function (changes, area) {
      if (area === "sync" && changes[STORE_KEY] && changes[STORE_KEY].newValue) {
        const next = pickSyncConfig(changes[STORE_KEY].newValue);
        if (!next) {
          return;
        }
        const serialized = JSON.stringify(next);
        if (serialized === lastSyncedJson) {
          return;
        }
        lastSyncedJson = serialized;
        postToPage({ __biliAccel: "config", config: next });
      }
    });
  }
})();
