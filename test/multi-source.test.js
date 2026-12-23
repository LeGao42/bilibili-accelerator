const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const routing = require("../src/core/routing");
const pageModule = require("../src/page");

const COSOV = "upos-sz-mirrorcosov.bilivideo.com";
const AKAM = "upos-hz-mirrorakam.akamaized.net";
const ALI = "upos-sz-mirrorali.bilivideo.com";
const HW = "upos-sz-mirrorhw.bilivideo.com";
const TFHW = "upos-tf-all-hw.bilivideo.com";
const COS = "upos-sz-mirrorcos.bilivideo.com";
const TFTX = "upos-tf-all-tx.bilivideo.com";
const FILE = "/upgcxcode/05/16/42231991605/42231991605-1-30102.m4s";
const cosovUrl = "https://" + COSOV + FILE + "?os=cosovbv&upsig=aa";
const akamUrl = "https://" + AKAM + FILE + "?os=akam&hdnts=bb";
const FILE_TOTAL = 78081346;
const MB = 1024 * 1024;

// ---- Pure routing.js multi-source algorithms --------------------------------

test("pickMultiSources prioritizes distinct cloud vendors, respects lost hosts, and supplies backup pool", () => {
  // Primary is Huawei (HW). Without vendor diversity, TFHW (also Huawei!) with
  // 22 Mbps would grab slot 1 right next to HW; vendor diversity prefers
  // distinct vendors (Alibaba ALI, Tencent COS) for the first two active helper slots.
  const history = {
    hosts: {
      [TFHW]: { mbps: 22, n: 5, at: 1000 },
      [ALI]: { mbps: 20, n: 5, at: 1000 },
      [COS]: { mbps: 18, n: 5, at: 1000 },
      [TFTX]: { mbps: 15, n: 5, at: 1000 }
    }
  };
  const picks = routing.pickMultiSources({
    candidates: [HW, TFHW, ALI, COS, TFTX],
    current: HW,
    issued: [HW],
    measured: {},
    failed: {},
    lost: { [TFTX]: 900 },
    history,
    now: 1000,
    limit: 4,
    random: () => 0.99
  });
  assert.deepEqual(picks.slice(0, 2), [ALI, COS],
    "first two active helpers pick distinct cloud vendors (alibaba, tencent)");
  assert.equal(picks[2], TFHW, "same-vendor fast host stays available in dynamic backup pool");
  assert.equal(picks[3], TFTX, "rested host goes last as last-resort backup");
});

test("planWeightedSplits allocates water-filling ranges aligned to 64 KB and drops too-slow TTFB hosts", () => {
  const slices = routing.planWeightedSplits(0, 3 * MB - 1, [
    { host: COSOV, rateBps: 10e6, ttfbMs: 50 },
    { host: AKAM, rateBps: 10e6, ttfbMs: 50 },
    { host: ALI, rateBps: 20e6, ttfbMs: 100 }
  ]);
  assert.equal(slices.length, 3);
  assert.equal(slices[0].start, 0);
  assert.equal(slices[2].end, 3 * MB - 1);
  // Contiguous with no gaps or overlaps.
  assert.equal(slices[1].start, slices[0].end + 1);
  assert.equal(slices[2].start, slices[1].end + 1);
  // 20 Mbps host gets significantly more bytes than 10 Mbps hosts.
  const len0 = slices[0].end - slices[0].start + 1;
  const len2 = slices[2].end - slices[2].start + 1;
  assert.ok(len2 > len0 * 1.5, `faster host should get larger slice (${len2} vs ${len0})`);
  assert.equal(slices[1].start % routing.MULTI_ALIGN_BYTES, 0, "split boundary aligned to 64 KB");

  // A host with extreme TTFB (5000 ms) on a 1 MB fragment where fast host finishes in 200 ms is dropped.
  const pruned = routing.planWeightedSplits(0, MB - 1, [
    { host: COSOV, rateBps: 40e6, ttfbMs: 40 },
    { host: ALI, rateBps: 10e6, ttfbMs: 5000 }
  ]);
  assert.deepEqual(pruned, [{ host: COSOV, start: 0, end: MB - 1 }]);
});

test("planBatchSplit partitions remaining bytes proportionally across joining helpers at once", () => {
  const batch = routing.planBatchSplit(0, 2 * MB - 1, 1e6, [
    { host: AKAM, rateBps: 20e6, ttfbMs: 100 },
    { host: ALI, rateBps: 20e6, ttfbMs: 200 }
  ]);
  assert.ok(batch);
  assert.equal(batch.pieces.length, 2);
  assert.ok(batch.ownerEnd < 256 * 1024, "slow 1 Mbps owner keeps only a small head slice");
  assert.equal(batch.pieces[0].start, batch.ownerEnd + 1);
  assert.equal(batch.pieces[1].start, batch.pieces[0].end + 1);
  assert.equal(batch.pieces[1].end, 2 * MB - 1);
});

