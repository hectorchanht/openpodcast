# Drift from the shared header is found only when someone pushes

Severity: medium. Source: `.planning/audits/drift-2026-12-29.md` D4, checked at `3a3bce7`.

## Evidence
`.github/workflows/dawn-chrome.yml:4` runs on push and pull_request, with no schedule; `smoke.yml:10` does have a daily one. The shared component changes without a push here. The dawn-chrome run for `76f1ef5` (2026-12-24, a robots.txt and sitemap change) failed; the next commit, `91821db`, was a header re-sync and passed about 18 hours later. `b99936f` was an earlier re-sync. The failed log could not be read (GitHub login expired), so the cause is inferred from that sequence.

## Do
Add a daily `schedule` and `workflow_dispatch` to `dawn-chrome.yml`, or confirm a fleet job already covers this repo and say so in the file.
