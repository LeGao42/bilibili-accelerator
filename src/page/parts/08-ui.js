  function getShadow() {
    const host = document.getElementById(BUTTON_ID);
    return host && host.shadowRoot;
  }

  // What the panel reports, from what the engine measured and did. Live pages
  // and pages without a video keep the simple states.
  function computeStatus() {
    if (!config.enabled) {
      return { key: "off", legacy: true };
    }
    const session = engine.current;
    if (!session || isLivePage()) {
      return { key: state.status === "smooth" ? "smooth" : "idle", legacy: true };
    }
    const host = session.active || session.lastHost;
    const stats = host ? session.hosts[host] : null;
    const multi = multiActive(session);
    const parallel = multiParallel(session);
    // Several hosts share a fragment only when helpers or aggregation actually
    // ran; when one host keeps up alone, report the server as usual.
    const rateBps = multi ? session.multi.est.estimate() : (stats ? stats.est.estimate() : null);
    const info = {
      key: "smooth",
      session,
      host,
      multi,
      multiParallel: parallel,
      rateBps,
      // Below what the stream needs, by the same margin a shortfall race uses.
      short: rateBps !== null && session.requiredBps > 0 &&
        rateBps < routing.SHORTFALL_RATE_FACTOR * session.requiredBps,
      // A retry can pin the video to the host it is on without switching it.
      switched: session.switches.length > 0 && !!session.active && session.active !== session.assigned
    };
    if (session.racing) {
      info.key = "testing";
    } else if (engine.stalling) {
      info.key = "buffering";
    } else if (session.verdict && info.short) {
      info.key = "slow";
    }
    if (session.verdict && (info.key === "slow" ||
        (session.verdict.manual && nowMs() - session.verdict.at < VERDICT_NOTE_MS))) {
      info.verdict = session.verdict;
    }
    return info;
  }

  // "海外 · 腾讯云" rather than upos-sz-mirrorcosov.bilivideo.com.
  function hostLabel(host) {
    const d = routing.describeHost(host);
    const s = STRINGS[lang()];
    const vendor = d.vendor ? s.vendors[d.vendor] : d.id;
    return d.region ? s.regions[d.region] + " · " + vendor : vendor;
  }

  // The status line says which server is in use and what happened, with no
  // rates: the speed card below it is the one place that shows one. The
  // engine's own estimate counts video fragments only, per request, and would
  // never match the card, which averages every media transfer over a few
  // seconds. Each note fits one line of the panel in both languages.
  function statusNote(info) {
    const s = STRINGS[lang()];
    if (info.legacy || !info.session) {
      return s.status[info.key] ? s.status[info.key][1] : s.status.idle[1];
    }
    const n = s.notes;
    const server = info.host ? hostLabel(info.host) : "";
    if (info.key === "testing") {
      const racing = info.session.racing;
      if (racing.trigger === "manual") {
        return n.comparing(racing.compared);
      }
      if (racing.trigger === "errors") {
        return n.failing;
      }
      return racing.trigger === "stuck" ? n.stuck : n.short;
    }
    if (info.key === "buffering") {
      if (info.rateBps === null) {
        return n.measuring;
      }
      return info.short ? n.short : n.keepingUp;
    }
    if (info.verdict) {
      return n.fastest(info.verdict.tested);
    }
    if (!server) {
      return n.measuring;
    }
    if (config.selection !== "auto") {
      return n.fixed(server);
    }
    if (info.multiParallel) {
      return n.multi(info.session.multi.sources.length);
    }
    return info.switched ? n.switched(server) : n.native(server);
  }

  function countText(info) {
    const s = STRINGS[lang()];
    const switches = info && info.session ? info.session.switches.length : 0;
    if (switches > 0) {
      return s.switchCount(switches);
    }
    const p2p = Object.keys(state.p2pAvoided).length;
    return p2p > 0 ? s.p2pCount(p2p) : "";
  }

  // Redraw when anything the panel shows would change: the state, the server,
  // the switch count, the verdict, or whether the server measures short (which
  // decides whether 测试其他线路 is offered).
  function refreshStatus() {
    const info = computeStatus();
    const signature = [
      info.key,
      info.host || "",
      info.session ? info.session.switches.length : 0,
      !!info.short,
      !!info.multi,
      !!info.multiParallel,
      info.session ? info.session.multi.sources.length : 0,
      Object.keys(state.p2pAvoided).length,
      config.selection,
      info.verdict ? info.verdict.at : 0
    ].join("|");
    if (signature !== engine.rendered) {
      engine.rendered = signature;
      renderStatus();
    }
  }

  // Re-translate every tagged node + the dynamic bits, no reload needed.
  function applyLang() {
    const shadow = getShadow();
    if (!shadow) {
      return;
    }
    shadow.querySelectorAll("[data-i18n]").forEach(function (el) {
      el.textContent = t(el.dataset.i18n);
    });
    shadow.querySelectorAll("[data-i18n-placeholder]").forEach(function (el) {
      el.placeholder = t(el.dataset.i18nPlaceholder);
    });
    const adv = shadow.querySelector(".ba-adv");
    setAdvToggleLabel(adv && adv.classList.contains("open"));
    const pro = shadow.querySelector(".ba-pro");
    setProToggleLabel(pro && pro.classList.contains("open"));
    updateLangButtons();
    updateAppearanceControls();
    updateSpeedReadouts();
    renderStatus();
  }

  function updateLangButtons() {
    const shadow = getShadow();
    if (!shadow) {
      return;
    }
    setSegActive(shadow.getElementById("ba-lang-seg"), lang() === "zh" ? 1 : 0);
  }

  // Reflect the stored accent + theme back onto the picker controls, and keep
  // the swatch colors & tooltips synced to the active theme and language.
  function updateAppearanceControls() {
    const shadow = getShadow();
    if (!shadow) {
      return;
    }
    const theme = resolveTheme();
    const names = STRINGS[lang()].accents || {};
    shadow.querySelectorAll(".ba-sw").forEach(function (b) {
      const key = b.dataset.accent;
      b.setAttribute("aria-pressed", key === config.accent ? "true" : "false");
      b.style.background = resolveAccent(key, theme).hex;
      const name = names[key];
      if (name) {
        b.title = name;
        b.setAttribute("aria-label", name);
      }
    });
    const themeSeg = shadow.getElementById("ba-theme-seg");
    if (themeSeg) {
      // Slide the thumb to the resolved theme (also animates when the OS flips).
      setSegActive(themeSeg, theme === "dark" ? 1 : 0);
      const opts = themeSeg.querySelectorAll(".ba-seg-opt");
      const labels = [t("themeLight"), t("themeDark")];
      opts.forEach(function (opt, i) {
        opt.title = labels[i];
        opt.setAttribute("aria-label", labels[i]);
      });
    }
  }

  function setAdvToggleLabel(open) {
    const shadow = getShadow();
    if (!shadow) {
      return;
    }
    const label = shadow.getElementById("ba-adv-label");
    const arrow = shadow.getElementById("ba-adv-arrow");
    const btn = shadow.getElementById("ba-adv-toggle");
    if (label) {
      label.textContent = t(open ? "advHide" : "advShow");
    }
    if (arrow) {
      arrow.textContent = open ? "▴" : "▾";
    }
    if (btn) {
      btn.setAttribute("aria-expanded", open ? "true" : "false");
    }
  }

  function setProToggleLabel(open) {
    const shadow = getShadow();
    if (!shadow) {
      return;
    }
    const label = shadow.getElementById("ba-pro-label");
    const arrow = shadow.getElementById("ba-pro-arrow");
    const btn = shadow.getElementById("ba-pro-toggle");
    if (label) {
      label.textContent = t(open ? "proHide" : "proShow");
    }
    if (arrow) {
      arrow.textContent = open ? "▴" : "▾";
    }
    if (btn) {
      btn.setAttribute("aria-expanded", open ? "true" : "false");
    }
  }

  function makeOption(value, key, selectedValue) {
    const option = document.createElement("option");
    option.value = value;
    option.dataset.i18n = key;
    option.textContent = t(key);
    option.selected = value === selectedValue;
    return option;
  }

  function createSelect(options, value, onChange) {
    const select = document.createElement("select");
    select.className = "ba-control";
    select.addEventListener("change", function () { onChange(select.value); });
    options.forEach(function (option) {
      select.appendChild(makeOption(option.value, option.key, value));
    });
    return select;
  }

  function createField(key, control) {
    const label = document.createElement("label");
    label.className = "ba-field";
    const caption = document.createElement("span");
    caption.dataset.i18n = key;
    caption.textContent = t(key);
    label.appendChild(caption);
    label.appendChild(control);
    return label;
  }

  // Like createField but a plain <div> instead of <label>, so a row of buttons
  // (the accent swatches) doesn't forward stray clicks to the first button.
  function createSwatchField(key, control) {
    const row = document.createElement("div");
    row.className = "ba-field";
    const caption = document.createElement("span");
    caption.dataset.i18n = key;
    caption.textContent = t(key);
    row.appendChild(caption);
    row.appendChild(control);
    return row;
  }

  function createAccentPicker() {
    const wrap = document.createElement("div");
    wrap.className = "ba-swatches";
    const theme = resolveTheme();
    core.ACCENT_KEYS.forEach(function (key) {
      const preset = ACCENT_PRESETS[key];
      if (!preset) {
        return;
      }
      const swatch = document.createElement("button");
      swatch.type = "button";
      swatch.className = "ba-sw";
      swatch.dataset.accent = key;
      swatch.style.background = resolveAccent(key, theme).hex;
      swatch.setAttribute("aria-pressed", key === config.accent ? "true" : "false");
      swatch.addEventListener("click", function () {
        saveConfig(Object.assign({}, config, { accent: key }));
        applyTheme();
      });
      wrap.appendChild(swatch);
    });
    return wrap;
  }

  function createSwitchRow(titleKey, noteKey, checked, onChange) {
    const row = document.createElement("label");
    row.className = "ba-switch-row";
    const copy = document.createElement("span");
    copy.className = "ba-switch-text";
    const titleEl = document.createElement("span");
    titleEl.className = "ba-switch-title";
    titleEl.dataset.i18n = titleKey;
    titleEl.textContent = t(titleKey);
    const noteEl = document.createElement("span");
    noteEl.className = "ba-switch-note";
    noteEl.dataset.i18n = noteKey;
    noteEl.textContent = t(noteKey);
    copy.appendChild(titleEl);
    copy.appendChild(noteEl);
    const sw = document.createElement("span");
    sw.className = "ba-switch";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = checked;
    input.addEventListener("change", function () { onChange(input.checked); });
    const slider = document.createElement("span");
    slider.className = "ba-slider";
    sw.appendChild(input);
    sw.appendChild(slider);
    row.appendChild(copy);
    row.appendChild(sw);
    return row;
  }

  function renderStatus() {
    const host = document.getElementById(BUTTON_ID);
    const shadow = host && host.shadowRoot;
    if (!shadow) {
      return;
    }
    const info = computeStatus();
    const strings = STRINGS[lang()];
    const words = strings.status[info.key] || strings.status.idle;

    const word = shadow.getElementById("ba-word");
    const note = shadow.getElementById("ba-note");
    const count = shadow.getElementById("ba-count");
    const retestButton = shadow.getElementById("ba-retest");
    const master = shadow.getElementById("ba-master");

    syncMotion(info);
    if (word) {
      word.textContent = words[0];
    }
    if (note) {
      note.textContent = statusNote(info);
    }
    if (count) {
      count.textContent = countText(info);
    }
    if (master) {
      master.checked = config.enabled;
    }
    if (retestButton) {
      // Offered only when there is something to fix: this video stalled, or
      // the server measured below what the stream needs.
      const session = info.session;
      const relevant = !info.legacy && !!session && !session.racing && autoRouting() && isPlayerPage() &&
        (session.stalls > 0 || info.key === "buffering" || info.short);
      retestButton.style.display = relevant ? "block" : "none";
    }
    const testNowBtn = shadow.getElementById("ba-test-now");
    if (testNowBtn) {
      const session = info.session;
      testNowBtn.disabled = !(!info.legacy && !!session && !session.racing && autoRouting() && isPlayerPage());
    }
  }

  let syncControlsFromConfig = function () {};

  function installUi() {
    if (!document.documentElement || document.getElementById(BUTTON_ID)) {
      return;
    }

    const host = document.createElement("div");
    host.id = BUTTON_ID;
    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = [
      // Appearance tokens (light + Bilibili-blue baseline). applyTheme() layers
      // the resolved accent + dark/light surface over these via inline vars on
      // the host, which inherit across the shadow boundary.
      ":host{--ba-accent:#00aeec;--ba-accent-strong:#0095cc;--ba-accent-on:#fff;--ba-grad-a:#18b9f5;--ba-grad-b:#0098d4;--ba-accent-shadow:rgba(0,174,236,.34);--ba-surface:rgba(255,255,255,.96);--ba-card:#f8fafc;--ba-card-input:#fff;--ba-border:rgba(15,23,42,.08);--ba-border-in:rgba(15,23,42,.13);--ba-ink:#17202a;--ba-ink-strong:#0f172a;--ba-ink-mid:#475569;--ba-ink-soft:#64748b;--ba-ink-faint:#94a3b8;--ba-dot-bg:#f1f5f9;--ba-dot:#94a3b8;--ba-good-bg:rgba(16,163,127,.11);--ba-good:#10a37f;--ba-warn-bg:rgba(232,145,12,.12);--ba-warn:#d97706;--ba-slider-off:#cbd5e1;--ba-panel-shadow:rgba(15,23,42,.16);--ba-chevron:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 10 6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%2364748b' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")}",
      ":host{position:fixed;right:18px;bottom:18px;z-index:2147483647;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:var(--ba-ink);transition:opacity .25s ease;-webkit-font-smoothing:antialiased}",
      ":host(.ba-immersed){opacity:0;pointer-events:none}",
      ":host(.ba-lifted){bottom:84px}",
      ":host(.ba-user-hidden){display:none}",
      "*{box-sizing:border-box}",
      "button,input,select{font:inherit}",
      // The rim is an inset shadow of one width all the way round. It used to
      // be a translucent border plus a highlight along the top edge only, which
      // left the ring bright and thick on top and faint at the bottom.
      ".ba-toggle{position:relative;display:grid;place-items:center;width:40px;height:40px;border:none;border-radius:50%;background:linear-gradient(145deg,var(--ba-grad-a),var(--ba-grad-b));color:var(--ba-accent-on);box-shadow:0 8px 20px var(--ba-accent-shadow),0 0 0 1px rgba(255,255,255,.28) inset;cursor:pointer;padding:0;touch-action:none;transition:transform .22s ease,box-shadow .16s ease,opacity .22s ease}",
      ".ba-toggle:hover{transform:translateY(-1px);box-shadow:0 10px 26px var(--ba-accent-shadow),0 0 0 1px rgba(255,255,255,.32) inset}",
      ".ba-toggle:active{transform:scale(.93)}",
      // Docked against a side edge, half the badge waits past it, faded, and
      // slides back out under the pointer or while the panel is open.
      ":host(.ba-dock-left:not(.ba-open)) .ba-toggle:not(:hover):not(:focus-visible){transform:translateX(-22px);opacity:.55}",
      ":host(.ba-dock-right:not(.ba-open)) .ba-toggle:not(:hover):not(:focus-visible){transform:translateX(22px);opacity:.55}",
      ":host(.ba-dragging) .ba-toggle{cursor:grabbing;transition:none;transform:scale(1.06)}",
      ":host(.ba-dragging) .ba-toggle svg{animation:none}",
      ".ba-toggle svg{width:19px;height:19px;display:block}",
      // The badge sits beside the video on every page, so it never loops. The
      // bolt flickers once on hover, and once with a ring when zapBadge() marks
      // a server switch.
      ".ba-toggle:hover svg,.ba-toggle.ba-zap svg{animation:ba-strike .5s ease-out}",
      ".ba-toggle.ba-zap:after{content:'';position:absolute;inset:0;border-radius:50%;border:2px solid var(--ba-accent);opacity:0;pointer-events:none;animation:ba-burst .8s cubic-bezier(.2,.6,.35,1)}",
      "@keyframes ba-strike{0%,100%{transform:scale(1);opacity:1}18%{transform:scale(1.22) rotate(-6deg);opacity:.5}32%{opacity:1}46%{transform:scale(1.12) rotate(3deg);opacity:.65}62%{opacity:1}}",
      // 1.8 keeps the ring inside the 18px between the badge and the viewport edge.
      "@keyframes ba-burst{0%{opacity:.75;transform:scale(1)}100%{opacity:0;transform:scale(1.8)}}",
      ".ba-panel{display:none;flex-direction:column;position:absolute;right:0;bottom:48px;width:min(340px,calc(100vw - 36px));max-height:calc(100vh - 96px);padding:15px 16px 12px;border:1px solid var(--ba-border);border-radius:16px;background:var(--ba-surface);box-shadow:0 20px 48px var(--ba-panel-shadow),0 2px 10px rgba(0,0,0,.06);backdrop-filter:saturate(180%) blur(20px);-webkit-backdrop-filter:saturate(180%) blur(20px)}",
      ".ba-panel.open{display:flex}",
      // A thin scrollbar in the panel's own colours. The body reaches 12px into
      // the panel's right padding and pads it back, so the scrollbar (Advanced
      // open) sits near the panel's edge instead of against the cards.
      ".ba-body{overflow-y:auto;min-height:0;margin-right:-12px;padding-right:12px;scrollbar-width:thin;scrollbar-color:var(--ba-border-in) transparent}",
      ".ba-body::-webkit-scrollbar{width:8px}",
      ".ba-body::-webkit-scrollbar-track{background:transparent}",
      ".ba-body::-webkit-scrollbar-thumb{background:var(--ba-border-in);border-radius:4px}",
      ".ba-head{display:flex;align-items:center;gap:8px;margin-bottom:12px}",
      ".ba-head>svg{width:17px;height:17px;color:var(--ba-accent);flex:0 0 auto}",
      ".ba-seg{position:relative;display:inline-grid;grid-template-columns:30px 30px;height:24px;padding:2px;border:1px solid var(--ba-border);border-radius:9px;background:var(--ba-dot-bg);overflow:hidden;flex:0 0 auto}",
      ".ba-seg-end{margin-left:auto}",
      ".ba-seg-thumb{position:absolute;z-index:0;top:2px;bottom:2px;left:2px;width:calc(50% - 2px);background:var(--ba-accent);border-radius:6px;transition:transform .2s cubic-bezier(.4,0,.2,1)}",
      ".ba-seg[data-active=\"1\"] .ba-seg-thumb{transform:translateX(100%)}",
      ".ba-seg-opt{position:relative;z-index:1;display:grid;place-items:center;border:none;background:none;padding:0;cursor:pointer;color:var(--ba-ink-soft);font-size:11px;font-weight:700;line-height:1;transition:color .18s ease}",
      ".ba-seg-opt svg{width:13px;height:13px;display:block}",
      ".ba-seg-opt[aria-pressed=\"true\"]{color:var(--ba-accent-on)}",
      "@media (prefers-reduced-motion:reduce){.ba-seg-thumb{transition:none}.ba-toggle:hover svg{animation:none}}",
      ".ba-hero{display:flex;flex-direction:column;align-items:center;text-align:center;padding:2px 0 12px}",
      ".ba-dot{position:relative;width:42px;height:42px;border-radius:50%;display:grid;place-items:center;margin-bottom:8px;background:var(--ba-dot-bg);transition:background-color .3s ease}",
      ".ba-dot:after{content:'';position:relative;width:12px;height:12px;border-radius:50%;background:var(--ba-dot);transition:background-color .3s ease}",
      // syncMotion() sets ba-live while the state is in progress, and never
      // under prefers-reduced-motion. Smooth: two rings leave the dot half a
      // cycle apart while the dot breathes.
      ".ba-ring{position:absolute;inset:0;border-radius:50%;background:var(--ba-good);opacity:0;pointer-events:none}",
      ".ba-smooth.ba-live .ba-ring{animation:ba-ripple 2.8s cubic-bezier(.2,.6,.35,1) infinite}",
      ".ba-smooth.ba-live .ba-ring+.ba-ring{animation-delay:1.4s}",
      ".ba-smooth.ba-live:after{animation:ba-breathe 2.8s ease-in-out infinite}",
      "@keyframes ba-ripple{0%{opacity:.42;transform:scale(.3)}75%,100%{opacity:0;transform:scale(1.3)}}",
      "@keyframes ba-breathe{0%,100%{transform:scale(1)}50%{transform:scale(1.14)}}",
      // Testing: an arc circles the dot, as a spinner would.
      ".ba-testing.ba-live .ba-ring:first-child{inset:-4px;opacity:1;background:conic-gradient(transparent 25%,var(--ba-warn));-webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 2.5px),#000 calc(100% - 2px));mask:radial-gradient(farthest-side,transparent calc(100% - 2.5px),#000 calc(100% - 2px));animation:ba-spin 1s linear infinite}",
      "@keyframes ba-spin{to{transform:rotate(360deg)}}",
      // Buffering: a ring closes in on the dot, the smooth ripple in reverse,
      // and the dot dims until it arrives.
      ".ba-buffering.ba-live .ba-ring:first-child{background:var(--ba-warn);animation:ba-gather 1.5s cubic-bezier(.45,0,.85,.6) infinite}",
      ".ba-buffering.ba-live:after{animation:ba-dim 1.5s ease-in-out infinite}",
      "@keyframes ba-gather{0%{opacity:0;transform:scale(1.2)}25%{opacity:.34}100%{opacity:.12;transform:scale(.3)}}",
      "@keyframes ba-dim{0%,100%{opacity:1}55%{opacity:.5}}",
      ".ba-dot.ba-smooth{background:var(--ba-good-bg)}.ba-dot.ba-smooth:after{background:var(--ba-good)}",
      ".ba-dot.ba-testing,.ba-dot.ba-buffering,.ba-dot.ba-slow{background:var(--ba-warn-bg)}.ba-dot.ba-testing:after,.ba-dot.ba-buffering:after,.ba-dot.ba-slow:after{background:var(--ba-warn)}",
      ".ba-dot.ba-off:after{background:var(--ba-dot)}",
      ".ba-word{font-size:15px;font-weight:750;letter-spacing:-.01em;color:var(--ba-ink)}",
      // Notes are written to fit one line. When one can't (a custom host name,
      // a narrow window), balance the two lines rather than leave a stub.
      ".ba-subnote{font-size:11px;color:var(--ba-ink-soft);margin-top:3px;line-height:1.4;text-wrap:balance}",
      ".ba-count{font-size:11px;color:var(--ba-ink-faint);margin-top:4px;text-wrap:balance}",
      ".ba-count:empty{display:none}",
      ".ba-speed{margin:0 0 10px;padding:10px 12px;border:1px solid var(--ba-border);border-radius:12px;background:var(--ba-card)}",
      ".ba-speed-top{display:flex;align-items:baseline;justify-content:space-between;gap:8px}",
      ".ba-speed-label{font-size:12px;font-weight:650;color:var(--ba-ink-mid)}",
      ".ba-speed-val{font-size:11px;color:var(--ba-ink-faint);white-space:nowrap;font-variant-numeric:tabular-nums}",
      ".ba-speed-val b{font-size:17px;color:var(--ba-accent);font-weight:800;margin-right:3px;letter-spacing:-.02em}",
      ".ba-spd-canvas{display:block;width:100%;height:44px;margin-top:6px}",
      ".ba-spd-foot{font-size:10px;color:var(--ba-ink-faint);margin-top:4px;font-variant-numeric:tabular-nums}",
      ".ba-spd-empty{display:none;font-size:11px;color:var(--ba-ink-faint);padding:8px 0 4px;text-align:center}",
      ".ba-speed.empty .ba-spd-canvas,.ba-speed.empty .ba-spd-foot,.ba-speed.empty .ba-speed-val{display:none}",
      ".ba-speed.empty .ba-spd-empty{display:block}",
      ".ba-switch-row{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:8px 0;padding:10px 12px;border:1px solid var(--ba-border);border-radius:12px;background:var(--ba-card)}",
      ".ba-switch-row[hidden]{display:none}",
      ".ba-switch-text{display:grid;gap:2px}",
      ".ba-switch-title{font-size:13px;font-weight:650;color:var(--ba-ink)}",
      ".ba-switch-note{font-size:11px;color:var(--ba-ink-soft);line-height:1.3;text-wrap:balance}",
      ".ba-switch{position:relative;display:inline-flex;width:38px;height:22px;flex:0 0 auto}",
      ".ba-switch input{position:absolute;opacity:0;width:1px;height:1px}",
      ".ba-slider{position:absolute;inset:0;border-radius:999px;background:var(--ba-slider-off);cursor:pointer;transition:background .18s ease}",
      ".ba-slider:before{content:'';position:absolute;width:18px;height:18px;left:2px;top:2px;border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.22);transition:transform .18s cubic-bezier(.4,0,.2,1)}",
      ".ba-switch input:checked+.ba-slider{background:var(--ba-accent)}",
      ".ba-switch input:checked+.ba-slider:before{transform:translateX(16px)}",
      ".ba-retest{display:none;width:100%;height:36px;margin-top:4px;border:none;border-radius:10px;background:var(--ba-accent);color:var(--ba-accent-on);font-size:13px;font-weight:700;cursor:pointer;transition:background .15s ease}",
      ".ba-retest:hover{background:var(--ba-accent-strong)}",
      ".ba-adv-toggle{display:flex;align-items:center;justify-content:center;gap:5px;width:100%;flex:0 0 auto;margin-top:10px;padding:10px 0 2px;border:none;border-top:1px solid var(--ba-border);background:none;color:var(--ba-ink-soft);font-size:11px;font-weight:650;cursor:pointer;transition:color .15s ease}",
      ".ba-adv-toggle:hover{color:var(--ba-accent)}",
      ".ba-adv{display:none;margin-top:10px;padding-top:4px;border-top:1px solid var(--ba-border)}",
      ".ba-adv.open{display:block}",
      ".ba-pro-toggle{display:flex;align-items:center;justify-content:space-between;width:100%;margin:10px 0 2px;padding:8px 12px;border:1px solid var(--ba-border);border-radius:10px;background:var(--ba-card);color:var(--ba-ink-soft);font-size:11px;font-weight:650;cursor:pointer;transition:color .15s ease,border-color .15s ease}",
      ".ba-pro-toggle:hover{color:var(--ba-accent);border-color:var(--ba-border-in)}",
      ".ba-pro{display:none;margin-top:8px}",
      ".ba-pro.open{display:block}",
      ".ba-field{display:grid;grid-template-columns:88px 1fr;align-items:center;gap:10px;margin:9px 0;font-size:12px}",
      ".ba-field[hidden]{display:none}",
      ".ba-field span{color:var(--ba-ink-mid);font-weight:600}",
      ".ba-control,.ba-field input[type=text],.ba-field select{width:100%;min-width:0;height:31px;border:1px solid var(--ba-border-in);border-radius:9px;padding:0 9px;background:var(--ba-card-input);color:var(--ba-ink);outline:none;font-size:11px;transition:border-color .15s ease}",
      ".ba-control:focus,.ba-field input[type=text]:focus,.ba-field select:focus{border-color:var(--ba-accent)}",
      // Native <select> adds its own start inset on top of our padding (4px in
      // Chromium, 8px in WebKit), so its text never lined up with a text input.
      // Dropping the native appearance removes the inset; the chevron is ours.
      ".ba-field select{-webkit-appearance:none;appearance:none;padding-right:26px;background-image:var(--ba-chevron);background-repeat:no-repeat;background-position:right 8px center;background-size:8px 5px}",
      ".ba-swatches{display:flex;align-items:center;gap:10px;min-height:30px;flex-wrap:wrap}",
      ".ba-sw{width:22px;height:22px;border-radius:50%;padding:0;border:none;cursor:pointer;box-shadow:0 0 0 1px var(--ba-border-in) inset;transition:transform .14s ease,box-shadow .14s ease}",
      ".ba-sw:hover{transform:scale(1.12)}",
      ".ba-sw[aria-pressed=\"true\"]{box-shadow:0 0 0 2px var(--ba-surface),0 0 0 4px var(--ba-accent)}",
      ".ba-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:12px}",
      ".ba-actions button{height:31px;border:1px solid var(--ba-border-in);border-radius:9px;background:var(--ba-card-input);color:var(--ba-ink);padding:0 11px;cursor:pointer;font-size:11.5px;font-weight:650;transition:border-color .15s ease,color .15s ease}",
      ".ba-actions button:hover:not(:disabled){border-color:var(--ba-accent)}",
      ".ba-actions button:disabled{opacity:.45;cursor:default}",
      ".ba-badge-actions{justify-content:flex-start;margin-top:0}",
      ".ba-badge-actions button{white-space:nowrap;flex:none}",
      ".ba-actions button.primary{border-color:var(--ba-accent);background:var(--ba-accent);color:var(--ba-accent-on)}",
      ".ba-actions button.primary:hover{background:var(--ba-accent-strong);border-color:var(--ba-accent-strong)}",
      ".ba-mini{font-size:11px;color:var(--ba-ink-soft);margin:8px 0 0;line-height:1.4}"
    ].join("");

    const toggle = document.createElement("button");
    toggle.className = "ba-toggle";
    toggle.type = "button";
    toggle.title = "Bilibili Accelerator";
    toggle.setAttribute("aria-label", "Bilibili Accelerator");
    toggle.innerHTML = "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path fill=\"currentColor\" d=\"M13 2 4 14h7l-1 8 10-13h-7l1-7Z\"/></svg>";
    toggle.addEventListener("mouseenter", function () { if (immersive) { revealBadge(); } });
    toggle.addEventListener("animationend", function (event) {
      if (event.animationName === "ba-burst") {
        toggle.classList.remove("ba-zap");
      }
    });

    // Press and drag moves the badge; a press that barely moves is a click and
    // opens the panel as before. The drop decides where it stays (core.badgeDrop).
    let drag = null;
    let swallowClick = false;
    toggle.addEventListener("pointerdown", function (event) {
      swallowClick = false;
      if (event.button !== 0 || !event.isPrimary || typeof host.getBoundingClientRect !== "function") {
        return;
      }
      const rect = host.getBoundingClientRect();
      drag = {
        id: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        grabX: event.clientX - rect.left,
        grabY: event.clientY - rect.top,
        left: rect.left,
        top: rect.top,
        moved: false
      };
      try { toggle.setPointerCapture(event.pointerId); } catch (_) { /* not supported */ }
    });
    toggle.addEventListener("pointermove", function (event) {
      if (!drag || event.pointerId !== drag.id) {
        return;
      }
      if (!drag.moved) {
        if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < DRAG_THRESHOLD) {
          return;
        }
        drag.moved = true;
        closePanel();
        host.classList.add(DRAGGING_CLASS);
        host.classList.remove(DOCK_LEFT_CLASS);
        host.classList.remove(DOCK_RIGHT_CLASS);
      }
      const vp = viewportSize();
      drag.left = Math.max(0, Math.min(event.clientX - drag.grabX, vp.w - core.BADGE_SIZE));
      drag.top = Math.max(0, Math.min(event.clientY - drag.grabY, vp.h - core.BADGE_SIZE));
      host.style.left = drag.left + "px";
      host.style.top = drag.top + "px";
      host.style.right = "auto";
      host.style.bottom = "auto";
    });
    function endDrag(event) {
      if (!drag || event.pointerId !== drag.id) {
        return;
      }
      const done = drag;
      drag = null;
      if (!done.moved) {
        return;
      }
      host.classList.remove(DRAGGING_CLASS);
      swallowClick = true;
      const vp = viewportSize();
      saveBadge(core.badgeDrop(done.left, done.top, vp.w, vp.h));
      applyBadgePosition();
    }
    toggle.addEventListener("pointerup", endDrag);
    toggle.addEventListener("pointercancel", endDrag);

    const panel = document.createElement("section");
    panel.className = "ba-panel";
    panel.id = PANEL_ID;

    // Header: ⚡ mark + theme toggle (left), language toggle (right). The product
    // name is dropped — the mark carries identity and frees room for the toggle.
    const head = document.createElement("div");
    head.className = "ba-head";
    head.innerHTML = "<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\"><path fill=\"currentColor\" d=\"M13 2 4 14h7l-1 8 10-13h-7l1-7Z\"/></svg>";

    // Theme toggle (sun | moon). Tapping a side picks it explicitly; the thumb
    // sits on the resolved side until then. Default stays "system".
    const themeSeg = createSegToggle("ba-theme-seg", [
      { html: SUN_SVG, value: "light", label: t("themeLight") },
      { html: MOON_SVG, value: "dark", label: t("themeDark") }
    ], resolveTheme() === "dark" ? 1 : 0, function (value) {
      saveConfig(Object.assign({}, config, { theme: value }));
      applyTheme();
    });
    head.appendChild(themeSeg);

    // Language toggle (EN | 中), pushed to the right edge of the header.
    const langSeg = createSegToggle("ba-lang-seg", [
      { html: "EN", value: "en" },
      { html: "中", value: "zh" }
    ], lang() === "zh" ? 1 : 0, function (value) {
      if (config.lang === value) {
        return;
      }
      saveConfig(Object.assign({}, config, { lang: value }));
      applyLang();
    });
    langSeg.classList.add("ba-seg-end");
    head.appendChild(langSeg);

    // Hero status
    const hero = document.createElement("div");
    hero.className = "ba-hero";
    const dot = document.createElement("div");
    dot.id = "ba-dot";
    dot.className = "ba-dot";
    for (let i = 0; i < 2; i += 1) {
      const ring = document.createElement("span");
      ring.className = "ba-ring";
      dot.appendChild(ring);
    }
    const word = document.createElement("div");
    word.id = "ba-word";
    word.className = "ba-word";
    const subnote = document.createElement("div");
    subnote.id = "ba-note";
    subnote.className = "ba-subnote";
    const count = document.createElement("div");
    count.id = "ba-count";
    count.className = "ba-count";
    hero.appendChild(dot);
    hero.appendChild(word);
    hero.appendChild(subnote);
    hero.appendChild(count);

    // Live speed card
    const speedCard = document.createElement("div");
    speedCard.id = "ba-speed";
    speedCard.className = "ba-speed empty";
    const speedTop = document.createElement("div");
    speedTop.className = "ba-speed-top";
    const speedLabel = document.createElement("span");
    speedLabel.className = "ba-speed-label";
    speedLabel.id = "ba-spd-label";
    speedLabel.textContent = t("spdTitle");
    const speedVal = document.createElement("span");
    speedVal.className = "ba-speed-val";
    const speedNow = document.createElement("b");
    speedNow.id = "ba-spd-now";
    speedNow.textContent = "0.0";
    const speedUnit = document.createElement("span");
    speedUnit.id = "ba-spd-unit";
    speedUnit.textContent = t("spdUnit");
    speedVal.appendChild(speedNow);
    speedVal.appendChild(speedUnit);
    speedTop.appendChild(speedLabel);
    speedTop.appendChild(speedVal);
    const speedCanvas = document.createElement("canvas");
    speedCanvas.id = "ba-spd-canvas";
    speedCanvas.className = "ba-spd-canvas";
    const speedFoot = document.createElement("div");
    speedFoot.className = "ba-spd-foot";
    speedFoot.id = "ba-spd-foot";
    const speedEmpty = document.createElement("div");
    speedEmpty.className = "ba-spd-empty";
    speedEmpty.dataset.i18n = "spdWaiting";
    speedEmpty.textContent = t("spdWaiting");
    speedCard.appendChild(speedTop);
    speedCard.appendChild(speedCanvas);
    speedCard.appendChild(speedFoot);
    speedCard.appendChild(speedEmpty);

    // Master switch
    const master = createSwitchRow("masterTitle", "masterNote",
      config.enabled, function (checked) {
        saveConfig(Object.assign({}, config, { enabled: checked }));
        if (!checked) {
          state.status = "off";
        } else if (state.status === "off") {
          state.status = "idle";
        }
        renderStatus();
      });
    master.querySelector("input").id = "ba-master";

    // Contextual action: one race now, for the fragment the player is on. It
    // follows the same rule as an automatic race and never saves anything.
    const retestButton = document.createElement("button");
    retestButton.id = "ba-retest";
    retestButton.className = "ba-retest";
    retestButton.type = "button";
    retestButton.dataset.i18n = "retest";
    retestButton.textContent = t("retest");
    retestButton.addEventListener("click", function () { retest(); });

    // Advanced toggle (pinned at panel bottom) + section. Keeping the toggle as
    // the bottom-most element means expanding grows the panel upward while the
    // toggle stays under the cursor — click to expand, click again to collapse.
    const adv = document.createElement("div");
    adv.className = "ba-adv";
    const advToggle = document.createElement("button");
    advToggle.className = "ba-adv-toggle";
    advToggle.id = "ba-adv-toggle";
    advToggle.type = "button";
    advToggle.innerHTML = "<span id=\"ba-adv-label\"></span><span id=\"ba-adv-arrow\">▾</span>";
    advToggle.addEventListener("click", function () {
      const open = adv.classList.toggle("open");
      setAdvToggleLabel(open);
    });

    const selection = createSelect([
      { value: "auto", key: "selAuto" },
      { value: "fixed", key: "selFixed" }
    ], config.selection, function (value) {
      const patch = { selection: value };
      if (value === "fixed" && config.mainlandOnly && core.isOverseasHost(config.pcdnHost)) {
        patch.pcdnHost = core.MAINLAND_DEFAULT_HOST;
      }
      saveConfig(Object.assign({}, config, patch));
      syncHostControls();
      renderStatus();
    });

    // What the fixed server is used for. In auto mode the routing engine picks
    // healthy hosts from measurements, so neither this nor the Akamai rewrite
    // applies there and both rows are hidden.
    const mode = createSelect([
      { value: "bad-only", key: "modeBad" },
      { value: "force", key: "modeForce" }
    ], config.mode, function (value) {
      saveConfig(Object.assign({}, config, { mode: value }));
      renderStatus();
    });
    const modeField = createField("fWhen", mode);
    const akamaiRow = createSwitchRow("akamaiTitle", "akamaiNote",
      config.rewriteAkamai, function (checked) {
        saveConfig(Object.assign({}, config, { rewriteAkamai: checked }));
      });

    const hostInput = document.createElement("input");
    hostInput.type = "text";
    hostInput.id = "ba-custom-host";
    hostInput.className = "ba-control";
    hostInput.dataset.i18nPlaceholder = "hostPlaceholder";
    hostInput.placeholder = t("hostPlaceholder");
    const customHostField = createField("fCustomHost", hostInput);
    const hostSelect = document.createElement("select");
    hostSelect.id = "ba-fixed-host";
    hostSelect.className = "ba-control";
    let lastHostPoolKey = null;
    function rebuildHostSelectOptions() {
      const pool = core.filterCandidatePool(core.CANDIDATE_POOL, config.mainlandOnly);
      const key = pool.join(",");
      if (key === lastHostPoolKey) {
        return pool;
      }
      lastHostPoolKey = key;
      if (typeof hostSelect.removeChild === "function") {
        while (hostSelect.firstChild) {
          hostSelect.removeChild(hostSelect.firstChild);
        }
      } else if (Array.isArray(hostSelect.children)) {
        hostSelect.children.length = 0;
      } else {
        hostSelect.innerHTML = "";
      }
      pool.forEach(function (h) {
        const option = document.createElement("option");
        option.value = h;
        option.textContent = h;
        hostSelect.appendChild(option);
      });
      // This sentinel belongs only to the UI; never persist it as a host.
      hostSelect.appendChild(makeOption("custom", "hostCustom", ""));
      return pool;
    }
    const fixedHostField = createField("fFixed", hostSelect);

    // Show the host in use. Only fixed mode displays these rows, and in fixed
    // mode nothing but these two controls changes pcdnHost.
    const multiRow = createSwitchRow("multiTitle", "multiNote",
      config.multiSource, function (checked) {
        saveConfig(Object.assign({}, config, { multiSource: checked }));
        renderStatus();
      });
    multiRow.querySelector("input").id = "ba-multi";

    function syncHostControls() {
      const pool = rebuildHostSelectOptions();
      const fixed = config.selection === "fixed";
      const listed = pool.indexOf(config.pcdnHost) !== -1;
      hostSelect.value = listed ? config.pcdnHost : "custom";
      hostInput.value = config.pcdnHost;
      fixedHostField.hidden = !fixed;
      customHostField.hidden = !fixed || listed;
      modeField.hidden = !fixed;
      akamaiRow.hidden = !fixed;
      multiRow.hidden = fixed;
    }
    syncHostControls();

    hostInput.addEventListener("change", function () {
      const value = hostInput.value.trim();
      if (value) {
        saveConfig(Object.assign({}, config, { pcdnHost: value }));
      }
      // An empty address is never saved: this puts the host in use back.
      syncHostControls();
    });
    hostSelect.addEventListener("change", function () {
      if (hostSelect.value === "custom") {
        customHostField.hidden = false;
        hostInput.focus();
        hostInput.select();
        return;
      }
      saveConfig(Object.assign({}, config, { pcdnHost: hostSelect.value }));
      syncHostControls();
    });

    const mcdn = createSelect([
      { value: "proxy-all", key: "mcdnAll" },
      { value: "proxy-v1", key: "mcdnV1" },
      { value: "replace", key: "mcdnReplace" }
    ], config.mcdnStrategy, function (value) {
      saveConfig(Object.assign({}, config, { mcdnStrategy: value }));
    });

    const portRow = createSwitchRow("portTitle", "portNote",
      config.portHeuristic, function (checked) {
        saveConfig(Object.assign({}, config, { portHeuristic: checked }));
      });

    const stallRow = createSwitchRow("stallTitle", "stallNote",
      config.stallRecovery, function (checked) {
        saveConfig(Object.assign({}, config, { stallRecovery: checked }));
      });

    const mainlandRow = createSwitchRow("mainlandTitle", "mainlandNote",
      config.mainlandOnly, function (checked) {
        const patch = { mainlandOnly: checked };
        if (checked && config.selection === "fixed" && core.isOverseasHost(config.pcdnHost)) {
          patch.pcdnHost = core.MAINLAND_DEFAULT_HOST;
        }
        saveConfig(Object.assign({}, config, patch));
        syncHostControls();
        renderStatus();
      });
    mainlandRow.querySelector("input").id = "ba-mainland";

    const p2pRow = createSwitchRow("p2pTitle", "p2pNote",
      config.p2pGuard, function (checked) {
        saveConfig(Object.assign({}, config, { p2pGuard: checked }));
      });

    function copyTextFallback(text) {
      try {
        if (!document.body || typeof document.execCommand !== "function") {
          return false;
        }
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return !!ok;
      } catch (_) {
        return false;
      }
    }

    const diag = document.createElement("button");
    diag.type = "button";
    diag.id = "ba-diag";
    diag.dataset.i18n = "diag";
    diag.textContent = t("diag");
    diag.addEventListener("click", function () {
      const text = JSON.stringify(buildDiagnostics(), null, 2);
      const showCopied = function () {
        diag.textContent = t("diagCopied");
        setTimeout(function () { diag.textContent = t("diag"); }, 1500);
      };
      const showFallback = function () {
        if (copyTextFallback(text)) {
          showCopied();
          return;
        }
        console.info("[BiliAccelerator] diagnostics", text);
        diag.textContent = t("diagConsole");
        setTimeout(function () { diag.textContent = t("diag"); }, 2000);
      };
      try {
        const cb = root.navigator && root.navigator.clipboard;
        if (!cb || typeof cb.writeText !== "function") {
          showFallback();
          return;
        }
        const pending = cb.writeText(text);
        if (pending && typeof pending.then === "function") {
          pending.then(showCopied, showFallback);
        } else {
          showCopied();
        }
      } catch (_) {
        showFallback();
      }
    });

    const reload = document.createElement("button");
    reload.type = "button";
    reload.className = "primary";
    reload.dataset.i18n = "reload";
    reload.textContent = t("reload");
    reload.addEventListener("click", function () { root.location.reload(); });

    const actions = document.createElement("div");
    actions.className = "ba-actions";
    actions.appendChild(diag);
    actions.appendChild(reload);

    const testNowBtn = document.createElement("button");
    testNowBtn.type = "button";
    testNowBtn.id = "ba-test-now";
    testNowBtn.dataset.i18n = "testNow";
    testNowBtn.textContent = t("testNow");
    testNowBtn.addEventListener("click", function () { retest(); });

    const clearHistBtn = document.createElement("button");
    clearHistBtn.type = "button";
    clearHistBtn.id = "ba-clear-history";
    clearHistBtn.dataset.i18n = "clearHistory";
    clearHistBtn.textContent = t("clearHistory");
    clearHistBtn.addEventListener("click", function () {
      clearHistory();
      renderStatus();
      clearHistBtn.textContent = t("historyCleared");
      setTimeout(function () { clearHistBtn.textContent = t("clearHistory"); }, 1500);
    });

    const routingActions = document.createElement("div");
    routingActions.className = "ba-actions ba-badge-actions";
    routingActions.appendChild(testNowBtn);
    routingActions.appendChild(clearHistBtn);

    const badgeReset = document.createElement("button");
    badgeReset.type = "button";
    badgeReset.id = "ba-badge-reset";
    badgeReset.dataset.i18n = "badgeReset";
    badgeReset.textContent = t("badgeReset");
    badgeReset.addEventListener("click", function () {
      saveBadge(Object.assign({}, badge, { custom: false, docked: false }));
      applyBadgePosition();
      placePanel(panel, host);
    });

    const badgeHide = document.createElement("button");
    badgeHide.type = "button";
    badgeHide.id = "ba-badge-hide";
    badgeHide.dataset.i18n = "badgeHide";
    badgeHide.textContent = t("badgeHide");
    badgeHide.addEventListener("click", function () { setBadgeUserHidden(true); });

    const badgeActions = document.createElement("div");
    badgeActions.className = "ba-actions ba-badge-actions";
    badgeActions.appendChild(badgeReset);
    badgeActions.appendChild(badgeHide);

    // Two-tier disclosure: everyday preferences stay light and approachable in
    // .ba-adv, while expert routing, protocol, experimental, and diagnostic
    // controls stay tucked inside .ba-pro until explicitly expanded.
    const pro = document.createElement("div");
    pro.className = "ba-pro";
    pro.id = "ba-pro";
    const proToggle = document.createElement("button");
    proToggle.className = "ba-pro-toggle";
    proToggle.id = "ba-pro-toggle";
    proToggle.type = "button";
    proToggle.setAttribute("aria-expanded", "false");
    proToggle.innerHTML = "<span id=\"ba-pro-label\"></span><span id=\"ba-pro-arrow\">▾</span>";
    proToggle.addEventListener("click", function () {
      const open = pro.classList.toggle("open");
      setProToggleLabel(open);
    });

    // Everyday preferences
    adv.appendChild(createSwatchField("fAccent", createAccentPicker()));
    adv.appendChild(createSwatchField("fBadge", badgeActions));
    adv.appendChild(mainlandRow);
    adv.appendChild(p2pRow);
    adv.appendChild(proToggle);
    adv.appendChild(pro);

    // Professional / expert controls (collapsed by default)
    pro.appendChild(createField("fServer", selection));
    pro.appendChild(fixedHostField);
    pro.appendChild(customHostField);
    pro.appendChild(modeField);
    pro.appendChild(createField("fMcdn", mcdn));
    pro.appendChild(portRow);
    pro.appendChild(stallRow);
    pro.appendChild(multiRow);
    pro.appendChild(akamaiRow);
    pro.appendChild(createSwatchField("fRouting", routingActions));
    pro.appendChild(actions);

    syncControlsFromConfig = function () {
      master.querySelector("input").checked = config.enabled;
      selection.value = config.selection;
      mode.value = config.mode;
      mcdn.value = config.mcdnStrategy;
      portRow.querySelector("input").checked = config.portHeuristic;
      stallRow.querySelector("input").checked = config.stallRecovery;
      mainlandRow.querySelector("input").checked = config.mainlandOnly;
      multiRow.querySelector("input").checked = config.multiSource;
      akamaiRow.querySelector("input").checked = config.rewriteAkamai;
      p2pRow.querySelector("input").checked = config.p2pGuard;
      syncHostControls();
    };

    // Scrollable body holds everything; the advanced toggle is pinned below it
    // as a footer so it never moves when the section expands.
    const body = document.createElement("div");
    body.className = "ba-body";
    body.appendChild(head);
    body.appendChild(hero);
    body.appendChild(speedCard);
    body.appendChild(master);
    body.appendChild(retestButton);
    body.appendChild(adv);

    panel.appendChild(body);
    panel.appendChild(advToggle);

    function closePanel() {
      if (!panel.classList.contains("open")) {
        return;
      }
      panel.classList.remove("open");
      host.classList.remove(OPEN_CLASS);
      if (immersive) {
        revealBadge();
      }
    }
    closeBadgePanel = closePanel;

    toggle.addEventListener("click", function () {
      if (swallowClick) {
        swallowClick = false;
        return;
      }
      host.classList.toggle(OPEN_CLASS, panel.classList.toggle("open"));
      renderStatus();
      if (panel.classList.contains("open")) {
        placePanel(panel, host);
        drawSpeed();
        updateSpeedReadouts();
      }
      if (!immersive) {
        return;
      }
      if (panel.classList.contains("open")) {
        if (revealTimer) {
          clearTimeout(revealTimer);
          revealTimer = null;
        }
        setBadgeHidden(false);
      } else {
        revealBadge();
      }
    });

    document.addEventListener("click", function (event) {
      if (!panel.classList.contains("open")) {
        return;
      }
      const path = typeof event.composedPath === "function" ? event.composedPath() : [];
      if (path.indexOf(host) !== -1 || event.target === host) {
        return;
      }
      closePanel();
    });

    shadow.appendChild(style);
    shadow.appendChild(panel);
    shadow.appendChild(toggle);
    document.documentElement.appendChild(host);
    applyBadgePosition();
    applyLang();
    applyTheme();
    watchSystemTheme();
  }

  // ---- external config bridge (extension popup → page) -------------------

  function installConfigBridge() {
    if (typeof root.addEventListener !== "function") {
      return;
    }
    root.addEventListener("message", function (event) {
      if (event.source !== root) {
        return;
      }
      const expected = messageOrigin();
      if (expected !== "*" && event.origin && event.origin !== expected) {
        return;
      }
      const data = event.data;
      if (data && data.__biliAccel === "config" && data.config) {
        saveConfig(Object.assign({}, config, data.config), { fromBridge: true });
        syncControlsFromConfig();
        applyLang();
        applyTheme();
      } else if (data && data.__biliAccel === "cache" && typeof data.url === "string") {
        noteCacheVerdict(data.url, data.verdict);
      }
    });
  }