test("ETA-aware pickSplit picks slowest bottleneck and skips fast chunks or fresh TTFB", () => {
  // Fast chunk has MORE bytes (1 MB @ 50 Mbps -> 160 ms ETA) than slow chunk (400 KB @ 1 Mbps -> 3200 ms ETA).
  const fastChunk = { pos: 0, end: MB - 1, busy: true, done: false, rateBps: 50e6, firstByteAt: 100, startedAt: 50 };
  const slowChunk = { pos: 0, end: 400 * 1024 - 1, busy: true, done: false, rateBps: 1e6, firstByteAt: 100, startedAt: 50 };
  const freshChunk = { pos: 0, end: 2 * MB - 1, busy: true, done: false, rateBps: 0, firstByteAt: 0, startedAt: 800 };

  const picked = routing.pickSplit([fastChunk, slowChunk, freshChunk], {
    helperRateBps: 25e6, helperTtfbMs: 200, now: 1000
  });
  assert.equal(picked.chunk, slowChunk, "targets slow bottleneck instead of larger fast chunk or fresh TTFB");
  assert.ok(picked.at < 200 * 1024, "proportional split gives slow owner less than half");

  // Only fast chunk present -> returns null (avoids high-BDP RST_STREAM waste).
  const none = routing.pickSplit([fastChunk], { helperRateBps: 25e6, helperTtfbMs: 200, now: 1000 });
  assert.equal(none, null);

  // Backward-compatible 1-arg legacy call still splits largest chunk 50/50.
  const legacy = routing.pickSplit([fastChunk, slowChunk]);
  assert.equal(legacy.chunk, fastChunk);
  assert.equal(legacy.at, Math.floor(MB / 2));
});

test("pickHedge rescues small trickling straggler tails and mid-stream stalls", () => {
  const trickleTail = {
    pos: 0, end: 180 * 1024 - 1, busy: true, done: false, hedged: false,
    rateBps: 0.3e6, firstByteAt: 100, startedAt: 50, lastByteAt: 950
  };
  const h = routing.pickHedge([trickleTail], { helperRateBps: 30e6, helperTtfbMs: 150, now: 1000 });
  assert.ok(h && h.chunk === trickleTail, "hedges 180 KB tail at 0.3 Mbps (4.8 s ETA vs 200 ms helper ETA)");

  // Already hedged or fast tail is skipped.
  const alreadyHedged = Object.assign({}, trickleTail, { hedged: true });
  const fastTail = Object.assign({}, trickleTail, { rateBps: 20e6 });
  assert.equal(routing.pickHedge([alreadyHedged, fastTail], { helperRateBps: 30e6, helperTtfbMs: 150, now: 1000 }), null);
});

// ---- End-to-end streaming multi-source engine tests -------------------------

