// End-to-end: the real page in Chromium, under the real Content Security Policy,
// with the real function reading the fake vendors in tests/fake-web.mjs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startServer } from "./serve.mjs";

let server, browser, base;
const cspErrors = [];
const outside = [];

before(async () => {
  ({ server, url: base } = await startServer(0, { fakeWeb: true }));
  browser = await chromium.launch({ channel: "chromium", executablePath: process.env.CHROMIUM_PATH || undefined });
});
after(async () => {
  if (browser) await browser.close();
  if (server) server.close();
});

async function openPage(path = "") {
  const ctx = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) cspErrors.push(`${path}: ${m.text()}`); });
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (u.origin === new URL(base).origin) return route.continue();
    outside.push(u.href);
    return route.abort();
  });
  await page.goto(base + path);
  return { page, ctx };
}

async function checkDomain(page, domain) {
  await page.fill("#domain", domain);
  await page.click("#check button[type=submit]");
  await page.waitForSelector("#results .verdict");
  return (await page.textContent("#results .verdict-label")).trim();
}

test("a vendor that publishes plenty: checklist, certifications, links that don't leak where you came from", async () => {
  const { page, ctx } = await openPage();
  assert.equal(await checkDomain(page, "https://AcmeCloud.com/pricing"), "Plenty in public");
  assert.equal(await page.inputValue("#domain"), "acmecloud.com");
  assert.match(page.url(), /\?d=acmecloud\.com$/);
  const text = await page.textContent("#results");
  assert.match(text, /Hosted on SafeBase/);
  assert.match(text, /Last updated March 4, 2026/);
  assert.match(text, /SOC 2 Type II/);
  assert.match(text, /ISO\/IEC 27001/);
  const rels = await page.$$eval("#results a[target=_blank]", (as) => as.map((a) => a.rel));
  assert.ok(rels.length > 3 && rels.every((r) => r.includes("noopener") && r.includes("noreferrer")));
  await page.click("text=Copy report");
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(copied, /^vendorcheck: acmecloud\.com/);
  assert.match(copied, /Data processing agreement: Found/);
  await ctx.close();
});

test("nothing public, and a site behind bot protection", async () => {
  const { page, ctx } = await openPage();
  assert.equal(await checkDomain(page, "tinyapp.com"), "Not much in public");
  assert.equal(await checkDomain(page, "walled.com"), "Couldn't read this site");
  assert.equal(await page.locator("#list-h").count(), 0, "no checklist for a site that couldn't be read");
  const byHand = page.locator("section[aria-labelledby=byhand-h] a");
  assert.ok(await byHand.count() >= 8, "the usual addresses, to open by hand");
  for (const a of await byHand.all()) {
    assert.match(await a.getAttribute("href"), /^https:\/\/([a-z]+\.)?walled\.com\//);
    assert.equal(await a.getAttribute("rel"), "noopener noreferrer nofollow");
  }
  await ctx.close();
});

test("a hostile site is shown as text and never runs", async () => {
  const { page, ctx } = await openPage("?d=evilvendor.com");
  await page.waitForSelector("#results .verdict");
  assert.equal(await page.evaluate(() => window.__pwned), undefined);
  assert.equal(await page.locator("#results img, #results script").count(), 0);
  // The http link is shown, but not as a link.
  assert.equal(await page.locator('#results a[href^="http:"]').count(), 0);
  await ctx.close();
});

test("a rate-limited check says to wait, in plain words", async () => {
  const { page, ctx } = await openPage();
  await checkDomain(page, "ratelimited.example.com");
  assert.match(await page.textContent("#results"), /Wait ten seconds and try again/);
  await ctx.close();
});

test("private names are refused in the page and by the function", async () => {
  const { page, ctx } = await openPage();
  await page.fill("#domain", "localhost");
  await page.click("#check button[type=submit]");
  assert.match(await page.textContent("#status"), /doesn't look like a public domain/);
  assert.equal(await page.evaluate(async () => (await fetch("/api/scan?domain=10.0.0.1")).status), 400);
  await ctx.close();
});

test("no Content Security Policy errors, and nothing loaded from anywhere else", () => {
  assert.deepEqual(cspErrors, []);
  assert.deepEqual(outside, []);
});
