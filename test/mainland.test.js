const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const core = require("../src/core/rewrite");
const routing = require("../src/core/routing");

const COSOV = "upos-sz-mirrorcosov.bilivideo.com";
const ALIOV = "upos-sz-mirroraliov.bilivideo.com";
const HWOV = "upos-sz-mirrorhwov.bilivideo.com";
const AKAM = "upos-hz-mirrorakam.akamaized.net";
const ALI = "upos-sz-mirrorali.bilivideo.com";
const HW = "upos-sz-mirrorhw.bilivideo.com";
const COS = "upos-sz-mirrorcos.bilivideo.com";
const ESTGOSS = "upos-sz-estgoss.bilivideo.com";
const MIRRORBD = "upos-sz-mirrorbd.bilivideo.com";
const PCDN = "b-baaaa8h08oq0s5p0dxda8534w.edge.mountaintoys.cn:4483";
const FILE = "/upgcxcode/05/16/44554912417/44554912417-1-30080.m4s";
const AUDIO = "/upgcxcode/05/16/44554912417/44554912417-1-30280.m4s";
const DOLBY = "/upgcxcode/05/16/44554912417/44554912417-1-30250.m4s";
const FLAC = "/upgcxcode/05/16/44554912417/44554912417-1-30251.m4s";

function loadPage(opts) {
  const o = opts || {};
  const src = [
    fs.readFileSync(path.join(__dirname, "../src/core/rewrite.js"), "utf8"),
    fs.readFileSync(path.join(__dirname, "../src/core/routing.js"), "utf8"),
    require("../src/page").readPageSource()
  ].join("\n");
  let now = 1000;
  let seq = 1;
  const timers = [];
  const setTimeoutF = (cb, ms) => { const id = seq++; timers.push({ id, cb, at: now + (ms || 0), every: 0 }); return id; };
  const setIntervalF = (cb, ms) => { const id = seq++; timers.push({ id, cb, at: now + ms, every: ms }); return id; };
  const clearF = (id) => { const i = timers.findIndex((t) => t.id === id); if (i !== -1) timers.splice(i, 1); };

  const xhrs = [];
  class FakeXHR {
    constructor() {
      this.readyState = 0;
      this.status = 0;
      this.listeners = {};
      this.headers = {};
      this.timeout = 0;
      xhrs.push(this);
    }
    open(method, url) { this.method = method; this.url = String(url); this.readyState = 1; }
    setRequestHeader(k, v) { this.headers[String(k).toLowerCase()] = v; }
    send() { this.sentAt = now; }
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
    getResponseHeader(name) {
      if (String(name).toLowerCase() === "content-range") {
        const m = /bytes=(\d+)-(\d+)/.exec(this.headers.range || "");
        return m && this.status === 206 ? "bytes " + m[1] + "-" + m[2] + "/78081346" : null;
      }
      return "video/mp4";
    }
    dispatchEvent(ev) {
      (this.listeners[ev.type] || []).slice().forEach((fn) => fn.call(this, ev));
      const handler = this["on" + ev.type];
      if (typeof handler === "function") handler.call(this, ev);
      return true;
    }
    emit(type, loaded) {
      const ev = { type, loaded: loaded || 0 };
      (this.listeners[type] || []).slice().forEach((fn) => fn.call(this, ev));
      const handler = this["on" + type];
      if (typeof handler === "function") handler.call(this, ev);
    }
    progress(loaded) { this.readyState = 3; this.emit("progress", loaded); }
    finish(status, loaded) { this.readyState = 4; this.status = status; this.emit("load", loaded); this.emit("loadend", loaded); }
    abort() { this.readyState = 0; }
  }

  const fetches = [];
  const race = o.race || {};
  function fakeFetch(url, init) {
    const host = new URL(url).host;
    const spec = race[host] || { ms: 400, status: 206 };
    const range = /bytes=(\d+)-(\d+)/.exec((init && init.headers && init.headers.Range) || "");
    const from = range ? Number(range[1]) : 0;
    const bytes = range ? Number(range[2]) - from + 1 : 0;
    fetches.push({ url, host, init });
    return new Promise((resolve, reject) => {
      const id = setTimeoutF(() => {
        let sent = false;
        resolve({
          status: spec.status,
          headers: { get: () => "video/mp4" },
          body: {
            getReader: () => ({
              read: () => Promise.resolve(sent ? { done: true } : (sent = true, { done: false, value: new Uint8Array(bytes) })),
              cancel() {}
            })
          }
        });
      }, spec.ms);
      if (init && init.signal) {
        init.signal.addEventListener("abort", () => { clearF(id); reject(new Error("aborted")); });
      }
    });
  }

  const video = {
    paused: false, ended: false, readyState: 1, currentTime: 0, ahead: 0,
    get buffered() {
      const v = this;
      return { length: v.ahead > 0 ? 1 : 0, start: () => v.currentTime, end: () => v.currentTime + v.ahead };
    },
    addEventListener() {}
  };
  const store = new Map();
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    key: (i) => Array.from(store.keys())[i] || null,
    get length() { return store.size; }
  };
  const math = Object.create(Math);
  math.random = typeof o.random === "function" ? o.random : () => 0.99;
  const sandbox = {
    JSON: { parse: JSON.parse, stringify: JSON.stringify },
    URL, Date, WeakSet, Map, Headers, Response, Request, Promise, Intl, Uint8Array, AbortController,
    Event: class { constructor(type) { this.type = type; } },
    ProgressEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init || {}); } },
    Math: math,
    performance: { now: () => now },
    XMLHttpRequest: FakeXHR,
    fetch: fakeFetch,
    navigator: { language: "zh-CN", clipboard: { writeText() {} } },
    console: { info() {}, warn() {}, error() {} },
    localStorage,
    location: { href: "https://www.bilibili.com/video/BV1mSUez2Epe/", pathname: "/video/BV1mSUez2Epe/", hostname: "www.bilibili.com", reload() {} },
    document: {
      readyState: "complete", hidden: false, documentElement: null, head: null,
      addEventListener() {}, getElementById: () => null,
      querySelector: (sel) => (sel === "video" ? video : null), createElement: () => ({})
    },
    setTimeout: setTimeoutF, clearTimeout: clearF,
    setInterval: setIntervalF, clearInterval: clearF
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  sandbox.addEventListener = () => {};
  vm.runInNewContext(src, sandbox);
  if (o.config) {
    sandbox.BiliAccelerator.setConfig(o.config);
  }

  async function flush() {
    for (let i = 0; i < 8; i += 1) {
      await new Promise((r) => setImmediate(r));
    }
  }
  async function advance(ms) {
    const until = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const t = timers[0];
      if (!t || t.at > until) break;
      now = t.at;
      if (t.every) { t.at += t.every; } else { timers.shift(); }
      t.cb();
      await flush();
    }
    now = until;
    await flush();
  }
  function playerRequest(url, range) {
    const x = new sandbox.XMLHttpRequest();
    x.open("GET", url, true);
    x.responseType = "arraybuffer";
    x.setRequestHeader("Range", "bytes=" + range);
    x.send();
    return x;
  }

  return {
    sandbox, api: sandbox.BiliAccelerator, xhrs, fetches, video, advance, playerRequest,
    parse: (payload) => sandbox.JSON.parse(JSON.stringify(payload))
  };
}