function createStreamingEnv(opts) {
  const o = opts || {};
  const src = [
    fs.readFileSync(path.join(__dirname, "../src/core/rewrite.js"), "utf8"),
    fs.readFileSync(path.join(__dirname, "../src/core/routing.js"), "utf8"),
    pageModule.readPageSource()
  ].join("\n");

  let now = 1000;
  let seq = 1;
  const timers = [];
  const setTimeoutF = (cb, ms) => { const id = seq++; timers.push({ id, cb, at: now + Math.max(0, ms || 0), every: 0 }); return id; };
  const setIntervalF = (cb, ms) => { const id = seq++; timers.push({ id, cb, at: now + ms, every: ms }); return id; };
  const clearF = (id) => { const i = timers.findIndex((t) => t.id === id); if (i !== -1) timers.splice(i, 1); };

  const activeStreams = new Set();
  const fetches = [];
  const xhrs = [];

  class FakeXHR {
    constructor() {
      this.readyState = 0;
      this.status = 0;
      this.listeners = {};
      this.headers = {};
      this.timeout = 0;
      this.responseType = "";
      xhrs.push(this);
    }
    open(method, url) { this.method = method; this.url = String(url); this.readyState = 1; }
    setRequestHeader(k, v) { this.headers[String(k).toLowerCase()] = v; }
    send() { this.sentAt = now; }
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
    getAllResponseHeaders() {
      return this.status === 206 ? "content-range: bytes 0-999/" + FILE_TOTAL + "\r\ncontent-type: video/mp4\r\n" : "";
    }
    getResponseHeader(name) {
      if (String(name).toLowerCase() === "content-range" && this.status === 206) {
        const m = /bytes=(\d+)-(\d+)/.exec(this.headers.range || "");
        return m ? "bytes " + m[1] + "-" + m[2] + "/" + FILE_TOTAL : null;
      }
      return "video/mp4";
    }
    dispatchEvent(ev) {
      (this.listeners[ev.type] || []).slice().forEach((fn) => fn.call(this, ev));
      const handler = this["on" + ev.type];
      if (typeof handler === "function") handler.call(this, ev);
      return true;
    }
    emit(type, loaded) { this.dispatchEvent({ type, loaded: loaded || 0 }); }
    finish(status, loaded) { this.readyState = 4; this.status = status; this.emit("load", loaded); this.emit("loadend", loaded); }
    abort() { this.readyState = 0; }
  }

  function streamingFetch(url, init) {
    const host = new URL(url).host;
    const rawSpec = (o.hosts && o.hosts[host]) || o.defaultHost || { ttfbMs: 200, rateMbps: 25, status: 206 };
    const spec = typeof rawSpec === "function" ? rawSpec(url, init, fetches.length) : rawSpec;
    const range = /bytes=(\d+)-(\d+)/.exec((init && init.headers && init.headers.Range) || "");
    const from = range ? Number(range[1]) : 0;
    const to = range ? Number(range[2]) : 0;
    const reqBytes = range ? to - from + 1 : 0;
    const call = {
      url, host, from, to, reqBytes, startedAt: now, firstByteAt: null,
      delivered: 0, aborted: false, status: spec.status || 206
    };
    fetches.push(call);
    const chunkSize = spec.chunkSize || 32768;

    return new Promise((resolve, reject) => {
      let aborted = false;
      let headerTimer = null;
      let chunkTimer = null;
      let readReject = null;
      let sentBytes = 0;
      let closed = false;
      const streamObj = { spec };

      function cleanup(wasAbort) {
        if (closed) return;
        closed = true;
        activeStreams.delete(streamObj);
        if (headerTimer) clearF(headerTimer);
        if (chunkTimer) clearF(chunkTimer);
        if (wasAbort) call.aborted = true;
      }

      function effRateMbps() {
        const raw = typeof spec.rateMbps === "function" ? spec.rateMbps(sentBytes, now - (call.firstByteAt || now)) : (spec.rateMbps || 25);
        if (o.clientCapMbps && activeStreams.size > 0) {
          let sum = 0;
          activeStreams.forEach((s) => {
            sum += typeof s.spec.rateMbps === "function" ? 20 : (s.spec.rateMbps || 25);
          });
          if (sum > o.clientCapMbps) return raw * (o.clientCapMbps / sum);
        }
        return raw;
      }

      if (init && init.signal) {
        init.signal.addEventListener("abort", () => {
          aborted = true;
          cleanup(true);
          if (readReject) {
            const rj = readReject; readReject = null;
            rj(new Error("aborted"));
          } else {
            reject(new Error("aborted"));
          }
        });
      }

      if (spec.stall) return;

      headerTimer = setTimeoutF(() => {
        if (aborted) return;
        headerTimer = null;
        activeStreams.add(streamObj);
        resolve({
          status: call.status,
          headers: {
            get: (k) => String(k).toLowerCase() === "content-range"
              ? (call.status === 206 ? "bytes " + from + "-" + to + "/" + (spec.total || FILE_TOTAL) : null)
              : "video/mp4"
          },
          body: {
            getReader: () => ({
              read() {
                if (aborted) return Promise.reject(new Error("aborted"));
                if (sentBytes >= reqBytes || call.status !== 206) {
                  cleanup(false);
                  return Promise.resolve({ done: true });
                }
                if (spec.stallAfterBytes != null && sentBytes >= spec.stallAfterBytes) {
                  return new Promise((_res, rej) => { readReject = rej; });
                }
                return new Promise((res, rej) => {
                  readReject = rej;
                  const n = Math.min(chunkSize, reqBytes - sentBytes,
                    spec.stallAfterBytes != null ? Math.max(1, spec.stallAfterBytes - sentBytes) : chunkSize);
                  const rate = Math.max(0.05, effRateMbps());
                  const dtMs = Math.max(1, (n * 8) / (rate * 1000));
                  chunkTimer = setTimeoutF(() => {
                    chunkTimer = null;
                    if (aborted) return;
                    if (call.firstByteAt === null) call.firstByteAt = now;
                    const out = new Uint8Array(n);
                    for (let i = 0; i < n; i += 1) out[i] = (from + sentBytes + i) % 251;
                    sentBytes += n;
                    call.delivered += n;
                    readReject = null;
                    res({ done: false, value: out });
                  }, dtMs);
                });
              },
              cancel() { cleanup(false); }
            })
          }
        });
      }, spec.ttfbMs != null ? spec.ttfbMs : 100);
    });
  }

  const video = {
    paused: false, ended: false, readyState: 3, currentTime: 0,
    ahead: o.bufferAheadS != null ? o.bufferAheadS : 2,
    get buffered() {
      const v = this;
      return { length: v.ahead > 0 ? 1 : 0, start: () => v.currentTime, end: () => v.currentTime + v.ahead };
    },
    addEventListener() {}, removeEventListener() {}
  };
  const store = new Map();
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    key: (i) => Array.from(store.keys())[i] || null,
    get length() { return store.size; }
  };
  const doc = {
    readyState: "complete",
    hidden: !!o.hidden,
    documentElement: null, head: null,
    addEventListener() {}, getElementById: () => null,
    querySelector: (sel) => (sel === "video" ? video : null),
    createElement: () => ({})
  };
  const windowListeners = {};
  const math = Object.create(Math);
  math.random = () => 0.99;

  const sandbox = {
    JSON: { parse: JSON.parse, stringify: JSON.stringify },
    URL, Date, WeakSet, Map, Headers, Response, Request, Promise, Intl, Uint8Array, AbortController,
    Event: class { constructor(type) { this.type = type; } },
    ProgressEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init || {}); } },
    Math: math,
    performance: { now: () => now },
    XMLHttpRequest: FakeXHR,
    fetch: streamingFetch,
    navigator: { language: "en-US", clipboard: { writeText() {} } },
    console: { info() {}, warn() {}, error() {} },
    localStorage,
    location: { href: "https://www.bilibili.com/video/BV1multi/", pathname: "/video/BV1multi/", hostname: "www.bilibili.com", reload() {} },
    document: doc,
    setTimeout: setTimeoutF, clearTimeout: clearF,
    setInterval: setIntervalF, clearInterval: clearF,
    addEventListener(type, fn) { (windowListeners[type] = windowListeners[type] || []).push(fn); }
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  vm.runInNewContext(src, sandbox);
  const pageGlobal = vm.runInContext("globalThis", sandbox);
  const post = (data) => (windowListeners.message || []).forEach((fn) => fn({ source: pageGlobal, data }));
  sandbox.BiliAccelerator.setConfig(Object.assign({ multiSource: true }, o.config || {}));

  async function flush() {
    for (let i = 0; i < 10; i += 1) await new Promise((r) => setImmediate(r));
  }
  async function advance(ms) {
    const until = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const t = timers[0];
      if (!t || t.at > until) break;
      now = t.at;
      if (t.every) t.at += t.every; else timers.shift();
      t.cb();
      await flush();
    }
    now = until;
    await flush();
  }

  function initSession(opts2) {
    const io = opts2 || {};
    const videoEntry = io.videoEntry || {
      id: 120, bandwidth: io.bandwidth || 6000000, codecs: "hvc1.1.6.L150.90",
      baseUrl: cosovUrl, backupUrl: [akamUrl]
    };
    sandbox.JSON.parse(JSON.stringify({ code: 0, data: { dash: { video: [videoEntry] } } }));
    if (!io.sizeUnknown) {
      const init = new sandbox.XMLHttpRequest();
      init.open("GET", io.initUrl || cosovUrl, true);
      init.responseType = "arraybuffer";
      init.setRequestHeader("Range", "bytes=0-999");
      init.send();
      init.finish(206, 1000);
    }
  }

  function requestFragment(url, start, len, timeoutMs) {
    const x = new sandbox.XMLHttpRequest();
    x.open("GET", url, true);
    x.responseType = "arraybuffer";
    x.setRequestHeader("Range", "bytes=" + start + "-" + (start + len - 1));
    x.timeout = timeoutMs || 10000;
    x.outcome = "pending";
    x.firstProgressAt = null;
    const t0 = now;
    x.onprogress = (e) => { if (x.firstProgressAt === null && e.loaded > 0) x.firstProgressAt = now - t0; };
    x.onload = () => { x.outcome = "load"; x.durationMs = now - t0; };
    x.onerror = () => { x.outcome = "error"; x.durationMs = now - t0; };
    x.ontimeout = () => { x.outcome = "timeout"; x.durationMs = now - t0; };
    x.onabort = () => { x.outcome = "abort"; x.durationMs = now - t0; };
    x.send();
    return x;
  }

  return { sandbox, api: sandbox.BiliAccelerator, fetches, xhrs, video, doc, post, advance, initSession, requestFragment, now: () => now };
}

