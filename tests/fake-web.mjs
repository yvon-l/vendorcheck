// A fake internet for the tests: a few vendor sites with known pages.
const HTML = "text/html; charset=utf-8";
const page = (title, body) => `<!doctype html><html><head><title>${title}</title><style>.x{}</style><script>var hidden="SOC 3"</script></head><body>${body}</body></html>`;
const future = new Date(Date.now() + 200 * 86400000).toISOString().replace(/\.\d+Z$/, "Z");

export const SITES = {
  // A vendor that publishes plenty, some of it on hosted platforms.
  "https://acmecloud.com/": { status: 301, location: "https://www.acmecloud.com/" },
  "https://www.acmecloud.com/": { status: 200, type: HTML, body: page("Acme Cloud", `<nav><a href="/pricing">Pricing</a> <a href="/security">Security</a> <a href="/legal/privacy">Privacy Policy</a> <a href="/privacy-first-analytics">Privacy-first analytics</a> <a href="https://status.acmecloud.com/">Status</a> <a href="https://evil.example.org/trust">Trust</a> <a href="javascript:alert(1)">Trust</a></nav><p>Trusted by teams everywhere.</p>`) },
  "https://acmecloud.com/.well-known/security.txt": { status: 200, type: "text/plain; charset=utf-8", body: `Contact: mailto:security@acmecloud.com\nExpires: ${future}\nPolicy: https://www.acmecloud.com/security\n` },
  "https://acmecloud.com/security.txt": { status: 404 },
  "https://www.acmecloud.com/security": { status: 200, type: HTML, body: page("Security at Acme", `<h1>Security</h1><p>Acme Cloud is SOC 2 Type II audited and certified to ISO/IEC 27001:2022. We are GDPR compliant.</p><a href="https://app.safebase.io/acme">Visit our Trust Center</a> <a href="/legal/subprocessors">Sub-processors</a> <a href="/legal/dpa.pdf">Data Processing Addendum</a> <a href="https://hackerone.com/acme">Bug bounty</a>`) },
  "https://www.acmecloud.com/legal/privacy": { status: 200, type: HTML, body: page("Privacy Policy | Acme", `<h1>Privacy Policy</h1><p>Last updated: March 4, 2026</p><p>We collect...</p>`) },
  "https://www.acmecloud.com/privacy-first-analytics": { status: 200, type: HTML, body: page("Privacy-first analytics", "<p>Analytics without cookies.</p>") },
  "https://status.acmecloud.com/": { status: 200, type: HTML, body: page("Acme Status", "<p>All systems operational</p>") },
  "https://app.safebase.io/acme": { status: 200, type: HTML, body: page("Acme Trust Center", "<p>Request our SOC 2 report. PCI DSS Level 1.</p>") },
  "https://www.acmecloud.com/legal/subprocessors": { status: 200, type: HTML, body: page("Subprocessors", "<p>AWS, Google Cloud</p>") },
  "https://www.acmecloud.com/legal/dpa.pdf": { status: 200, type: "application/pdf", body: "%PDF-1.7" },
  "https://hackerone.com/acme": { status: 403, type: HTML, body: "blocked" },

  // A vendor with almost nothing, whose site answers every address with its home page.
  "https://tinyapp.com/": { status: 200, type: HTML, body: page("TinyApp", `<a href="/about">About</a><p>Our app.</p>`) },

  // A site behind bot protection.
  "https://walled.com/": { status: 403, type: HTML, body: page("Just a moment...", "<p>Checking your browser</p>") },

  // A name Cloudflare won't fetch (it points at a private address): every answer is a 530.
  "https://internalname.com/": { status: 530, type: HTML, body: page("error code: 1016", "<p>Origin DNS error</p>") },

  // A site that only answers on www.
  "https://www.noapex.com/": { status: 200, type: HTML, body: page("NoApex", `<a href="/legal/privacy">Privacy Policy</a>`) },
  "https://www.noapex.com/legal/privacy": { status: 200, type: HTML, body: page("Privacy Policy", "<p>Last updated: May 1, 2026</p>") },

  // A site that never answers, but whose status page is hosted elsewhere.
  "https://status.silent.com/": { status: 200, type: HTML, body: page("Silent Status", "<p>All systems operational</p>") },

  // A hostile site.
  "https://evilvendor.com/": { status: 200, type: HTML, body: page("<script>window.__pwned=1</script>Evil", `<a href="/privacy">Privacy <img src=x onerror="window.__pwned=1"></a><a href="https://127.0.0.1/security">Security</a><a href="http://evilvendor.com/trust">Trust</a><p>SOC 2 <img src=x onerror="window.__pwned=1"> &lt;script&gt;window.__pwned=1&lt;/script&gt;</p>`) },
  "https://evilvendor.com/privacy": { status: 302, location: "https://169.254.169.254/latest/meta-data/" },
};

export function fakeFetch(asked = []) {
  return async (url, init = {}) => {
    asked.push({ url, init });
    let s = SITES[url];
    // tinyapp answers everything with its home page.
    if (!s && url.startsWith("https://tinyapp.com/") && !url.includes("security.txt")) s = SITES["https://tinyapp.com/"];
    // A name that never answers.
    if (s?.down || (!s && /^https:\/\/(www\.)?(silent|noapex)\.com\//.test(url) && !SITES[url])) throw new TypeError("network connection lost");
    if (!s) return new Response("<h1>Not found</h1>", { status: 404, headers: { "content-type": HTML } });
    const headers = new Headers();
    if (s.type) headers.set("content-type", s.type);
    if (s.location) headers.set("location", s.location);
    return new Response(s.body ?? "", { status: s.status, headers });
  };
}