test("core mainlandOnly switches PCDN fallback off overseas mirrors and filters candidate pool", () => {
  assert.equal(core.isOverseasHost(COSOV), true);
  assert.equal(core.isOverseasHost(ALIOV), true);
  assert.equal(core.isOverseasHost(AKAM), true);
  assert.equal(core.isOverseasHost(ALI), false);
  assert.equal(core.isOverseasHost(ESTGOSS), false);

  const pcdn = "https://" + PCDN + FILE + "?os=mcdn";
  const stock = core.rewriteUrlDetail(pcdn, {});
  assert.equal(stock.targetHost, core.DEFAULT_CONFIG.pcdnHost);

  const mainland = core.rewriteUrlDetail(pcdn, { mainlandOnly: true });
  assert.equal(mainland.targetHost, core.MAINLAND_DEFAULT_HOST);

  // Explicit mainland or custom fixed host stays untouched under mainlandOnly.
  const custom = core.rewriteUrlDetail(pcdn, { mainlandOnly: true, pcdnHost: HW });
  assert.equal(custom.targetHost, HW);
  const customDomain = core.rewriteUrlDetail(pcdn, { mainlandOnly: true, pcdnHost: "cdn.example.com" });
  assert.equal(customDomain.targetHost, "cdn.example.com");

  const filtered = core.filterCandidatePool(core.CANDIDATE_POOL, true);
  assert.ok(filtered.length > 0);
  assert.equal(filtered.some((h) => core.isOverseasHost(h)), false);
  assert.ok(filtered.includes(ALI));
});

