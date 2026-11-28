// Reads a vendor's public pages for vendorcheck: the home page, security.txt,
// and the trust, privacy, subprocessor, DPA, status and disclosure pages it
// links to or keeps at the usual addresses. At most MAX_PAGES fetches, all
// through guard.js. Returns titles, text and the relevant links, never raw HTML.
import { isCheckable } from "../../site/src/domain.js";
import { fetchPage } from "./guard.js";
import { titleOf, textOf, linksOf } from "../../site/src/extract.js";
import { categoriesOf, platformFor, siteOf, sameSite } from "../../site/src/classify.js";

export const MAX_PAGES = 16;
export const TOTAL_MS = 20000;
const PARALLEL = 6;

const GUESSES = {
  trust: ["/trust", "/security", "https://trust.{site}/", "https://security.{site}/"],
  privacy: ["/privacy", "/privacy-policy", "/legal/privacy"],
  subprocessors: ["/subprocessors", "/legal/subprocessors"],
  dpa: ["/dpa", "/legal/dpa"],
  status: ["https://status.{site}/"],
};

function summarise(page, sites) {
  const out = { requested: page.requested, url: page.url, chain: page.chain, status: page.status, contentType: page.contentType, error: page.error, via: page.via, for: page.for };
  if (typeof page.body === "string" && page.via === "securitytxt") {
    out.raw = page.body.slice(0, 32768);
  } else if (typeof page.body === "string") {
    const html = page.body;
    out.title = titleOf(html);
    out.text = textOf(html);
    out.truncated = !!page.truncated;
    // Keep links that point somewhere a review cares about.
    out.links = linksOf(html, page.url)
      .map((l) => ({ ...l, categories: categoriesOf(l), platform: platformFor(l.href)?.name || null }))
      .filter((l) => l.categories.length && (l.platform || sites.some((s) => sameSite(l.href, s))))
      .slice(0, 60);
  }
  return out;
}

async function runAll(jobs, deps) {
  const out = [];
  const queue = [...jobs];
  const worker = async () => {
    while (queue.length) {
      const job = queue.shift();
      const page = await fetchPage(job.url, deps);
      out.push({ ...page, via: job.via, for: job.for });
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, jobs.length) }, worker));
  return out;
}

export async function scanVendor(domain, { fetch: doFetch = fetch, totalMs = TOTAL_MS } = {}) {
  if (!isCheckable(domain)) return { ok: false, error: "bad-domain" };
  const deadline = Date.now() + totalMs;
  const deps = { fetch: doFetch, deadline };
  let base = `https://${domain}/`;
  const seen = new Set();
  let budget = MAX_PAGES;
  const job = (url, via, cat) => {
    let u;
    try { u = new URL(url.replace("{site}", siteOf(domain)), base); } catch { return null; }
    u.hash = "";
    if (seen.has(u.href) || budget <= 0) return null;
    seen.add(u.href);
    budget--;
    return { url: u.href, via, for: cat };
  };

  // Home page and security.txt first.
  const first = await runAll([job(base, "home"), job("/.well-known/security.txt", "securitytxt"), job("/security.txt", "securitytxt")].filter(Boolean), deps);
  let home = first.find((p) => p.via === "home");
  const failed = (p) => !p || p.error || p.status >= 400;
  // Some sites only answer on www. (or only on the bare name), so try it once.
  if (failed(home) && siteOf(domain) === domain) {
    const j = job(`https://www.${domain}/`, "home");
    const [www] = j ? await runAll([j], deps) : [];
    if (!failed(www)) {
      first.splice(first.indexOf(home), 1, www);
      home = www;
      base = `https://www.${domain}/`;
    } else if (www) {
      www.via = "home-www";
      first.push(www);
    }
  }
  const sites = [siteOf(domain)];
  if (home?.url) { const s = siteOf(new URL(home.url).hostname); if (!sites.includes(s)) sites.push(s); }
  const pages = first.map((p) => summarise(p, sites));
  const homeSum = pages.find((p) => p.via === "home");
  // A site that turns the first request away will turn the rest of it away
  // too, but its status page and trust center are often hosted elsewhere.
  if (failed(home)) {
    const elsewhere = ["trust", "status"].flatMap((cat) => GUESSES[cat].filter((g) => g.startsWith("https://")).map((g) => job(g, "guess", cat))).filter(Boolean);
    if (elsewhere.length) pages.push(...(await runAll(elsewhere, deps)).map((p) => summarise(p, sites)));
    return { ok: true, domain, sites, pages, fetched: MAX_PAGES - budget };
  }

  // Round one: what the home page links to, then the usual addresses for anything not linked.
  const found = new Set();
  const round1 = [];
  const perCat = {};
  for (const l of homeSum?.links || []) {
    for (const c of l.categories) {
      perCat[c] = perCat[c] || 0;
      if (perCat[c] >= 2) continue;
      const j = job(l.href, "link", c);
      if (j) { round1.push(j); perCat[c]++; found.add(c); }
    }
  }
  for (const [cat, list] of Object.entries(GUESSES)) {
    if (found.has(cat)) continue;
    for (const g of list) { const j = job(g, "guess", cat); if (j) round1.push(j); }
  }
  const r1 = (await runAll(round1, deps)).map((p) => summarise(p, sites));
  pages.push(...r1);

  // Round two: links from the trust and privacy pages, for what's still missing.
  const have = new Set(pages.filter((p) => p.status === 200 && p.for).map((p) => p.for));
  const round2 = [];
  for (const p of r1.filter((x) => x.status === 200 && (x.for === "trust" || x.for === "privacy"))) {
    for (const l of p.links || []) {
      for (const c of l.categories) {
        // A hosted trust center is worth reading even when a trust page was found: that's where reports are listed.
        const hostedTrust = c === "trust" && l.platform && !have.has("trust-platform");
        if (hostedTrust) { const j = job(l.href, "link", c); if (j) { round2.push(j); have.add("trust-platform"); } continue; }
        if (have.has(c)) continue;
        const j = job(l.href, "link", c);
        if (j) { round2.push(j); have.add(c); }
      }
    }
  }
  if (round2.length) pages.push(...(await runAll(round2, deps)).map((p) => summarise(p, sites)));

  return { ok: true, domain, sites, pages, fetched: MAX_PAGES - budget };
}
