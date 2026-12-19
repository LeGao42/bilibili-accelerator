"use strict";

const fs = require("node:fs");
const path = require("node:path");

const PARTS_DIR = path.join(__dirname, "parts");

const PAGE_PARTS = Object.freeze([
  "01-config.js",
  "02-hooks.js",
  "03-engine.js",
  "04-multi-source.js",
  "05-speed.js",
  "06-badge.js",
  "07-i18n.js",
  "08-ui.js",
  "09-boot.js"
]);

const HEADER = `(function installBiliAccelerator(root) {
  "use strict";

  const core = root.BiliAcceleratorCore;
  const routing = root.BiliAcceleratorRouting;
  if (!core || !routing || root.__BILI_ACCELERATOR_INSTALLED__) {
    return;
  }
  root.__BILI_ACCELERATOR_INSTALLED__ = true;
`;

const FOOTER = `})(typeof globalThis !== "undefined" ? globalThis : window);\n`;

function readPageSource() {
  const body = PAGE_PARTS.map((name) =>
    fs.readFileSync(path.join(PARTS_DIR, name), "utf8").replace(/\s+$/, "")
  ).join("\n\n");
  return `${HEADER}\n${body}\n${FOOTER}`;
}

module.exports = { PAGE_PARTS, readPageSource };
