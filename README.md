# SiteCheck - website audit tool

Technical audit of a website: speed and SEO issues, scored 0-100, ready to send as a report.

## Usage

```bash
node audit-site.mjs example.com
```

Prints JSON:

```json
{
  "host": "example.com",
  "score": 76,
  "ms": 778,
  "issues": [["No favicon", "Add a favicon"]],
  "good": ["Title OK"]
}
```

## What it checks

- page title length (30-180 chars)
- meta description
- H1 presence
- meta viewport
- rel=canonical
- meta robots
- favicon
- gzip/brotli compression
- images without alt text
- response time

## Score

100 minus 8 points per issue, floored at 0.

## Service

If you want the full report with screenshots and a step-by-step fix list, or want the
fixes implemented, contact: SiteCheck - website audit.
Payment: USDT/USDC (Solana) on agreement.
