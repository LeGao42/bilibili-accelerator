# <img src="docs/assets/logo.svg" alt="" width="40" align="top">&nbsp;Bilibili Accelerator

[中文](./README.md) · [Install Fork Userscript](https://raw.githubusercontent.com/LeGao42/bilibili-accelerator/main/dist/bilibili-accelerator.user.js) · [Upstream realzza/bilibili-accelerator](https://github.com/realzza/bilibili-accelerator) · based on v0.5.1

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
  - Automatically enters mainland-only routing when Bilibili's playurl issues only mainland UPOS hosts: PCDN fallbacks use a mainland mirror (`upos-sz-mirrorali.bilivideo.com`) instead of overseas `mirrorcosov`, and races / multi-server downloads exclude overseas `*ov` and Akamai hosts.
  - Adds **Mainland servers only** in Advanced settings to force mainland-only behavior even on PCDN-only payloads or under fixed-server selection.
  - Extends official UPOS backup promotion over PCDN to **Dolby** and **FLAC** audio tracks in addition to video and standard audio.
- **Multi-server download (experimental)**: Available in Advanced settings (off by default). Each fragment starts on the current server; if it falls behind or stalls, up to two additional servers take over the remaining tail chunks in parallel to rescue hanging requests.
- **Extension CDN cache-status awareness**: The Manifest V3 extension reads edge cache headers (`eo-cache-status`, `x-cache`, `via`, `nginx-hit`) in its background worker so origin-relayed cache misses can be judged sooner.
- **Beijing time-band host history**: Tracks per-host throughput separately across night (`00:00–08:00`), day (`08:00–18:00`), and evening peak (`18:00–24:00`) Beijing time so challenger ordering adapts to evening congestion.
- **Draggable, dockable & hideable ⚡ badge**: Drag anywhere (remembered per device), dock half-hidden against the left or right edge, or toggle visibility completely with `Alt+B` (`Option+B` on macOS).
- **Language-prefixed player pages & Windows build fix**: Recognizes `/zh-Hans/video/...` and `/zh-Hant/video/...` URLs as player pages, and fixes `scripts/build.mjs` path resolution on Windows.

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

The extension can do one thing the userscript can't. Bilibili's video servers say in each response whether the bytes came from the edge's cache, but don't let page scripts read it; an extension can. When an edge has to relay a fragment from origin, the extension judges sooner whether that server keeps up. For that it needs access to `bilivideo.com` and `akamaized.net`. What it reads stays in the page on your machine and is neither stored nor sent anywhere.

## Panel and settings

- **Status & speed graph**: The top of the panel shows current status; below it is a live download-speed graph. When speed data isn't available, it falls back to how many seconds are buffered ahead.
- **Theme & accents**: Appearance follows the system theme until you pick the sun or moon in the header. Advanced settings has seven accents: Bilibili Blue, Teal, Emerald, Violet, Pink, Sunset, and Graphite.
- **Server status & manual testing**: The status line names the server in use — the native server (assigned by Bilibili) or the switched server — along with its region and cloud vendor (Alibaba Cloud, Tencent Cloud, Huawei Cloud, Baidu Cloud, Akamai). If the video has stalled or the server is short, **Test other servers** compares a few servers right away and switches only to one that is clearly faster, saving nothing and without reloading.
- **Mainland servers only**: Off by default in Advanced settings. Mainland sessions are already auto-detected when Bilibili issues mainland-only UPOS hosts; turn this on manually if you are in mainland China and want to protect PCDN-only payloads before any mainland UPOS host is seen, or to ensure fixed-server mode never picks an overseas mirror.
- **Multi-server download (experimental)**: Off by default in Advanced settings. Each part of the video still starts on the current server; when that server can't keep up, one or two more servers take over the rest. In testing, average speed matched a single server, and requests that hung on one server were completed by the others.
- **Stop bandwidth sharing (P2P guard)**: Off by default. Turning it on limits the page's use of your upload bandwidth; reload the page afterwards.
- **⚡ Badge controls**:
  - In web fullscreen the ⚡ badge fades out. Move the pointer near it to bring it back.
  - Press and drag ⚡ to put it anywhere; the spot is remembered per device. Drop it against the left or right edge and it tucks half away, sliding back out under the pointer. **Advanced settings → ⚡ button → Reset** puts it back in the corner.
  - **Advanced settings → Hide · Alt+B** removes ⚡ entirely. `Alt+B` (`Option+B` on macOS) toggles it, and `BiliAccelerator.showBadge()` in the console brings it back too.

## Releases

Upstream release notes live in [realzza/bilibili-accelerator Releases](https://github.com/realzza/bilibili-accelerator/releases); fork changes live in [Commits](https://github.com/LeGao42/bilibili-accelerator/commits/main).

| Version | What changed |
| --- | --- |
| main (fork) | Mainland China support (auto-detected mainland sessions, `estg*`/backup `*b`/Baidu Cloud host recognition, manual **Mainland servers only** toggle, Dolby/FLAC PCDN backup promotion); experimental **Multi-server download**; extension CDN cache-status awareness; Beijing time-band host history; draggable/dockable/hideable ⚡ badge (`Alt+B`); language-prefixed player page support (`/zh-Hans/`, `/zh-Hant/`); Windows build path fix |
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

`npm test` runs the full unit test suite with zero dependencies (covering routing, PCDN rewriting, mainland mode, cache verdicts, time-band scoring, and badge layout). A second set of tests loads the built userscript into a local stand-in for a video page and runs it in Chromium and WebKit, without touching Bilibili:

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
