# vendorcheck

A first look at what a vendor publishes about security, before the questionnaire goes out.

**Use it:** https://vendorcheck.kimberly-wood.com

Every vendor review starts the same way. You open the vendor's site and hunt for the trust page, the privacy policy, the subprocessor list and the DPA, and you note which certifications they claim. vendorcheck does that first pass in a few seconds and gives you a list you can paste into the review.

## What it looks for

- **Trust or security page**, including trust centers hosted on SafeBase, Vanta, Drata, Secureframe, Whistic, Conveyor, OneTrust and Sprinto
- **Privacy policy**, and its "last updated" date if the page shows one
- **Subprocessor list**
- **Data processing agreement**, including a PDF to download
- **Status page**, on the vendor's site or a hosted one such as Atlassian Statuspage
- **A way to report security problems**, such as a disclosure policy, a bug bounty on HackerOne, Bugcrowd, Intigriti or YesWeHack, or a valid security.txt
- **security.txt**, checked with the same rules as [securitytxt](https://github.com/yvon-l/securitytxt)
- **Certifications and frameworks they mention** (SOC 2 and its type, ISO/IEC 27001, 27017, 27018, 27701, 42001, PCI DSS, HIPAA, FedRAMP, CSA STAR, Cyber Essentials, TISAX, BSI C5, GDPR), with the sentence they appear in and the page

The verdict is in plain words: **Plenty in public**, **The basics in public**, **Not much in public**, or **Couldn't read this site**. There's no score.

## What it can't tell you

What a vendor says on its website isn't proof. A page saying "SOC 2 Type II" isn't a SOC 2 report, and the report may be out of date or cover less than you need. vendorcheck shows what's claimed and where, so you know what to ask for.

Many sites protect themselves from automated readers. When a site turns vendorcheck away, the page says so instead of guessing.

## How it works

One Cloudflare Pages Function (`functions/api/scan.js`) reads up to 16 pages: the home page, `/.well-known/security.txt` and `/security.txt`, the pages the home page links to for each thing above, and the usual addresses (`/security`, `/trust`, `/privacy`, `/legal/subprocessors` and so on) for anything not linked. A trust or privacy page's own links are followed once for what's still missing.

- It only follows links on the vendor's own site (and its subdomains) or a known trust platform.
- Every address, including each redirect, must be https on the default port with a public name. Private names, IP addresses, ports and user names are refused before anything is fetched. Redirects are followed by hand, at most three.
- At most 768 KB of a page is read, only for HTML and text, with 8 seconds a request and 20 seconds in all.
- It returns titles, visible text and the relevant links, never raw HTML. Errors are fixed words.
- If the home page turns it away, it stops there.

The classifying and the report happen in your browser, from the rules in `site/src/classify.js` and `site/src/report.js`. No AI is involved: the same pages always get the same answer.

## What it sends where

The domain you check goes to this site's function on Cloudflare, which reads the vendor's public pages and sends what it found back. The function doesn't store or log the domains. Links to the vendor open without telling them where you came from. No cookies, no analytics.

## Run it locally

```
npm install
npm run serve
```

Then open http://127.0.0.1:8788. The local server runs the same function, so checks read real sites.

## Tests

```
npm test
```

Unit tests cover extracting, classifying, certifications and the report against known pages, and attack the function: private names and IP forms, redirects, link-following limits, size and time limits, error wording. Browser tests run the real page under its Content Security Policy against fake vendors, including one that answers every address with its home page, one behind bot protection and a hostile one.

## License

MIT. The fonts (Bricolage Grotesque, Instrument Sans, JetBrains Mono) are under the SIL Open Font License; their licenses are in `site/fonts/`.