function bytesMatch(buffer, from) {
  const view = new Uint8Array(buffer);
  for (let i = 0; i < view.length; i += 1) {
    if (view[i] !== (from + i) % 251) return "mismatch at " + i;
  }
  return true;
}

test("multi-source v2: unsplit fast fragment completes cleanly with ZERO AbortController.abort() calls", async () => {
  const env = createStreamingEnv({
    bufferAheadS: 45,
    hosts: {
      [COSOV]: { ttfbMs: 40, rateMbps: 25, status: 206 },
      [AKAM]: { ttfbMs: 50, rateMbps: 25, status: 206 },
      [ALI]: { ttfbMs: 250, rateMbps: 25, status: 206 }
    }
  });
  env.initSession({ bandwidth: 12000000 });
  // 6 MB 4K fragment on healthy 25 Mbps host with 45 s buffer: stays single-host, zero aborts!
  const x = env.requestFragment(cosovUrl, 1000000, 6 * MB);
  await env.advance(3000);
  assert.equal(x.outcome, "load");
  assert.equal(bytesMatch(x.response, 1000000), true);
  assert.equal(env.fetches.length, 1, "no unnecessary helpers on deep-buffer fast 4K fragment");
  assert.equal(env.fetches[0].aborted, false, "completed unsplit fetch must not call ctl.abort()");
  const diag = env.api.getDiagnostics();
  assert.equal(diag.session.multi.helped, 0);
  assert.equal(diag.session.multi.splits, 0);
  assert.ok(diag.session.hosts[COSOV].firstByteMs > 0, "TTFB is recorded for multi-source requests");
});

test("multi-source v2: slow trickling straggler (0.15 Mbps) is rescued by tail hedging instead of timing out", async () => {
  const env = createStreamingEnv({
    bufferAheadS: 1,
    hosts: {
      [COSOV]: { ttfbMs: 50, rateMbps: 0.15, status: 206, chunkSize: 4096 },
      [AKAM]: { ttfbMs: 120, rateMbps: 35, status: 206 },
      [ALI]: { ttfbMs: 200, rateMbps: 35, status: 206 }
    }
  });
  env.initSession({ bandwidth: 6000000 });
  const x = env.requestFragment(cosovUrl, 2000000, 2 * MB);
  await env.advance(2500);
  assert.equal(x.outcome, "load", "completes instead of hitting 10 s xhr.timeout");
  assert.ok(x.durationMs < 2000, "finished quickly via batch split + tail hedge: " + x.durationMs + " ms");
  assert.equal(bytesMatch(x.response, 2000000), true);
  const multi = env.api.getDiagnostics().session.multi;
  assert.ok(multi.hedges >= 1, "tail hedge rescued the < 256 KB trickling tail");
});

test("multi-source v2: mid-stream cache cliff (40 Mbps burst then stall) triggers rescue via idle-gap / recent rate", async () => {
  const env = createStreamingEnv({
    bufferAheadS: 2,
    hosts: {
      // Bursts 512 KB at 40 Mbps then freezes completely!
      [COSOV]: { ttfbMs: 40, rateMbps: 40, stallAfterBytes: 512 * 1024, status: 206 },
      [AKAM]: { ttfbMs: 100, rateMbps: 30, status: 206 },
      [ALI]: { ttfbMs: 180, rateMbps: 30, status: 206 }
    }
  });
  env.initSession({ bandwidth: 6000000 });
  const x = env.requestFragment(cosovUrl, 3000000, 2 * MB);
  await env.advance(2000);
  assert.equal(x.outcome, "load");
  assert.ok(x.durationMs < 1500, "detected mid-stream cliff in ~450 ms and finished fast: " + x.durationMs + " ms");
  assert.equal(bytesMatch(x.response, 3000000), true);
});

