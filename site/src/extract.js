// Pulls the parts of a web page vendorcheck needs: its title, its links and
// its visible text. No DOM, so the same code runs in the Cloudflare function
// and in the tests. Nothing here is ever put into the page as HTML.

const TRACKING = /^(utm_[a-z]+|_gl|gclid|fbclid|msclkid|mc_cid|mc_eid|_hsenc|_hsmi|hsCtaTracking|mkt_tok|_ga|ref_src)$/i;
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };

export function decode(s) {
  return String(s)
    .replace(/&#x([0-9a-f]{1,6});/gi, (_, h) => safeChar(parseInt(h, 16)))
    .replace(/&#([0-9]{1,7});/g, (_, d) => safeChar(parseInt(d, 10)))
    .replace(/&([a-z0-9#]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

function safeChar(code) {
  if (!Number.isFinite(code) || code < 32 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return " ";
  return String.fromCodePoint(code);
}

function squash(s) {
  return s.replace(/[\u0000-\u001f\u007f​-‏‪-‮⁠-⁩﻿]/g, " ").replace(/\s+/g, " ").trim();
}

export function titleOf(html) {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return m ? squash(decode(m[1])).slice(0, 200) : "";
}

// Visible text, roughly: scripts, styles and comments removed, tags turned into spaces.
export function textOf(html, max = 20000) {
  const t = String(html)
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template|svg|head)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  return squash(decode(t)).slice(0, max);
}

// Links as absolute URLs with their text. Only http and https links are kept.
export function linksOf(html, base, max = 400) {
  const out = [];
  const seen = new Set();
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
  let m;
  while ((m = re.exec(html)) && out.length < max) {
    const attrs = m[1];
    const hm = /\bhref\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
    if (!hm) continue;
    const raw = decode(hm[2] ?? hm[3] ?? hm[4] ?? "").trim();
    let url;
    try { url = new URL(raw, base); } catch { continue; }
    if (url.protocol !== "https:" && url.protocol !== "http:") continue;
    url.hash = "";
    // Tracking codes say nothing about the page and make links long and unique.
    for (const k of [...url.searchParams.keys()]) if (TRACKING.test(k)) url.searchParams.delete(k);
    const label = squash(decode(m[2].replace(/<[^>]+>/g, " "))) || squash(decode((/\b(?:aria-label|title)\s*=\s*"([^"]*)"/i.exec(attrs) || [])[1] || ""));
    const key = url.href + "|" + label;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ href: url.href, text: label.slice(0, 120) });
  }
  return out;
}
