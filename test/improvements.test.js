const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const core = require("../src/core/rewrite");
const pageModule = require("../src/page");
const pkg = require("../package.json");

const COSOV = "upos-sz-mirrorcosov.bilivideo.com";
const ALIOV = "upos-sz-mirroraliov.bilivideo.com";
const ALI = "upos-sz-mirrorali.bilivideo.com";
const HW = "upos-sz-mirrorhw.bilivideo.com";
const COS = "upos-sz-mirrorcos.bilivideo.com";
const PCDN = "b-baaaa8h08oq0s5p0dxda8534w.edge.mountaintoys.cn:4483";
const FILE1 = "/upgcxcode/05/16/44554912417/44554912417-1-30080.m4s";
const FILE2 = "/upgcxcode/05/16/99887766554/99887766554-1-30080.m4s";

function createStubDom() {
  const nodes = new Map();
  function makeElement(tagName) {
    const classes = new Set();
    const children = [];
    const listeners = new Map();
    const attributes = new Map();
    let elId = "";
    const el = {
      tagName: String(tagName || "DIV").toUpperCase(),
      get id() { return elId; },
      set id(v) {
        elId = String(v || "");
        if (elId) nodes.set(elId, el);
      },
      className: "",
      textContent: "",
      innerHTML: "",
      type: "",
      value: "",
      checked: false,
      disabled: false,
      hidden: false,
      dataset: {},
      style: { setProperty(k, v) { this[k] = v; } },
      children,
      get firstChild() { return children[0] || null; },
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        contains(c) { return classes.has(c); },
        toggle(c, force) {
          const next = force === undefined ? !classes.has(c) : !!force;
          if (next) classes.add(c); else classes.delete(c);
          return next;
        }
      },
      appendChild(child) {
        children.push(child);
        if (child && child.id) nodes.set(child.id, child);
        return child;
      },
      removeChild(child) {
        const idx = children.indexOf(child);
        if (idx !== -1) children.splice(idx, 1);
        return child;
      },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const list = listeners.get(type);
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx !== -1) list.splice(idx, 1);
      },
      dispatch(type, ev) {
        (listeners.get(type) || []).slice().forEach((fn) => fn(ev || { type, target: el }));
      },
      setAttribute(k, v) { attributes.set(k, String(v)); },
      getAttribute(k) { return attributes.has(k) ? attributes.get(k) : null; },
      querySelector(sel) {
        if (sel.startsWith("#")) return nodes.get(sel.slice(1)) || null;
        if (sel === "input") return children.find((c) => c.tagName === "INPUT") ||
          children.map((c) => c.querySelector && c.querySelector("input")).find(Boolean) || null;
        if (sel === ".ba-panel.open") {
          const p = nodes.get("bili-accelerator-panel");
          return p && p.classList.contains("open") ? p : null;
        }
        return null;
      },
      querySelectorAll() { return []; },
      getElementById(id) { return nodes.get(id) || null; },
      getBoundingClientRect() { return { left: 100, top: 100, right: 140, bottom: 140, width: 40, height: 40 }; },
      select() {},
      focus() {},
      remove() {},
      attachShadow() {
        el.shadowRoot = makeElement("shadow-root");
        return el.shadowRoot;
      }
    };
    return el;
  }
  return { nodes, makeElement };
}