test("multi-source v2: low-buffer silent primary front-hedges at 700 ms to beat dash.js 2.05 s abort deadline", async () => {
  const env = createStreamingEnv({
    bufferAheadS: 1,
    hosts: {
      [COSOV]: { stall: true },
      [AKAM]: { ttfbMs: 1200, rateMbps: 25, status: 206 },
      [ALI]: { ttfbMs: 1250, rateMbps: 25, status: 206 }
    }
  });
  env.initSession({ bandwidth: 6000000 });
  const x = env.requestFragment(cosovUrl, 4000000, 2 * MB);
  await env.advance(3000);
  assert.equal(x.outcome, "load");
  assert.ok(x.firstProgressAt < 2050, "first byte arrived before dash.js 2.05 s abort: " + x.firstProgressAt + " ms");
  assert.ok(x.durationMs < 2600, "front-hedge finished in one parallel wave: " + x.durationMs + " ms");
  assert.equal(bytesMatch(x.response, 4000000), true);
});

test("multi-source v2: player 2.05 s zero-byte abort marks slot failed and records primary failure", async () => {
  const env = createStreamingEnv({
    bufferAheadS: 1,
    hosts: {
      [COSOV]: { stall: true },
      [AKAM]: { stall: true },
      [ALI]: { stall: true },
      [TFHW]: { stall: true }
    }
  });
  env.initSession({ bandwidth: 6000000 });
  const x = env.requestFragment(cosovUrl, 4000000, 2 * MB);
  await env.advance(2050);
  x.abort();
  assert.equal(x.outcome, "abort");
  const diag = env.api.getDiagnostics();
  assert.equal(diag.session.multi.playerAborts, 1);
  assert.ok(diag.session.hosts[COSOV].errors >= 1, "primary hang recorded as host error");
  // Immediate player retry of the same range bypasses multi-source (no infinite abort loop).
  const retry = env.requestFragment(cosovUrl, 4000000, 2 * MB);
  assert.ok(retry.sentAt !== undefined, "retry goes out as normal XHR");
});

test("multi-source v2: unknown total + hung primary retires primary once and lets a helper learn total instead of 9.6 s crash", async () => {
  const env = createStreamingEnv({
    bufferAheadS: 1,
    hosts: {
      [COSOV]: { stall: true },
      [AKAM]: { ttfbMs: 100, rateMbps: 30, status: 206 },
      [ALI]: { ttfbMs: 150, rateMbps: 30, status: 206 }
    }
  });
  env.initSession({ sizeUnknown: true });
  const x = env.requestFragment(cosovUrl, 0, 2 * MB);
  await env.advance(4500);
  assert.equal(x.outcome, "load", "recovered instead of looping 9.6 s and erroring");
  assert.equal(bytesMatch(x.response, 0), true);
  assert.equal(env.fetches.filter((f) => f.host === COSOV).length, 1, "did not retry hung primary 3 times");
});

test("multi-source v2: pure PCDN playurl (empty rep.issued) still uses swapHost multi-source on rewritten UPOS URL", async () => {
  const pcdnUrl = "https://node-7.edge.mountaintoys.cn:4830" + FILE + "?os=mcdn&upsig=aa";
  const env = createStreamingEnv({
    bufferAheadS: 1,
    config: { multiSource: true, mainlandOnly: true },
    hosts: {
      [ALI]: { stall: true },
      [TFHW]: { ttfbMs: 80, rateMbps: 30, status: 206 },
      [COS]: { ttfbMs: 100, rateMbps: 30, status: 206 }
    }
  });
  env.initSession({
    videoEntry: { id: 80, bandwidth: 4000000, codecs: "avc1", baseUrl: pcdnUrl, backupUrl: [] },
    initUrl: "https://" + ALI + FILE + "?os=mcdn&upsig=aa"
  });
  const x = env.requestFragment(pcdnUrl, 1000000, 2 * MB);
  await env.advance(2000);
  assert.equal(x.outcome, "load", "rescued even though playurl had only PCDN URLs");
  assert.equal(bytesMatch(x.response, 1000000), true);
  assert.ok(env.fetches.some((f) => f.host !== ALI), "helpers joined via swapHost");
});

test("multi-source v2: background tab passes through to native XHR", () => {
  const env = createStreamingEnv({ hidden: true });
  env.initSession();
  const x = env.requestFragment(cosovUrl, 1000000, 2 * MB);
  assert.ok(x.sentAt !== undefined, "hidden tab skips multiSend and uses native XHR");
  assert.equal(env.fetches.length, 0);
});

test("multi-source v2: dynamic backup pool replaces a dead active source mid-fragment", async () => {
  const env = createStreamingEnv({
    bufferAheadS: 1,
    hosts: {
      [COSOV]: { status: 503, ttfbMs: 30 },
      [AKAM]: { status: 503, ttfbMs: 30 },
      [ALI]: { status: 503, ttfbMs: 30 },
      // 4th reserve source from backupPool saves the fragment!
      [TFHW]: { status: 206, ttfbMs: 80, rateMbps: 30 }
    }
  });
  env.initSession();
  const x = env.requestFragment(cosovUrl, 0, 2 * MB);
  await env.advance(1500);
  assert.equal(x.outcome, "load");
  assert.equal(bytesMatch(x.response, 0), true);
  assert.ok(env.fetches.some((f) => f.host === TFHW), "4th reserve host stepped in from backupPool");
});

