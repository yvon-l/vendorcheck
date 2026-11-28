// Turns what the scan read into a first-pass vendor review, in plain words.
// It reports what the vendor publishes. It can't tell whether any of it is true.
import { CATEGORIES, RULES, siteOf, categoriesOf, certsIn, updatedIn, sameSite, platformFor, NOT_POLICY } from "./classify.js";

const sameSiteAny = (href, sites) => sites.some((s) => sameSite(href, s));
import { check as checkSecurityTxt } from "./securitytxt.js";

const CHALLENGE = /just a moment|attention required|verify you are (a )?human|access denied|captcha|enable javascript and cookies/i;

function blocked(page) {
  if (!page) return true;
  if (page.error) return true;
  if (page.status >= 400) return true;
  return page.status === 200 && CHALLENGE.test(`${page.title || ""} ${(page.text || "").slice(0, 400)}`);
}

// A guessed address that answers with the home page isn't that page.
function isHomeAgain(page, home) {
  if (!home || !home.title || !page.title) return false;
  return page.via === "guess" && page.title === home.title && Math.abs((page.text || "").length - (home.text || "").length) < 200;
}

function confirms(page, cat) {
  if (page.status !== 200 || page.error) return false;
  // Where it ended up counts, not where it started: /trust redirecting to a product page isn't a trust page.
  try { if (!platformFor(page.url) && NOT_POLICY.test(new URL(page.url).pathname)) return false; } catch { return false; }
  if (page.via === "link") return true;
  // A guessed address has to look like the right kind of page.
  return categoriesOf({ href: page.url, text: page.title || "" }).includes(cat)
    || new RegExp(CATEGORIES[cat].label.split(" ")[0], "i").test((page.text || "").slice(0, 3000));
}

