# No workflow runs the tests

Severity: medium. Source: `.planning/audits/drift-2026-12-29.md` D3, checked at `3a3bce7`.

## Evidence
The three files in `tests/` (25 tests, added in `3a3bce7`) are named by no file in `.github/workflows/` and neither README. A break in the publish gate or the language toggle would not turn CI red. Pitfall when wiring it: `node --test 'tests/*.test.mjs'` exits 0 when the pattern matches no file (checked on Node 26.11.1), so a moved folder would pass silently.

## Do
Add a workflow on push and pull_request that runs the tests with full git files available, and fails when zero tests ran.
