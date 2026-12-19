  // ---- UI -----------------------------------------------------------------

  const STRINGS = {
    en: {
      title: "Bilibili Accelerator",
      status: {
        off: ["Acceleration off", "Turn it on to move slow videos to faster servers"],
        idle: ["Ready", "Open a video and it'll kick in"],
        smooth: ["Playing smoothly", ""],
        testing: ["Testing other servers…", ""],
        buffering: ["Buffering", ""],
        slow: ["Slow network", ""]
      },
      notes: {
        native: function (server) { return "Native server · " + server; },
        multi: function (n) { return "Downloading from " + n + " servers at once"; },
        switched: function (server) { return "Switched to " + server; },
        fixed: function (server) { return "Fixed server · " + server; },
        short: "The current server is too slow for this video",
        failing: "The current server is failing requests",
        stuck: "This part of the video is downloading too slowly",
        comparing: function (n) { return "Comparing " + n + " servers"; },
        keepingUp: "The server is keeping up; waiting for the player",
        measuring: "Measuring the current server",
        fastest: function (n) { return "Compared " + n + " servers; this one is fastest"; }
      },
      regions: { overseas: "Overseas", mainland: "Mainland" },
      vendors: { tencent: "Tencent Cloud", alibaba: "Alibaba Cloud", huawei: "Huawei Cloud", baidu: "Baidu Cloud", akamai: "Akamai" },
      switchCount: function (n) { return "Switched servers " + n + (n === 1 ? " time" : " times") + " on this video"; },
      p2pCount: function (n) { return "Kept " + n + " P2P node" + (n === 1 ? "" : "s") + " out of playback"; },
      spdTitle: "Download speed",
      spdUnit: "Mbps",
      spdPeak: "peak",
      cacheLabel: "cache",
      spdBuffering: "seconds buffered ahead",
      bufTitle: "Buffer ahead",
      bufUnit: "s",
      spdWaiting: "Waiting for playback…",
      masterTitle: "Acceleration",
      masterNote: "Speed up slow videos automatically",
      retest: "Test other servers",
      advShow: "Advanced settings",
      advHide: "Hide advanced",
      fAccent: "Accent",
      fBadge: "⚡ button",
      badgeReset: "Reset",
      badgeHide: "Hide · Alt+B",
      fRouting: "Routing",
      testNow: "Test now",
      clearHistory: "Clear history",
      historyCleared: "Cleared ✓",
      themeLight: "Light theme", themeDark: "Dark theme",
      accents: {
        bili: "Bilibili Blue", teal: "Teal", emerald: "Emerald", violet: "Violet",
        pink: "Pink", sunset: "Sunset", graphite: "Graphite"
      },
      fServer: "Server", fWhen: "Apply to", fFixed: "Fixed server", fMcdn: "MCDN",
      selAuto: "Auto (by measurement)", selFixed: "Use a fixed server",
      hostCustom: "Custom…", fCustomHost: "Server address", hostPlaceholder: "Enter a server address",
      modeBad: "P2P/PCDN nodes only", modeForce: "All video requests",
      mcdnAll: "Proxy all MCDN", mcdnV1: "Proxy /v1 only", mcdnReplace: "Replace host",
      portTitle: "Catch hidden PCDN", portNote: "Treat odd ports as slow (recommended)",
      stallTitle: "Auto-switch servers", stallNote: "Switch when a server can't keep up",
      mainlandTitle: "Mainland servers only", mainlandNote: "Skip overseas servers (for mainland China)",
      multiTitle: "Multi-server download", multiNote: "Experimental: fetch from several servers at once",
      akamaiTitle: "Rewrite Akamai", akamaiNote: "Only if Akamai is slow on your network",
      p2pTitle: "Stop bandwidth sharing", p2pNote: "Block Bilibili's P2P upload (reload to apply)",
      diag: "Copy report", diagCopied: "Copied ✓", diagConsole: "See console",
      reload: "Reload"
    },
    zh: {
      title: "Bilibili Accelerator",
      status: {
        off: ["已关闭加速", "打开后自动为慢视频选择更快的线路"],
        idle: ["就绪", "打开视频后自动生效"],
        smooth: ["播放流畅", ""],
        testing: ["正在测试其他线路…", ""],
        buffering: ["缓冲中", ""],
        slow: ["网络较慢", ""]
      },
      notes: {
        native: function (server) { return "原生线路 · " + server; },
        multi: function (n) { return "多线路并行下载 · " + n + " 条线路"; },
        switched: function (server) { return "已切换到 " + server; },
        fixed: function (server) { return "固定线路 · " + server; },
        short: "当前线路速度不足",
        failing: "当前线路请求失败",
        stuck: "当前片段下载过慢",
        comparing: function (n) { return "正在比较 " + n + " 条线路"; },
        keepingUp: "线路速度正常，等待播放器缓冲",
        measuring: "正在测量当前线路",
        fastest: function (n) { return "已比较 " + n + " 条线路，当前线路最快"; }
      },
      regions: { overseas: "海外", mainland: "大陆" },
      vendors: { tencent: "腾讯云", alibaba: "阿里云", huawei: "华为云", baidu: "百度云", akamai: "Akamai" },
      switchCount: function (n) { return "本视频切换了 " + n + " 次线路"; },
      p2pCount: function (n) { return "已避开 " + n + " 个 P2P 节点"; },
      spdTitle: "下载速度",
      spdUnit: "Mbps",
      spdPeak: "峰值",
      cacheLabel: "缓存命中",
      spdBuffering: "已缓冲秒数",
      bufTitle: "缓冲时长",
      bufUnit: "秒",
      spdWaiting: "等待播放…",
      masterTitle: "加速",
      masterNote: "自动为慢视频提速",
      retest: "测试其他线路",
      advShow: "高级设置",
      advHide: "收起高级设置",
      fAccent: "主题色",
      fBadge: "悬浮球",
      badgeReset: "复位",
      badgeHide: "隐藏 · Alt+B",
      fRouting: "线路管理",
      testNow: "立即测速",
      clearHistory: "清除记录",
      historyCleared: "已清除 ✓",
      themeLight: "浅色", themeDark: "深色",
      accents: {
        bili: "哔哩蓝", teal: "青碧", emerald: "翠绿", violet: "星紫",
        pink: "少女粉", sunset: "落日橙", graphite: "石墨灰"
      },
      fServer: "服务器", fWhen: "适用范围", fFixed: "固定服务器", fMcdn: "MCDN",
      selAuto: "自动（按实测选择）", selFixed: "使用固定服务器",
      hostCustom: "自定义…", fCustomHost: "服务器地址", hostPlaceholder: "请输入服务器地址",
      modeBad: "仅 P2P/PCDN 节点", modeForce: "所有视频请求",
      mcdnAll: "代理所有 MCDN", mcdnV1: "仅代理 /v1", mcdnReplace: "替换域名",
      portTitle: "抓取隐藏 PCDN", portNote: "把奇怪端口的服务器当作慢节点（推荐）",
      stallTitle: "自动切换线路", stallNote: "线路速度不足时，自动切换到更快的线路",
      mainlandTitle: "仅使用国内线路", mainlandNote: "跳过海外节点（适合中国大陆网络）",
      multiTitle: "多线路并行下载", multiNote: "实验功能：同时从几条线路分段下载",
      akamaiTitle: "改写 Akamai", akamaiNote: "仅当 Akamai 在你的网络上很慢时使用",
      p2pTitle: "停止带宽共享", p2pNote: "阻止 B 站的 P2P 上传（刷新后生效）",
      diag: "复制诊断报告", diagCopied: "已复制 ✓", diagConsole: "见控制台",
      reload: "刷新"
    }
  };

  function lang() {
    return config.lang === "zh" ? "zh" : "en";
  }

  function t(key) {
    return STRINGS[lang()][key];
  }

