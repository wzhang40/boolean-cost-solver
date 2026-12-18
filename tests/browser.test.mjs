// Checks the page in real browser engines, driven by Playwright.
// Run: npm ci && npx playwright install && npm run test:browser
// Choose engines with ENGINES=chromium,firefox,webkit (default: all three).
// CHROMIUM_PATH=/path/to/chrome uses an installed Chrome instead of Playwright's own.
import { describe, test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import * as playwright from "playwright";

const PAGE_PATH = fileURLToPath(new URL("../index.html", import.meta.url));
const ENGINES = (process.env.ENGINES || "chromium,firefox,webkit").split(",");
const FILE_URL = pathToFileURL(PAGE_PATH).href;

// The same heavy model as in page.test.mjs: 128 nodes whose rules each mention 120 nodes.
function heavyModel() {
  const names = Array.from({ length: 128 }, (_, i) => "V" + i);
  const big = (k) => "ATLEAST(" + (60 + k % 5) + ", " + names.filter((_, i) => i !== k % 128).slice(0, 120).join(", ") + ")";
  return {
    rules: names.map((n, k) => [n, k % 2, 1 + (k % 7), big(k), 1 + (k % 5), "NOT " + big(k + 1)].join(" ; ")).join("\n"),
    goal: "ATLEAST(100, " + names.join(", ") + ")"
  };
}

// A small local web server that serves only the page, and remembers every request.
const serverRequests = [];
const server = http.createServer((request, response) => {
  serverRequests.push(request.url);
  if (request.url === "/") {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(readFileSync(PAGE_PATH));
  } else {
    response.writeHead(404);
    response.end();
  }
});
let HTTP_URL;
before(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  HTTP_URL = `http://127.0.0.1:${server.address().port}/`;
});
after(() => server.close());

// Runs in the page before its own script: records policy violations.
function initScript() {
  window.__problems = [];
  document.addEventListener("securitypolicyviolation", (e) => {
    if (!e.blockedURI.endsWith("/favicon.ico")) window.__problems.push(`policy: ${e.violatedDirective} ${e.blockedURI}`);
  });
}

