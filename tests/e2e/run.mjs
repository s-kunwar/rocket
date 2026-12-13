// E2E harness: launches system Chrome with the unpacked Rocket extension,
// captures console/page errors from all contexts, and walks the main flows.
// Usage: node tests/e2e/run.mjs [flowName]
import { chromium } from "playwright-core";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve } from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "../..");
const DIST = join(ROOT, "extension", "dist");
const OUT = join(__dirname, "artifacts");
mkdirSync(OUT, { recursive: true });

const CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const onlyFlow = process.argv[2] || null;

const errors = [];
function note(ctx, kind, text) {
  const line = `[${ctx}] ${kind}: ${text}`;
  errors.push(line);
  console.log(line);
}

const context = await chromium.launchPersistentContext(join(OUT, "profile"), {
  executablePath: CHROME,
  headless: false,
  // Playwright adds --disable-extensions by default; must remove it or --load-extension is ignored.
  ignoreDefaultArgs: ["--disable-extensions"],
  args: [
    `--disable-extensions-except=${DIST}`,
    `--load-extension=${DIST}`,
    "--no-first-run",
    "--no-default-browser-check",
  ],
});

context.on("page", (page) => {
  page.on("console", (msg) => {
    if (msg.type() === "error" || msg.type() === "warning") {
      note(page.url().slice(0, 60), "console." + msg.type(), msg.text().slice(0, 400));
    }
  });
  page.on("pageerror", (err) => note(page.url().slice(0, 60), "pageerror", String(err).slice(0, 400)));
});

context.on("serviceworker", (sw) => {
  sw.on("console", (msg) => {
    if (msg.type() === "error" || msg.type() === "warning") {
      note("serviceworker", "console." + msg.type(), msg.text().slice(0, 400));
    }
  });
});

async function shot(page, name) {
  const p = join(OUT, name + ".png");
  await page.screenshot({ path: p }).catch(() => {});
  console.log("screenshot:", p);
}

async function getExtId() {
  for (let i = 0; i < 10; i++) {
    const sws = context.serviceWorkers();
    if (sws.length) return new URL(sws[0].url()).host;
    await new Promise((r) => setTimeout(r, 500));
  }
  // SW may be installed but asleep (MV3 lazy start). Read the ID from chrome://extensions.
  const page = await context.newPage();
  await page.goto("chrome://extensions").catch(() => {});
  await page.waitForTimeout(1500);
  const id = await page.evaluate(() => {
    const mgr = document.querySelector("extensions-manager");
    const list = mgr?.shadowRoot?.querySelector("extensions-item-list");
    const items = list?.shadowRoot?.querySelectorAll("extensions-item") || [];
    for (const item of items) {
      const name = item.shadowRoot?.querySelector("#name")?.textContent || "";
      if (/rocket/i.test(name)) return item.id;
    }
    return null;
  }).catch(() => null);
  console.log("ext id from chrome://extensions:", id);
  await page.close().catch(() => {});
  return id;
}

async function flowNewtab() {
  console.log("\n=== FLOW: newtab dungeon ===");
  const page = await context.newPage();
  const extId = await getExtId();
  console.log("extension id:", extId);
  if (!extId) {
    note("newtab", "fatal", "no service worker / extension id");
    // Dump what targets exist for diagnosis
    for (const p of context.pages()) console.log("open page:", p.url());
    await shot(page, "00-no-sw");
    return;
  }
  await page.goto(`chrome-extension://${extId}/newtab.html`);
  await page.waitForTimeout(1500);
  await shot(page, "01-newtab-welcome");

  const forgeBtn = page.getByRole("button", { name: /Forge your first dungeon/i });
  if (await forgeBtn.count()) {
    await forgeBtn.first().click();
    await page.waitForTimeout(500);
    await shot(page, "02-forge-form");
    const ta = page.locator("textarea").first();
    await ta.fill("Linear equations\nPhotosynthesis\nSpanish verb conjugation\nReact hooks");
    await page.getByRole("button", { name: /Create dungeon/i }).click();
    await page.waitForTimeout(2500);
    await shot(page, "03-dungeon-map");
    const nodeCount = await page.locator("text=Master").count().catch(() => 0);
    console.log("map nodes visible (Master text):", nodeCount);
    const firstNode = page.locator("text=Linear equations").first();
    if (await firstNode.count()) {
      await firstNode.click().catch((e) => note("newtab", "click", String(e).slice(0, 200)));
      await page.waitForTimeout(1200);
      await shot(page, "04-sparring-open");
      const input = page.locator('input[placeholder*="Defend"]').first();
      if (await input.count()) {
        await input.fill("Because both sides stay equal when you apply the same operation to each side.");
        await page.getByRole("button", { name: /Argue/i }).click();
        await page.waitForTimeout(4000);
        await shot(page, "05-sparring-reply");
      }
    }
  }
  await page.close();
}

async function flowContent() {
  console.log("\n=== FLOW: content pet on demo page ===");
  const page = await context.newPage();
  const demoUrl = "file:///" + join(ROOT, "demo-pages", "index.html").replace(/\\/g, "/");
  await page.goto(demoUrl).catch((e) => note("content", "goto", String(e).slice(0, 200)));
  await page.waitForTimeout(2500);
  await shot(page, "06-content-demo");
  const host = await page.evaluate(() => !!document.getElementById("rocket-companion-host"));
  console.log("companion host present:", host);
  const shadowText = await page.evaluate(() => {
    const h = document.getElementById("rocket-companion-host");
    return h?.shadowRoot ? h.shadowRoot.textContent?.slice(0, 200) : "(no shadow)";
  }).catch(() => "(eval failed)");
  console.log("shadow text:", shadowText);
  await page.mouse.click(1250, 650).catch(() => {});
  await page.waitForTimeout(800);
  await shot(page, "07-content-panel");
  await page.close();
}

async function flowPopup() {
  console.log("\n=== FLOW: popup ===");
  const extId = await getExtId();
  if (!extId) return;
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extId}/popup.html`);
  await page.waitForTimeout(1200);
  await shot(page, "08-popup");
  await page.close();
}

try {
  if (!onlyFlow || onlyFlow === "newtab") await flowNewtab();
  if (!onlyFlow || onlyFlow === "content") await flowContent();
  if (!onlyFlow || onlyFlow === "popup") await flowPopup();
} catch (e) {
  note("harness", "fatal", String(e).slice(0, 500));
} finally {
  writeFileSync(join(OUT, "errors.txt"), errors.join("\n") || "(no errors captured)", "utf8");
  console.log(`\n=== DONE. ${errors.length} error/warning lines captured -> artifacts/errors.txt ===`);
  await context.close().catch(() => {});
  process.exit(errors.length ? 1 : 0);
}