test("multi-source v2: two UPOS 403 responses (expired signature) fail fast without burning backup pool", async () => {
  const env = createStreamingEnv({
    bufferAheadS: 1,
    config: { multiSource: true, mainlandOnly: true },
    hosts: {
      [ALI]: { status: 403, ttfbMs: 30 },
      [TFHW]: { status: 403, ttfbMs: 30 },
      [COS]: { status: 403, ttfbMs: 30 },
      [HW]: { status: 206, ttfbMs: 50, rateMbps: 30 }
    }
  });
  env.initSession({
    videoEntry: {
      id: 80, bandwidth: 4000000, codecs: "avc1",
      baseUrl: "https://" + ALI + FILE + "?os=ali&upsig=expired",
      backupUrl: ["https://" + TFHW + FILE + "?os=hw&upsig=expired"]
    },
    initUrl: "https://" + ALI + FILE + "?os=ali&upsig=expired"
  });
  const x = env.requestFragment("https://" + ALI + FILE + "?os=ali&upsig=expired", 0, 2 * MB);
  await env.advance(500);
  assert.equal(x.outcome, "error");
  assert.equal(env.fetches.some((f) => f.host === HW), false, "failed fast without tapping backup pool");
});

test("multi-source v2: extension CDN cache-miss verdict triggers helpers earlier and counts in host cache stats", async () => {
  const env = createStreamingEnv({
    bufferAheadS: 10, // normal buffer -> default no-byte wait is 1000 ms, miss shortens to 500 ms!
    hosts: {
      [COSOV]: { ttfbMs: 900, rateMbps: 1, status: 206 },
      [AKAM]: { ttfbMs: 80, rateMbps: 30, status: 206 },
      [ALI]: { ttfbMs: 120, rateMbps: 30, status: 206 }
    }
  });
  env.initSession();
  const x = env.requestFragment(cosovUrl, 0, 2 * MB);
  await env.advance(50);
  env.post({ __biliAccel: "cache", url: cosovUrl, verdict: "miss" });
  await env.advance(550); // t = 600 ms (< 1000 ms normal wait, > 500 ms miss wait)
  assert.ok(env.fetches.some((f) => f.host !== COSOV), "cache miss escalated helpers before 1000 ms");
  await env.advance(1000);
  assert.equal(x.outcome, "load");
  const cache = env.api.getDiagnostics().session.hosts[COSOV].cache;
  assert.equal(JSON.stringify(cache), JSON.stringify({ hit: 0, miss: 1 }), "cache verdict recorded on multi-source host stats");
});

test("multi-source v2: adaptive proactive aggregation activates when all hosts are throttled below bitrate, and steps back on deep buffer", async () => {
  // Evening peak 4K (15 Mbps): every single UPOS host capped at 6 Mbps.
  const env = createStreamingEnv({
    bufferAheadS: 4,
    defaultHost: { ttfbMs: 120, rateMbps: 6, status: 206 },
    hosts: {
      [COSOV]: { ttfbMs: 60, rateMbps: 6, status: 206 },
      [AKAM]: { ttfbMs: 80, rateMbps: 6, status: 206 },
      [ALI]: { ttfbMs: 120, rateMbps: 6, status: 206 }
    }
  });
  env.initSession({ bandwidth: 15000000 });

  // Fragment 1 & 2 (reactive): all hosts ~6 Mbps, parallel delivery beats 6 Mbps by >1.15x,
  // no single host beats 1.2 * 15 Mbps -> auto-upgrades to proactive aggregate mode!
  const f1 = env.requestFragment(cosovUrl, 0, 3 * MB);
  await env.advance(4000);
  assert.equal(f1.outcome, "load");
  assert.equal(env.api.getDiagnostics().session.multi.mode, "reactive");

  const f2 = env.requestFragment(cosovUrl, 3 * MB, 3 * MB);
  await env.advance(4000);
  assert.equal(f2.outcome, "load");
  assert.equal(env.api.getDiagnostics().session.multi.mode, "aggregate",
    "upgraded to proactive aggregate mode after 2 throttled fragments");

  // Fragment 3 runs proactively from t = 0: all 3 hosts launch immediately with 0 aborts and >15 Mbps!
  const beforeFetches = env.fetches.length;
  const f3 = env.requestFragment(cosovUrl, 6 * MB, 3 * MB);
  const launchedAtT0 = env.fetches.slice(beforeFetches);
  assert.equal(launchedAtT0.length, 3, "all 3 hosts launched immediately at t = 0");
  await env.advance(3000);
  assert.equal(f3.outcome, "load");
  assert.equal(bytesMatch(f3.response, 6 * MB), true);
  assert.ok(launchedAtT0.every((f) => !f.aborted), "zero RST_STREAM aborts on static weighted pre-split");
  const aggMbps = (3 * MB * 8) / (f3.durationMs * 1000);
  assert.ok(aggMbps > 14, "aggregated throughput carries 4K stream: " + aggMbps.toFixed(1) + " Mbps");
  assert.equal(env.api.getDiagnostics().session.multi.aggFragments, 1);

  // Now simulate buffer becoming deep (>= 40 s): smoothly drops back to single-host reactive mode.
  env.video.ahead = 45;
  const beforeDeep = env.fetches.length;
  const f4 = env.requestFragment(cosovUrl, 9 * MB, 3 * MB);
  assert.equal(env.fetches.slice(beforeDeep).length, 1, "started f4 as single-host reactive at t = 0");
  await env.advance(6000);
  assert.equal(f4.outcome, "load");
  assert.equal(env.api.getDiagnostics().session.multi.mode, "reactive",
    "exited aggregate mode automatically once buffer grew deep");
});

