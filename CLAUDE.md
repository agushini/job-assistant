# Job Application Assistant

Portfolio project: a Next.js web app plus a Chrome extension that fills job application forms for human review. It never submits a form.

## About me and how to explain things

- Front-end dev (TypeScript, React, CSS) leveling up in backend, databases, LLM integration and Chrome extensions
- This is an interview talking point: architecture choices must be defensible, so say *why* a choice was made
- Use bullet points, not long prose
- Explain why something works, not just the code
- Spell out abbreviations on first use
- Add a brief TypeScript refresher when a pattern is non-obvious

## Repo layout

- `job-app-assistant/`: Next.js (App Router) + TypeScript web app and API routes
- `chrome-extension/`: Manifest V3 extension in plain JavaScript (no build step)
- Each folder has its own `CLAUDE.md` with folder-specific rules

## Programming rules

- Comments: 1-2 lines, explain *why* (not what). Longer only for genuinely non-obvious logic.

## Rules that apply everywhere

- **Human in the loop:** the extension fills fields for review. Never add code that submits a form.
- **Cost control:** every LLM call must respect `USE_LLM_API`. When it is `false`, return realistic mock data and make no paid call. Never flip it to `true` on my behalf.
- **Model tiering:** cheap models for mechanical work (field mapping, parsing), Sonnet only for real writing (screener answers). Avoid redundant calls.
- **Styling:** CSS Modules only. Never inline styles.
- **Secrets:** never read, print or commit `.env.local` or any `.env*` file.
- **Small changes:** one fix per branch and pull request, so the history reads well in an interview.
  - Issues that build on each other (e.g. a table, its API route and the UI that uses it) can share one branch and PR. Keep separate concerns, like a new data source versus the code that consumes it elsewhere, in their own PRs.
  - Small README and CLAUDE.md edits are fine in otherwise unrelated PRs.

## Running locally

- Web app: `cd job-app-assistant && npm run dev` (serves http://localhost:3000; the extension calls it, so keep it running)
- Restart `npm run dev` after any `.env.local` change
- Lint: `cd job-app-assistant && npm run lint` (web app) and `npm run lint:extension` (extension). The pre-commit hook runs both on staged files.
- Extension: load `chrome-extension/` unpacked in `chrome://extensions`, reload it after edits, and hard-refresh the job page
