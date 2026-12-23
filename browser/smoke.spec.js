const fs = require("node:fs");
const path = require("node:path");
const pkg = require("../package.json");
const { test, expect, PCDN, PCDN_VIDEO, ISSUED_VIDEO, SEGMENT_BYTES } = require("./site");

// What the unit tests can't see, because they run the page script against a
// stub DOM: that the built userscript installs in a real browser, that its
// hooks sit where the page's own code goes through them, and that the panel
// renders. Routing decisions stay with the unit tests, and playback against
// the real site stays a manual check before a release.

const LIGHT_INK = "rgb(23, 32, 42)";
const DARK_INK = "rgb(232, 237, 242)";

const badge = (page) => page.getByRole("button", { name: "Bilibili Accelerator" });
const panel = (page) => page.locator("#bili-accelerator-panel");

test("the userscript installs and the panel opens from the badge", async ({ page }) => {
  expect(await page.evaluate(() => window.BiliAccelerator.getDiagnostics().version)).toBe(pkg.version);
  await expect(panel(page)).toBeHidden();
  await badge(page).click();
  await expect(panel(page)).toBeVisible();
  // The page's inline playurl was rewritten on the way in, and until a video
  // plays that is what the panel reports.
  await expect(page.locator("#ba-word")).toHaveText("Playing smoothly");
  await page.locator("body").click({ position: { x: 20, y: 20 } });
  await expect(panel(page)).toBeHidden();
});

// An XHR response is covered where the page parses its text, which goes
// through the JSON.parse hook.
test("a playurl is rewritten when the page reads it inline, by fetch, or by XHR", async ({ page }) => {
  const read = await page.evaluate(async () => ({
    inline: window.__playinfo__,
    fetch: await window.fixture.fetchPlayurl(),
    xhr: await window.fixture.xhrPlayurl()
  }));
  for (const how of ["inline", "fetch", "xhr"]) {
    expect(read[how].data.dash.video[0].baseUrl, how).toBe(ISSUED_VIDEO);
    expect(JSON.stringify(read[how]), how).not.toContain(PCDN);
  }
});

test("a fragment the player downloads shows up in the panel", async ({ page, site }) => {
  await badge(page).click();
  const received = await page.evaluate(async () => {
    const info = await window.fixture.fetchPlayurl();
    return window.fixture.loadSegment(info.data.dash.video[0].baseUrl);
  });
  expect(received).toBe(SEGMENT_BYTES);
  expect(site.segments).toEqual([ISSUED_VIDEO]);
  await expect(page.locator("#ba-word")).toHaveText("Playing smoothly");
  await expect(page.locator("#ba-note")).toHaveText("Native server · Overseas · Tencent Cloud");
  // The speed card leaves its empty state on the meter's next tick, which is
  // also the first time the chart is drawn on a real canvas.
  await expect(page.locator("#ba-speed")).not.toHaveClass(/empty/);
  await expect(page.locator("#ba-spd-canvas")).toBeVisible();
});

test("a request for a PCDN node leaves the browser for the rewritten URL", async ({ page, site }) => {
  const rewritten = await page.evaluate((url) => window.BiliAccelerator.rewriteUrl(url), PCDN_VIDEO);
  expect(new URL(rewritten).host).not.toBe(PCDN);
  await page.evaluate((url) => window.fixture.loadSegment(url), PCDN_VIDEO);
  expect(site.segments).toEqual([rewritten]);
});

test("the panel follows the system theme until one is picked, and keeps the pick", async ({ page }) => {
  const word = page.locator("#ba-word");
  await badge(page).click();
  await expect(word).toHaveCSS("color", LIGHT_INK);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(word).toHaveCSS("color", DARK_INK);

  await page.getByRole("button", { name: "Light theme" }).click();
  await expect(word).toHaveCSS("color", LIGHT_INK);
  await page.getByRole("button", { name: "中" }).click();
  await expect(word).toHaveText("播放流畅");

  await page.reload();
  await badge(page).click();
  await expect(word).toHaveText("播放流畅");
  await expect(word).toHaveCSS("color", LIGHT_INK);
});

// ---- one line per note ------------------------------------------------------

// The panel's strings live inside the page script's closure. Read the table
// out of the source so that a note added later is measured without anyone
// having to list it here.
function panelStrings() {
  const source = require("../src/page").readPageSource();
  const table = /\n  const STRINGS = (\{\n[\s\S]*?\n  \});\n/.exec(source);
  if (!table) {
    throw new Error("STRINGS not found in the page script; panelStrings() needs to follow it");
  }
  return new Function("return " + table[1])();
}

// A note is fixed text, or a function of a server label or of a count. Its
// parameter name says which.
function variants(note, servers) {
  if (typeof note === "string") {
    return [note];
  }
  const param = /\(\s*(\w*)\s*\)/.exec(String(note))[1];
  if (param === "server") {
    return servers.map((server) => note(server));
  }
  if (param === "n") {
    return [1, 12].map((n) => note(n));
  }
  throw new Error("a note takes \"" + param + "\"; variants() needs a value to measure it with");
}

// Everything the status line and the count under it can say. Server labels
// are built as hostLabel() builds them, for every region and vendor.
function statusTexts(strings) {
  const servers = Object.values(strings.regions).flatMap((region) =>
    Object.values(strings.vendors).map((vendor) => region + " · " + vendor));
  const notes = Object.values(strings.status).map((pair) => pair[1])
    .concat(Object.values(strings.notes).flatMap((note) => variants(note, servers)));
  const counts = variants(strings.switchCount, servers).concat(variants(strings.p2pCount, servers));
  return { notes: notes.filter(Boolean), counts };
}

