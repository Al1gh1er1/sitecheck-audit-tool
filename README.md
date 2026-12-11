# SiteCheck - open-source website audit tool

![banner](docs/banner.png)


Fast technical audit of a website: **speed and SEO issues, scored 0-100, ready to send as a report**.
One command, no accounts, no API keys, no dependencies beyond Node.js.

[![CI](https://github.com/Al1gh1er1/sitecheck-audit-tool/actions/workflows/ci.yml/badge.svg)](https://github.com/Al1gh1er1/sitecheck-audit-tool/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/sitecheck-audit-tool.svg)](https://www.npmjs.com/package/sitecheck-audit-tool)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D18-green.svg)](https://www.python.org/)

## Why

Most "audit your site" tools are a lead form with a report behind it. This is the opposite:
the whole tool is one file you can read in a minute, run offline, and pipe into your own workflow.

## Usage

```bash
node audit-site.mjs example.com            # JSON on stdout
node audit-site.mjs example.com --text     # human readable summary
node audit-site.mjs example.com --html     # standalone HTML report
node audit-site.mjs example.com --ru       # Russian messages
```

As a package:

```bash
npm install sitecheck-audit-tool
npx sitecheck example.com --text
```

As a library:

```js
import { audit, analyze, formatText } from "sitecheck-audit-tool";

const report = await audit("example.com");
console.log(report.score, report.findings);

// pure analysis of an HTML string - no network, fully testable
const result = analyze(html, { enc: "gzip", robotsOk: true, sitemapOk: true });
```

## What it checks

Checks come in two tiers. **Issues** are defects: each one costs 8 points. **Notes** are
observations worth fixing but not defects: they are reported and cost nothing.

### Issues (score impact)

| Check | Severity | What to fix |
|---|---|---|
| `title-missing` | error | Add a keyword-focused `<title>` |
| `title-length` | warning | Keep the title between 30 and 180 characters |
| `meta-description` | error | Add a 120-160 character description |
| `h1-missing` | warning | Keep exactly one H1 |
| `viewport-missing` | warning | Add `<meta name="viewport">` |
| `canonical-missing` | warning | Add `rel=canonical` |
| `robots-missing` | warning | Add `<meta name="robots">` |
| `favicon-missing` | warning | Add a favicon |
| `compression-missing` | warning | Enable gzip/brotli on the server |
| `img-alt` | warning | Add `alt` to images |
| `robots-txt` | warning | Add `/robots.txt` |
| `sitemap-xml` | warning | Add `/sitemap.xml` |
| `lang-missing` | warning | Set `lang` on the `<html>` element |
| `mixed-content` | warning | Serve every asset over https |
| `jsonld-invalid` | warning | Fix the JSON-LD block |
| `form-labels` | warning | Add a label or `aria-label` to every field |

### Notes (no score impact)

| Note | Observation |
|---|---|
| `og-image-missing` | No OpenGraph image for link previews |
| `twitter-card-missing` | No Twitter card |
| `structured-data-missing` | No JSON-LD markup for rich results |
| `hreflang-missing` | No `hreflang` annotations |
| `security-headers` | Missing HSTS / CSP / X-Frame-Options / X-Content-Type-Options / Referrer-Policy |
| `img-dimensions` | Images without `width`/`height` (layout shift risk) |
| `blocking-scripts` | More than four render-blocking scripts |
| `iframe-title` | Iframes without a `title` |
| `deprecated-tags` | `<font>`, `<center>`, `<marquee>` and friends |
| `viewport-zoom` | Viewport blocks zoom (accessibility) |

## Scoring

**100 points minus 8 per issue, floored at 0.** The rule is identical for every issue, so scores
are comparable between sites and between runs. Notes never change the score. The JSON output
carries the per-finding severity, message and fix, so a report can be generated without
re-implementing the logic. `--html` renders the same data as a standalone report page.

```json
{
  "host": "example.com",
  "status": 200,
  "score": 76,
  "ms": 778,
  "issues": [["No meta description", "Add a 120-160 char description"]],
  "findings": [
    { "id": "meta-description", "severity": "error", "message": "No meta description", "fix": "Add a 120-160 char description" }
  ],
  "notes": [
    { "id": "og-image-missing", "severity": "info", "message": "No OpenGraph image", "fix": "Add og:image for link previews" }
  ],
  "good": ["Title length is fine"],
  "bytes": 18422,
  "checkedAt": "2026-12-11T09:00:00.000Z"
}
```

## Tests

```bash
npm test
```

Sixteen tests cover the scoring rule, both tiers, every check family, both locales, the text and
HTML formatters, and a live audit against a local HTTP server (fixtures, no external network).

## Use it responsibly

SiteCheck sends a few read-only HTTP requests to the target. Point it at sites you own or have
permission to review, and do not run it at scale against third-party infrastructure.

## Roadmap

- [x] OpenGraph / Twitter card / structured data / hreflang / lang checks
- [x] Security headers, image dimensions, render-blocking scripts, deprecated tags
- [x] HTML report output (`--html`)
- [ ] Lighthouse-style metrics (LCP, CLS, TBT) without a headless browser
- [ ] npm publish

## License

MIT. See [LICENSE](LICENSE).
