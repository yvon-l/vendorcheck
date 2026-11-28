// Builds the report on the page. Everything that came from the vendor's site
// goes in as text, never as HTML. Its links are shown as links only if they're https.
import { reportText } from "./report.js";

export function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    n.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return n;
}

export async function copyText(text, button) {
  try { await navigator.clipboard.writeText(text); flash(button, "Copied"); }
  catch { flash(button, "Couldn't copy"); }
}

function flash(button, word) {
  const was = button.dataset.label || button.textContent;
  button.dataset.label = was;
  button.textContent = word;
  setTimeout(() => { button.textContent = was; }, 1600);
}

// A link from the vendor's site: clickable only if it's https, and it never
// tells the vendor where you came from.
function outLink(href, text) {
  let ok = false;
  try { ok = new URL(href).protocol === "https:"; } catch { /* not a URL */ }
  const label = text && text !== href ? text : href.replace(/^https:\/\//, "");
  return ok ? el("a", { href, target: "_blank", rel: "noopener noreferrer nofollow", text: label }) : el("span", { class: "mono", text: label });
}

const TONE = { good: "good", work: "work", risk: "risk", blocked: "work" };
const CHIP = { found: ["s-good", "Found"], linked: ["s-work", "Linked"], missing: ["s-missing", "Not found"] };

function verdictCard(r) {
  return el("section", { class: `verdict v-${TONE[r.verdict]}`, "aria-labelledby": "verdict-h" },
    el("p", { class: "verdict-domain mono", text: r.domain }),
    el("h2", { id: "verdict-h", class: "verdict-label", text: r.label }),
    el("p", { class: "verdict-line", text: r.line }),
    el("p", { class: "verdict-note", text: `Read ${r.readCount} page${r.readCount === 1 ? "" : "s"} of the vendor's site. This is what they publish, not proof.` }),
  );
}

function checklist(r) {
  const rows = Object.values(r.items).map((it) => {
    const [cls, word] = CHIP[it.status];
    const detail = [];
    if (it.platform) detail.push(el("span", { class: "kind", text: `Hosted on ${it.platform}` }));
    if (it.updated) detail.push(el("span", { class: "kind", text: `Last updated ${it.updated}, as the page says` }));
    if (it.status === "linked") detail.push(el("span", { class: "kind", text: "Linked from the site, but it couldn't be read." }));
    return el("tr", {},
      el("td", {}, el("strong", { text: it.label }), el("span", { class: "kind", text: it.why })),
      el("td", {}, el("span", { class: `chip ${cls}`, text: word })),
      el("td", {}, it.evidence.length ? el("ul", { class: "evidence" }, it.evidence.map((e) => el("li", {}, outLink(e.href, e.text)))) : el("span", { class: "muted", text: "Nothing on the pages read" }), detail),
    );
  });
  const st = r.securitytxt;
  const stTone = st.verdict === "good" ? ["s-good", "OK"] : st.verdict === "missing" ? ["s-missing", "Not found"] : st.verdict === "unreachable" ? ["s-info", "Unknown"] : ["s-work", "Has problems"];
  rows.push(el("tr", {},
    el("td", {}, el("strong", { text: "security.txt" }), el("span", { class: "kind", text: "A standard file that says how to report a security problem." })),
    el("td", {}, el("span", { class: `chip ${stTone[0]}`, text: stTone[1] })),
    el("td", {}, el("span", { text: st.label }), el("span", { class: "kind" }, el("a", { href: `https://securitytxt.kimberly-wood.com/?d=${encodeURIComponent(r.domain)}`, text: "See the full check on securitytxt" }))),
  ));
  return el("section", { class: "block", "aria-labelledby": "list-h" },
    el("h2", { id: "list-h", class: "block-h", text: "What they publish" }),
    el("div", { class: "table-wrap" }, el("table", { class: "senders" },
      el("thead", {}, el("tr", {}, el("th", { text: "What" }), el("th", { text: "Status" }), el("th", { text: "Where" }))),
      el("tbody", {}, rows),
    )),
  );
}

function certsSection(r) {
  return el("section", { class: "block", "aria-labelledby": "certs-h" },
    el("h2", { id: "certs-h", class: "block-h", text: "Certifications and frameworks they mention" }),
    el("p", { class: "block-lede", text: "Claims on their website, with the words they use. A claim isn't a certificate. Ask for the report or certificate, and check its date and scope." }),
    r.certs.length
      ? el("ul", { class: "findings" }, r.certs.map((c) => el("li", { class: "finding" },
          el("span", { class: "chip s-info", text: c.type ? `${c.name} ${c.type}` : c.name }),
          el("div", {},
            el("p", { class: "finding-detail quote", text: c.snippet }),
            el("p", { class: "finding-detail small" }, "On ", outLink(c.where, c.where.replace(/^https:\/\//, ""))),
          ),
        )))
      : el("p", { class: "muted", text: "None of the common ones (SOC 2, ISO 27001, PCI DSS and others) are mentioned on the pages read." }),
  );
}

function moreSection(r) {
  const d = encodeURIComponent(r.domain);
  return el("section", { class: "block", "aria-labelledby": "more-h" },
    el("h2", { id: "more-h", class: "block-h", text: "Worth checking too" }),
    el("ul", { class: "more" },
      el("li", {}, el("a", { href: `https://mailcheck.kimberly-wood.com/?d=${d}`, text: "Can anyone send email as them?" }), " Their SPF, DKIM and DMARC, on mailcheck."),
      el("li", {}, el("a", { href: `https://securitytxt.kimberly-wood.com/?d=${d}`, text: "Their security.txt, line by line" }), " on securitytxt."),
    ),
  );
}

function byHandSection(r) {
  return el("section", { class: "block", "aria-labelledby": "byhand-h" },
    el("h2", { id: "byhand-h", class: "block-h", text: "Look for yourself" }),
    el("p", { class: "block-lede", text: "These are the usual addresses. Some won't exist on this site. Your browser gets in where this reader can't." }),
    el("ul", { class: "more" }, ...r.byHand.map((href) => el("li", {}, outLink(href, href.replace(/^https:\/\//, ""))))),
  );
}

export function renderReport(container, r) {
  container.replaceChildren();
  const link = `${location.origin}${location.pathname}?d=${encodeURIComponent(r.domain)}`;
  const copyRep = el("button", { type: "button", class: "btn btn-solid", text: "Copy report" });
  copyRep.addEventListener("click", () => copyText(reportText(r), copyRep));
  const copyLink = el("button", { type: "button", class: "btn", text: "Copy link to this check" });
  copyLink.addEventListener("click", () => copyText(link, copyLink));
  container.append(verdictCard(r));
  if (r.verdict !== "blocked") container.append(checklist(r), certsSection(r));
  else {
    // Anything that could be read elsewhere (a status page, a hosted trust center) still counts.
    if (Object.values(r.items).some((i) => i.status !== "missing")) container.append(checklist(r));
    container.append(byHandSection(r));
  }
  container.append(moreSection(r), el("div", { class: "actions" }, copyRep, copyLink));
}

export function renderError(container, domain, words) {
  container.replaceChildren(el("section", { class: "verdict v-work" },
    el("p", { class: "verdict-domain mono", text: domain }),
    el("h2", { class: "verdict-label", text: "Couldn't check this domain" }),
    el("p", { class: "verdict-line", text: words }),
  ));
}
