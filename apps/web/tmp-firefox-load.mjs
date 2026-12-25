import { createServer } from "node:http";
import { firefox, devices } from "@playwright/test";
// Control: a page with no app code at all.
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
createServer((q, r) => {
  if (q.url.startsWith("/i")) return r.writeHead(200, { "content-type": "image/png" }).end(png);
  r.writeHead(200, { "content-type": "text/html" }).end("<title>x</title>" + Array.from({ length: 20 }, (_, i) => `<img src=/i${i}>`).join(""));
}).listen(3999);
const cases = {
  plain: ["http://localhost:3100/signup", {}],
  fixed: ["http://localhost:3100/signup", { fixed: true }],
};
async function worker(name, url, video, n, fixed) {
  let hangs = 0;
  let browser = await firefox.launch();
  for (let i = 0; i < n; i++) {
    const { defaultBrowserType: _, ...ff } = devices["Desktop Firefox"];
    const ctx = await browser.newContext({ ...ff, ...(video ? { recordVideo: { dir: "/tmp/v" } } : {}) });
    if (video) await ctx.tracing.start({ screenshots: true, snapshots: true });
    const page = await ctx.newPage();
    const open = new Set();
    page.on("request", (r) => open.add(r.url()));
    page.on("requestfinished", (r) => open.delete(r.url()));
    page.on("requestfailed", (r) => open.delete(r.url()));
    try {
      if (fixed) {
        await page.goto(url, { timeout: 12000, waitUntil: "commit" });
        await page.waitForFunction(() => document.readyState === "complete", null, { timeout: 12000 });
      } else await page.goto(url, { timeout: 12000 });
    } catch (e) {
      hangs++;
      const state = await Promise.race([
        page.evaluate(() => {
          const t = performance.getEntriesByType("navigation")[0];
          return { ready: document.readyState, loadEnd: t?.loadEventEnd, dcl: t?.domContentLoadedEventEnd, imgs: [...document.images].map((i) => [i.currentSrc, i.complete]) };
        }),
        new Promise((r) => setTimeout(() => r("evaluate hung"), 5000)),
      ]);
      console.log("HANG", name, i, JSON.stringify(state), "open:", [...open].join(" "), String(e).slice(0, 80));
    }
    await Promise.race([ctx.close(), new Promise((r) => setTimeout(r, 5000))]);
  }
  await browser.close();
  return hangs;
}
for (const [name, [url, o]] of Object.entries(cases)) {
  const t = Date.now();
  const video = o.video !== false;
  const h = await Promise.all([1, 2, 3].map(() => worker(name, url, video, name === "fixed" ? 200 : 60, o.fixed)));
  console.log("RESULT", name, "hangs", h.join("+"), "in", Math.round((Date.now() - t) / 1000), "s");
}
process.exit(0);
