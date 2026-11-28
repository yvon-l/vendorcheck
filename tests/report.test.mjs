// Extracting, classifying and reporting, against known pages and the fake vendors.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { titleOf, textOf, linksOf, decode } from "../site/src/extract.js";
import { categoriesOf, certsIn, updatedIn, siteOf, sameSite, platformFor, NOT_POLICY } from "../site/src/classify.js";
import { report, reportText } from "../site/src/report.js";
import { scanVendor } from "../functions/_lib/scan.js";
import { check as checkSecurityTxt } from "../site/src/securitytxt.js";
import { fakeFetch } from "./fake-web.mjs";

test("extract: title, visible text without scripts or styles, and links", () => {
  const html = `<html><head><title> Hi &amp; bye </title><style>.a{}</style></head><body><script>SOC 2</script><!-- ISO 27001 --><p>Hello&nbsp;<b>world</b> &#x26; &#38;</p><a href="/x#y">X <i>link</i></a><a href='mailto:a@b.com'>mail</a><a href=javascript:alert(1)>js</a><a href="https://o.example.org/" aria-label="Other"></a></body></html>`;
  assert.equal(titleOf(html), "Hi & bye");
  assert.equal(textOf(html), "Hello world & & X link mail js");
  assert.deepEqual(linksOf(html, "https://a.example.com/p/"), [{ href: "https://a.example.com/x", text: "X link" }, { href: "https://o.example.org/", text: "Other" }]);
  assert.equal(decode("&#0;&#x110000;&#xD800;"), "   ", "control and invalid code points become spaces");
});

test("classify: categories from link text, address, subdomain and hosted platforms", () => {
  const c = (href, text = "") => categoriesOf({ href, text });
  assert.deepEqual(c("https://acme.com/legal/subprocessors", "Sub-processors"), ["subprocessors"]);
  assert.deepEqual(c("https://acme.com/x", "Privacy Notice"), ["privacy"]);
  assert.deepEqual(c("https://status.acme.com/"), ["status"]);
  assert.deepEqual(c("https://acme.com/login", "Status"), [], "a bare Status link has to look like a status page");
  assert.deepEqual(c("https://www.vanta.com/pricing", "Pricing"), [], "a trust platform's own marketing pages don't count");
  assert.deepEqual(c("https://app.safebase.io/acme"), ["trust"]);
  assert.deepEqual(c("https://hackerone.com/acme"), ["vdp"]);
  assert.deepEqual(c("https://acme.com/legal/dpa.pdf"), ["dpa"]);
  assert.equal(platformFor("https://trust.vanta.com/acme").name, "Vanta");
  assert.equal(platformFor("https://app.vanta.com/acme/trust/x1y2").name, "Vanta");
  for (const u of ["https://www.vanta.com/products/trust-center", "https://www.vanta.com/trust-management-platform", "https://drata.com/product/trust-center", "https://www.vanta.com/products/hitrust"]) {
    assert.equal(platformFor(u), null, u);
  }
  assert.deepEqual(c("https://www.vanta.com/trust-management-platform", "Trust Management Platform"), [], "a product named with the word trust isn't a trust page");
  assert.deepEqual(c("https://acme.com/x", "Trust Center"), ["trust"]);
  assert.deepEqual(c("https://acme.com/x", "Security"), ["trust"]);
  assert.deepEqual(c("https://acme.com/x", "Trusted by 5,000 teams"), []);
  assert.deepEqual(c("https://www.vanta.com/collection/trust", "Trust"), [], "a content hub about trust isn't a trust page");
  assert.equal(siteOf("www.acme.co.uk"), "acme.co.uk");
  assert.equal(siteOf("app.eu.acme.com"), "acme.com");
  assert.ok(sameSite("https://status.acme.com/", "acme.com"));
  assert.ok(!sameSite("https://acme.com.evil.org/", "acme.com"));
  assert.ok(!sameSite("https://notacme.com/", "acme.com"));
});

test("classify: certifications with the sentence they're in, and privacy dates", () => {
  const found = certsIn("We hold a SOC 2 Type 2 report, ISO 27001 and ISO/IEC 27701 certificates, and are PCI-DSS Level 1.");
  assert.deepEqual(found.map((c) => c.name), ["SOC 2", "ISO/IEC 27001", "ISO/IEC 27701", "PCI DSS"]);
  assert.equal(found[0].type, "Type II");
  assert.ok(found[0].snippet.includes("SOC 2 Type 2"));
  assert.deepEqual(certsIn("We use socks to keep warm. The iso standard is fine."), []);
  assert.equal(updatedIn("Effective date: 12 January 2026. We..."), "12 January 2026");
  assert.equal(updatedIn("Last modified 2026-03-04"), "2026-03-04");
  assert.equal(updatedIn("No date here"), null);
});