// Runs in the page. Returns every note that isn't exactly one line: the
// switch rows as rendered, and each status text set into its own element.
function notesOffOneLine(texts) {
  const shadow = document.getElementById("bili-accelerator-button").shadowRoot;
  const lines = (el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.top))).size;
  };
  const off = [];
  shadow.querySelectorAll(".ba-switch-note").forEach((el) => {
    if (el.closest && el.closest("[hidden]")) {
      return;
    }
    if (lines(el) !== 1) {
      off.push(el.textContent);
    }
  });
  [["ba-note", texts.notes], ["ba-count", texts.counts]].forEach(([id, list]) => {
    const el = shadow.getElementById(id);
    const shown = el.textContent;
    list.forEach((text) => {
      el.textContent = text;
      if (lines(el) !== 1) {
        off.push(text);
      }
    });
    el.textContent = shown;
  });
  return off;
}

test.describe("with room for the whole panel", () => {
  // Tall enough that the open panel doesn't scroll: where scrollbars take up
  // space, one would come out of the width of every row.
  test.use({ viewport: { width: 1280, height: 1100 } });

  // Widths depend on the font. CI runs this on macOS, so it measures the
  // system font there, the same one the notes were written against.
  test("every note fits on one line in English and Chinese", async ({ page }) => {
    const strings = panelStrings();
    const off = { en: [], zh: [] };
    await badge(page).click();
    await page.locator("#ba-adv-toggle").click();
    await page.locator("#ba-pro-toggle").click();
    const serverSelect = page.locator("select:has(option[value=fixed])");
    // Measure both auto (shows multi-server) and fixed (shows Akamai) so every
    // switch row is measured while visible.
    for (const mode of ["auto", "fixed"]) {
      await serverSelect.selectOption(mode);
      for (const [lang, button] of [["en", "EN"], ["zh", "中"]]) {
        await page.getByRole("button", { name: button, exact: true }).click();
        await expect(page.locator("#ba-adv-label")).toHaveText(strings[lang].advHide);
        await expect(page.locator("#ba-pro-label")).toHaveText(strings[lang].proHide);
        const bad = await page.evaluate(notesOffOneLine, statusTexts(strings[lang]));
        off[lang].push(...bad);
      }
    }
    expect(off).toEqual({ en: [], zh: [] });
  });
});

test("pro controls stay tucked away until Pro options is expanded, and palette has 4 curated accents", async ({ page }) => {
  await badge(page).click();
  await page.locator("#ba-adv-toggle").click();
  await expect(page.locator(".ba-sw")).toHaveCount(4);
  await expect(page.locator("#ba-pro")).toBeHidden();
  await expect(page.locator("#ba-diag")).toBeHidden();

  await page.locator("#ba-pro-toggle").click();
  await expect(page.locator("#ba-pro")).toBeVisible();
  await expect(page.locator("#ba-diag")).toBeVisible();
});

test("mainland mode filters overseas options in fixed-server picker and updates selection", async ({ page }) => {
  await badge(page).click();
  await page.locator("#ba-adv-toggle").click();
  await page.locator("#ba-pro-toggle").click();
  await page.locator("select:has(option[value=fixed])").selectOption("fixed");
  const fixedHost = page.locator("#ba-fixed-host");
  const before = await fixedHost.locator("option").evaluateAll((els) => els.map((e) => e.value));
  expect(before).toContain("upos-sz-mirrorcosov.bilivideo.com");

  await page.locator("#ba-mainland").check({ force: true });
  const after = await fixedHost.locator("option").evaluateAll((els) => els.map((e) => e.value));
  expect(after.some((v) => v.includes("ov.bilivideo.com"))).toBe(false);
  await expect(fixedHost).toHaveValue("upos-sz-mirrorali.bilivideo.com");
});

test("Alt+B hides and restores the badge, and clear-history works", async ({ page }) => {
  await badge(page).click();
  await page.locator("#ba-adv-toggle").click();
  await page.locator("#ba-pro-toggle").click();
  await page.locator("#ba-clear-history").click();
  await expect(page.locator("#ba-clear-history")).toHaveText("Cleared ✓");

  await page.locator("#ba-badge-hide").click();
  await expect(badge(page)).toBeHidden();
  await page.keyboard.press("Alt+KeyB");
  await expect(badge(page)).toBeVisible();
});

test("multi-source handles large fragments cleanly and stays transparent when primary keeps up", async ({ page }) => {
  await badge(page).click();
  await page.locator("#ba-adv-toggle").click();
  await page.locator("#ba-pro-toggle").click();
  await page.locator("#ba-multi").check({ force: true });

  const result = await page.evaluate(async () => {
    const info = await window.fixture.fetchPlayurl();
    const url = info.data.dash.video[0].baseUrl;
    await window.fixture.loadRangeChecked(url, 0, 999);
    const big = await window.fixture.loadRangeChecked(url, 1000, 1000 + 1024 * 1024 - 1);
    return { big, diag: window.BiliAccelerator.getDiagnostics() };
  });

  expect(result.big).toEqual({ status: 206, byteLength: 1024 * 1024, ok: true });
  expect(result.diag.session.multi.fragments).toBe(1);
  expect(result.diag.session.multi.helped).toBe(0);
  expect(result.diag.session.multi.mode).toBe("reactive");
  // When the primary host handles the fragment alone, the panel stays seamless.
  await expect(page.locator("#ba-note")).toHaveText("Native server · Overseas · Tencent Cloud");
});
