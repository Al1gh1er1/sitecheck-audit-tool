#!/usr/bin/env node
/**
 * SiteCheck - fast technical website audit (speed + SEO).
 *
 * Usage:
 *   node audit-site.mjs example.com            # JSON to stdout
 *   node audit-site.mjs example.com --text     # human readable summary
 *   node audit-site.mjs example.com --html     # standalone HTML report
 *   node audit-site.mjs example.com --ru       # Russian messages
 *
 * Scoring: 100 points minus 8 per real finding, floored at 0.
 * Informational observations are reported as notes and do not change the score.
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
    noLang: ["<html> has no lang attribute", "Set lang on the html element"],
    mixedContent: (n) => [`${n} http:// resources on an https page`, "Serve every asset over https"],
    invalidJsonLd: ["Structured data is not valid JSON", "Fix the JSON-LD block"],
    noLabels: (n) => [`${n} form fields without a label`, "Add a label or aria-label to every field"],
    ogMissing: ["No OpenGraph image", "Add og:image for link previews"],
    twitterMissing: ["No Twitter card", "Add twitter:card"],
    structuredDataMissing: ["No JSON-LD structured data", "Add schema.org markup for rich results"],
    hreflangMissing: ["No hreflang annotations", "Add hreflang if the site is multilingual"],
    securityHeaders: (list) => [`Missing security headers: ${list.join(", ")}`, "Add them at the edge or in the app"],
    imgDimensions: (n) => [`${n} images without width/height`, "Add dimensions to avoid layout shift"],
    blockingScripts: (n) => [`${n} render-blocking scripts`, "Defer or async them"],
    noIframeTitle: (n) => [`${n} iframes without title`, "Add a title to every iframe"],
    deprecated: (list) => [`Deprecated tags in use: ${list.join(", ")}`, "Replace them with modern markup"],
    viewportZoom: ["Viewport blocks zoom", "Allow user scaling (user-scalable=yes)"],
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
    noLang: ["Нет lang у <html>", "Задать lang у html"],
    mixedContent: (n) => [`${n} http://-ресурсов на https-странице`, "Отдавать ресурсы только по https"],
    invalidJsonLd: ["Structured data - невалидный JSON", "Починить JSON-LD блок"],
    noLabels: (n) => [`${n} полей формы без label`, "Добавить label или aria-label"],
    ogMissing: ["Нет OpenGraph-картинки", "Добавить og:image для превью ссылок"],
    twitterMissing: ["Нет Twitter Card", "Добавить twitter:card"],
    structuredDataMissing: ["Нет JSON-LD разметки", "Добавить schema.org для rich results"],
    hreflangMissing: ["Нет hreflang", "Добавить hreflang для многоязычного сайта"],
    securityHeaders: (list) => [`Нет заголовков безопасности: ${list.join(", ")}`, "Добавить их наedge или в приложении"],
    imgDimensions: (n) => [`${n} картинок без width/height`, "Задать размеры, чтобы не было CLS"],
    blockingScripts: (n) => [`${n} блокирующих рендер скриптов`, "Отложить или сделать async"],
    noIframeTitle: (n) => [`${n} iframe без title`, "Добавить title каждому iframe"],
    deprecated: (list) => [`Устаревшие теги: ${list.join(", ")}`, "Заменить на современную разметку"],
    viewportZoom: ["Viewport запрещает зум", "Разрешить масштабирование (user-scalable=yes)"],
    titleOk: "Title корректный",
  },
};

const SECURITY_HEADERS = [
  ["strict-transport-security", "Strict-Transport-Security"],
  ["x-content-type-options", "X-Content-Type-Options"],
  ["x-frame-options", "X-Frame-Options"],
  ["content-security-policy", "Content-Security-Policy"],
  ["referrer-policy", "Referrer-Policy"],
];

const DEPRECATED_TAGS = ["font", "center", "marquee", "blink", "big"];

function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Pure analysis of an HTML document. No network access, so it is fully unit-testable.
 * @param {string} html
 * @param {{enc?: string, robotsOk?: boolean, sitemapOk?: boolean, lang?: "en"|"ru",
 *          headers?: Record<string,string>, finalUrl?: string}} ctx
 */