function loadPageEnv(opts) {
  const o = opts || {};
  const src = [
    fs.readFileSync(path.join(__dirname, "../src/core/rewrite.js"), "utf8"),
    fs.readFileSync(path.join(__dirname, "../src/core/routing.js"), "utf8"),
    pageModule.readPageSource()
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
  const fetchHandler = o.fetch || function defaultFetch(url, init) {
    const host = new URL(url).host;
    const spec = (o.race && o.race[host]) || { ms: 200, status: 206 };
    const range = /bytes=(\d+)-(\d+)/.exec((init && init.headers && init.headers.Range) || "");
    const from = range ? Number(range[1]) : 0;
    const to = range ? Number(range[2]) : 0;
    const bytes = range ? to - from + 1 : 0;
    fetches.push({ url, host, from, to, bytes });
    return new Promise((resolve, reject) => {
      const id = setTimeoutF(() => {
        let sent = false;
        resolve({
          status: spec.status,
          headers: {
            get: (k) => String(k).toLowerCase() === "content-range"
              ? "bytes " + from + "-" + to + "/78081346"
              : "video/mp4"
          },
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
  };

  const dom = createStubDom();
  const rootEl = dom.makeElement("html");
  const bodyEl = dom.makeElement("body");
  let currentVideo = o.video || {
    paused: false, ended: false, readyState: 4, currentTime: 10,
    ranges: [[0, 25]],
    get buffered() {
      const v = this;
      return {
        get length() { return v.ranges.length; },
        start: (i) => v.ranges[i][0],
        end: (i) => v.ranges[i][1]
      };
    },
    addEventListener() {},
    removeEventListener() {}
  };

  const store = new Map();
  if (o.initialConfig) {
    store.set("biliAccelerator.config.v2", JSON.stringify(o.initialConfig));
  }
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    key: (i) => Array.from(store.keys())[i] || null,
    get length() { return store.size; }
  };

  const windowListeners = new Map();
  const posted = [];
  const consoleLogs = [];
  const sandbox = {
    JSON: { parse: JSON.parse, stringify: JSON.stringify },
    URL, Date, WeakSet, Map, Headers, Response, Request, Promise, Intl, Uint8Array, AbortController,
    Event: class { constructor(type) { this.type = type; } },
    ProgressEvent: class { constructor(type, init) { this.type = type; Object.assign(this, init || {}); } },
    Math: Object.assign(Object.create(Math), { random: o.random || (() => 0.99) }),
    performance: { now: () => now },
    XMLHttpRequest: FakeXHR,
    fetch: fetchHandler,
    navigator: {
      language: "en-US",
      clipboard: o.clipboard || { writeText: () => Promise.resolve() }
    },
    console: { info(...a) { consoleLogs.push(a); }, warn() {}, error() {} },
    localStorage,
    location: {
      href: "https://www.bilibili.com/video/BV1mSUez2Epe/",
      origin: "https://www.bilibili.com",
      pathname: "/video/BV1mSUez2Epe/",
      hostname: "www.bilibili.com",
      reload() {}
    },
    document: {
      readyState: "complete",
      hidden: false,
      documentElement: o.withUi ? rootEl : null,
      head: o.withUi ? dom.makeElement("head") : null,
      body: o.withUi ? bodyEl : null,
      execCommand: o.execCommand,
      addEventListener() {},
      getElementById: (id) => dom.nodes.get(id) || null,
      querySelector: (sel) => (sel === "video" ? currentVideo : null),
      createElement: (tag) => dom.makeElement(tag)
    },
    setTimeout: setTimeoutF, clearTimeout: clearF,
    setInterval: setIntervalF, clearInterval: clearF,
    addEventListener(type, fn) {
      if (!windowListeners.has(type)) windowListeners.set(type, []);
      windowListeners.get(type).push(fn);
    },
    postMessage(msg, origin) {
      posted.push({ msg, origin });
    }
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  const vmGlobal = vm.runInContext("globalThis", ctx);
  vm.runInContext(src, ctx);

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
  function emitWindow(type, ev) {
    (windowListeners.get(type) || []).slice().forEach((fn) => fn(ev));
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
    sandbox, vmGlobal, api: sandbox.BiliAccelerator, dom, store, xhrs, fetches, posted, consoleLogs,
    setVideo: (v) => { currentVideo = v; },
    getVideo: () => currentVideo,
    advance, flush, emitWindow, playerRequest,
    parse: (payload) => sandbox.JSON.parse(JSON.stringify(payload))
  };
}

test("modular src/page assembly stays in sync with package.json version", () => {
  const source = pageModule.readPageSource();
  assert.ok(pageModule.PAGE_PARTS.length >= 8, "split into focused page modules");
  assert.ok(source.includes(`const VERSION = "${pkg.version}";`), "assembled source carries package version");
});

test("mainlandOnly filters overseas hosts out of fixed-server picker and clears overseas active host", () => {
  const env = loadPageEnv({ withUi: true, initialConfig: { selection: "fixed", pcdnHost: COSOV } });
  const hostSelect = env.dom.nodes.get("ba-fixed-host");
  assert.ok(hostSelect.children.some((o) => o.value === COSOV), "overseas hosts shown by default");

  const mainlandCheck = env.dom.nodes.get("ba-mainland");
  mainlandCheck.checked = true;
  mainlandCheck.dispatch("change");

  const optionValues = hostSelect.children.map((o) => o.value);
  assert.equal(optionValues.some((v) => core.isOverseasHost(v)), false, "overseas options removed under mainlandOnly");
  assert.equal(env.api.getConfig().pcdnHost, core.MAINLAND_DEFAULT_HOST, "fixed host shifted to mainland default");

  // Switching back off restores overseas options.
  mainlandCheck.checked = false;
  mainlandCheck.dispatch("change");
  assert.ok(hostSelect.children.some((o) => o.value === COSOV), "overseas options restored");
});

test("turning on mainlandOnly mid-playback clears overseas active route and exposes mainland state in diagnostics", async () => {
  const env = loadPageEnv({
    race: { [ALIOV]: { ms: 50, status: 206 }, [ALI]: { ms: 300, status: 206 } },
    video: {
      paused: false, ended: false, readyState: 1, currentTime: 0,
      ranges: [],
      get buffered() {
        return { length: 0, start: () => 0, end: () => 0 };
      },
      addEventListener() {},
      removeEventListener() {}
    }
  });
  env.parse({
    data: {
      dash: {
        video: [{
          id: 80, bandwidth: 3750000,
          baseUrl: "https://" + COSOV + FILE1 + "?os=cosovbv",
          backupUrl: ["https://" + ALIOV + FILE1 + "?os=aliov", "https://" + ALI + FILE1 + "?os=ali"]
        }]
      }
    }
  });
  const x = env.playerRequest("https://" + COSOV + FILE1 + "?os=cosovbv", "0-1499999");
  await env.advance(100);
  x.progress(10000);
  await env.advance(600);
  x.progress(80000);
  await env.advance(400);
  assert.equal(env.api.getDiagnostics().session.activeHost, ALIOV, "switched to overseas winner before toggle");

  env.api.setConfig({ mainlandOnly: true });
  const diag = env.api.getDiagnostics();
  assert.equal(diag.session.activeHost, null, "overseas active host cleared immediately");
  assert.equal(diag.session.mainlandOnly, true, "diagnostics report effective mainlandOnly");
  assert.equal(diag.session.detectedRegion, "overseas", "diagnostics report detected playurl region");
  assert.equal(typeof diag.detectedMainland, "boolean");
});

test("promoteIssued prefers mainland backup over overseas backup under mainlandOnly", () => {
  const env = loadPageEnv({ initialConfig: { mainlandOnly: true } });
  const overseasBackup = "https://" + COSOV + FILE1 + "?os=cosovbv";
  const mainlandBackup = "https://" + ALI + FILE1 + "?os=ali";
  const parsed = env.parse({
    data: {
      dash: {
        video: [{
          id: 80, bandwidth: 2500000,
          baseUrl: "https://" + PCDN + FILE1 + "?os=mcdn",
          backupUrl: [overseasBackup, mainlandBackup]
        }]
      }
    }
  });
  assert.equal(parsed.data.dash.video[0].baseUrl, mainlandBackup);
});

test("bodyHasSignal catches renamed PCDN families even without bilivideo/upgcxcode substrings", () => {
  const env = loadPageEnv();
  const parsed = env.parse({
    url: "https://node-7.edge.mountaintoys.cn/stream/part.m4s?sig=1"
  });
  assert.equal(new URL(parsed.url).host, core.DEFAULT_CONFIG.pcdnHost);
});

test("SPA video switch resets speed card peak/series and tickSpeed uses bufferAhead for disjoint ranges", async () => {
  const env = loadPageEnv({
    withUi: true,
    video: {
      paused: false, ended: false, readyState: 4, currentTime: 10,
      // Disjoint ranges: current playback at 10s has 5s ahead (to 15s), NOT 90s (to 100s).
      ranges: [[0, 15], [80, 100]],
      get buffered() {
        const v = this;
        return { get length() { return v.ranges.length; }, start: (i) => v.ranges[i][0], end: (i) => v.ranges[i][1] };
      },
      addEventListener() {},
      removeEventListener() {}
    }
  });
  const x1 = env.playerRequest("https://" + ALI + FILE1 + "?os=ali", "0-1048575");
  await env.advance(100);
  x1.finish(206, 1048576);
  await env.advance(1100);

  const foot = env.dom.nodes.get("ba-spd-foot");
  const panel = env.dom.nodes.get("bili-accelerator-panel");
  panel.classList.add("open");
  await env.advance(1000);
  assert.ok(foot.textContent.includes("Mbps") && !foot.textContent.includes("0.0 Mbps"), "recorded first video peak");

  // Switch to a second video (new cid) without page reload.
  const x2 = env.playerRequest("https://" + ALI + FILE2 + "?os=ali", "0-16383");
  assert.ok(x2);
  assert.equal(env.api.getDiagnostics().session.bufferS, 5, "bufferAhead reads the range containing currentTime");
  assert.ok(foot.textContent.includes("0.0 Mbps"), "peak reset for the new SPA video");
});

test("async clipboard rejection falls back cleanly to execCommand or console", async () => {
  let execCopied = false;
  const env = loadPageEnv({
    withUi: true,
    clipboard: { writeText: () => Promise.reject(new Error("denied")) },
    execCommand: (cmd) => { execCopied = cmd === "copy"; return false; }
  });
  const diagBtn = env.dom.nodes.get("ba-diag");
  diagBtn.dispatch("click");
  await env.flush();
  assert.equal(execCopied, true, "attempted execCommand fallback on clipboard rejection");
  assert.equal(diagBtn.textContent, "See console");
  assert.ok(env.consoleLogs.some((args) => args[0] === "[BiliAccelerator] diagnostics"));
});

test("multi-source promotes a clearly faster helper to active host after 2 consecutive rescued fragments", async () => {
  const env = loadPageEnv({
    initialConfig: { multiSource: true, mainlandOnly: true },
    fetch(url, init) {
      const host = new URL(url).host;
      const range = /bytes=(\d+)-(\d+)/.exec(init.headers.Range);
      const from = Number(range[1]);
      const to = Number(range[2]);
      const bytes = to - from + 1;
      // Primary COS is very slow (2500ms); helper ALI is fast (60ms).
      const delay = host === COS ? 2500 : (host === ALI ? 60 : 1200);
      return new Promise((resolve, reject) => {
        const id = env.sandbox.setTimeout(() => {
          let sent = false;
          resolve({
            status: 206,
            headers: { get: () => "bytes " + from + "-" + to + "/78081346" },
            body: {
              getReader: () => ({
                read: () => Promise.resolve(sent ? { done: true } : (sent = true, { done: false, value: new Uint8Array(bytes) })),
                cancel() {}
              })
            }
          });
        }, delay);
        init.signal.addEventListener("abort", () => { env.sandbox.clearTimeout(id); reject(new Error("aborted")); });
      });
    }
  });
  env.parse({
    data: {
      dash: {
        video: [{
          id: 80, bandwidth: 3750000,
          baseUrl: "https://" + COS + FILE1 + "?os=cos",
          backupUrl: ["https://" + ALI + FILE1 + "?os=ali", "https://" + HW + FILE1 + "?os=hw"]
        }]
      }
    }
  });
  // Teach file size via small init segment.
  const initXhr = env.playerRequest("https://" + COS + FILE1 + "?os=cos", "0-4095");
  initXhr.finish(206, 4096);

  // Two large fragments where COS stalls and ALI rescues the range.
  env.playerRequest("https://" + COS + FILE1 + "?os=cos", "4096-1052671");
  await env.advance(4500);
  env.playerRequest("https://" + COS + FILE1 + "?os=cos", "1052672-2101247");
  await env.advance(4500);

  const diag = env.api.getDiagnostics();
  assert.equal(diag.session.activeHost, ALI, "fast helper promoted to session.active");
  assert.equal(diag.session.multi.promotions, 1);
  assert.equal(diag.session.switches[0].trigger, "multi-helper");
});

test("clearHistory wipes stored host history and resets session failure/lost state", () => {
  const env = loadPageEnv();
  env.store.set("biliAccelerator.hosts.v1." + Intl.DateTimeFormat().resolvedOptions().timeZone + "|en-US",
    JSON.stringify({ hosts: { [ALI]: { mbps: 50, n: 3, at: Date.now() } } }));
  assert.equal(env.api.clearHistory(), true);
  const keys = Array.from(env.store.keys()).filter((k) => k.startsWith("biliAccelerator.hosts.v1."));
  assert.deepEqual(keys, []);
});

test("filterLiveUrlInfo prefers mainland official live hosts over overseas under mainlandOnly", () => {
  const payload = {
    data: {
      playurl_info: {
        playurl: {
          stream: [{
            format: [{
              codec: [{
                url_info: [
                  { host: "https://xy1x2x3x4xy.mcdn.bilivideo.cn:486", extra: "?os=mcdn" },
                  { host: "https://d1--ov-gotcha05.bilivideo.com", extra: "?sig=ov" },
                  { host: "https://d1--cn-gotcha208.bilivideo.com", extra: "?sig=cn" }
                ]
              }]
            }]
          }]
        }
      }
    }
  };
  const res = core.filterLiveUrlInfo(payload, { enabled: true, mainlandOnly: true });
  assert.equal(res.changed, true);
  const hosts = payload.data.playurl_info.playurl.stream[0].format[0].codec[0].url_info.map((u) => u.host);
  assert.deepEqual(hosts, [
    "https://d1--cn-gotcha208.bilivideo.com",
    "https://d1--ov-gotcha05.bilivideo.com"
  ], "PCDN dropped, mainland live CDN moved first, overseas kept as failover");
});

test("extension content script syncs config bidirectionally without echo loops", () => {
  const contentSrc = fs.readFileSync(path.join(__dirname, "../src/extension/content.js"), "utf8");
  const syncStore = { biliAcceleratorConfig: { enabled: true, lang: "en" } };
  const onChangedListeners = [];
  const windowMessageListeners = [];
  const postedToPage = [];
  let setCalls = 0;

  const sandbox = {
    window: null,
    document: {
      documentElement: { appendChild(el) { if (el.onload) el.onload(); } },
      head: { appendChild() {} },
      createElement: () => ({ remove() {} }),
      addEventListener() {}
    },
    setTimeout() {},
    chrome: {
      runtime: {
        getURL: (p) => "chrome-extension://id/" + p,
        onMessage: { addListener() {} }
      },
      storage: {
        sync: {
          get(key, cb) { cb({ [key]: syncStore[key] }); },
          set(obj) {
            setCalls += 1;
            const prev = syncStore.biliAcceleratorConfig;
            syncStore.biliAcceleratorConfig = obj.biliAcceleratorConfig;
            onChangedListeners.forEach((fn) => fn({
              biliAcceleratorConfig: { oldValue: prev, newValue: obj.biliAcceleratorConfig }
            }, "sync"));
          }
        },
        onChanged: { addListener(fn) { onChangedListeners.push(fn); } }
      }
    }
  };
  sandbox.window = {
    location: { origin: "https://www.bilibili.com" },
    postMessage(msg, origin) { postedToPage.push({ msg, origin }); },
    addEventListener(type, fn) { if (type === "message") windowMessageListeners.push(fn); }
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(contentSrc, sandbox);

  // Initial push from storage.sync uses exact origin.
  assert.equal(postedToPage.length, 1);
  assert.equal(postedToPage[0].origin, "https://www.bilibili.com");
  assert.deepEqual(JSON.parse(JSON.stringify(postedToPage[0].msg.config)), { enabled: true, lang: "en" });

  // Page panel changes lang to "zh" -> persists back to storage.sync and does NOT echo back to page.
  windowMessageListeners.forEach((fn) => fn({
    source: sandbox.window,
    origin: "https://www.bilibili.com",
    data: { __biliAccel: "config-save", config: { enabled: true, lang: "zh", mainlandOnly: true, unknownField: 123 } }
  }));
  assert.equal(setCalls, 1);
  assert.equal(syncStore.biliAcceleratorConfig.lang, "zh");
  assert.equal(syncStore.biliAcceleratorConfig.mainlandOnly, true);
  assert.equal(syncStore.biliAcceleratorConfig.unknownField, undefined, "strips unknown keys");
  assert.equal(postedToPage.length, 1, "no echo loop back into page");

  // External popup edit (enabled: false) forwards into page.
  onChangedListeners.forEach((fn) => fn({
    biliAcceleratorConfig: { newValue: { enabled: false, lang: "zh", mainlandOnly: true } }
  }, "sync"));
  assert.equal(postedToPage.length, 2);
  assert.equal(postedToPage[1].msg.config.enabled, false);
});

test("speed card footer surfaces CDN cache hit/miss summary when extension relays verdicts", async () => {
  const env = loadPageEnv({ withUi: true });
  const panel = env.dom.nodes.get("bili-accelerator-panel");
  panel.classList.add("open");
  const url = "https://" + ALI + FILE1 + "?os=ali";
  const x = env.playerRequest(url, "0-262143");
  env.emitWindow("message", {
    source: env.vmGlobal,
    origin: "https://www.bilibili.com",
    data: { __biliAccel: "cache", url, verdict: "hit" }
  });
  await env.advance(100);
  x.finish(206, 262144);
  await env.advance(1000);
  const foot = env.dom.nodes.get("ba-spd-foot");
  assert.ok(foot.textContent.includes("cache 1/1"), "shows cache hit ratio in speed footer: " + foot.textContent);
});

test("curated 4-color accent palette adapts per theme and tucks expert controls behind Pro drawer", () => {
  assert.deepEqual([...core.ACCENT_KEYS], ["bili", "pink", "emerald", "graphite"]);
  assert.equal(core.normalizeConfig({ accent: "violet" }).accent, "bili", "removed accents migrate cleanly to bili");

  const env = loadPageEnv({ withUi: true, initialConfig: { accent: "graphite", theme: "dark" } });
  const host = env.dom.nodes.get("bili-accelerator-button");
  assert.equal(host.style["--ba-accent"], "#94a3b8", "graphite uses luminous slate in dark mode");
  assert.equal(host.style["--ba-accent-on"], "#0f172a", "dark-mode graphite pairs with dark ink on active pills");

  env.api.setConfig({ accent: "pink", theme: "light" });
  assert.equal(host.style["--ba-accent"], "#fb7299", "preserves Bilibili signature pink");
  assert.equal(host.style["--ba-accent-on"], "#ffffff");

  const pro = env.dom.nodes.get("ba-pro");
  const proToggle = env.dom.nodes.get("ba-pro-toggle");
  assert.ok(pro && proToggle, "Pro drawer and toggle exist");
  assert.equal(pro.classList.contains("open"), false, "Pro drawer starts collapsed by default");
  assert.equal(proToggle.getAttribute("aria-expanded"), "false");

  proToggle.dispatch("click");
  assert.equal(pro.classList.contains("open"), true, "clicking Pro toggle reveals expert controls");
  assert.equal(proToggle.getAttribute("aria-expanded"), "true");
});