test("multi-source v2: last-mile saturation detector exits aggregate mode when client ISP caps total throughput", async () => {
  // First establish aggregate mode, then apply a shared client cap so aggregate gain < 1.15x.
  const cfg = {
    bufferAheadS: 4,
    clientCapMbps: 0,
    defaultHost: { ttfbMs: 80, rateMbps: 6, status: 206 },
    hosts: {
      [COSOV]: { ttfbMs: 50, rateMbps: 6, status: 206 },
      [AKAM]: { ttfbMs: 60, rateMbps: 6, status: 206 },
      [ALI]: { ttfbMs: 80, rateMbps: 6, status: 206 }
    }
  };
  const env = createStreamingEnv(cfg);
  env.initSession({ bandwidth: 15000000 });

  // 2 fragments without client cap -> enters aggregate mode (baseline ~6 Mbps).
  for (let i = 0; i < 2; i += 1) {
    const f = env.requestFragment(cosovUrl, i * 3 * MB, 3 * MB);
    await env.advance(4000);
    assert.equal(f.outcome, "load");
  }
  assert.equal(env.api.getDiagnostics().session.multi.mode, "aggregate");

  // Now impose a 6 Mbps local Wi-Fi cap: 3 hosts share 6 Mbps total (< 1.15x baseline) for 2 fragments.
  cfg.clientCapMbps = 6;
  for (let i = 2; i < 4; i += 1) {
    const f = env.requestFragment(cosovUrl, i * 3 * MB, 3 * MB);
    await env.advance(6000);
    assert.equal(f.outcome, "load");
  }
  assert.equal(env.api.getDiagnostics().session.multi.mode, "reactive",
    "exited aggregate mode after 2 low-gain fragments under local bandwidth cap");
});

test("multi-source v2: engineTick does not launch a duplicate shortfall race while a multi-source fragment is in flight", async () => {
  const env = createStreamingEnv({
    bufferAheadS: 5,
    defaultHost: { ttfbMs: 80, rateMbps: 3.5, status: 206 },
    hosts: {
      [COSOV]: { ttfbMs: 50, rateMbps: 3.5, status: 206 },
      [AKAM]: { ttfbMs: 80, rateMbps: 3.5, status: 206 },
      [ALI]: { ttfbMs: 100, rateMbps: 3.5, status: 206 }
    }
  });
  env.initSession({ bandwidth: 6000000 });
  // Deliver > 4 MB slowly via multi-source so COSOV's hostStats meets shortfall bytes.
  for (let i = 0; i < 3; i += 1) {
    const f = env.requestFragment(cosovUrl, i * 2 * MB, 2 * MB);
    await env.advance(4000);
    assert.equal(f.outcome, "load");
  }
  const racesBefore = env.api.getDiagnostics().counters.races;
  // Start a new multi-source fragment and tick while it is in flight.
  const active = env.requestFragment(cosovUrl, 6 * MB, 2 * MB);
  await env.advance(1000);
  assert.equal(env.api.getDiagnostics().counters.races, racesBefore,
    "no duplicate shortfall race started while multiSend is already active");
  await env.advance(3000);
  assert.equal(active.outcome, "load");
});