test("a vendor that publishes plenty", async () => {
  const r = report(await scanVendor("acmecloud.com", { fetch: fakeFetch() }));
  assert.equal(r.label, "Plenty in public");
  for (const c of ["trust", "privacy", "subprocessors", "dpa", "status", "vdp"]) assert.equal(r.items[c].status, "found", c);
  assert.equal(r.items.trust.platform, "SafeBase");
  assert.equal(r.items.privacy.updated, "March 4, 2026");
  assert.deepEqual(r.items.privacy.evidence.map((e) => new URL(e.href).pathname), ["/legal/privacy"], "a marketing page with the word in it isn't shown beside the policy");
  assert.deepEqual(r.certs.map((c) => c.name), ["SOC 2", "ISO/IEC 27001", "GDPR", "PCI DSS"]);
  assert.equal(r.certs[0].type, "Type II");
  assert.ok(!r.certs.some((c) => c.name === "SOC 3"), "text inside scripts isn't read");
  assert.equal(r.securitytxt.verdict, "good");
  const text = reportText(r);
  assert.match(text, /Subprocessor list: Found/);
  assert.match(text, /not proof/);
});

test("a site that answers every address with its home page has nothing", async () => {
  const r = report(await scanVendor("tinyapp.com", { fetch: fakeFetch() }));
  assert.equal(r.label, "Not much in public");
  assert.ok(Object.values(r.items).every((i) => i.status === "missing"));
});

test("a site behind bot protection is reported as unreadable, and nothing more is asked of it", async () => {
  const asked = [];
  const r = report(await scanVendor("walled.com", { fetch: fakeFetch(asked) }));
  assert.equal(r.label, "Couldn't read this site");
  assert.match(r.line, /turned an automated reader away/);
  // The home page, two security.txt paths, www, then only other hosts.
  const onSite = asked.filter((a) => new URL(a.url).hostname === "walled.com").map((a) => new URL(a.url).pathname);
  assert.deepEqual(onSite.sort(), ["/", "/.well-known/security.txt", "/security.txt"]);
  assert.ok(asked.length <= 8, `${asked.length} requests`);
  assert.ok(r.byHand.includes("https://walled.com/privacy") && r.byHand.includes("https://status.walled.com/"));
  assert.match(reportText(r), /check by hand/);
});

test("a site that only answers on www is read there", async () => {
  const r = report(await scanVendor("noapex.com", { fetch: fakeFetch() }));
  assert.notEqual(r.verdict, "blocked");
  assert.equal(r.items.privacy.status, "found");
  assert.equal(r.items.privacy.evidence[0].href, "https://www.noapex.com/legal/privacy");
  assert.deepEqual(r.byHand, []);
});

