#!/usr/bin/env node
/**
 * SiteCheck - fast technical website audit (speed + SEO).
 *
 * Usage:
 *   node audit-site.mjs example.com            # JSON to stdout
 *   node audit-site.mjs example.com --text     # human readable summary
 *   node audit-site.mjs example.com --ru       # Russian messages
 *
 * Scoring: 100 points minus 8 per finding, floored at 0.
 * The same scoring rule applies to every check, so the number is comparable across sites.
 */
import { readFile } from "node:fs/promises";

const UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

const MESSAGES = {
  en: {
    noTitle: ["No <title>", "Add a keyword-focused title"],
    titleLen: (n) => [`Title is ${n} chars (target 30-180)`, "Rewrite the title"],
    noDescription: ["No meta description", "Add a 120-160 char description"],
    noH1: ["No H1 on the page", "Keep exactly one H1"],
    noViewport: ["No meta viewport", "Add meta viewport"],
    noCanonical: ["No rel=canonical", "Add rel=canonical"],
    noRobots: ["No meta robots", "Add meta robots"],
    noFavicon: ["No favicon referenced", "Add a favicon"],
    noCompression: ["No gzip/brotli compression", "Enable compression on the server"],
    noAlt: (n) => [`${n} images without alt text`, "Add alt text"],
    robotsMissing: (p, s) => [`${p} not reachable (${s})`, `Add ${p}`],
    robotsUnreachable: (p) => [`${p} not reachable`, `Add ${p}`],
    titleOk: "Title length is fine",
  },
  ru: {
    noTitle: ["Нет <title>", "Добавить title с ключевым запросом"],
    titleLen: (n) => [`Title ${n} симв. (норма 30-180)`, "Переписать title"],
    noDescription: ["Нет meta description", "Добавить description 120-160 симв."],
    noH1: ["H1 встречается 0 раз", "Оставить один H1"],
    noViewport: ["Нет viewport", "Добавить meta viewport"],
    noCanonical: ["Нет canonical", "Добавить rel=canonical"],
    noRobots: ["Нет meta robots", "Добавить meta robots"],
    noFavicon: ["Нет favicon.ico", "Добавить favicon"],
    noCompression: ["Нет gzip/brotli", "Включить сжатие на сервере"],
    noAlt: (n) => [`${n} изображений без alt`, "Добавить alt"],
    robotsMissing: (p, s) => [`${p} недоступен (${s})`, `Добавить ${p}`],
    robotsUnreachable: (p) => [`${p} недоступен`, `Добавить ${p}`],
    titleOk: "Title корректный",
  },
};

/**
 * Pure analysis of an HTML document. No network access, so it is fully unit-testable.
 * @param {string} html
 * @param {{enc?: string, robotsOk?: boolean, sitemapOk?: boolean, lang?: "en"|"ru"}} ctx
 */
export function analyze(html, ctx = {}) {
  const t = MESSAGES[ctx.lang === "ru" ? "ru" : "en"];
  const findings = [];
  const good = [];

  const add = (id, pair, severity = "warning") =>
    findings.push({ id, message: pair[0], fix: pair[1], severity });

  const title = (html.match(/<title[^>]*>([^<]{0,200})/i) || [])[1] || "";
  if (!title.trim()) add("title-missing", t.noTitle, "error");
  else if (title.trim().length < 30 || title.trim().length > 180)
    add("title-length", t.titleLen(title.trim().length));
  else good.push(t.titleOk);

  if (!/<meta[^>]+name=["']description["'][^>]*content=["'][^"']{3,}/i.test(html))
    add("meta-description", t.noDescription, "error");
  if (!/<h1[\s>]/i.test(html)) add("h1-missing", t.noH1);
  if (!/name=["']viewport["']/i.test(html)) add("viewport-missing", t.noViewport);
  if (!/rel=["']canonical["']/i.test(html)) add("canonical-missing", t.noCanonical);
  if (!/name=["']robots["']/i.test(html)) add("robots-missing", t.noRobots);
  if (!/favicon/i.test(html)) add("favicon-missing", t.noFavicon);
  if (!/content=["'][^"']*<\/title>/i.test(html) && !/gzip|br/i.test(ctx.enc || ""))
    add("compression-missing", t.noCompression);

  const imgs = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  const noAlt = imgs.filter((i) => !/\salt\s*=/i.test(i)).length;
  if (noAlt > 0) add("img-alt", t.noAlt(noAlt));

  if (ctx.robotsOk === false) add("robots-txt", t.robotsMissing("/robots.txt", "404"));
  if (ctx.sitemapOk === false) add("sitemap-xml", t.robotsMissing("/sitemap.xml", "404"));

  const issues = findings.map((f) => [f.message, f.fix]);
  const score = Math.max(0, 100 - issues.length * 8);
  return { score, issues, good, findings };
}

/**
 * Audit a live site.
 * @param {string} target host name or full URL (http://127.0.0.1:8080 works for local tests)
 * @param {{lang?: "en"|"ru", timeoutMs?: number}} opts
 */
export async function audit(target, opts = {}) {
  const t0 = Date.now();
  const url = /^https?:\/\//i.test(target) ? target : "https://" + target;
  const host = new URL(url).host;
  const lang = opts.lang === "ru" ? "ru" : "en";
  const t = MESSAGES[lang];
  const timeoutMs = opts.timeoutMs || 12000;

  const res = await fetch(url, {
    headers: { "User-Agent": UA, "Accept": "text/html" },
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs),
  });
  const html = await res.text();
  const ms = Date.now() - t0;

  let robotsOk = true;
  let sitemapOk = true;
  for (const p of ["/robots.txt", "/sitemap.xml"]) {
    try {
      const r = await fetch(new URL(p, url), {
        headers: { "User-Agent": UA },
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!r.ok) {
        if (p === "/robots.txt") robotsOk = false;
        else sitemapOk = false;
      }
    } catch {
      if (p === "/robots.txt") robotsOk = false;
      else sitemapOk = false;
    }
  }

  const { score, issues, good, findings } = analyze(html, {
    enc: res.headers.get("content-encoding") || "",
    robotsOk,
    sitemapOk,
    lang,
  });

  return {
    host,
    url,
    status: res.status,
    score,
    ms,
    issues,
    good,
    findings,
    bytes: html.length,
    checkedAt: new Date().toISOString(),
  };
}

export function formatText(report) {
  const lines = [];
  lines.push(report.host + " - score " + report.score + "/100 (" + report.ms + " ms)");
  if (report.issues.length === 0) lines.push("No issues found.");
  else {
    lines.push("Issues:");
    for (const f of report.findings) lines.push("  - [" + f.severity + "] " + f.message + " -> " + f.fix);
  }
  if (report.good.length) lines.push("OK: " + report.good.join("; "));
  return lines.join("\n");
}

if (process.argv[1] && process.argv[1].endsWith("audit-site.mjs") && process.argv[2]) {
  const args = process.argv.slice(2);
  const target = args.find((a) => !a.startsWith("--"));
  const lang = args.includes("--ru") ? "ru" : "en";
  const report = await audit(target, { lang });
  console.log(args.includes("--text") ? formatText(report) : JSON.stringify(report, null, 2));
  process.exitCode = report.issues.length ? 1 : 0;
}
