# `dawn-publish` is red on main: `sw.js` was not regenerated after the recordings were added

Severity: medium. Found by the coverage run of 2027-01-01 at `048ad32`. Not fixed there (tests only).

## Evidence
- `dawn-publish check .` exits 1: "sw.js is not the list of files this site publishes, so some would not open offline". The workflow run for `048ad32` on `main` failed.
- The ten files in `audio/` are published and answer 200 live, but are missing from `sw.js`, so they are not saved for offline use.
- `scripts/build.py` and the shared `sync` disagree: `sync` rewrites the ten audio entries in `_routes.json` to `/audio/*`, which turns `build.py --check` and five tests red.

## Do
Run `node dawn-publish.mjs sync .`, **then** `python3 scripts/build.py`. Tried in a throwaway clone: the only product file that changes is `sw.js`, and both the check and the full suite pass.

Decide first: this saves all ten recordings (11 MB, both languages) on every visitor's device at the first visit. If that is too much for mobile data, the shared tool needs a way to leave audio out.

Then make `voice.py` or `build.py` update `sw.js`, or the next recording breaks the check again.