test("routing recognizes mainland estg/backup/baidu UPOS hosts and detects mainland sessions", () => {
  assert.deepEqual(routing.describeHost(ESTGOSS), { region: "mainland", vendor: "alibaba", id: "estgoss" });
  assert.deepEqual(routing.describeHost("upos-sz-estgcos.bilivideo.com"), { region: "mainland", vendor: "tencent", id: "estgcos" });
  assert.deepEqual(routing.describeHost("upos-sz-estghw.bilivideo.com"), { region: "mainland", vendor: "huawei", id: "estghw" });
  assert.deepEqual(routing.describeHost(MIRRORBD), { region: "mainland", vendor: "baidu", id: "bd" });
  assert.deepEqual(routing.describeHost("upos-sz-mirrorbdb.bilivideo.com"), { region: "mainland", vendor: "baidu", id: "bdb" });
  assert.deepEqual(routing.describeHost("upos-sz-mirrorcosb.bilivideo.com"), { region: "mainland", vendor: "tencent", id: "cosb" });
  assert.deepEqual(routing.describeHost("upos-sz-mirrorhwb.bilivideo.com"), { region: "mainland", vendor: "huawei", id: "hwb" });

  const mainlandTable = routing.buildTable({
    data: {
      dash: {
        video: [{ id: 80, bandwidth: 2000000, baseUrl: "https://" + ESTGOSS + FILE + "?os=bcache", backupUrl: ["https://" + COS + FILE + "?os=cos"] }]
      }
    }
  });
  assert.equal(routing.sessionRegion(mainlandTable), "mainland");
  assert.equal(routing.isMainlandSession(mainlandTable), true);

  const overseasTable = routing.buildTable({
    data: {
      dash: {
        video: [{ id: 80, bandwidth: 2000000, baseUrl: "https://" + COSOV + FILE + "?os=cosovbv", backupUrl: ["https://" + AKAM + FILE + "?os=akam"] }]
      }
    }
  });
  assert.equal(routing.sessionRegion(overseasTable), "overseas");
  assert.equal(routing.isMainlandSession(overseasTable), false);

  const rep = mainlandTable.reps["44554912417-1-30080.m4s"];
  const mainlandCandidates = routing.candidatesFor(rep, core.CANDIDATE_POOL, { mainlandOnly: true });
  assert.equal(mainlandCandidates.some((h) => routing.describeHost(h).region === "overseas"), false);
  assert.ok(mainlandCandidates.includes(ESTGOSS) && mainlandCandidates.includes(ALI));
});

