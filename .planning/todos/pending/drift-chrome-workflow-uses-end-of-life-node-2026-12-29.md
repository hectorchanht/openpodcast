# The header check runs on an end-of-life Node

Severity: low. Source: `.planning/audits/drift-2026-12-29.md` D10, checked at `3a3bce7`.

## Evidence
`.github/workflows/dawn-chrome.yml:12` pins Node 20, which reached end of life in April 2026; `dawn-publish.yml:18` uses 24.

## Do
Set it to 24.