test("multi-source v2: panel stays transparent on single-host fragments and only shows multi-line note when parallel download actually runs", async () => {
  // Load with minimal UI DOM so we can inspect #ba-note directly.
  const nodes = new Map();
  function makeEl(tag) {
    let elId = "";
    const classes = new Set();
    const children = [];
    const el = {
      tagName: String(tag).toUpperCase(),
      get id() { return elId; },
      set id(v) { elId = String(v || ""); if (elId) nodes.set(elId, el); },
      className: "", textContent: "", innerHTML: "", value: "", checked: false, hidden: false, disabled: false,
      dataset: {}, style: { setProperty() {} }, children,
      get firstChild() { return children[0] || null; },
      classList: {
        add(c) { classes.add(c); }, remove(c) { classes.delete(c); },
        contains(c) { return classes.has(c); }, toggle(c) { return classes.has(c); }
      },
      appendChild(c) { children.push(c); if (c && c.id) nodes.set(c.id, c); return c; },
      removeChild(c) { const i = children.indexOf(c); if (i !== -1) children.splice(i, 1); return c; },
      addEventListener() {}, removeEventListener() {}, setAttribute() {}, getAttribute() { return null; },
      querySelector(sel) {
        if (sel === "input") return children.find((c) => c.tagName === "INPUT") ||
          children.map((c) => c.querySelector && c.querySelector("input")).find(Boolean) || null;
        return null;
      },
      querySelectorAll() { return []; },
      getElementById(id) { return nodes.get(id) || null; },
      attachShadow() { el.shadowRoot = makeEl("shadow"); return el.shadowRoot; }
    };
    return el;
  }

  const env = createStreamingEnv({
    bufferAheadS: 30,
    hosts: {
      [COSOV]: { ttfbMs: 40, rateMbps: 40, status: 206 },
      [AKAM]: { ttfbMs: 80, rateMbps: 40, status: 206 },
      [ALI]: { ttfbMs: 120, rateMbps: 40, status: 206 }
    }
  });
  // Attach UI host into the existing sandbox document by loading a UI-enabled env directly.
  const src = [
    fs.readFileSync(path.join(__dirname, "../src/core/rewrite.js"), "utf8"),
    fs.readFileSync(path.join(__dirname, "../src/core/routing.js"), "utf8"),
    pageModule.readPageSource()
  ].join("\n");
  let now = 1000, seq = 1;
  const timers = [];
  const setTimeoutF = (cb, ms) => { const id = seq++; timers.push({ id, cb, at: now + Math.max(0, ms || 0), every: 0 }); return id; };
  const setIntervalF = (cb, ms) => { const id = seq++; timers.push({ id, cb, at: now + ms, every: ms }); return id; };
  const clearF = (id) => { const i = timers.findIndex((t) => t.id === id); if (i !== -1) timers.splice(i, 1); };
  let slowMode = false;

  class UIXHR {
    constructor() { this.readyState = 0; this.status = 0; this.listeners = {}; this.headers = {}; this.timeout = 10000; this.responseType = ""; }
    open(m, u) { this.url = String(u); this.readyState = 1; }
    setRequestHeader(k, v) { this.headers[String(k).toLowerCase()] = v; }
    send() {}
    addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); }
    getAllResponseHeaders() { return "content-range: bytes 0-999/" + FILE_TOTAL + "\r\n"; }
    getResponseHeader() { return "bytes 0-999/" + FILE_TOTAL; }
    dispatchEvent(ev) {
      (this.listeners[ev.type] || []).slice().forEach((fn) => fn.call(this, ev));
      if (typeof this["on" + ev.type] === "function") this["on" + ev.type](ev);
      return true;
    }
    finish(st, loaded) { this.readyState = 4; this.status = st; this.dispatchEvent({ type: "load", loaded }); this.dispatchEvent({ type: "loadend", loaded }); }
  }

  function uiFetch(url, init) {
    const host = new URL(url).host;
    const range = /bytes=(\d+)-(\d+)/.exec(init.headers.Range);
    const from = Number(range[1]), to = Number(range[2]), bytes = to - from + 1;
    const delay = host === COSOV ? (slowMode ? 2500 : 40) : 60;
    return new Promise((resolve, reject) => {
      const id = setTimeoutF(() => {
        let sent = false;
        resolve({
          status: 206,
          headers: { get: (k) => String(k).toLowerCase() === "content-range" ? "bytes " + from + "-" + to + "/" + FILE_TOTAL : "video/mp4" },
          body: { getReader: () => ({ read: () => Promise.resolve(sent ? { done: true } : (sent = true, { done: false, value: new Uint8Array(bytes) })), cancel() {} }) }
        });
      }, delay);
      init.signal.addEventListener("abort", () => { clearF(id); reject(new Error("aborted")); });
    });
  }

  const video = { paused: false, ended: false, readyState: 4, currentTime: 0, buffered: { length: 1, start: () => 0, end: () => 2 }, addEventListener() {} };
  const store = new Map();
  const rootEl = makeEl("html");
  const sb = {
    JSON: { parse: JSON.parse, stringify: JSON.stringify },
    URL, Date, WeakSet, Map, Headers, Response, Request, Promise, Intl, Uint8Array, AbortController,
    Event: class { constructor(t) { this.type = t; } },
    ProgressEvent: class { constructor(t, i) { this.type = t; Object.assign(this, i || {}); } },
    Math: Object.assign(Object.create(Math), { random: () => 0.99 }),
    performance: { now: () => now },
    XMLHttpRequest: UIXHR, fetch: uiFetch,
    navigator: { language: "en-US", clipboard: { writeText() {} } },
    console: { info() {}, warn() {}, error() {} },
    localStorage: { getItem: (k) => store.get(k) || null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), key: () => null, length: 0 },
    location: { href: "https://www.bilibili.com/video/BV1ui/", pathname: "/video/BV1ui/", hostname: "www.bilibili.com", reload() {} },
    document: { readyState: "complete", hidden: false, documentElement: rootEl, head: makeEl("head"), body: makeEl("body"), addEventListener() {}, getElementById: (id) => nodes.get(id) || null, querySelector: (s) => (s === "video" ? video : null), createElement: makeEl },
    setTimeout: setTimeoutF, clearTimeout: clearF, setInterval: setIntervalF, clearInterval: clearF,
    addEventListener() {}
  };
  sb.globalThis = sb; sb.window = sb;
  vm.runInNewContext(src, sb);
  sb.BiliAccelerator.setConfig({ multiSource: true, lang: "en" });
  sb.JSON.parse(JSON.stringify({ code: 0, data: { dash: { video: [{ id: 120, bandwidth: 6000000, baseUrl: cosovUrl, backupUrl: [akamUrl] }] } } }));
  const initX = new sb.XMLHttpRequest(); initX.open("GET", cosovUrl); initX.responseType = "arraybuffer"; initX.setRequestHeader("Range", "bytes=0-999"); initX.send(); initX.finish(206, 1000);

  async function adv(ms) {
    const until = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const t = timers[0];
      if (!t || t.at > until) break;
      now = t.at;
      if (t.every) t.at += t.every; else timers.shift();
      t.cb();
      for (let i = 0; i < 6; i += 1) await new Promise((r) => setImmediate(r));
    }
    now = until;
  }

  // 1) Fast single-host fragment: panel shows normal server label (zero perception).
  const f1 = new sb.XMLHttpRequest(); f1.open("GET", cosovUrl); f1.responseType = "arraybuffer"; f1.setRequestHeader("Range", "bytes=1000-" + (1000 + MB - 1)); f1.send();
  await adv(600);
  const noteEl = nodes.get("ba-note");
  assert.equal(noteEl.textContent, "Native server · Overseas · Tencent Cloud",
    "healthy single-host fragment does not claim multi-server download");

  // 2) Slow fragment where helpers actually rescue: panel accurately shows multi-server download.
  slowMode = true;
  const f2 = new sb.XMLHttpRequest(); f2.open("GET", cosovUrl); f2.responseType = "arraybuffer"; f2.setRequestHeader("Range", "bytes=" + (1000 + MB) + "-" + (1000 + 2 * MB - 1)); f2.send();
  await adv(1500);
  assert.match(noteEl.textContent, /^Downloading from \d+ servers at once$/,
    "shows multi-server note only when helpers actually participated: " + noteEl.textContent);
});