export function report(scan) {
  const pages = scan.pages || [];
  const home = pages.find((p) => p.via === "home");
  const readable = pages.filter((p) => p.status === 200 && typeof p.text === "string" && !isHomeAgain(p, home));
  const homeBlocked = blocked(home);

  // security.txt, checked by securitytxt's own rules.
  const stPages = ["/.well-known/security.txt", "/security.txt"].map((path) => pages.find((p) => p.via === "securitytxt" && new URL(p.requested).pathname === path));
  const st = checkSecurityTxt({
    domain: scan.domain,
    attempts: stPages.map((p) => (p ? { url: p.url, chain: p.chain || [], status: p.status, contentType: p.contentType, text: p.raw, error: p.error } : { error: "unreachable", chain: [] })),
  });

  // Each category: a page that was read, or at least a link to one.
  const items = {};
  for (const cat of Object.keys(CATEGORIES)) {
    // A linked document (a DPA as a PDF, say) counts once it answered, even though it isn't read.
    let read = [...readable.filter((p) => p.for === cat && confirms(p, cat)),
      ...pages.filter((p) => p.for === cat && p.via === "link" && p.status === 200 && typeof p.text !== "string")];
    // When one of them sits at the usual address (/privacy), a page that only
    // mentions the word (/privacy-focused-analytics) isn't shown beside it.
    const atHome = (p) => { try { const u = new URL(p.url); return platformFor(p.url) || RULES[cat].path.test(u.pathname) || u.hostname.startsWith(`${cat}.`) || (cat === "trust" && u.hostname.startsWith("security.")); } catch { return false; } };
    if (read.some(atHome)) read = read.filter(atHome);
    const links = [];
    for (const p of readable) for (const l of p.links || []) if (l.categories.includes(cat) && !links.some((x) => x.href === l.href)) links.push(l);
    const evidence = read.length ? read.map((p) => ({ href: p.url, text: p.title || p.url })) : links.slice(0, 3).map((l) => ({ href: l.href, text: l.text || l.href }));
    // "Hosted on Vanta" means nothing on Vanta's own site.
    const platform = links.find((l) => l.platform && !sameSiteAny(l.href, scan.sites || [scan.domain]))?.platform || null;
    let status = read.length ? "found" : links.length ? "linked" : "missing";
    items[cat] = { cat, ...CATEGORIES[cat], status, evidence, platform };
  }
  // A valid security.txt counts as a way to report security problems.
  // A security.txt counts only if it's valid and in date.
  if (items.vdp.status !== "found" && st.file && (st.verdict === "good" || st.verdict === "work")) {
    items.vdp.status = "found";
    items.vdp.evidence = [{ href: st.file.url, text: "security.txt" }, ...items.vdp.evidence];
  }
  const privacyPage = readable.find((p) => p.for === "privacy" && confirms(p, "privacy"));
  if (privacyPage) items.privacy.updated = updatedIn(privacyPage.text);

  // Certifications and frameworks, wherever they're mentioned.
  const certs = [];
  for (const p of readable) {
    // On a trust, security or privacy page a bare list of badges is a claim.
    // Anywhere else (the home page, say) the sentence has to say so, so a
    // product menu or a guide doesn't count.
    const policyPage = (p.for === "trust" || p.for === "privacy" || p.for === "subprocessors") && confirms(p, p.for);
    for (const c of certsIn(p.text)) {
      // Menus and footers repeat on every page. Text that's also on the home
      // page is treated like the home page: it has to read as a claim.
      const boilerplate = p !== home && home?.text && home.text.includes(c.core);
      if ((!policyPage || boilerplate) && !c.claim) continue;
      const had = certs.find((x) => x.id === c.id);
      if (had) { if (!had.type && c.type) had.type = c.type; continue; }
      certs.push({ ...c, where: p.url });
    }
  }

  const core = ["trust", "privacy", "subprocessors", "dpa", "vdp"];
  const score = core.filter((c) => items[c].status !== "missing").length;
  let verdict, label, line;
  if (homeBlocked) {
    verdict = "blocked"; label = "Couldn't read this site";
    const noAnswer = !home || ["timeout", "unreachable"].includes(home.error);
    line = noAnswer
      ? "The site didn't answer this reader. Some sites only answer a browser, or don't answer requests from cloud services. Open the usual addresses below yourself, or ask the vendor."
      : "The site turned an automated reader away. That's common with bot protection, and it's the vendor's choice. Open the usual addresses below yourself, or ask the vendor.";
  } else if (score >= 5) {
    verdict = "good"; label = "Plenty in public";
    line = "The vendor publishes what a first review usually looks for. Next, ask for the reports themselves.";
  } else if (score >= 3) {
    verdict = "work"; label = "The basics in public";
    line = "Some of what a review looks for is public. Ask the vendor for the rest.";
  } else {
    verdict = "risk"; label = "Not much in public";
    line = "Little of what a review looks for is on the website. That doesn't mean it doesn't exist, but you'll need to ask for it.";
  }

  // Where a person would look, for when the site won't let this reader in.
  const site = siteOf(scan.domain);
  const byHand = homeBlocked ? [
    `https://${scan.domain}/`, `https://${scan.domain}/trust`, `https://${scan.domain}/security`,
    `https://${scan.domain}/privacy`, `https://${scan.domain}/legal`, `https://${scan.domain}/subprocessors`,
    `https://${scan.domain}/dpa`, `https://${scan.domain}/.well-known/security.txt`, `https://status.${site}/`,
  ] : [];

  return { domain: scan.domain, byHand, verdict, label, line, items, certs, securitytxt: st, homeBlocked, readCount: readable.length, fetched: scan.fetched };
}

// Plain text for a ticket or a review doc.
export function reportText(r) {
  const word = { found: "Found", linked: "Linked, not read", missing: "Not found" };
  const lines = [`vendorcheck: ${r.domain}`, `${r.label}. ${r.line}`, ""];
  if (r.byHand?.length) lines.push("Usual addresses to check by hand:", ...r.byHand.map((h) => `  ${h}`), "");
  for (const it of Object.values(r.items)) {
    lines.push(`${it.label}: ${word[it.status]}${it.platform ? ` (${it.platform})` : ""}${it.updated ? `, updated ${it.updated}` : ""}`);
    for (const e of it.evidence) lines.push(`  ${e.href}`);
  }
  lines.push(`security.txt: ${r.securitytxt.label}`);
  lines.push("");
  lines.push(r.certs.length ? "Mentioned on the site (claims, not proof):" : "No certifications mentioned on the pages read.");
  for (const c of r.certs) lines.push(`  ${c.name}${c.type ? ` ${c.type}` : ""}  ${c.where}`);
  lines.push("", "This is what the vendor publishes, not proof. Ask for the reports or certificates themselves.");
  return lines.join("\n");
}