export function analyze(html, ctx = {}) {
  const t = MESSAGES[ctx.lang === "ru" ? "ru" : "en"];
  const findings = [];
  const notes = [];
  const good = [];

  const add = (id, pair, severity = "warning") =>
    findings.push({ id, message: pair[0], fix: pair[1], severity });
  const note = (id, pair) => notes.push({ id, message: pair[0], fix: pair[1], severity: "info" });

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

  // ---- deep checks -------------------------------------------------------
  const htmlTag = (html.match(/<html\b[^>]*>/i) || [])[0] || "";
  if (htmlTag && !/\blang=["'][a-z]{2}/i.test(htmlTag)) add("lang-missing", t.noLang);

  const viewport = (html.match(/<meta[^>]+name=["']viewport["'][^>]*>/i) || [])[0] || "";
  if (/user-scalable=no|maximum-scale=1(\.|\b)/i.test(viewport)) note("viewport-zoom", t.viewportZoom);

  const httpRefs = (html.match(/(?:src|href)=["']http:\/\/[^"']+/gi) || []).length;
  if (httpRefs > 0 && /^https:/i.test(ctx.finalUrl || "https://")) add("mixed-content", t.mixedContent(httpRefs));

  const jsonLd = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  if (jsonLd.length === 0) note("structured-data-missing", t.structuredDataMissing);
  else {
    for (const block of jsonLd) {
      try {
        JSON.parse(block[1]);
      } catch {
        add("jsonld-invalid", t.invalidJsonLd);
      }
    }
  }

  const inputs = [...html.matchAll(/<(input|select|textarea)\b[^>]*>/gi)].map((m) => m[0]);
  const unlabelled = inputs.filter(
    (el) =>
      !/\stype=["']?(hidden|submit|button|image|reset)["']?/i.test(el) &&
      !/\b(aria-label|aria-labelledby|id|title)=/i.test(el)
  ).length;
  if (unlabelled > 0) add("form-labels", t.noLabels(unlabelled));

  if (!/property=["']og:image["']/i.test(html)) note("og-image-missing", t.ogMissing);
  if (!/name=["']twitter:card["']/i.test(html)) note("twitter-card-missing", t.twitterMissing);
  if (!/rel=["']alternate["'][^>]*hreflang/i.test(html)) note("hreflang-missing", t.hreflangMissing);

  const headers = ctx.headers || {};
  const missingHeaders = SECURITY_HEADERS.filter(([key]) => !(key in headers)).map(([, label]) => label);
  if (missingHeaders.length > 0) note("security-headers", t.securityHeaders(missingHeaders));

  const noDims = imgs.filter((i) => !/\bwidth=["']?\d/i.test(i) || !/\bheight=["']?\d/i.test(i)).length;
  if (noDims > 0) note("img-dimensions", t.imgDimensions(noDims));

  const scripts = [...html.matchAll(/<script\b[^>]*>/gi)].map((m) => m[0]);
  const blocking = scripts.filter((s) => !/\basync\b|\bdefer\b|type=["']module/i.test(s)).length;
  if (blocking > 4) note("blocking-scripts", t.blockingScripts(blocking));

  const iframes = [...html.matchAll(/<iframe\b[^>]*>/gi)].map((m) => m[0]);
  const noTitle = iframes.filter((f) => !/\btitle=/i.test(f)).length;
  if (noTitle > 0) note("iframe-title", t.noIframeTitle(noTitle));

  const usedDeprecated = DEPRECATED_TAGS.filter((tag) => new RegExp("<" + tag + "\\b", "i").test(html));
  if (usedDeprecated.length > 0) note("deprecated-tags", t.deprecated(usedDeprecated));

  const issues = findings.map((f) => [f.message, f.fix]);
  const score = Math.max(0, 100 - issues.length * 8);
  return { score, issues, good, findings, notes };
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
  const timeoutMs = opts.timeoutMs || 12000;

  const res = await fetch(url, {
    headers: { "User-Agent": UA, "Accept": "text/html" },
    redirect: "follow",
    signal: AbortSignal.timeout(timeoutMs),
  });
  const html = await res.text();
  const ms = Date.now() - t0;

  const headers = {};
  for (const [k, v] of res.headers) headers[k.toLowerCase()] = v;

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

  const { score, issues, good, findings, notes } = analyze(html, {
    enc: res.headers.get("content-encoding") || "",
    robotsOk,
    sitemapOk,
    lang,
    headers,
    finalUrl: res.url || url,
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
    notes,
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
  if (report.notes && report.notes.length) {
    lines.push("Notes:");
    for (const n of report.notes) lines.push("  - " + n.message + " -> " + n.fix);
  }
  if (report.good.length) lines.push("OK: " + report.good.join("; "));
  return lines.join("\n");
}

export function formatHtml(report) {
  const rows = (list, cls) =>
    list
      .map(
        (f) =>
          '<tr class="' + cls + '"><td><code>' + esc(f.id) + '</code></td><td>' + esc(f.message) +
          '</td><td>' + esc(f.fix) + '</td></tr>'
      )
      .join("\n");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>SiteCheck report - ${esc(report.host)}</title>
<style>
 body{font:16px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;margin:0;background:#0f1720;color:#e6edf3}
 .wrap{max-width:900px;margin:0 auto;padding:32px}
 h1{margin:0 0 4px;font-size:26px}
 .score{font-size:46px;font-weight:700;color:#35e0c8;margin:8px 0}
 .meta{color:#8ba3b8;font-size:14px}
 table{width:100%;border-collapse:collapse;margin:14px 0 26px}
 th,td{text-align:left;padding:9px 10px;border-bottom:1px solid #1e2a36;vertical-align:top}
 th{color:#8ba3b8;font-weight:600;font-size:13px;text-transform:uppercase;letter-spacing:.04em}
 code{color:#7cc4ff}
 tr.error td:first-child{color:#ff7a6b}
 tr.warning td:first-child{color:#ffc46b}
 tr.info td:first-child{color:#8ba3b8}
 .ok{color:#5ee6a8}
</style></head><body><div class="wrap">
<h1>SiteCheck report</h1>
<div class="meta">${esc(report.host)} - ${esc(report.status)} - ${report.ms} ms - ${report.bytes} bytes - ${esc(report.checkedAt || "")}</div>
<div class="score">${report.score}/100</div>
<table><tr><th>Check</th><th>Finding</th><th>Fix</th></tr>
${rows(report.findings, "")}
</table>
<table><tr><th>Note</th><th>Observation</th><th>Suggestion</th></tr>
${rows(report.notes || [], "info")}
</table>
${report.good && report.good.length ? '<p class="ok">OK: ' + esc(report.good.join("; ")) + "</p>" : ""}
</div></body></html>`;
}

if (process.argv[1] && process.argv[1].endsWith("audit-site.mjs") && process.argv[2]) {
  const args = process.argv.slice(2);
  const target = args.find((a) => !a.startsWith("--"));
  const lang = args.includes("--ru") ? "ru" : "en";
  const report = await audit(target, { lang });
  console.log(
    args.includes("--html")
      ? formatHtml(report)
      : args.includes("--text")
        ? formatText(report)
        : JSON.stringify(report, null, 2)
  );
  process.exitCode = report.issues.length ? 1 : 0;
}