test("a site that never answers still shows a status page hosted elsewhere", async () => {
  const r = report(await scanVendor("silent.com", { fetch: fakeFetch() }));
  assert.equal(r.verdict, "blocked");
  assert.match(r.line, /didn't answer/);
  assert.equal(r.items.status.status, "found");
});

test("a site whose home page answers with an error is unreadable, not empty", async () => {
  const asked = [];
  const r = report(await scanVendor("internalname.com", { fetch: fakeFetch(asked) }));
  assert.equal(r.label, "Couldn't read this site");
  assert.equal(asked.filter((a) => new URL(a.url).hostname === "internalname.com").length, 3);
});

test("a hostile site: script in titles and text stays text, private and http links aren't followed", async () => {
  const asked = [];
  const s = await scanVendor("evilvendor.com", { fetch: fakeFetch(asked) });
  assert.ok(asked.every((a) => a.url.startsWith("https://") && !/127\.0\.0\.1|169\.254/.test(a.url)), asked.map((a) => a.url).join(" "));
  const home = s.pages.find((p) => p.via === "home");
  assert.ok(!JSON.stringify(s).includes("<img"), "no markup survives into the scan");
  assert.match(home.title, /<script>/, "the title is kept as text, to be shown as text");
  assert.equal(s.pages.find((p) => p.requested === "https://evilvendor.com/privacy").error, "redirect-refused");
});

test("the copied securitytxt checks still match securitytxt's", () => {
  const st = checkSecurityTxt({ domain: "x.example.com", attempts: [{ url: "https://x.example.com/.well-known/security.txt", chain: [], status: 200, contentType: "text/plain; charset=utf-8", text: "Contact: mailto:a@x.example.com\nExpires: 2027-06-01T00:00:00Z\n" }, { status: 404, chain: [] }] }, new Date("2026-11-28T12:00:00Z"));
  assert.equal(st.verdict, "good");
});

test("this site's own security.txt is valid and not about to expire", () => {
  const text = readFileSync(new URL("../site/.well-known/security.txt", import.meta.url), "utf8");
  const r = checkSecurityTxt({ domain: "vendorcheck.kimberly-wood.com", attempts: [{ url: "https://vendorcheck.kimberly-wood.com/.well-known/security.txt", chain: [], status: 200, contentType: "text/plain; charset=utf-8", text }, { status: 404, chain: [] }] }, new Date());
  assert.equal(r.verdict, "good");
  assert.ok(!r.findings.some((f) => f.title === "Expires soon"));
});

test("real-site patterns: product pages, blog posts and CCPA disclosures aren't policy pages", () => {
  const c = (href, text = "") => categoriesOf({ href, text });
  assert.deepEqual(c("https://slack.com/solutions/security", "Security"), []);
  assert.deepEqual(c("https://www.vanta.com/products/automated-compliance", "Compliance"), []);
  assert.deepEqual(c("https://slack.com/blog/news/slack-updates-data-processing-addendum", "Slack updates Data Processing Addendum (DPA)"), []);
  assert.deepEqual(c("https://slack.com/trust/compliance/ccpa-metric-disclosure", "CCPA Metric Disclosure"), []);
  assert.deepEqual(c("https://acme.com/compliance", "Compliance"), [], "a bare Compliance link is usually a product");
  assert.deepEqual(c("https://slack.com/trust", "Trust Center"), ["trust"]);
  assert.deepEqual(c("https://acme.com/security/vulnerability-disclosure", "Vulnerability disclosure"), ["vdp"]);
});

test("real-site patterns: certifications in a product menu or a guide aren't claims; a sentence that says so is", () => {
  const menu = certsIn("Everett Berry GTM Engineering SOC 2 ISO 27001 GDPR HIPAA HITRUST. Get the guide to Cyber Essentials certification.");
  assert.ok(menu.every((c) => !c.claim), JSON.stringify(menu));
  const claim = certsIn("Slack adheres to multiple compliance certifications, including SOC 2, SOC 3, ISO/IEC 27001 and more.");
  assert.ok(claim.find((c) => c.id === "soc2").claim);
});

test("real-site patterns: tracking codes are stripped from links", () => {
  const [l] = linksOf('<a href="https://status.acme.com/?_gl=1*abc&utm_source=x&page=2">Status</a>', "https://acme.com/");
  assert.equal(l.href, "https://status.acme.com/?page=2");
});

test("real-site patterns: an expired security.txt isn't counted as a way to report problems", async () => {
  const f = fakeFetch();
  const expired = async (url, init) => url.endsWith("/.well-known/security.txt") && url.includes("tinyapp.com")
    ? new Response("Contact: mailto:a@tinyapp.com\nExpires: 2020-01-01T00:00:00Z\n", { status: 200, headers: { "content-type": "text/plain" } })
    : f(url, init);
  const r = report(await scanVendor("tinyapp.com", { fetch: expired }));
  assert.equal(r.securitytxt.label, "Out of date");
  assert.equal(r.items.vdp.status, "missing");
});

test("real-site patterns: a trust platform's own site isn't 'hosted on' itself", () => {
  const r = report({ domain: "vanta.com", sites: ["vanta.com"], fetched: 2, pages: [
    { via: "home", requested: "https://vanta.com/", url: "https://www.vanta.com/", status: 200, title: "Vanta", text: "Hi", links: [{ href: "https://trust.vanta.com/", text: "Trust", categories: ["trust"], platform: "Vanta" }] },
    { via: "link", for: "trust", requested: "https://trust.vanta.com/", url: "https://trust.vanta.com/", status: 200, title: "Vanta Trust Center", text: "SOC 2 Type II", links: [] },
  ] });
  assert.equal(r.items.trust.status, "found");
  assert.equal(r.items.trust.platform, null);
  assert.equal(r.certs[0].name, "SOC 2");
});

test("real-site patterns: a menu repeated on every page isn't a claim, and a redirect to a product page isn't a trust page", () => {
  const menu = "Products Frameworks SOC 2 ISO 27001 GDPR HIPAA HITRUST Custom frameworks All frameworks";
  const r = report({ domain: "seller.com", sites: ["seller.com"], fetched: 3, pages: [
    { via: "home", requested: "https://seller.com/", url: "https://seller.com/", status: 200, title: "Seller", text: `${menu} Welcome`, links: [] },
    { via: "guess", for: "trust", requested: "https://seller.com/trust", url: "https://seller.com/products/trust-center", status: 200, title: "Trust Center software", text: `${menu} Buy our trust center`, links: [] },
    { via: "link", for: "privacy", requested: "https://seller.com/legal/privacy", url: "https://seller.com/legal/privacy", status: 200, title: "Privacy Policy", text: `${menu} Privacy Policy. We are ISO 27701 certified.`, links: [] },
  ] });
  assert.equal(r.items.trust.status, "missing");
  assert.equal(r.items.privacy.status, "found");
  assert.deepEqual(r.certs.map((c) => c.name), ["ISO/IEC 27701"]);
});
