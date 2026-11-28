// The Pages Function: what it will and won't fetch, and its limits.
import { test } from "node:test";
import assert from "node:assert/strict";
import { handle } from "../functions/api/scan.js";
import { scanVendor, MAX_PAGES } from "../functions/_lib/scan.js";
import { fetchPage, allowedUrl, MAX_BYTES } from "../functions/_lib/guard.js";
import { fakeFetch } from "./fake-web.mjs";

const call = async (domain, headers = {}, asked = []) => {
  const r = await handle(new Request(`https://vendorcheck.kimberly-wood.com/api/scan?domain=${encodeURIComponent(domain)}`, { headers }), { fetch: fakeFetch(asked) });
  return { status: r.status, body: await r.json(), headers: r.headers };
};

test("refuses private names, IP addresses and odd input before fetching anything", async () => {
  for (const d of ["localhost", "127.0.0.1", "0x7f000001", "2130706433", "[::1]", "169.254.169.254", "metadata.google.internal", "intranet.local", "kubernetes.default.svc", "169.254.169.254.nip.io", "10-0-0-1.sslip.io", "app.lvh.me", "a.192.168.1.1.example.com", "example.com:8080", "a@b.com", "exa mple.com", "example.com/x", ""]) {
    const asked = [];
    const { status } = await call(d, {}, asked);
    assert.equal(status, 400, d);
    assert.equal(asked.length, 0, d);
  }
});

test("never fetches more than the page limit, and only over https", async () => {
  const asked = [];
  // A home page that links to hundreds of trust and privacy pages.
  const many = Array.from({ length: 300 }, (_, i) => `<a href="/security/${i}">Security ${i}</a><a href="/privacy/${i}">Privacy ${i}</a>`).join("");
  const f = async (url, init) => { asked.push(url); return new Response(`<title>Big</title>${many}`, { status: 200, headers: { "content-type": "text/html" } }); };
  const s = await scanVendor("big.example.com", { fetch: f });
  assert.ok(asked.length <= MAX_PAGES, `${asked.length} fetches`);
  assert.ok(asked.every((u) => u.startsWith("https://")));
  assert.equal(s.fetched <= MAX_PAGES, true);
});

test("follows links only on the vendor's own site or a known trust platform", async () => {
  const asked = [];
  const html = `<title>V</title><a href="https://evil.example.org/security">Security</a><a href="https://v.example.com.evil.org/privacy">Privacy</a><a href="https://app.safebase.io/v">Trust Center</a><a href="https://docs.v.example.com/privacy">Privacy</a>`;
  const f = async (url) => { asked.push(url); return new Response(url === "https://v.example.com/" ? html : "nope", { status: url === "https://v.example.com/" ? 200 : 404, headers: { "content-type": "text/html" } }); };
  await scanVendor("v.example.com", { fetch: f });
  assert.ok(!asked.some((u) => u.includes("evil.example.org") || u.includes("example.com.evil.org")), asked.join(" "));
  assert.ok(asked.includes("https://app.safebase.io/v"));
  assert.ok(asked.includes("https://docs.v.example.com/privacy"));
});

test("redirects: each hop is checked", async () => {
  for (const loc of ["http://v.example.com/x", "https://10.0.0.1/x", "https://[::1]/", "https://v.example.com:8443/", "https://a:b@v.example.com/", "//localhost/", "https://169.254.169.254/latest/meta-data/", "javascript:alert(1)"]) {
    const asked = [];
    const f = async (url) => { asked.push(url); return new Response("", { status: 302, headers: { location: loc } }); };
    const r = await fetchPage("https://v.example.com/", { fetch: f, deadline: Date.now() + 5000 });
    assert.equal(r.error, "redirect-refused", loc);
    assert.equal(asked.length, 1, loc);
  }
  assert.equal(allowedUrl("https://127.0.0.1/"), null);
});

test("limits: at most 768 KB read, nothing read from non-text answers, an overall deadline", async () => {
  const big = "<title>x</title>" + "a".repeat(2 * 1024 * 1024);
  const r = await fetchPage("https://v.example.com/", { fetch: async () => new Response(big, { status: 200, headers: { "content-type": "text/html" } }), deadline: Date.now() + 5000 });
  assert.equal(r.truncated, true);
  assert.ok(r.body.length <= MAX_BYTES);
  const pdf = await fetchPage("https://v.example.com/dpa.pdf", { fetch: async () => new Response("%PDF", { status: 200, headers: { "content-type": "application/pdf" } }), deadline: Date.now() + 5000 });
  assert.equal(pdf.body, undefined);
  const late = await fetchPage("https://v.example.com/", { fetch: async () => new Response("x"), deadline: Date.now() - 1 });
  assert.equal(late.error, "timeout");
});

test("network errors are fixed words, never the error's message", async () => {
  const r = await fetchPage("https://v.example.com/", { fetch: async () => { throw new Error("connect ECONNREFUSED 10.9.8.7:443"); }, deadline: Date.now() + 5000 });
  assert.equal(r.error, "unreachable");
  assert.ok(!JSON.stringify(r).includes("10.9.8.7"));
});

test("the response is JSON with no raw HTML, and requests from other sites are refused", async () => {
  const { status, body, headers } = await call("evilvendor.com");
  assert.equal(status, 200);
  assert.equal(headers.get("cache-control"), "no-store");
  assert.ok(!JSON.stringify(body).includes("<img"));
  assert.equal((await call("acmecloud.com", { "sec-fetch-site": "cross-site" })).status, 403);
  const post = await handle(new Request("https://x/api/scan?domain=acmecloud.com", { method: "POST" }), { fetch: fakeFetch() });
  assert.equal(post.status, 405);
});

test("only GET, and none of the visitor's cookies or credentials are passed on", async () => {
  const asked = [];
  await call("acmecloud.com", { cookie: "s=secret", authorization: "Bearer x" }, asked);
  for (const a of asked) {
    assert.equal(a.init.method, "GET");
    assert.equal(a.init.headers.cookie, undefined);
    assert.equal(a.init.headers.authorization, undefined);
  }
});
