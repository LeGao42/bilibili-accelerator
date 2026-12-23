  // ---- multi-source fragments ---------------------------------------------
  //
  // With multiSource on, a large video fragment the player asks for is not
  // sent as its own XHR. The page fetches it itself and completes the
  // player's XHR with the bytes: readyState, status and response are set on
  // the instance, and loadstart, progress, load and loadend are dispatched on
  // it, so the player sees one 206.
  //
  // Two automatic regimes, zero extra user knobs:
  //
  // 1. Reactive tail-rescue (default): the whole range goes to the primary
  //    host alone, so a healthy host costs nothing extra (1 request, 0 aborts,
  //    normal server label in the panel). Helpers join only when the primary
  //    misses first-byte deadlines, hits a mid-stream stall cliff, or falls
  //    short on recent sliding throughput (informed by buffer depth, stream
  //    bitrate, and the extension's CDN cache-miss verdicts). Joining helpers
  //    partition via batch equal-finish-time water-filling, front-hedge a
  //    completely silent primary in one wave, and tail-hedge slow trickling
  //    stragglers so small tails never hold a fragment hostage.
  //
  // 2. Adaptive proactive aggregation: when consecutive fragments need help
  //    and no single host can carry the stream's bitrate alone (e.g., evening
  //    peak per-connection throttling on 4K/8K), subsequent >= 1 MB fragments
  //    pre-split statically by (rate, TTFB) at t = 0 with zero RST_STREAM
  //    waste. A last-mile saturation check automatically steps back down if
  //    parallelism yields < 1.15x gain (local ISP/VPN cap), when buffer grows
  //    deep (>= 40 s), or when any single host recovers.
  //
  // Background tabs pass straight through to native XHR so Safari/Chrome
  // background timer and ReadableStream throttling never stalls playback or
  // pollutes host history.

  const MULTI_MIN_BYTES = 512 * 1024;
  const MULTI_AGG_MIN_BYTES = 1024 * 1024;
  const MULTI_ACTIVE_SOURCES = 3;
  const MULTI_POOL_LIMIT = 4;
  // One request per host at a time: Bilibili UPOS speaks HTTP/2 (browser
  // coalesces same-host streams) and high per-host concurrency risks CDN WAF
  // throttling, so concurrency comes from distinct hosts/vendors.
  const MULTI_PER_HOST = 1;
  // Reactive help triggers:
  const MULTI_HELP_MS = 1500;
  const MULTI_HELP_SAMPLE_MS = 250;
  const MULTI_HELP_MISS_SAMPLE_MS = 120;
  const MULTI_HELP_NO_BYTE_MS = 1000;
  // Under low buffer (< 3 s), escalate at 700 ms (> 600 ms mainland RTT, yet
  // leaving ~1.35 s for a cold helper to beat dash.js's ~2.05 s abort timer).
  const MULTI_HELP_LOW_BUF_NO_BYTE_MS = 700;
  const MULTI_HELP_MISS_NO_BYTE_MS = 500;
  const MULTI_IDLE_STALL_MS = 450;
  const MULTI_RECENT_WINDOW_MS = 500;
  // Measured on 2026-11-26: a mainland mirror took 1.4-2.1 s to a first byte
  // at an uncached offset.
  const MULTI_FIRST_BYTE_MS = 3000;
  const MULTI_STALL_MS = 1500;
  const MULTI_STALLS_TO_DROP = 3;
  // An idle proven host takes over a silent piece that has had no first byte this long.
  const MULTI_TAKEOVER_MS = 800;
  const MULTI_TICK_MS = 100;
  const MULTI_PROGRESS_MS = 100;
  // Consecutive rescued fragments before promoting a clearly faster helper or
  // stepping up to proactive aggregate mode when no single host keeps up.
  const MULTI_PROMOTE_STREAK = 2;
  const MULTI_PROMOTE_MIN_BYTES = 128 * 1024;
  const MULTI_AGG_MIN_GAIN = 1.15;
  const MULTI_AGG_COOLDOWN_MS = 5 * 60 * 1000;
  const MULTI_AGG_EXIT_BUFFER_S = 40;
  const MULTI_DEEP_BUFFER_S = 20;

  const UPOS_HOST_RE = /^upos-[a-z0-9-]+\.bilivideo\.com$/;

  function swapHost(url, host) {
    try {
      const u = new URL(url);
      u.host = host;
      return u.href;
    } catch (_) {
      return null;
    }
  }

  function multiActive(session) {
    return !!(config.multiSource && session && session.multi.active);
  }

  function multiParallel(session) {
    return !!(config.multiSource && session && session.multi.active && session.multi.parallel);
  }

  function multiPlan(xhr, meta) {
    if (!config.multiSource || !autoRouting() || !isPlayerPage() || document.hidden ||
        typeof nativeFetch !== "function" || typeof (root.AbortController || AbortController) !== "function") {
      return null;
    }
    if (xhr.responseType !== "arraybuffer") {
      return null;
    }
    const url = meta.finalUrl || meta.url;
    if (String(url).indexOf("/live-bvc/") !== -1) {
      return null;
    }
    const key = routing.fileKey(url);
    const cid = key ? routing.cidOf(key) : null;
    const session = cid ? engine.sessions.get(cid) : null;
    if (!session) {
      return null;
    }
    const rep = session.table.reps[key] || null;
    if (rep ? rep.kind !== "video" : routing.AUDIO_ID_RE.test(routing.repIdOf(key) || "")) {
      return null;
    }
    const primary = hostOfUrl(url);
    const hasIssued = !!(rep && Array.isArray(rep.issued) && rep.issued.length > 0);
    // A representation with no usable issued URLs (logged-out previews, or
    // PCDN-only playurls whose base was rewritten to a UPOS fallback) still
    // reaches any pool mirror via host swap when primary is a UPOS host.
    if (!hasIssued && !UPOS_HOST_RE.test(primary)) {
      return null;
    }
    const range = routing.parseRange(meta.range);
    if (!range || isNaN(range.end) || !(range.length >= MULTI_MIN_BYTES)) {
      return null;
    }
    const slot = key + "|" + range.start;
    if (session.multiFailed[slot]) {
      return null;
    }
    const mainland = useMainlandOnly(session);
    const pool = core.filterCandidatePool(config.candidatePool, mainland);
    const candidates = hasIssued
      ? routing.candidatesFor(rep, pool, { mainlandOnly: mainland })
      : [primary].concat(pool);
    const others = routing.pickMultiSources({
      candidates,
      current: primary,
      issued: hasIssued ? rep.issued : [primary],
      measured: session.measured,
      failed: session.failed,
      lost: session.lost,
      history: engine.history,
      now: Date.now(),
      limit: MULTI_POOL_LIMIT - 1
    });
    const sourcePool = [{ host: primary, url }].concat(others.map(function (host) {
      const targetUrl = hasIssued
        ? (routing.urlFor(rep, host) || (UPOS_HOST_RE.test(primary) ? swapHost(url, host) : null))
        : swapHost(url, host);
      return { host, url: targetUrl };
    })).filter(function (s) { return s.url; });
    if (sourcePool.length < 2) {
      return null;
    }
    return {
      session, rep, key, slot, range, url, primary,
      sources: sourcePool.slice(0, MULTI_ACTIVE_SOURCES),
      backupPool: sourcePool.slice(MULTI_ACTIVE_SOURCES)
    };
  }

  function multiSend(xhr, plan) {
    const PageUint8Array = root.Uint8Array || Uint8Array;
    const PageEvent = root.Event || (typeof Event === "function" ? Event : null);
    const PageProgressEvent = root.ProgressEvent || (typeof ProgressEvent === "function" ? ProgressEvent : null);
    const PageAbortController = root.AbortController || AbortController;

    const session = plan.session;
    const rangeStart = plan.range.start;
    const rangeEnd = plan.range.end;
    const size = rangeEnd - rangeStart + 1;
    let buf = new PageUint8Array(size);
    const startedAt = nowMs();
    const timeoutMs = xhr.timeout > 0 ? xhr.timeout : 0;

    function makeSource(s) {
      return { host: s.host, url: s.url, busy: 0, dead: false, errors: 0, stalls: 0, bytes: 0, ms: 0, ttfbMs: 0 };
    }

    const sources = plan.sources.map(makeSource);
    const backupPool = plan.backupPool.slice();
    const first = sources[0];
    const attempts = [];
    // The file size the player's own requests reported; every host must agree.
    let total = session.sizes[plan.key] || NaN;
    let helping = false;
    let fragmentHelped = false;
    let proactive = false;
    let readyState = 1;
    let status = 0;
    let finished = false;
    let lastProgressAt = 0;
    let ticker = null;
    let authErrors = 0;

    // Decide whether to start in proactive aggregate mode (static weighted
    // pre-split at t = 0 with zero RST_STREAM waste) or default reactive mode.
    const primaryStats = session.hosts[first.host];
    const primaryEstBps = primaryStats ? primaryStats.est.estimate() : null;
    if (session.multi.mode === "aggregate" &&
        startedAt >= (session.multi.aggCooldownUntil || 0) &&
        !isNaN(total) &&
        size >= MULTI_AGG_MIN_BYTES &&
        bufferAhead() < MULTI_AGG_EXIT_BUFFER_S &&
        !(session.requiredBps > 0 && primaryEstBps && primaryEstBps >= 1.4 * session.requiredBps) &&
        sources.length >= 2) {
      proactive = true;
    } else if (session.multi.mode === "aggregate" &&
        (bufferAhead() >= MULTI_AGG_EXIT_BUFFER_S ||
          (session.requiredBps > 0 && primaryEstBps && primaryEstBps >= 1.4 * session.requiredBps))) {
      session.multi.mode = "reactive";
      session.multi.aggLowGainStreak = 0;
    }

    const chunks = [];
    const initialPlan = proactive
      ? routing.planWeightedSplits(rangeStart, rangeEnd, sources.map(function (s) {
        return { host: s.host, rateBps: estHostRateBps(s), ttfbMs: estHostTtfbMs(s) };
      }))
      : null;

    if (proactive && initialPlan && initialPlan.length >= 2) {
      initialPlan.forEach(function (slice) {
        chunks.push({
          start: slice.start, end: slice.end, pos: slice.start,
          done: false, attempts: [], preferredHost: slice.host
        });
      });
    } else {
      proactive = false;
      chunks.push({ start: rangeStart, end: rangeEnd, pos: rangeStart, done: false, attempts: [], preferredHost: null });
    }

    // What the player reads off the request, now answered here.
    const define = function (name, get) {
      try { Object.defineProperty(xhr, name, { configurable: true, get }); } catch (_) {}
    };
    define("readyState", function () { return readyState; });
    define("status", function () { return status; });
    define("statusText", function () { return status === 206 ? "Partial Content" : ""; });
    define("response", function () { return readyState === 4 && status === 206 && buf ? buf.buffer : null; });
    define("responseURL", function () { return readyState >= 2 ? plan.url : ""; });
    const responseHeaders = function () {
      return {
        "content-type": "video/mp4",
        "content-length": String(size),
        "content-range": "bytes " + rangeStart + "-" + rangeEnd + "/" + (isNaN(total) ? "*" : total)
      };
    };
    xhr.getResponseHeader = function (name) {
      const value = readyState >= 2 ? responseHeaders()[String(name).toLowerCase()] : undefined;
      return value === undefined ? null : value;
    };
    xhr.getAllResponseHeaders = function () {
      if (readyState < 2) {
        return "";
      }
      const h = responseHeaders();
      return Object.keys(h).map(function (k) { return k + ": " + h[k] + "\r\n"; }).join("");
    };
    xhr.abort = function () { finish("abort"); };

    function estHostRateBps(src) {
      if (src.bytes >= 32 * 1024 && src.ms > 0) {
        return src.bytes * 8000 / src.ms;
      }
      const st = session.hosts[src.host];
      const est = st ? st.est.estimate() : null;
      if (est && est > 0) {
        return est;
      }
      const hist = routing.historyScore(engine.history, src.host, routing.beijingBand(Date.now()));
      if (hist && hist > 0) {
        return hist * 1e6;
      }
      return 15e6;
    }

    function estHostTtfbMs(src) {
      if (src.ttfbMs > 0) {
        return src.ttfbMs;
      }
      const st = session.hosts[src.host];
      const med = st && st.ttfbs.length ? median(st.ttfbs) : null;
      if (med && med > 0) {
        return med;
      }
      return routing.describeHost(src.host).region === "overseas" ? 100 : 250;
    }

    function attemptRateBps(a, now) {
      if (!a.firstByteAt || !(a.bytes > 0)) {
        return 0;
      }
      const rRecent = routing.recentRate(a.recent, now, MULTI_RECENT_WINDOW_MS);
      const rCum = a.bytes * 8000 / Math.max(1, now - a.firstByteAt);
      return rRecent > 0 ? Math.min(rRecent, rCum) : rCum;
    }

    function loadedBytes() {
      let n = 0;
      chunks.forEach(function (c) { n += Math.max(0, Math.min(c.pos, c.end + 1) - c.start); });
      return n;
    }

    // Events go through dispatchEvent, which runs both the player's on*
    // properties and every listener, the page's own measurement included.
    function fire(type, plain) {
      if (typeof xhr.dispatchEvent !== "function") {
        return;
      }
      let event;
      try {
        event = plain || !PageProgressEvent
          ? (PageEvent ? new PageEvent(type) : { type })
          : new PageProgressEvent(type, { lengthComputable: true, loaded: loadedBytes(), total: size });
      } catch (_) {
        return;
      }
      try { xhr.dispatchEvent(event); } catch (_) {}
    }

    function setState(next) {
      if (readyState < next) {
        readyState = next;
        fire("readystatechange", true);
      }
    }

    function recordHostFailure(host, atMs) {
      hostStats(session, host).errors.push(atMs);
      session.failed[host] = (session.failed[host] || 0) + 1;
      engine.history = routing.recordFailure(engine.history, host, Date.now());
    }

    function syncActiveSourcesList() {
      session.multi.sources = sources.filter(function (s) { return !s.dead; }).map(function (s) { return s.host; });
    }

    function refillSources() {
      let alive = sources.filter(function (s) { return !s.dead; }).length;
      while (alive < MULTI_ACTIVE_SOURCES && backupPool.length > 0) {
        sources.push(makeSource(backupPool.shift()));
        alive += 1;
      }
      syncActiveSourcesList();
    }

    function hasOtherAlive(excludeSrc) {
      return sources.some(function (s) { return s !== excludeSrc && !s.dead; }) || backupPool.length > 0;
    }

    function release(a, cleanDone) {
      if (a.ended) {
        return false;
      }
      a.ended = true;
      a.cleanDone = !!cleanDone;
      a.src.busy -= 1;
      const ci = a.chunk.attempts.indexOf(a);
      if (ci !== -1) {
        a.chunk.attempts.splice(ci, 1);
      }
      const i = attempts.indexOf(a);
      if (i !== -1) {
        attempts.splice(i, 1);
      }
      if (a.track) {
        const mi = session.multi.inflight.indexOf(a.track);
        if (mi !== -1) {
          session.multi.inflight.splice(mi, 1);
        }
      }
      // Only abort when the stream did not reach its originally requested end.
      // Leaving an unsplit completed request unaborted avoids HTTP/2 RST_STREAM
      // and preserves HTTP/1.1 Keep-Alive connection reuse.
      if (!cleanDone || a.cursor <= a.origEnd) {
        if (a.firstByteAt && a.cursor <= a.origEnd) {
          const rBps = attemptRateBps(a, nowMs());
          if (rBps > 0) {
            const remReq = a.origEnd - a.cursor + 1;
            const estRttS = routing.describeHost(a.src.host).region === "overseas" ? 0.08 : 0.22;
            session.multi.wasteBytes += Math.min(remReq, Math.round((rBps / 8) * estRttS));
          }
        }
        try { a.ctl.abort(); } catch (_) {}
      }
      return true;
    }

    function measure(a) {
      if (!(a.bytes > 0)) {
        return;
      }
      const now = nowMs();
      const elapsed = Math.max(1, now - a.startedAt);
      a.src.ms += elapsed;
      const stats = hostStats(session, a.src.host);
      stats.requests += 1;
      stats.bytes += a.bytes;
      if (a.firstByteAt) {
        const ttfb = Math.max(1, a.firstByteAt - a.startedAt);
        a.src.ttfbMs = a.src.ttfbMs > 0 ? Math.round(a.src.ttfbMs * 0.5 + ttfb * 0.5) : ttfb;
        stats.ttfbs.push(ttfb);
        if (stats.ttfbs.length > 30) {
          stats.ttfbs.shift();
        }
      }
      if (!overlapsHidden(a.startedAt, now)) {
        stats.est.sample(elapsed, a.bytes);
      }
      session.multi.bytes[a.src.host] = (session.multi.bytes[a.src.host] || 0) + a.bytes;
      if (a.bytes >= 128 * 1024) {
        session.measured[a.src.host] = true;
      }
    }

    function settle(a, cleanDone) {
      if (!release(a, cleanDone)) {
        return;
      }
      measure(a);
      if (!a.chunk.done) {
        // The body ended before the chunk did: the host cut it short.
        a.src.errors += 1;
        if (a.src.errors >= 2) {
          a.src.dead = true;
        }
      }
      schedule();
    }

    function fail(a, permanent) {
      if (!release(a, false)) {
        return;
      }
      measure(a);
      const host = a.src.host;
      a.src.errors += 1;
      if (permanent || a.src.errors >= 2) {
        a.src.dead = true;
      }
      if (a.src === first) {
        startHelping();
      }
      recordHostFailure(host, nowMs());
      schedule();
    }

    function take(a, bytes) {
      if (a.ended || !buf) {
        return;
      }
      const c = a.chunk;
      if (c.done) {
        release(a, false);
        return;
      }
      const n = Math.min(bytes.length, Math.max(0, c.end - a.cursor + 1));
      const now = nowMs();
      if (n > 0) {
        const prevPos = c.pos;
        buf.set(n === bytes.length ? bytes : bytes.subarray(0, n), a.cursor - rangeStart);
        a.cursor += n;
        a.bytes += n;
        a.src.bytes += n;
        a.lastByteAt = now;
        if (!a.firstByteAt) {
          a.firstByteAt = now;
        }
        a.recent.push([now, a.bytes]);
        if (a.recent.length > 40) {
          a.recent.splice(0, a.recent.length - 40);
        }
        // Account for any byte overlap from a hedged duplicate attempt.
        const overlap = Math.max(0, Math.min(a.cursor, prevPos) - (a.cursor - n));
        if (overlap > 0) {
          session.multi.wasteBytes += overlap;
        }
        if (a.cursor > c.pos) {
          c.pos = a.cursor;
        }
      }
      setState(3);
      if (now - lastProgressAt >= MULTI_PROGRESS_MS) {
        lastProgressAt = now;
        fire("progress");
      }
      if (c.pos > c.end) {
        c.done = true;
        // Cancel any losing hedged attempt still racing this same chunk.
        c.attempts.slice().forEach(function (other) {
          if (other !== a && release(other, false)) {
            measure(other);
          }
        });
        settle(a, a.cursor > a.origEnd);
      }
    }

    function launch(src, chunk) {
      if (src !== first && !proactive && !fragmentHelped) {
        fragmentHelped = true;
        session.multi.helped += 1;
      }
      const ctl = new PageAbortController();
      const from = chunk.pos;
      const origEnd = chunk.end;
      const now = nowMs();
      const track = {
        href: absoluteUrl(src.url),
        host: src.host,
        session,
        cache: null,
        onCache: function (verdict) {
          a.cache = verdict;
          // If the extension reports an immediate cache miss on the primary
          // host while we haven't started helping yet, re-evaluate right away.
          if (verdict === "miss" && a.src === first && !helping && !proactive && !finished) {
            tick();
          }
        }
      };
      const a = {
        src, chunk, ctl, track, from, cursor: from, origEnd,
        startedAt: now, lastByteAt: now, firstByteAt: 0,
        bytes: 0, recent: [], cache: null, ended: false, cleanDone: false
      };
      attempts.push(a);
      session.multi.inflight.push(track);
      src.busy += 1;
      chunk.attempts.push(a);
      nativeFetch.call(root, src.url, {
        method: "GET",
        mode: "cors",
        credentials: "omit",
        cache: "no-store",
        headers: { Range: "bytes=" + from + "-" + origEnd },
        signal: ctl.signal
      }).then(function (response) {
        if (a.ended) {
          return null;
        }
        const got = routing.parseContentRange(response.headers && typeof response.headers.get === "function"
          ? response.headers.get("content-range") : null);
        // Every host must hand back exactly the bytes asked for, out of a file
        // of the same size. One that doesn't is out for this fragment.
        if (response.status !== 206 || !got || got.start !== a.from ||
            (!isNaN(total) && got.total !== total)) {
          // Two distinct UPOS hosts rejecting with 403/404/410 signals an
          // expired signature rather than a bad mirror; fail fast so the player
          // refreshes its playurl immediately.
          if ((response.status === 403 || response.status === 404 || response.status === 410) &&
              UPOS_HOST_RE.test(a.src.host)) {
            authErrors += 1;
            if (authErrors >= 2) {
              backupPool.length = 0;
              sources.forEach(function (s) {
                if (UPOS_HOST_RE.test(s.host)) {
                  s.dead = true;
                }
              });
            }
          }
          fail(a, true);
          return null;
        }
        if (isNaN(total) && (a.src === first || first.dead) && got.total > rangeEnd) {
          total = got.total;
          session.sizes[plan.key] = total;
        }
        status = 206;
        setState(2);
        const body = response.body;
        if (!body || typeof body.getReader !== "function") {
          return response.arrayBuffer().then(function (b) {
            if (!a.ended) {
              take(a, new PageUint8Array(b));
              if (!a.ended) {
                settle(a, a.cursor > a.origEnd);
              }
            }
          });
        }
        const reader = body.getReader();
        const pump = function () {
          return reader.read().then(function (r) {
            if (a.ended) {
              if (!a.cleanDone) {
                try { reader.cancel(); } catch (_) {}
              }
              return null;
            }
            if (r.done) {
              settle(a, true);
              return null;
            }
            take(a, r.value);
            if (a.ended) {
              // If cleanly done at exact requested end, read once more to drain
              // EOF without sending RST_STREAM; otherwise cancel immediately.
              if (a.cleanDone) {
                try { reader.read().catch(function () {}); } catch (_) {}
              } else {
                try { reader.cancel(); } catch (_) {}
              }
              return null;
            }
            return pump();
          });
        };
        return pump();
      }).catch(function () {
        if (!a.ended) {
          fail(a, false);
        }
      });
    }

    function canHelperRun() {
      return !isNaN(total) && (helping || proactive);
    }

    function schedule() {
      if (finished) {
        return;
      }
      if (chunks.every(function (c) { return c.done; })) {
        finish("load");
        return;
      }
      refillSources();
      const now = nowMs();

      // Step 1: Assign any unassigned chunks (including initial primary or
      // proactive pre-split slices, or full-range takeover if total was
      // unknown and primary died with 0 bytes).
      const unknownFallback = isNaN(total) && first.dead && attempts.length === 0 &&
        chunks.length === 1 && chunks[0].pos === rangeStart;
      sources.forEach(function (src) {
        if (finished || src.dead || src.busy >= MULTI_PER_HOST) {
          return;
        }
        if (src !== first && !canHelperRun() && !(unknownFallback && attempts.length === 0)) {
          return;
        }
        const preferred = chunks.filter(function (c) {
          return !c.done && !c.attempts.length && c.preferredHost === src.host;
        })[0];
        const next = preferred || chunks.filter(function (c) { return !c.done && !c.attempts.length; })[0];
        if (next) {
          launch(src, next);
        }
      });

      if (!canHelperRun()) {
        if (!finished && !attempts.length) {
          finish("error");
        }
        return;
      }

      // Step 2 (Priority 1): Silent takeover BEFORE splitting. A proven host
      // takes over a completely silent chunk in one request instead of halving
      // it into multiple cold-TTFB waves.
      sources.forEach(function (src) {
        while (!finished && !src.dead && src.busy < MULTI_PER_HOST && src.bytes > 0) {
          const silent = chunks.filter(function (c) {
            return !c.done && c.attempts.length > 0 && c.attempts.every(function (a) {
              return a.src !== src && a.bytes === 0 && now - a.startedAt >= MULTI_TAKEOVER_MS;
            });
          })[0];
          if (!silent) {
            break;
          }
          silent.attempts.slice().forEach(function (loser) {
            if (release(loser, false)) {
              session.multi.stalls += 1;
              loser.src.stalls += 1;
              if (loser.src.stalls >= MULTI_STALLS_TO_DROP) {
                loser.src.dead = true;
                recordHostFailure(loser.src.host, now);
              }
            }
          });
          launch(src, silent);
        }
      });

      // Step 3: Batch join when 2+ idle helpers come online together on a
      // single active chunk:
      //  - If primary has 0 bytes: Front-Hedge [pos, mid] + Tail-Split [mid+1, end]
      //    so a dead primary finishes in ONE parallel wave (no second cold TTFB!).
      //  - If primary is streaming slowly: Batch Equal-Finish-Time partition
      //    before launching any helper (0 helper-to-helper RST_STREAM waste!).
      const idleHelpers = sources.filter(function (s) {
        return s !== first && !s.dead && s.busy < MULTI_PER_HOST;
      });
      if (idleHelpers.length >= 2 && chunks.length === 1 && !chunks[0].done &&
          chunks[0].attempts.length === 1 && chunks[0].attempts[0].src === first) {
        const c0 = chunks[0];
        const a0 = c0.attempts[0];
        const rem0 = c0.end - c0.pos + 1;
        const helperSpecs = idleHelpers.map(function (s) {
          return { host: s.host, src: s, rateBps: estHostRateBps(s), ttfbMs: estHostTtfbMs(s) };
        });
        if (a0.bytes === 0 && rem0 >= 2 * routing.MULTI_MIN_SPLIT_BYTES) {
          const slices = routing.planWeightedSplits(c0.pos, c0.end, helperSpecs);
          if (slices.length >= 2) {
            c0.end = slices[0].end;
            const frontHelper = helperSpecs.filter(function (h) { return h.host === slices[0].host; })[0];
            if (frontHelper) {
              session.multi.hedges += 1;
              launch(frontHelper.src, c0);
            }
            for (let k = 1; k < slices.length; k += 1) {
              const sl = slices[k];
              const hSpec = helperSpecs.filter(function (h) { return h.host === sl.host; })[0];
              const piece = { start: sl.start, end: sl.end, pos: sl.start, done: false, attempts: [], preferredHost: null };
              chunks.push(piece);
              session.multi.splits += 1;
              if (hSpec) {
                launch(hSpec.src, piece);
              }
            }
          }
        } else if (a0.bytes > 0) {
          const batch = routing.planBatchSplit(c0.pos, c0.end, attemptRateBps(a0, now), helperSpecs);
          if (batch && batch.pieces.length) {
            c0.end = batch.ownerEnd;
            batch.pieces.forEach(function (sl) {
              const hSpec = helperSpecs.filter(function (h) { return h.host === sl.host; })[0];
              const piece = { start: sl.start, end: sl.end, pos: sl.start, done: false, attempts: [], preferredHost: null };
              chunks.push(piece);
              session.multi.splits += 1;
              if (hSpec) {
                launch(hSpec.src, piece);
              }
            });
          }
        }
      }

      // Step 4: Single-source work stealing (ETA-aware proportional split) and
      // tail straggler hedging (for small slow tails pickSplit cannot halve).
      sources.forEach(function (src) {
        while (!finished && !src.dead && src.busy < MULTI_PER_HOST) {
          const next = chunks.filter(function (c) { return !c.done && !c.attempts.length; })[0];
          if (next) {
            launch(src, next);
            continue;
          }
          const otherDescs = chunks.filter(function (c) {
            return !c.done && c.attempts.length === 1 && c.attempts[0].src !== src;
          }).map(function (c) {
            const a = c.attempts[0];
            return {
              pos: c.pos, end: c.end, busy: true, done: false, hedged: false,
              rateBps: attemptRateBps(a, now),
              firstByteAt: a.firstByteAt, startedAt: a.startedAt, lastByteAt: a.lastByteAt,
              ref: c
            };
          });
          const split = routing.pickSplit(otherDescs, {
            helperRateBps: estHostRateBps(src),
            helperTtfbMs: estHostTtfbMs(src),
            now
          });
          if (split) {
            const target = split.chunk.ref;
            const piece = { start: split.at, end: target.end, pos: split.at, done: false, attempts: [], preferredHost: null };
            target.end = split.at - 1;
            chunks.push(piece);
            session.multi.splits += 1;
            launch(src, piece);
            continue;
          }
          // Nothing worth splitting: speculatively hedge a slow trickling tail
          // or stalled straggler so idle helpers rescue the last < 256 KB.
          const hedge = routing.pickHedge(otherDescs, {
            helperRateBps: estHostRateBps(src),
            helperTtfbMs: estHostTtfbMs(src),
            now,
            idleStallMs: MULTI_IDLE_STALL_MS
          });
          if (hedge) {
            session.multi.hedges += 1;
            launch(src, hedge.chunk.ref);
            continue;
          }
          break;
        }
      });

      if (!finished && !attempts.length) {
        finish("error");
      }
    }

    function tick() {
      if (finished) {
        return;
      }
      const now = nowMs();
      if (timeoutMs && now - startedAt > timeoutMs) {
        finish("timeout");
        return;
      }
      if (!helping && !proactive) {
        const a = attempts.filter(function (x) { return x.src === first; })[0];
        if (a) {
          const bufS = bufferAhead();
          const miss = a.cache === "miss";
          if (!a.firstByteAt) {
            const noByteMs = miss
              ? MULTI_HELP_MISS_NO_BYTE_MS
              : (bufS < 3 ? MULTI_HELP_LOW_BUF_NO_BYTE_MS : MULTI_HELP_NO_BYTE_MS);
            if (now - a.startedAt >= noByteMs) {
              startHelping();
            }
          } else {
            const idleGap = now - a.lastByteAt;
            const sampleMs = miss ? MULTI_HELP_MISS_SAMPLE_MS : MULTI_HELP_SAMPLE_MS;
            if (idleGap >= MULTI_IDLE_STALL_MS) {
              startHelping();
            } else if (now - a.firstByteAt >= sampleMs) {
              const rate = attemptRateBps(a, now);
              const remaining = a.chunk.end - a.chunk.pos + 1;
              const etaMs = rate > 0 ? remaining * 8000 / rate : Infinity;
              const deepSafe = bufS >= MULTI_DEEP_BUFFER_S && session.requiredBps > 0 &&
                rate >= 1.5 * session.requiredBps;
              const capCooled = now < (session.multi.aggCooldownUntil || 0) &&
                session.requiredBps > 0 && rate >= 1.15 * session.requiredBps;
              if (!deepSafe && !capCooled && etaMs > MULTI_HELP_MS) {
                startHelping();
              }
            }
          }
        }
      }
      // A connection that stops delivering gives its chunk back, keeping the
      // bytes it brought, as long as another host can step in.
      attempts.slice().forEach(function (a) {
        const silent = now - a.lastByteAt > (a.bytes > 0 ? MULTI_STALL_MS : MULTI_FIRST_BYTE_MS);
        if (!silent) {
          return;
        }
        // When total size is still unknown and primary hangs past the first-byte
        // deadline, retire primary so a single helper can take the untouched
        // range and establish total instead of retrying the dead host in a loop.
        if (isNaN(total) && a.src === first && a.bytes === 0 && hasOtherAlive(first)) {
          if (release(a, false)) {
            first.dead = true;
            session.multi.stalls += 1;
            recordHostFailure(first.host, now);
            startHelping();
          }
          return;
        }
        const othersAlive = !isNaN(total) && (helping || proactive) && hasOtherAlive(a.src);
        if (othersAlive && release(a, false)) {
          measure(a);
          session.multi.stalls += 1;
          a.src.stalls += 1;
          if (a.src.stalls >= MULTI_STALLS_TO_DROP) {
            a.src.dead = true;
            recordHostFailure(a.src.host, now);
          }
        }
      });
      schedule();
    }

    function startHelping() {
      if (!helping) {
        helping = true;
      }
    }

    function promoteHost(bestHost, bestRate, runnerUpHost, beforeRate, trigger) {
      if (!switchingAllowed() || session.switches.length >= routing.MAX_SWITCHES) {
        return false;
      }
      if (bestHost === (session.active || plan.primary)) {
        return false;
      }
      const wall = Date.now();
      const now = nowMs();
      if (plan.primary && plan.primary !== bestHost) {
        session.lost[plan.primary] = wall;
      }
      session.active = bestHost;
      session.fallback = runnerUpHost && runnerUpHost !== bestHost ? runnerUpHost : session.fallback;
      session.avoid = null;
      session.detour = null;
      session.verdict = null;
      session.cooldownMs = 0;
      session.nextRaceAt = now + routing.nextCooldown("switch", session.switches.length + 1);
      session.multi.helpedStreak = 0;
      session.multi.promotions = (session.multi.promotions || 0) + 1;
      session.switches.push({
        at: new Date(wall).toISOString(),
        from: plan.primary,
        to: bestHost,
        trigger: trigger || "multi-helper",
        beforeMbps: round1((beforeRate || 0) / 1e6)
      });
      state.switches += 1;
      engine.history = routing.recordSample(engine.history, bestHost, bestRate / 1e6, wall);
      if (beforeRate > 0) {
        engine.history = routing.recordSample(engine.history, plan.primary, beforeRate / 1e6, wall);
      }
      saveHistory();
      zapBadge();
      renderStatus();
      return true;
    }

    function maybePromoteOrAdapt(fragRateBps) {
      const now = nowMs();
      const parallelUsed = !!(fragmentHelped || proactive);
      session.multi.parallel = parallelUsed;

      if (!parallelUsed) {
        if (!overlapsHidden(startedAt, now)) {
          session.multi.singleBaselineBps = session.multi.singleBaselineBps > 0
            ? session.multi.singleBaselineBps * 0.7 + fragRateBps * 0.3
            : fragRateBps;
        }
        session.multi.helpedStreak = 0;
        session.multi.aggLowGainStreak = 0;
        session.multi.mode = "reactive";
        return;
      }

      const firstRate = first.bytes > 0 && first.ms > 0 ? first.bytes * 8000 / first.ms : 0;
      const allRanked = sources
        .filter(function (s) { return !s.dead && s.bytes >= MULTI_PROMOTE_MIN_BYTES && s.ms > 0; })
        .map(function (s) { return { host: s.host, rate: s.bytes * 8000 / s.ms }; })
        .sort(function (a, b) { return b.rate - a.rate; });
      const helperRanked = allRanked.filter(function (s) { return s.host !== first.host; });
      const bestSingle = allRanked[0] || null;

      if (proactive) {
        session.multi.aggFragments += 1;
        // Auto-exit if any single host has recovered well above stream bitrate.
        if (bestSingle && session.requiredBps > 0 && bestSingle.rate >= 1.4 * session.requiredBps) {
          promoteHost(bestSingle.host, bestSingle.rate, allRanked[1] ? allRanked[1].host : null, firstRate, "multi-helper");
          session.multi.mode = "reactive";
          session.multi.aggLowGainStreak = 0;
          return;
        }
        // Auto-exit once buffer is comfortably deep.
        if (bufferAhead() >= MULTI_AGG_EXIT_BUFFER_S) {
          session.multi.mode = "reactive";
          session.multi.aggLowGainStreak = 0;
          return;
        }
        // Last-mile saturation detector: if parallel aggregation does not beat
        // the single-host baseline by >= 15% twice in a row, the bottleneck is
        // local (ISP/Wi-Fi/VPN) — step back down and cool down for 5 minutes.
        const baseline = Math.max(session.multi.singleBaselineBps || 0, bestSingle ? bestSingle.rate : 0);
        if (baseline > 0 && fragRateBps < baseline * MULTI_AGG_MIN_GAIN) {
          session.multi.aggLowGainStreak = (session.multi.aggLowGainStreak || 0) + 1;
          if (session.multi.aggLowGainStreak >= 2) {
            session.multi.mode = "reactive";
            session.multi.aggLowGainStreak = 0;
            session.multi.aggCooldownUntil = now + MULTI_AGG_COOLDOWN_MS;
          }
        } else {
          session.multi.aggLowGainStreak = 0;
        }
        return;
      }

      // Reactive rescue completed.
      session.multi.helpedStreak = (session.multi.helpedStreak || 0) + 1;
      const observedSingle = Math.max(firstRate, bestSingle ? bestSingle.rate : 0);
      if (observedSingle > 0 && !overlapsHidden(startedAt, now)) {
        session.multi.singleBaselineBps = session.multi.singleBaselineBps > 0
          ? session.multi.singleBaselineBps * 0.5 + observedSingle * 0.5
          : observedSingle;
      }
      if (session.multi.helpedStreak < MULTI_PROMOTE_STREAK) {
        return;
      }
      const bestHelper = helperRanked[0] || null;
      if (bestHelper && (firstRate === 0 || bestHelper.rate >= firstRate * routing.SWITCH_GAIN)) {
        const promoted = promoteHost(
          bestHelper.host,
          bestHelper.rate,
          helperRanked[1] ? helperRanked[1].host : null,
          firstRate,
          "multi-helper"
        );
        if (promoted) {
          return;
        }
      }
      // Promotion didn't solve it (every single host is below stream bitrate,
      // e.g., evening-peak per-connection throttling). Upgrade to proactive
      // weighted aggregation when parallel delivery actually adds >= 15% gain.
      const singleCap = Math.max(session.multi.singleBaselineBps || 0, observedSingle);
      if (session.requiredBps > 0 &&
          (!bestSingle || bestSingle.rate < routing.SHORTFALL_RATE_FACTOR * session.requiredBps) &&
          singleCap > 0 && fragRateBps >= singleCap * MULTI_AGG_MIN_GAIN &&
          now >= (session.multi.aggCooldownUntil || 0) &&
          bufferAhead() < MULTI_AGG_EXIT_BUFFER_S) {
        session.multi.mode = "aggregate";
        session.multi.helpedStreak = 0;
        session.multi.aggLowGainStreak = 0;
      }
    }

    function finish(kind) {
      if (finished) {
        return;
      }
      finished = true;
      if (ticker) {
        clearInterval(ticker);
      }
      const now = nowMs();
      const loaded = loadedBytes();
      attempts.slice().forEach(function (a) { release(a, false); });
      if (kind === "load") {
        const durationMs = Math.max(1, now - startedAt);
        const fragRateBps = size * 8000 / durationMs;
        session.multi.fragments += 1;
        if (!overlapsHidden(startedAt, now)) {
          session.multi.est.sample(durationMs, size);
        }
        session.ends[plan.key] = Math.max(session.ends[plan.key] == null ? -1 : session.ends[plan.key], rangeEnd);
        maybePromoteOrAdapt(fragRateBps);
        status = 206;
        setState(4);
        fire("progress");
        fire("load");
        fire("loadend");
        return;
      }
      if (kind === "abort") {
        // If the player aborted after ~1.8 s with zero bytes (dash.js's ~2.05 s
        // no-first-byte timeout), learn from the hang and let the immediate
        // retry bypass multi-source so it never loops on the same dead slot.
        if (loaded === 0 && now - startedAt >= 1800) {
          session.multi.playerAborts += 1;
          session.multiFailed[plan.slot] = true;
          if (first.bytes === 0) {
            recordHostFailure(first.host, now);
            saveHistory();
          }
        }
      } else {
        // The player retries this range; that retry goes out as itself.
        session.multiFailed[plan.slot] = true;
        session.multi.fallbacks += 1;
      }
      // Drop reference to the large fragment buffer immediately on failure/abort.
      buf = null;
      status = 0;
      setState(4);
      fire(kind === "abort" ? "abort" : (kind === "timeout" ? "timeout" : "error"));
      fire("loadend");
      if (kind === "abort") {
        readyState = 0;
      }
    }

    // What the routing engine records for a video request, minus the in-flight
    // tracking it uses for races.
    startEngine();
    activateSession(session);
    session.lastVideoKey = plan.key;
    session.lastHost = plan.primary;
    if (!session.assigned) {
      session.assigned = plan.primary;
    }
    if (plan.rep && plan.rep.bandwidth > session.requiredBps) {
      session.requiredBps = plan.rep.bandwidth;
    }
    session.requested[plan.slot] = true;
    session.multi.active = true;
    syncActiveSourcesList();

    fire("loadstart");
    ticker = setInterval(tick, MULTI_TICK_MS);
    schedule();
  }
