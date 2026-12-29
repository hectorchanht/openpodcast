# The inlined analytics module is v1.1.0; the shared one is v1.5.0

Severity: high. Source: `.planning/audits/drift-2026-12-29.md` D2, checked at `3a3bce7`.

## Evidence
`index.html:170` has `$lib_version: '1.1.0'`. `node <dawn-analytics>/scripts/check-inline.mjs index.html` exits 1: "stale or edited copy". Missing here: `$ip:'0.0.0.0'` and `$geoip_disable` on each event (`baseProps`, `index.html:160`), so nothing on our side stops PostHog from recording the visitor's IP; whether the project setting discards it was not checked. Also missing: error capture, and the `session_end` fix. `endSession` (`index.html:249`) disables before `flush()` (`:254`), so `session_end` and any queued events are lost. The shared module fixed that in v1.2.0 (2026-12-10). `tests/page.test.mjs:149-151` still calls it an unfixed bug in the shared module, which is out of date. No CI job runs `check-inline`.

## Do
Run `check-inline.mjs --write index.html` from dawn-analytics (reuse the shared module, do not patch the copy), remove `todo` at `tests/page.test.mjs:151`, correct the comment above it, and add `check-inline` to CI.
