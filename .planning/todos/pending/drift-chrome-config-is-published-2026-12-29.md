# A build config file is public

Severity: low. Source: `.planning/audits/drift-2026-12-29.md` D11, checked at `3a3bce7`.

## Evidence
`_routes.json:10` allows `/dawn-chrome.json`, and the live site answers 200 for it. No page loads it; only the sync tool reads it. It holds no secret. It is there because the shared publish tool does not class it as repo-only.

## Do
Class it as repo-only in the shared dawn-publish tool, or list it under `private` in `dawn-publish.json` and run `sync`.
