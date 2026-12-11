import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { gzipSync } from "node:zlib";
import { analyze, audit, formatText } from "../audit-site.mjs";

const GOOD_HTML = [
  "<!doctype html><html><head>",
  "<title>Acme Studio - brand and website design for small teams</title>",
  "<meta name=\"description\" content=\"Acme Studio builds brand identity and websites for small teams that need to look sharp.\">",
  "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">",
  "<meta name=\"robots\" content=\"index,follow\">",
  "<link rel=\"canonical\" href=\"https://acme.example/\">",
  "<link rel=\"icon\" href=\"/favicon.ico\">",
  "</head><body><h1>Acme Studio</h1>",
  "<img src=\"/a.png\" alt=\"team\"><img src=\"/b.png\" alt=\"office\">",
  "</body></html>",
].join("");

const BAD_HTML = [
  "<!doctype html><html><head><title>Short</title></head><body>",
  "<img src=\"/a.png\"><img src=\"/b.png\"><img src=\"/c.png\">",
  "</body></html>",
].join("");

test("analyze: clean page scores 100 with no issues", () => {
  const r = analyze(GOOD_HTML, { enc: "gzip", robotsOk: true, sitemapOk: true });
  assert.equal(r.issues.length, 0);
  assert.equal(r.score, 100);
  assert.ok(r.good.length >= 1);
});

test("analyze: broken page reports each missing check", () => {
  const r = analyze(BAD_HTML, { enc: "", robotsOk: false, sitemapOk: false });
  const ids = r.findings.map((f) => f.id);
  for (const id of [
    "title-length",
    "meta-description",
    "h1-missing",
    "viewport-missing",
    "canonical-missing",
    "robots-missing",
    "favicon-missing",
    "compression-missing",
    "img-alt",
    "robots-txt",
    "sitemap-xml",
  ]) {
    assert.ok(ids.includes(id), "missing finding: " + id);
  }
  assert.equal(r.score, Math.max(0, 100 - r.issues.length * 8));
});

test("analyze: image alt count is exact", () => {
  const r = analyze(BAD_HTML, { enc: "gzip" });
  const alt = r.findings.find((f) => f.id === "img-alt");
  assert.ok(alt);
  assert.match(alt.message, /3 images without alt/);
});

test("analyze: russian locale switches messages", () => {
  const ru = analyze(BAD_HTML, { enc: "gzip", lang: "ru" });
  const ruDesc = ru.findings.find((f) => f.id === "meta-description");
  assert.ok(ruDesc);
  assert.match(ruDesc.message, /Нет meta description/);
  const en = analyze(BAD_HTML, { enc: "gzip", lang: "en" });
  assert.match(en.findings.find((f) => f.id === "meta-description").message, /No meta description/);
});

test("audit: works against a local server and reports status and score", async () => {
  const server = createServer((req, res) => {
    if (req.url === "/robots.txt" || req.url === "/sitemap.xml") {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("ok");
      return;
    }
    res.writeHead(200, { "content-type": "text/html", "content-encoding": "gzip" });
    res.end(gzipSync(Buffer.from(GOOD_HTML)));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  try {
    const report = await audit("http://127.0.0.1:" + port + "/", { timeoutMs: 5000 });
    assert.equal(report.status, 200);
    assert.equal(report.score, 100);
    assert.equal(report.issues.length, 0);
    assert.ok(report.ms >= 0);
    assert.ok(report.checkedAt);
  } finally {
    server.close();
  }
});

test("formatText: renders score and findings", () => {
  const r = analyze(BAD_HTML, { enc: "" });
  const text = formatText({ host: "x.example", score: r.score, ms: 12, issues: r.issues, good: r.good, findings: r.findings });
  assert.match(text, /score \d+\/100/);
  assert.match(text, /Issues:/);
});
