# Development Log

Append completed work below using the format documented in `readme.md`. Newest entries go at the top, below this introduction.

## 2026-06-12 - Establish agent workflow documentation

- Scope: Added repository-wide agent instructions and persistent project context, workflow, and development log files.
- Files: `AGENTS.md`, `.agents/readme.md`, `.agents/summary.md`, `.agents/log.md`, and `README.md`.
- Decisions: `.agents/summary.md` is the durable architecture context; `.agents/log.md` is the chronological work record; substantial changes require user approval.
- Verification: Confirmed all required files and references, verified the moved summary is byte-for-byte identical to the original, and ran `git diff --check`; no application behavior changed.
- Follow-up: None.
