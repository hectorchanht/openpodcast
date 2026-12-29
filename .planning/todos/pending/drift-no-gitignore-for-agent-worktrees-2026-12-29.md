# Agent worktrees are not ignored

Severity: low. Source: `.planning/audits/drift-2026-12-29.md` D8, checked at `3a3bce7`.

## Evidence
There is no `.gitignore`; `git status` in the main checkout lists `.claude/` as untracked, and it holds full copies of the repo in `.claude/worktrees/`. `git add -A` there would stage them. They also spoil measurements: the duplicate-code sweep reports 6 clones / 711 lines in the main checkout and 0 / 0 in a clean worktree.

## Do
Add `.gitignore` with `.claude/worktrees/` and `.codegraph/`.