for (const engine of ENGINES) {
  describe(engine, () => {
    let browser;
    before(async () => {
      const options = engine === "chromium" && process.env.CHROMIUM_PATH
        ? { executablePath: process.env.CHROMIUM_PATH, args: ["--disable-component-update"] } : {};
      browser = await playwright[engine].launch(options);
    });
    after(() => browser?.close());

    // Opens the page in a fresh context. Every request, error and policy violation is recorded.
    async function open(url = FILE_URL) {
      const context = await browser.newContext();
      const page = await context.newPage();
      const requests = [], errors = [];
      page.on("request", (r) => requests.push(r.url()));
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => { if (m.type() === "error" && !/favicon/.test(m.text())) errors.push(m.text()); });
      await page.addInitScript(initScript);
      await page.goto(url);
      const check = async () => {
        assert.deepEqual(errors, []);
        assert.deepEqual(await page.evaluate(() => window.__problems), []);
        assert.deepEqual(requests.filter((r) => r !== url && !r.endsWith("/favicon.ico")), []);
      };
      return { page, context, check };
    }

    async function solve(page) {
      await page.click("#btnSolve");
      await page.waitForSelector("#outputRoot .badge", { timeout: 20000 });
      return {
        badges: await page.locator("#outputRoot .badge").allTextContents(),
        cost: await page.locator(".stat .v").first().textContent(),
        rows: await page.locator("#outputRoot tbody tr").count()
      };
    }

    test("from a file and from a web server it loads nothing else and logs no error", async () => {
      for (const url of [FILE_URL, HTTP_URL]) {
        const { page, context, check } = await open(url);
        assert.match(await page.inputValue("#rulesInput"), /Asymmetric Reversible Lock/);
        await solve(page);
        await check();
        await context.close();
      }
      assert.deepEqual(serverRequests.filter((r) => r !== "/favicon.ico"), ["/"]);
    });

    test("the three presets give their stated costs, each plan independently verified", async () => {
      const { page, context, check } = await open();
      const expect = [["#btnPreset1", "11", 6], ["#btnPreset2", "9", 6], ["#btnPreset3", "16", 7]];
      for (const [button, cost, rows] of expect) {
        await page.click(button);
        const r = await solve(page);
        assert.deepEqual(r.badges, ["OPTIMAL", "VERIFIED"], button);
        assert.equal(r.cost, cost, button);
        assert.equal(r.rows, rows, button);
      }
      await page.click("#btnPreset1");
      await page.fill("#maxStepsInput", "4");
      const r = await solve(page);
      assert.equal(r.cost, "16");
      assert.equal(r.rows, 2);
      await check();
      await context.close();
    });

    test("out-of-range settings and bad rules are refused with a clear message", async () => {
      const { page, context, check } = await open();
      const cases = [
        ["#maxStepsInput", "31", "Max Steps must be a whole number from 1 to 30."],
        ["#maxStepsInput", "", "Max Steps must be a whole number from 1 to 30."],
        ["#timeoutInput", "40", "Timeout ms must be a whole number from 50 to 10000."],
        ["#maxStatesInput", "999", "Max States must be a whole number from 1000 to 250000."]
      ];
      for (const [field, text, message] of cases) {
        await page.click("#btnPreset1");
        await page.fill("#maxStepsInput", "10");
        await page.fill("#timeoutInput", "1000");
        await page.fill("#maxStatesInput", "150000");
        await page.fill(field, text);
        await page.click("#btnSolve");
        assert.equal(await page.textContent("#outputRoot .errbox"), "Input Error:\n" + message);
        assert.equal(await page.isEnabled("#btnSolve"), true);
      }
      await page.fill("#maxStatesInput", "150000");
      await page.fill("#rulesInput", "A ; 0 ; 1 ; B");
      await page.click("#btnSolve");
      assert.match(await page.textContent("#outputRoot .errbox"), /Unknown node 'B'/);
      await check();
      await context.close();
    });

    test("typed HTML stays text", async () => {
      const { page, context, check } = await open();
      await page.fill("#rulesInput", '<img src=x onerror="window.__ran=1"> ; 0 ; 1');
      await page.click("#btnSolve");
      assert.match(await page.textContent("#outputRoot .errbox"), /invalid node name '<img src=x onerror="window.__ran=1">'/);
      await page.fill("#rulesInput", "A ; 0 ; 1");
      await page.fill("#goalInput", "<b>A</b>");
      await page.click("#btnSolve");
      assert.match(await page.textContent("#outputRoot .errbox"), /Unexpected character '<'/);
      assert.equal(await page.locator("img, #outputRoot b").count(), 0);
      assert.equal(await page.evaluate(() => window.__ran), undefined);
      await check();
      await context.close();
    });

    test("a heavy model keeps the page responsive, and Stop ends it at once", async () => {
      const { page, context, check } = await open();
      const { rules, goal } = heavyModel();
      await page.fill("#rulesInput", rules);
      await page.fill("#goalInput", goal);
      await page.fill("#maxStepsInput", "30");
      await page.fill("#timeoutInput", "10000");
      // Measure the longest gap between timer ticks while the solver runs.
      await page.evaluate(() => {
        window.__gap = 0;
        let last = performance.now();
        window.__tick = setInterval(() => { const now = performance.now(); window.__gap = Math.max(window.__gap, now - last); last = now; }, 5);
      });
      await page.click("#btnSolve");
      await page.waitForFunction(() => /Expanded/.test(document.getElementById("liveStatus").textContent), null, { timeout: 10000 });
      await page.waitForTimeout(1500);
      const gap = await page.evaluate(() => window.__gap);
      const t0 = Date.now();
      await page.click("#btnStop");
      await page.waitForSelector("#outputRoot .badge", { timeout: 3000 });
      const stopMs = Date.now() - t0;
      console.log(`# ${engine}: longest gap while solving ${Math.round(gap)} ms; Stop took ${stopMs} ms`);
      assert.deepEqual(await page.locator("#outputRoot .badge").allTextContents(), ["CANCELLED"]);
      assert.equal(await page.isEnabled("#btnSolve"), true);
      assert.equal(await page.isEnabled("#btnStop"), false);
      assert.ok(gap < 600, `the page was blocked for ${gap} ms`);
      assert.ok(stopMs < 1500, `Stop took ${stopMs} ms`);
      await check();
      await context.close();
    });

    test("the policy is in force: added code does not run, and the browser refuses HTML from text", async () => {
      const { page, context } = await open();
      const result = await page.evaluate(() => {
        const attempt = (f) => { try { f(); return "allowed"; } catch (e) { return e.name; } };
        const html = attempt(() => { document.createElement("div").innerHTML = "<b>x</b>"; });
        const script = attempt(() => {
          const s = document.createElement("script");
          s.textContent = "window.__inline = 1";
          document.head.appendChild(s);
        });
        return { html, script, ran: window.__inline === 1 };
      });
      console.log(`# ${engine}: ${JSON.stringify(result)}`);
      assert.equal(result.ran, false);
      // Trusted Types: Chrome for Testing 153 and 158, Firefox 155 and WebKit 26.6 all enforce it.
      assert.deepEqual([result.html, result.script], ["TypeError", "TypeError"]);
      await context.close();
    });
  });
}