test("promoteIssued promotes official UPOS backups on dolby and flac audio tracks too", () => {
  const env = loadPage();
  const dolbyUpos = "https://" + ESTGOSS + DOLBY + "?os=bcache";
  const flacUpos = "https://" + MIRRORBD + FLAC + "?os=bd";
  const parsed = env.parse({
    data: {
      dash: {
        video: [{
          id: 80, bandwidth: 2500000,
          baseUrl: "https://" + PCDN + FILE + "?os=mcdn",
          backupUrl: ["https://" + ESTGOSS + FILE + "?os=bcache"]
        }],
        audio: [{
          id: 30280, bandwidth: 320000,
          baseUrl: "https://" + PCDN + AUDIO + "?os=mcdn",
          backupUrl: ["https://" + ESTGOSS + AUDIO + "?os=bcache"]
        }],
        dolby: {
          audio: [{
            id: 30250, bandwidth: 450000,
            baseUrl: "https://" + PCDN + DOLBY + "?os=mcdn",
            backupUrl: [dolbyUpos]
          }]
        },
        flac: {
          audio: {
            id: 30251, bandwidth: 900000,
            baseUrl: "https://" + PCDN + FLAC + "?os=mcdn",
            backupUrl: [flacUpos]
          }
        }
      }
    }
  });

  assert.equal(parsed.data.dash.dolby.audio[0].baseUrl, dolbyUpos);
  assert.equal(parsed.data.dash.flac.audio.baseUrl, flacUpos);
});

test("mainland playurl auto-detection routes PCDN fallbacks and races exclusively to mainland mirrors", async () => {
  // Force Math.random() < EXPLORE_RATE (0.2) so random exploration runs too —
  // overseas mirrors must still never be picked on a mainland session.
  const env = loadPage({
    random: () => 0.05,
    race: { [ALI]: { ms: 200, status: 206 }, [HW]: { ms: 300, status: 206 } }
  });
  const parsed = env.parse({
    data: {
      dash: {
        video: [
          {
            id: 80, bandwidth: 3750000,
            baseUrl: "https://" + PCDN + FILE + "?os=mcdn",
            backupUrl: ["https://" + ESTGOSS + FILE + "?os=bcache"]
          },
          {
            // A representation with NO UPOS backup: must fall back to MAINLAND_DEFAULT_HOST, not mirrorcosov.
            id: 64, bandwidth: 1800000,
            baseUrl: "https://" + PCDN + "/upgcxcode/05/16/44554912417/44554912417-1-30064.m4s?os=mcdn",
            backupUrl: []
          }
        ],
        audio: [{
          id: 30280, bandwidth: 320000,
          baseUrl: "https://" + ESTGOSS + AUDIO + "?os=bcache",
          backupUrl: []
        }]
      }
    }
  });

  assert.equal(new URL(parsed.data.dash.video[0].baseUrl).host, ESTGOSS, "promoted issued mainland backup");
  assert.equal(new URL(parsed.data.dash.video[1].baseUrl).host, core.MAINLAND_DEFAULT_HOST,
    "PCDN-only stream falls back to mainland mirror instead of overseas mirrorcosov");

  // A later direct PCDN XHR on the same page also falls back to MAINLAND_DEFAULT_HOST.
  const pcdnXhr = new env.sandbox.XMLHttpRequest();
  pcdnXhr.open("GET", "https://" + PCDN + "/upgcxcode/05/16/44554912417/44554912417-1-30032.m4s?os=mcdn");
  assert.equal(new URL(pcdnXhr.url).host, core.MAINLAND_DEFAULT_HOST);

  // Trigger a stuck-fragment race on the mainland session.
  const x = env.playerRequest("https://" + ESTGOSS + FILE + "?os=bcache", "2000000-3499999");
  await env.advance(100);
  x.progress(10000);
  await env.advance(600);
  x.progress(95000);
  await env.advance(300);

  assert.ok(env.fetches.length > 0, "race started");
  const overseasRaced = env.fetches.filter((f) => [COSOV, ALIOV, HWOV, AKAM].includes(f.host));
  assert.deepEqual(overseasRaced, [], "overseas mirrors are never raced on a mainland session");
});

test("explicit mainlandOnly protects PCDN-only payloads before any mainland UPOS host is seen", () => {
  const env = loadPage({ config: { mainlandOnly: true } });
  const parsed = env.parse({
    data: {
      dash: {
        video: [{
          id: 80, bandwidth: 2500000,
          baseUrl: "https://" + PCDN + FILE + "?os=mcdn",
          backupUrl: []
        }]
      }
    }
  });
  assert.equal(new URL(parsed.data.dash.video[0].baseUrl).host, core.MAINLAND_DEFAULT_HOST);
});
