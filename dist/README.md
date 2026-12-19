# <img src="docs/assets/logo.svg" alt="" width="40" align="top">&nbsp;Bilibili Accelerator

[English](./README.en.md) · [安装本分支脚本](https://raw.githubusercontent.com/LeGao42/bilibili-accelerator/main/dist/bilibili-accelerator.user.js) · [上游仓库 realzza/bilibili-accelerator](https://github.com/realzza/bilibili-accelerator) · 基于 v0.5.1

改善 B 站网页播放器的卡顿与 PCDN 限速，**海外与中国大陆网络均适用**：

- **海外网络**：热门视频一般流畅，冷门视频经常一会儿流畅、一会儿卡死。脚本会在播放过程中实时观察下载表现，遇到不稳或正在回源的线路时自动测速切换；播放正常时不会介入。
- **中国大陆网络**：自动识别国内 playurl 会话，把视频以及普通/杜比/FLAC 音轨里的 PCDN/MCDN 节点替换为官方 UPOS 线路，并把兜底回退、自动竞速和多线路下载都限定在国内节点（阿里云、腾讯云、华为云、百度云等），避免误切海外 `*ov` 节点导致超时。

| ☀️ 浅色 | 🌙 深色 |
| :---: | :---: |
| <img src="docs/assets/panel-light.jpg" alt="Bilibili Accelerator 浅色面板" width="360"> | <img src="docs/assets/panel-dark.jpg" alt="Bilibili Accelerator 深色面板" width="360"> |

## 本分支新增与改进

本仓库 fork 自 [realzza/bilibili-accelerator](https://github.com/realzza/bilibili-accelerator)（上游 v0.5.1），并持续加入了以下增强功能：

- **中国大陆网络优化（自动识别 + 手动开关）**：
  - 识别 `upos-*-estg*`（`estgoss`/`estgcos`/`estghw`）、备份节点（`mirrorcosb`/`mirrorhwb`/`mirrorbdb`）及百度云（`mirrorbd`/`mirrorbdb`）等国内 UPOS 域名，并在面板中显示「大陆 · 百度云」等正确归属。
  - 当 B 站下发的官方线路均为国内节点时，自动进入国内模式：无官方备选的 PCDN 兜底改走国内节点（默认 `upos-sz-mirrorali.bilivideo.com`），竞速候选与多线路下载自动排除海外 `*ov` / Akamai 节点。
  - 高级设置新增「仅使用国内线路」开关，可在未收到国内 UPOS 节点（纯 PCDN 返回）或固定线路模式下强制跳过海外节点。
  - PCDN 备选提升同时覆盖视频、普通音频、**杜比全景声（Dolby）**与 **Hi-Res 无损（FLAC）**音轨。
- **多线路并行下载（实验功能）**：高级设置中可开启「多线路并行下载」。每个视频分片仍先由当前线路单独请求，跟不上或卡住时再由另外一两条线路分担剩余分片尾部，挽救单线挂死的请求。
- **扩展版读取 CDN 缓存状态**：Manifest V3 扩展通过后台读取响应头（`eo-cache-status`、`x-cache`、`via`、`nginx-hit`），在边缘节点未命中缓存、需要回源转发时更早判定线路是否跟得上。
- **按北京时间分时段记录线路表现**：按北京时间夜间（00:00–08:00）、白天（08:00–18:00）与晚高峰（18:00–24:00）分别统计线路历史吞吐，使竞速排序适应晚高峰跨境拥堵变化。
- **悬浮球自由拖拽、贴边隐藏与快捷键**：按住 ⚡ 可拖到任意位置并按设备记住，拖到左右边缘会贴边半隐藏；支持 `Alt+B`（Mac 为 `Option+B`）切换完全显示/隐藏。
- **多语言路径播放页与 Windows 构建兼容**：支持 `/zh-Hans/video/...`、`/zh-Hant/video/...` 等带语言前缀的播放页路由，并修复 Windows 下构建脚本的路径解析问题。

## 安装

Chrome / Edge / Firefox 先装 [Tampermonkey](https://www.tampermonkey.net/) 或 [Violentmonkey](https://violentmonkey.github.io/)，然后从下面任一方式安装：

- **[直接安装本分支 `.user.js`（推荐，含上述全部新增功能）](https://raw.githubusercontent.com/LeGao42/bilibili-accelerator/main/dist/bilibili-accelerator.user.js)**
- [本分支仓库文件 `dist/bilibili-accelerator.user.js`](https://github.com/LeGao42/bilibili-accelerator/blob/main/dist/bilibili-accelerator.user.js)
- [上游 Greasy Fork 脚本页](https://greasyfork.org/en/scripts/582026-bilibili-accelerator)（上游 v0.5.1，不含本分支新增功能）

装完刷新一下已经打开的 B 站页面。右下角出现 ⚡ 就说明脚本跑起来了。

### Safari

Safari 上没有 Tampermonkey，用 [Userscripts](https://apps.apple.com/us/app/userscripts/id1463298887) 这个扩展：

1. 从 App Store 装 Userscripts。
2. 在 Safari 设置里启用它，并允许访问 `bilibili.com`。
3. 打开上面的本分支 `.user.js` Raw 地址完成安装。
4. 刷新已经打开的 B 站页面。

### 本地扩展（Chrome / Edge）

不想用脚本管理器，或希望使用缓存状态识别能力的话，可以直接加载仓库内置的 Manifest V3 扩展：

```sh
npm run build
```

然后打开 `chrome://extensions`（Edge 打开 `edge://extensions`），开启「开发者模式」，点击「加载已解压的扩展程序」并选择 `dist/extension`。

扩展版比用户脚本多一项能力：B 站的视频服务器会在响应头里注明数据是否来自节点缓存，但不让网页脚本读取，扩展可以读到。节点没有缓存、需要从源站转发时，扩展版能更早判断这条线路是否够快。为此扩展需要访问 `bilivideo.com` 和 `akamaized.net` 的权限，读到的信息只在本机页面里使用，不会保存或上传。

## 面板与设置

- **状态与速度曲线**：面板顶部显示当前状态，下面是实时下载速度曲线。拿不到速度数据时，会退回显示前方缓冲了多少秒。
- **外观与主题**：明暗默认跟随系统；点击顶部的日 / 月开关后改为手动指定浅色或深色。高级设置内置 7 套主题色：哔哩蓝、青碧、翠绿、星紫、少女粉、落日橙、石墨灰。
- **线路显示与手动测速**：状态栏注明当前使用的是原生线路（B 站为该视频分配的线路）还是切换后的线路，并标明区域与云厂商（阿里云、腾讯云、华为云、百度云、Akamai）。本视频卡过或线路速度不足时，面板会提供「测试其他线路」：立即比较几条线路，只在明显更快时切换，不保存设置，也不刷新页面。
- **仅使用国内线路**：高级设置中的「仅使用国内线路」默认关闭。当 B 站下发的官方线路全部为国内节点时，脚本已经会自动跳过海外节点；如果你身处中国大陆、遇到纯 PCDN 返回（尚未出现国内官方节点）或使用「固定线路」模式，可以手动开启此项，确保始终只用国内镜像。
- **多线路并行下载（实验功能）**：高级设置中默认关闭。开启后每段视频先照常从当前线路下载，这条线路跟不上时，再让另外一两条线路分担剩下的部分。实测平均速度和单线路差不多，但单线路卡死的请求能被其他线路救回来。
- **停止带宽共享（P2P 防护）**：默认关闭，开启后会限制页面通过 WebRTC/PCDN 占用你的上传带宽，需要刷新页面生效。
- **悬浮球操作**：
  - 网页全屏时 ⚡ 会自动淡出，鼠标移到 ⚡ 附近即可重新唤出。
  - 按住 ⚡ 可以拖到任意位置，松手后按设备记住位置；拖到屏幕左右边缘会贴边半隐藏，鼠标移过去再滑出来。高级设置里「悬浮球」一栏的「复位」可以放回右下角。
  - 高级设置里点「隐藏 · Alt+B」可以完全隐藏 ⚡，按 `Alt+B`（Mac 上是 `Option+B`）切换显示 / 隐藏。忘了快捷键的话，在浏览器控制台运行 `BiliAccelerator.showBadge()` 也能唤回。

## 版本

上游历史发布见 [realzza/bilibili-accelerator Releases](https://github.com/realzza/bilibili-accelerator/releases)，本分支提交记录见 [Commits](https://github.com/LeGao42/bilibili-accelerator/commits/main)。

| 版本 | 主要变化 |
| --- | --- |
| main (fork) | 新增中国大陆网络支持（自动识别国内会话、`estg*`/备份 `*b`/百度云节点识别、手动「仅使用国内线路」开关、杜比/FLAC 音轨 PCDN 替换）；新增多线路并行下载（实验）；扩展版支持读取 CDN 缓存状态；按北京时间分时段记录线路历史；支持悬浮球拖拽、贴边隐藏与 `Alt+B` 快捷键；兼容 `/zh-Hans/` 等多语言前缀播放页；修复 Windows 构建路径 |
| [v0.5.1](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.5.1) | 面板加入状态动效。播放流畅时，状态点向外扩散光圈，速度曲线上有高光流过，曲线末端发出脉冲；测试线路时状态点外有弧线环绕，缓冲时光圈向内收拢；网络较慢、就绪和关闭三种状态保持静止。⚡ 按钮悬停闪动、按下缩放、切线扩散光环，外圈描边粗细明暗一致。面板打开期间速度曲线逐帧重绘，关闭/后台/减弱动态效果时停止动画 |
| [v0.5.0](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.5.0) | 线路改为按实测决定：每个视频先使用原生线路，速度不足时比较备选线路并切换到明显更快的一条；取消加载时测速、排序缓存和逐个轮换；「测试其他线路」取代「还在卡？再加把劲」 |
| [v0.4.1](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.4.1) | 固定服务器改为下拉选择，可填写自定义地址，不再提供 Akamai |
| [v0.4.0](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.4.0) | 修复后台播放卡住；候选服务器覆盖境内外两档并按实测吞吐排序；直播页 ⚡ 自动隐藏 |
| [v0.3.0](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.3.0) | 面板深浅色 + 7 套主题色；顶部主题 / 语言改成同一套滑动控件。核心逻辑没动 |
| [v0.2.3](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.2.3) | 直播场景的稳定性修复；探测逻辑更准确；卡顿恢复会持续重试 |
| [v0.2.2](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.2.2) | 速度曲线按「数据真正在传输的时段」算，缓冲填满时不再假装掉到 0 |
| [v0.2.1](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.2.1) | 面板加上实时下载速度曲线，拿不到速度数据时退回显示缓冲时长 |
| [v0.2.0](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.2.0) | 大改版：自动优化播放连接、卡顿自动恢复、中英文面板、可选带宽保护 |
| [v0.1.3](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.1.3) | 悬浮图标改成纯 ⚡，网页全屏自动淡出，不再压住全屏按钮 |
| [v0.1.2](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.1.2) | 悬浮控件和设置面板重做 |
| [v0.1.1](https://github.com/realzza/bilibili-accelerator/releases/tag/v0.1.1) | 首个可直接安装的用户脚本版本 |

## 遇到问题

先看右下角有没有 ⚡。刚装完或刚更新的话，已经开着的 B 站页面必须刷新一次。

Chrome / Edge 上一直没有 ⚡，Tampermonkey 还提示「script hasn't run yet」或让你打开「allow user scripts」——这是新版 Tampermonkey（Manifest V3）的规矩，浏览器要你手动放行一次才让它注入脚本，跟本脚本无关。开一下就好：

- **Chrome**：进 `chrome://extensions`，点开 Tampermonkey 的「详细信息」，把「允许用户脚本」打开。老版本没这个开关的话，把右上角「开发者模式」打开就行。
- **Edge**：进 `edge://extensions/`，先开左下角「开发人员模式」，再点开 Tampermonkey 的「详细信息」，把「允许用户脚本」打开。找不到这个开关的话是 Edge 太旧了，更新一下再看。

如果你在中国大陆网络下依然遇到连接海外节点超时的情况，打开「高级设置」把「仅使用国内线路」打开即可。

还是卡的话，打开「高级设置」→「复制诊断报告」，然后带上视频地址、你所在的地区和具体现象发到 [Issues](https://github.com/LeGao42/bilibili-accelerator/issues)。报告只包含必要的诊断信息，不含带签名参数的完整媒体地址。

## 限制

- 只管浏览器里的 B 站网页播放器，Apple TV 和手机 App 不在范围内。
- 网络状况本身就随地区和运营商变。脚本能改善一部分情况，但解决不了版权地区限制、源文件本身有问题，或者你本地网络的锅。
- 软路由方案为什么基本不管用（以及原生 App 的证书固定问题），见 [docs/router-proxy.md](docs/router-proxy.md)。
- 点播路由设计与实测说明见 [docs/vod-routing.md](docs/vod-routing.md)。

## 开发

```sh
npm test
npm run build
```

`npm test` 运行全部单元测试（零外部依赖，包含路由引擎、PCDN 改写、国内模式、缓存判定、时段评分与悬浮球布局测试）。面板和页面钩子另有一组浏览器测试：把构建好的用户脚本注入一个本地伪造的视频页，在 Chromium 和 WebKit 里跑，不访问 B 站。

```sh
npm install
npx playwright install chromium webkit
npm run test:browser
```

构建产物：

```text
dist/bilibili-accelerator.user.js
dist/extension/
```

版本号只在 `package.json` 里改，构建脚本会同步用户脚本头、扩展 manifest 和 `dist/README*.md`。`dist/` 是提交进仓库的，CI 会检查它和 `src/` 是否一致，所以提交前记得运行 `npm run build`。

## License

[MIT](./LICENSE)
