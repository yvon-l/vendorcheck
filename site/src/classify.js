// What vendorcheck looks for, written down as plain rules so anyone can read
// why it said what it said.

// The things a first-pass vendor review usually looks for, in report order.
export const CATEGORIES = {
  trust: { label: "Trust or security page", why: "Where a vendor explains how it protects your data, and often where its reports are." },
  privacy: { label: "Privacy policy", why: "What the vendor does with personal data, and who it shares it with." },
  subprocessors: { label: "Subprocessor list", why: "The other companies that handle your data on the vendor's behalf. GDPR expects you to know." },
  dpa: { label: "Data processing agreement", why: "The contract terms for handling personal data. Often a standard one you can download." },
  status: { label: "Status page", why: "Uptime and incident history, in public." },
  vdp: { label: "A way to report security problems", why: "A disclosure policy or bug bounty means outside researchers have somewhere to go." },
};

// Link text or address patterns for each category. Text matches are checked
// first; addresses catch icon links with no text.
export const RULES = {
  trust: { text: /^\s*(trust|security)\s*$|\btrust (center|centre|portal)\b|\bsecurity (center|centre|overview|practices|& compliance|and compliance|at \w+)\b/i, path: /(^|\/)(trust|trust-center|trustcenter|security)(\/?$|\.html?$)/i },
  privacy: { text: /\bprivacy( policy| notice| statement)?\b/i, path: /(^|\/)(privacy|privacy-policy|privacy-notice|privacy-statement)(\/|$|\.html?$)/i },
  subprocessors: { text: /\bsub-?processors?\b/i, path: /sub-?processors?/i },
  dpa: { text: /\b(dpa|data processing (agreement|addendum|terms))\b/i, path: /(^|\/)(dpa|data-processing(-agreement|-addendum)?)(\/|$|\.html?$|\.pdf$)/i },
  status: { text: /\b(system |service )?status\b/i, path: /^\/status(\/|$)/i },
  vdp: { text: /\b(responsible|vulnerability|coordinated) disclosure|bug bounty|report a (security )?(vulnerability|issue)\b/i, path: /(vulnerability-disclosure|responsible-disclosure|coordinated-disclosure|bug-?bounty|report-a-vulnerability|\/vdp\b)/i },
};

// Hosted trust centers and status pages a vendor may link to. A link there
// counts even though it's another domain.
export const PLATFORMS = [
  { host: /(^|\.)safebase\.io$/, name: "SafeBase", category: "trust" },
  // These companies also host their own marketing site, so only their trust pages count.
  { host: /(^|\.)vanta\.com$/, name: "Vanta", category: "trust", trustOnly: true },
  { host: /(^|\.)drata\.com$/, name: "Drata", category: "trust", trustOnly: true },
  { host: /(^|\.)secureframe\.com$/, name: "Secureframe", category: "trust", trustOnly: true },
  { host: /(^|\.)onetrust\.com$/, name: "OneTrust", category: "trust", trustOnly: true },
  { host: /(^|\.)sprinto\.com$/, name: "Sprinto", category: "trust", trustOnly: true },
  { host: /(^|\.)whistic\.com$/, name: "Whistic", category: "trust", trustOnly: true },
  { host: /(^|\.)conveyor\.com$/, name: "Conveyor", category: "trust", trustOnly: true },
  { host: /(^|\.)statuspage\.io$/, name: "Atlassian Statuspage", category: "status" },
  { host: /(^|\.)status\.io$/, name: "Status.io", category: "status" },
  { host: /(^|\.)instatus\.com$/, name: "Instatus", category: "status" },
  { host: /(^|\.)betteruptime\.com$|(^|\.)betterstack\.com$/, name: "Better Stack", category: "status", statusOnly: true },
  { host: /(^|\.)hackerone\.com$/, name: "HackerOne", category: "vdp" },
  { host: /(^|\.)bugcrowd\.com$/, name: "Bugcrowd", category: "vdp" },
  { host: /(^|\.)intigriti\.com$/, name: "Intigriti", category: "vdp" },
  { host: /(^|\.)yeswehack\.com$/, name: "YesWeHack", category: "vdp" },
];

export function platformFor(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  for (const p of PLATFORMS) {
    if (!p.host.test(u.hostname)) continue;
    // Their own product pages (vanta.com/products/trust-center) aren't anyone's trust center.
    if ((p.trustOnly || p.statusOnly) && NOT_POLICY.test(u.pathname)) continue;
    if (p.trustOnly && !/trust/i.test(u.hostname) && !u.pathname.split("/").some((seg) => /^(trust|trust-center|trustcenter)$/i.test(seg))) continue;
    if (p.statusOnly && !/status/i.test(u.hostname + u.pathname)) continue;
    return p;
  }
  return null;
}

// The site a host belongs to: the last two labels, or three for names like example.co.uk.
export function siteOf(host) {
  const parts = String(host).toLowerCase().split(".");
  if (parts.length <= 2) return parts.join(".");
  const second = parts[parts.length - 2];
  const top = parts[parts.length - 1];
  const three = top.length === 2 && ["co", "com", "org", "net", "ac", "gov", "edu", "ltd", "plc"].includes(second);
  return parts.slice(three ? -3 : -2).join(".");
}

export function sameSite(url, site) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h === site || h.endsWith("." + site);
  } catch { return false; }
}

