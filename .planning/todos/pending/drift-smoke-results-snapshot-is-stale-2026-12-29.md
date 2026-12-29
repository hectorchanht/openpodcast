# The recorded smoke results are out of date

Severity: low. Source: `.planning/audits/drift-2026-12-29.md` D6, checked at `3a3bce7`.

## Evidence
`.smoke/RESULTS.md:3` is a run of 2026-12-10 with 1263 characters (`:12`, `:24`). Today's run gives 1358: the shared header, robots, publish gate and README changes came later. The script itself is current: its MD5 still matches dawn-test-kit.

## Do
Drop the snapshot tables and keep the re-run command and the do-not-edit rule; the daily CI run is the live record.
