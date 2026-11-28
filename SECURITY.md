# Security

vendorcheck is a static page plus one Cloudflare Pages Function. It has no account, no database, no analytics and no cookies.

## Reporting a problem

Please don't open a public issue for a security or privacy problem. Use GitHub's private reporting instead:

https://github.com/yvon-l/vendorcheck/security/advisories/new

Include what you did, what happened, and your browser if it matters.

## What counts

- Any way to make the function fetch a private address, a non-https address, or more than 16 pages, including through redirects or links
- Anything from a vendor's site shown as HTML or run as code, instead of plain text
- The function storing or logging the domains people check, or sending them anywhere else
- A report that says something was found when it wasn't, or the other way round

## Supported versions

Only what's live at vendorcheck.kimberly-wood.com. Fixes land on `main` and deploy from there.
