# The analytics opt-out does not work for this site

Severity: high. Source: `.planning/audits/drift-2026-12-29.md` D1, checked at `3a3bce7`.

## Evidence
`index.html:84` says "opt-out in footer/settings" and `index.html:100` says a settings toggle must call `DA.setOptOut`. Nothing on the page calls it; the footer (`index.html:77`) only links to https://dawnstudio.app/privacy. The checkbox there writes `localStorage['dawn-analytics-off']` on the `dawnstudio.app` origin. localStorage is per origin, so the flag read at `index.html:141` on `openpodcast.dawnstudio.app` is never set. A visitor who opts out there is still counted here. Only the browser's Do Not Track setting works.

## Do
Give this origin its own opt-out control that calls `DA.setOptOut`, best in the shared footer (dawn-chrome) so every product gets it. Add a test that the page has a control wired to `setOptOut`.
