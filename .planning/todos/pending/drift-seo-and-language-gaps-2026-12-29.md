# SEO and language gaps on the landing page

Severity: low. Source: `.planning/audits/drift-2026-12-29.md` D9, checked at `3a3bce7`.

## Evidence
`index.html` has no structured data (no `application/ld+json`), which the Dawn page rules ask for. The language toggle (`index.html:83`) keeps the choice in neither the URL nor storage, so a reload returns to English and the Chinese page cannot be linked to or indexed. `site.webmanifest:1` has only a 192 px icon; installable apps normally also need 512 px.

## Do
Add JSON-LD, keep the language in a URL parameter with matching `hreflang`, and add a 512 px icon (then run `dawn-publish sync`).
