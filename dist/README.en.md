# <img src="docs/assets/logo.svg" alt="" width="40" align="top">&nbsp;Bilibili Accelerator

[中文](./README.md) · [Install Fork Userscript](https://raw.githubusercontent.com/LeGao42/bilibili-accelerator/main/dist/bilibili-accelerator.user.js) · [Upstream realzza/bilibili-accelerator](https://github.com/realzza/bilibili-accelerator) · v0.6.0

Smoother Bilibili web playback for **both overseas and mainland China viewers**:

- **Overseas viewers**: Popular videos are usually fine, while cold videos often stutter — smooth one moment, buffering the next. The script watches playback in the browser, switches automatically when a server can't keep up, and shows your live download speed in a panel. When playback is fine, it stays out of the way.
- **Mainland China viewers**: Automatically detects mainland playurl sessions, replaces PCDN/MCDN nodes across video and standard/Dolby/FLAC audio tracks with official UPOS mirrors, and keeps PCDN fallbacks, challenger races, and multi-server downloads strictly on mainland mirrors (Alibaba, Tencent, Huawei, Baidu Cloud) so connections never time out on unreachable overseas `*ov` edges.

| ☀️ Light | 🌙 Dark |
| :---: | :---: |
| <img src="docs/assets/panel-light.jpg" alt="Bilibili Accelerator light panel" width="360"> | <img src="docs/assets/panel-dark.jpg" alt="Bilibili Accelerator dark panel" width="360"> |

## Fork Enhancements

This repository is a fork of [realzza/bilibili-accelerator](https://github.com/realzza/bilibili-accelerator) (upstream v0.5.1) with the following additions:

- **Mainland China network support (auto-detect + manual toggle)**:
  - Recognizes mainland `upos-*-estg*` (`estgoss`/`estgcos`/`estghw`), backup `*b` mirrors (`mirrorcosb`/`mirrorhwb`/`mirrorbdb`), and Baidu Cloud (`mirrorbd`/`mirrorbdb`) hosts, displaying accurate vendor labels in the panel.
  - Automatically enters mainland-only routing when Bilibili's playurl issues only mainland UPOS hosts: PCDN fallbacks use a mainland mirror (`upos-sz-mirrorali.bilivideo.com`) instead of overseas `mirrorcosov`, races / multi-server downloads exclude overseas `*ov` and Akamai hosts, and live `url_info` lists prefer mainland official CDNs while keeping overseas entries at the tail as failover.
  - Adds **Mainland servers only** in Advanced settings to force mainland-only behavior even on PCDN-only payloads or fixed-server selection; enabling it hides overseas options from the fixed-server dropdown and immediately clears any active overseas route.
  - Extends official UPOS backup promotion over PCDN to **Dolby** and **FLAC** audio tracks and prefers mainland official backups under mainland mode.
- **Multi-server download with seamless tail-rescue & adaptive aggregation (experimental, zero extra knobs)**: Available in Advanced settings (off by default pending Chrome verification). Stays completely transparent on single-host smooth playback; on slow trickles, cache cliffs, hangs, or extension-reported CDN cache misses, automatically engages vendor-diverse helpers with batch equal-finish-time splitting, front/tail hedging, and helper auto-promotion. When all single hosts are throttled below bitrate (e.g. evening-peak 4K/8K), automatically upgrades to zero-waste static weighted aggregation with built-in last-mile bandwidth saturation detection and background-tab passthrough.
- **Extension CDN cache-status awareness & bidirectional config sync**: The Manifest V3 extension reads edge cache headers across `bilivideo.com/.cn/.net` and `akamaized.net` (`eo-cache-status`, `x-cache`, `via`, `nginx-hit`) to judge origin-relayed cache misses sooner and displays the cache hit count in the speed card footer. Settings stay synced bidirectionally between the toolbar popup and the in-page ⚡ panel.
- **Beijing time-band host history & routing controls**: Tracks per-host throughput separately across night (`00:00–08:00`), day (`08:00–18:00`), and evening peak (`18:00–24:00`) Beijing time. Adds always-available **Test now** and **Clear history** (`BiliAccelerator.clearHistory()`) buttons under Advanced settings.
- **Draggable, dockable & hideable ⚡ badge**: Drag anywhere (remembered per device), dock half-hidden against the left or right edge, or toggle visibility completely with `Alt+B` (`Option+B` on macOS).
- **Reliability & engineering improvements**: Recognizes `/zh-Hans/video/...` and `/zh-Hant/video/...` player URLs; resets speed peak/curve on SPA video switches; fixes disjoint buffer-ahead calculation and async clipboard fallback; modularizes the page script under `src/page/parts/`; adds a tag-triggered GitHub Release workflow that bundles `dist/extension` as a `.zip`.

## Install

On Chrome, Edge, or Firefox, install [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/) first, then install from:

- **[Direct fork `.user.js` (recommended — includes all fork enhancements)](https://raw.githubusercontent.com/LeGao42/bilibili-accelerator/main/dist/bilibili-accelerator.user.js)**
- [Fork `dist/bilibili-accelerator.user.js` on GitHub](https://github.com/LeGao42/bilibili-accelerator/blob/main/dist/bilibili-accelerator.user.js)
- [Upstream Greasy Fork](https://greasyfork.org/en/scripts/582026-bilibili-accelerator) (upstream v0.5.1 without the fork enhancements above)

Reload any Bilibili tab you already had open. The ⚡ badge in the lower-right corner means it's running.

### Safari

Safari has no Tampermonkey, so use the [Userscripts](https://apps.apple.com/us/app/userscripts/id1463298887) extension:

1. Install Userscripts from the App Store.
2. Enable it in Safari Settings and allow access to `bilibili.com`.
3. Install the script from the fork `.user.js` Raw URL above.
4. Reload any open Bilibili tabs.

### Unpacked extension (Chrome / Edge)

If you'd rather not use a script manager — or want CDN cache-status awareness — build and load the Manifest V3 extension:

```sh
npm run build
```

Open `chrome://extensions` (or `edge://extensions`), turn on Developer mode, and load `dist/extension`.

The extension can do one thing the userscript can't. Bilibili's video servers say in each response whether the bytes came from the edge's cache, but don't let page scripts read it; an extension can. When an edge has to relay a fragment from origin, the extension judges sooner whether that server keeps up and shows the cache hit count in the speed card footer. For that it needs access to `bilivideo.com/.cn/.net` and `akamaized.net`. What it reads stays in the page on your machine and is neither stored nor sent anywhere.

## Panel and settings

- **Status & speed graph**: The top of the panel shows current status; below it is a live download-speed graph. When speed data isn't available, it falls back to how many seconds are buffered ahead.
- **Curated theme & palette**: Appearance follows the system theme until you pick the sun or moon in the header. **Settings** keeps four carefully crafted accents — Bilibili Blue, Bilibili Pink, Jade Green, and Graphite — each tuned separately for light and dark surfaces (and synced to the extension popup).
- **Minimalist layered settings**: The main panel shows only status, the live speed graph, and the master toggle. **Settings** holds everyday preferences (accent, badge, mainland-only, bandwidth guard), while expert routing, protocol, experimental, and diagnostic controls stay neatly tucked inside a collapsible **Pro options** drawer.
- **Server status & routing controls**: The status line names the server in use — the native server (assigned by Bilibili) or the switched server — along with its region and cloud vendor (Alibaba Cloud, Tencent Cloud, Huawei Cloud, Baidu Cloud, Akamai). If the video has stalled or the server is short, **Test other servers** appears in the main panel; **Settings → Pro options → Routing** also offers always-available **Test now** and **Clear history** buttons.
- **Mainland servers only**: Off by default in **Settings**. Mainland sessions are already auto-detected when Bilibili issues mainland-only UPOS hosts; turn this on manually if you are in mainland China and want to protect PCDN-only payloads, filter overseas options out of the fixed-server dropdown, or immediately move off an overseas route.
- **Multi-server download (experimental)**: Off by default in **Settings → Pro options** (graduating after real-world Chrome testing). Fully automatic with no extra settings: stays single-host and invisible when playback is smooth, rescues stalled or trickling fragments via vendor-diverse equal-finish-time splitting and hedging, promotes clearly faster helpers, and automatically steps up to zero-waste parallel aggregation when every single server falls below stream bitrate (stepping back down on local ISP bottlenecks or background tabs).
- **Stop bandwidth sharing (P2P guard)**: Off by default. Turning it on limits the page's use of your upload bandwidth; reload the page afterwards.
- **⚡ Badge controls**:
  - In web fullscreen the ⚡ badge fades out. Move the pointer near it to bring it back.
  - Press and drag ⚡ to put it anywhere; the spot is remembered per device. Drop it against the left or right edge and it tucks half away, sliding back out under the pointer. **Advanced settings → ⚡ button → Reset** puts it back in the corner.
  - **Advanced settings → Hide · Alt+B** removes ⚡ entirely. `Alt+B` (`Option+B` on macOS) toggles it, and `BiliAccelerator.showBadge()` in the console brings it back too.

## Releases

Upstream release notes live in [realzza/bilibili-accelerator Releases](https://github.com/realzza/bilibili-accelerator/releases); fork changes live in [Commits](https://github.com/LeGao42/bilibili-accelerator/commits/main).

| Version | What changed |
| --- | --- |
| v0.6.0 (fork) | Rebuilt **Multi-server download** into a zero-knob two-regime adaptive engine: 500 ms sliding recent rate & 450 ms mid-stream stall cliff detection, 700 ms low-buffer front-hedging to beat dash.js's 2.05 s abort deadline, speculative tail-hedging for slow `< 256 KB` stragglers, vendor-diverse helper selection with a 4th hot-standby reserve, extension CDN cache-miss fast-start, automatic upgrade to zero-waste weighted parallel aggregation when every single server falls below bitrate, last-mile saturation auto-downgrade, and fixes for unknown-`total` deadlock, unnecessary unsplit aborts, PCDN-only payloads, and background-tab throttling. Minimalist UI redesign: curated 4-color light/dark-tuned palette (Bilibili Blue, Bilibili Pink, Jade Green, Graphite; synced to the extension popup), expert routing/protocol/experimental/diagnostic controls tucked into a collapsed **Pro options** drawer, and transparent single-host status display |
| v0.5.2 (fork) | Complete mainland China support (auto-detected mainland sessions, `estg*`/backup `*b`/Baidu Cloud recognition, **Mainland servers only** toggle + fixed-server picker filtering + live mainland CDN preference, Dolby/FLAC PCDN backup promotion); experimental **Multi-server download** with helper auto-promotion; extension CDN cache-status awareness (with speed-card hit ratio) & bidirectional popup/panel config sync; Beijing time-band history + **Test now** / **Clear history** controls; draggable/dockable/hideable ⚡ badge (`Alt+B`); SPA speed reset, disjoint buffer fix, async clipboard fallback, language-prefixed player pages, modular `src/page/parts/`, and automated Release workflow |
| [v0.5.1](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.5.1) | The panel now moves with playback: expanding rings and curve highlights while smooth, circling arc during server tests, contracting ring while buffering; static for Slow network, Ready and Off. The ⚡ badge flickers on hover, shrinks on press, and pulses on server switch with an even rim. Frame-by-frame curve interpolation while open; animations pause when hidden, in background tabs, or with reduced motion |
| [v0.5.0](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.5.0) | Servers are chosen by measurement: each video starts on its native server and moves to a clearly faster one when that falls short; the page-load probe, six-hour ranking and step-by-step rotation are gone; **Test other servers** replaces **Still buffering? Boost harder** |
| [v0.4.1](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.4.1) | Fixed server is now a dropdown with a Custom… option, and no longer offers Akamai |
| [v0.4.0](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.4.0) | Fixes background playback stalls; candidate servers span both tiers and are ranked by measured throughput; the ⚡ badge auto-hides on live pages |
| [v0.3.0](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.3.0) | Light/dark panel and seven accent themes; header theme and language share one sliding control. Core behavior untouched |
| [v0.2.3](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.2.3) | Stability fixes for live playback, more accurate probing, and stall recovery that keeps retrying |
| [v0.2.2](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.2.2) | Speed measured over the time data is actually flowing, so a full buffer no longer reads as 0 Mbps |
| [v0.2.1](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.2.1) | Live download-speed graph in the panel, with a buffer-health fallback |
| [v0.2.0](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.2.0) | Big one: automatic connection tuning, stall recovery, EN/中 panel, optional bandwidth guard |
| [v0.1.3](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.1.3) | Lightning-only badge, auto-hide in web fullscreen, stops covering the fullscreen button |
| [v0.1.2](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.1.2) | Rebuilt the floating control and settings panel |
| [v0.1.1](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.1.1) | First installable userscript release |

## Troubleshooting

Check for the ⚡ badge first. Tabs that were open during install or an update have to be reloaded.

No ⚡ on Chrome or Edge, and Tampermonkey says "script hasn't run yet" or asks you to allow user scripts? That's a newer-Tampermonkey (Manifest V3) rule — the browser makes you allow script injection once before any userscript can run, and it has nothing to do with this script. Flip it on:

- **Chrome**: go to `chrome://extensions`, open Tampermonkey's **Details**, and turn on **Allow user scripts**. Older builds don't have that toggle — turn on **Developer mode** (top right) instead.
- **Edge**: go to `edge://extensions/`, turn on **Developer mode** (bottom left), then open Tampermonkey's **Details** and turn on **Allow user scripts**. If the toggle isn't there, your Edge is too old — update it.

If you are on a mainland China network and still see requests attempting overseas servers, open **Advanced settings** and enable **Mainland servers only**.

If it still stalls, open Advanced settings, hit **Copy report**, and file an [issue](https://github.com/LeGao42/bilibili-accelerator/issues) with the video URL, your region, and what you saw. The report contains only what's needed to diagnose the problem — no signed media addresses or query tokens.

## Limits

- Browser player only. Apple TV and the native mobile apps are out of scope.
- Network conditions vary by region and ISP. This helps in some situations, but it can't fix regional licensing, a broken source file, or your local network.
- For why router-level proxying mostly doesn't help (and the certificate pinning problem on native apps), see [docs/router-proxy.md](docs/router-proxy.md).
- For the VOD routing design and measurements, see [docs/vod-routing.md](docs/vod-routing.md).

## Development

```sh
npm test
npm run build
```

`npm test` runs all 187 unit tests with zero dependencies (covering routing, PCDN rewriting, mainland mode, multi-source tail-rescue/hedging/adaptive aggregation, curated themes & layered panel, bidirectional extension sync, cache verdicts, time-band scoring, and badge layout). The page script is split into focused modules under `src/page/parts/*.js` and assembled by `scripts/build.mjs` with zero build dependencies. A second set of tests loads the built userscript into a local stand-in for a video page and runs it in Chromium and WebKit, without touching Bilibili:

```sh
npm install
npx playwright install chromium webkit
npm run test:browser
```

Build outputs:

```text
dist/bilibili-accelerator.user.js
dist/extension/
```

The version lives in `package.json` and nowhere else; the build stamps it into the userscript header and the extension manifest, and copies `README.md` / `README.en.md` into `dist/`. `dist/` is committed, and CI checks it against `src/`, so run `npm run build` before committing.

## License

[MIT](./LICENSE)
