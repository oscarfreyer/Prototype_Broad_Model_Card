# Agent Workflow

This directory holds the persistent context used by coding agents working in this repository.

## Files

- `summary.md`: Durable project context, architecture, data contracts, product intent, and known limitations.
- `log.md`: Append-only record of completed repository work, verification, and unresolved follow-ups.
- `readme.md`: This workflow guide.
- `../AGENTS.md`: Mandatory repository-wide instructions and approval boundaries.

## Start Of A Task

1. Read `../AGENTS.md`.
2. Read `summary.md` and the latest entries in `log.md`.
3. Check `git status` and preserve all unrelated local changes.
4. Inspect the relevant implementation, tests, and data-generation path before proposing edits.
5. Confirm with the user only before potentially critical changes as defined in `../AGENTS.md`; routine scoped requests can proceed from the user's current instruction without a separate approval loop.

## During A Task

- Keep the task scope narrow and follow existing architecture.
- Act autonomously for routine or uncritical source edits, local verification, browser checks, and documentation maintenance inside the workspace.
- Prefer changes at the authoring source over unexplained edits to generated output.
- Verify incrementally, starting with the smallest relevant test or validation command.
- Avoid speculative cleanup, broad formatting, or opportunistic refactors.
- Record important assumptions and discovered documentation drift.

## End Of A Task

1. Review the final diff and `git status`.
2. Run the relevant verification commands.
3. Append one concise entry to `log.md`.
4. Update `summary.md` only when durable architecture, data contracts, supported workflows, or known limitations changed.
5. Report what changed, what passed, what was not run, and any manual checks still needed.

## Log Entry Format

```markdown
## YYYY-MM-DD - Short task title

- Scope: What was requested and completed.
- Files: Key files or areas changed.
- Decisions: Durable decisions or assumptions, or `None`.
- Verification: Commands/checks run and their results.
- Follow-up: Remaining risks or manual checks, or `None`.
```

Keep entries factual and concise. Never place credentials, personal data, patient data, or large command output in the log.
