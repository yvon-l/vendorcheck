// Wires the page together.
import { cleanDomain } from "./domain.js";
import { report } from "./report.js";
import { renderReport, renderError } from "./render.js";

const $ = (id) => document.getElementById(id);
let running = false;

function setStatus(text) { $("status").textContent = text; }

async function run(raw, { push = true } = {}) {
  const domain = cleanDomain(raw);
  const results = $("results");
  if (!domain) {
    setStatus("That doesn't look like a public domain. Try something like example.com.");
    results.replaceChildren();
    return;
  }
  if (running) return;
  running = true;
  $("domain").value = domain;
  setStatus(`Reading ${domain}. This takes a few seconds…`);
  results.replaceChildren();
  results.setAttribute("aria-busy", "true");
  try {
    const res = await fetch(`/api/scan?domain=${encodeURIComponent(domain)}`, { headers: { accept: "application/json" } });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data || !data.ok) {
      renderError(results, domain, res.status === 400 ? "That isn't a domain this page can check." : res.status === 429 ? "That's a lot of checks in a few seconds. Wait ten seconds and try again." : "The check didn't finish. Try again in a moment.");
      setStatus("");
      return;
    }
    renderReport(results, report(data));
    setStatus(`Checked ${domain}.`);
    if (push) history.replaceState(null, "", `?d=${encodeURIComponent(domain)}`);
    const h = results.querySelector("h2");
    if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: false }); }
  } catch {
    renderError(results, domain, "The check didn't finish. Try again in a moment.");
    setStatus("");
  } finally {
    results.removeAttribute("aria-busy");
    running = false;
  }
}

$("check").addEventListener("submit", (e) => { e.preventDefault(); run($("domain").value); });
const d = new URLSearchParams(location.search).get("d");
if (d) run(d, { push: false });
