// Extracting, classifying and reporting, against known pages and the fake vendors.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { titleOf, textOf, linksOf, decode } from "../site/src/extract.js";
import { categoriesOf, certsIn, updatedIn, siteOf, sameSite, platformFor } from "../site/src/classify.js";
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

test("a site behind bot protection is reported as unreadable, after three requests", async () => {
  const asked = [];
  const r = report(await scanVendor("walled.com", { fetch: fakeFetch(asked) }));
  assert.equal(r.label, "Couldn't read this site");
  assert.equal(asked.length, 3);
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