// Which categories a link belongs to, if any. Subdomains count too: status.example.com is a status page.
// Marketing and news pages talk about security and privacy without being the
// page a review needs: a blog post about a DPA isn't the DPA.
export const NOT_POLICY = /(^|\/)(blog|news|press|products?|solutions?|features?|pricing|plans|customers?|case-studies|resources|guides?|integrations?|webinars?|events?|careers|jobs|learn|academy|podcast|ebooks?|templates?|demo|collections?|topics?|tags?|categor(y|ies))(\/|$)/i;

export function categoriesOf(link) {
  const out = new Set();
  let u;
  try { u = new URL(link.href); } catch { return []; }
  const p = platformFor(link.href);
  if (p) out.add(p.category);
  else if (NOT_POLICY.test(u.pathname)) return [];
  const label = link.text || "";
  for (const [cat, r] of Object.entries(RULES)) {
    if (r.text.test(label) || r.path.test(u.pathname)) out.add(cat);
  }
  const sub = u.hostname.split(".")[0];
  if (/^(trust|security)$/.test(sub)) out.add("trust");
  if (sub === "status") out.add("status");
  // "Security" in a link to a login or product page is common; only trust a
  // bare "Status" if the address agrees.
  if (out.has("status") && !p && sub !== "status" && !RULES.status.path.test(u.pathname)) out.delete("status");
  return [...out];
}

// Certifications and frameworks a vendor may claim. These are claims on a
// web page, not proof; the report says so.
export const CERTS = [
  { id: "soc2", name: "SOC 2", re: /\bSOC\s?2\b(?:\s*(?:®|™))?(?:\s*,?\s*Type\s*(I{1,2}|1|2)\b)?/i, type: true },
  { id: "soc1", name: "SOC 1", re: /\bSOC\s?1\b/i },
  { id: "iso27001", name: "ISO/IEC 27001", re: /\bISO(?:\/IEC)?\s?27001\b/i },
  { id: "iso27017", name: "ISO/IEC 27017", re: /\bISO(?:\/IEC)?\s?27017\b/i },
  { id: "iso27018", name: "ISO/IEC 27018", re: /\bISO(?:\/IEC)?\s?27018\b/i },
  { id: "iso27701", name: "ISO/IEC 27701", re: /\bISO(?:\/IEC)?\s?27701\b/i },
  { id: "iso42001", name: "ISO/IEC 42001", re: /\bISO(?:\/IEC)?\s?42001\b/i },
  { id: "pci", name: "PCI DSS", re: /\bPCI[\s-]?DSS\b/i },
  { id: "hipaa", name: "HIPAA", re: /\bHIPAA\b/ },
  { id: "fedramp", name: "FedRAMP", re: /\bFedRAMP\b/i },
  { id: "hitrust", name: "HITRUST", re: /\bHITRUST\b/ },
  { id: "csastar", name: "CSA STAR", re: /\bCSA\s+STAR\b/i },
  { id: "cyberessentials", name: "Cyber Essentials", re: /\bCyber Essentials( Plus)?\b/i },
  { id: "tisax", name: "TISAX", re: /\bTISAX\b/ },
  { id: "c5", name: "BSI C5", re: /\bBSI\s?C5\b|\bC5 (attestation|report|certificate)\b/i },
  { id: "gdpr", name: "GDPR", re: /\bGDPR\b/ },
];

// Words that make a mention a claim about the vendor itself, and words that
// mean it's a menu, a guide or something they sell.
const CLAIM = /\b(certifi\w*|complian\w*|compli(es|ant)|audit\w*|attest\w*|accredit\w*|authori[sz]\w*|achiev\w*|validat\w*|assess\w*|report|registered|independent\w*|adheres?|we (hold|maintain|have|are))\b/i;
const MARKETING = /\b(guide|learn more|how to|checklist|webinar|template|automat\w*|software|platform|get started|demo|explore|ebook|course|frameworks? (we|you) support|all frameworks)\b/i;

// Where each certification is mentioned, with a short piece of the sentence.
export function certsIn(text) {
  const out = [];
  for (const c of CERTS) {
    const m = c.re.exec(text);
    if (!m) continue;
    const start = Math.max(0, m.index - 70);
    const end = Math.min(text.length, m.index + m[0].length + 70);
    let snip = text.slice(start, end).trim();
    if (start > 0) snip = "…" + snip.replace(/^\S*\s/, "");
    if (end < text.length) snip = snip.replace(/\s\S*$/, "") + "…";
    let type = null;
    if (c.type) {
      const t = /type\s*(ii|2)\b/i.test(text) ? "Type II" : /type\s*(i|1)\b/i.test(text) ? "Type I" : null;
      type = t;
    }
    const near = text.slice(Math.max(0, m.index - 90), Math.min(text.length, m.index + m[0].length + 90));
    const core = text.slice(Math.max(0, m.index - 30), Math.min(text.length, m.index + m[0].length + 30));
    out.push({ id: c.id, name: c.name, type, snippet: snip, core, claim: CLAIM.test(near) && !MARKETING.test(near) });
  }
  return out;
}

const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec";
// "Last updated: March 4, 2026" and the like, as written on the page.
export function updatedIn(text) {
  const re = new RegExp(`\\b(?:last\\s+(?:updated|modified|revised)|effective(?:\\s+date)?|updated)\\s*(?:on|:)?\\s*((?:${MONTHS})\\.?\\s+\\d{1,2},?\\s+\\d{4}|\\d{1,2}\\s+(?:${MONTHS})\\.?\\s+\\d{4}|\\d{4}-\\d{2}-\\d{2})`, "i");
  const m = re.exec(text);
  return m ? m[1] : null;
}
