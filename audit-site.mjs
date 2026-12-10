#!/usr/bin/env node
/**
 * SiteCheck - быстрый технический аудит сайта (speed + SEO).
 * Использование: node audit-site.mjs example.com
 * Возвращает JSON: балл 0-100 и список технических замечаний.
 */
import { readFile } from "node:fs/promises";

const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

export async function audit(host) {
  const t0 = Date.now();
  const res = await fetch("https://" + host, {
    headers: { "User-Agent": UA, "Accept": "text/html" },
    redirect: "follow",
  });
  const html = await res.text();
  const ms = Date.now() - t0;

  const issues = [];
  const good = [];
  const title = (html.match(/<title[^>]*>([^<]{0,200})/i) || [])[1] || "";
  if (!title.trim()) issues.push(["Нет <title>", "Добавить title с ключевым запросом"]);
  else if (title.trim().length < 30 || title.trim().length > 180)
    issues.push([`Title ${title.trim().length} симв. (норма 30-180)`, "Переписать title"]);
  else good.push("Title корректный");

  if (!/<meta[^>]+name=["']description["'][^>]*content=["'][^"']{3,}/i.test(html))
    issues.push(["Нет meta description", "Добавить description 120-160 симв."]);
  if (!/<h1[\s>]/i.test(html)) issues.push(["H1 встречается 0 раз", "Оставить один H1"]);
  if (!/name=["']viewport["']/i.test(html)) issues.push(["Нет viewport", "Добавить meta viewport"]);
  if (!/rel=["']canonical["']/i.test(html)) issues.push(["Нет canonical", "Добавить rel=canonical"]);
  if (!/name=["']robots["']/i.test(html)) issues.push(["Нет meta robots", "Добавить meta robots"]);
  if (!/favicon/i.test(html)) issues.push(["Нет favicon.ico", "Добавить favicon"]);
  if (!/content=["'][^"']*<\/title>/i.test(html) && !/gzip|br/i.test(res.headers.get("content-encoding") || ""))
    issues.push(["Нет gzip/brotli", "Включить сжатие на сервере"]);

  for (const p of ["/robots.txt", "/sitemap.xml"]) {
    try {
      const r = await fetch("https://" + host + p, { headers: { "User-Agent": UA }, redirect: "follow" });
      if (!r.ok) issues.push([p + " недоступен (" + r.status + ")", "Добавить " + p]);
    } catch {
      issues.push([p + " недоступен", "Добавить " + p]);
    }
  }

  const score = Math.max(0, 100 - issues.length * 8);
  return { host, score, ms, issues, good, bytes: html.length };
}

if (process.argv[1].endsWith("audit-site.mjs") && process.argv[2]) {
  console.log(JSON.stringify(await audit(process.argv[2]), null, 2));
}
