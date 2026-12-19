# Chrome extension (Manifest V3, plain JavaScript)

- `isFillableField()` in `content.js` is the single shared filter for detecting AND filling fields, and `collectFieldUnits()` (built on it) is the single list that `fieldIndex` points into. Never duplicate that logic; a mismatch once put values in the wrong fields.
- Radios, checkboxes, ARIA radios and Yes/No button toggles are grouped into ONE unit per question and filled by clicking (never by setting `.checked`). Never click a `<button>` that would submit the form.
- `fillField()` follows "try simple, observe, escalate": native `<select>` option match, then native setter + events, then `fillInteractiveWidget`.
- `alreadyRequestedFields` + `fieldSignature()` ensure rescans only send new fields (cost control). Keep it that way.
- `manifest.json` `matches` is scoped to known ATS (applicant tracking system) domains. Don't widen it to `<all_urls>`.
- `background.js` is a service worker: map fields, then generate answers for `open_ended` fields, then one `FILL_FIELDS` message back to the tab.
- File inputs can't be set by value; they need the `DataTransfer` API.
- The backend is `http://localhost:3000`. `Failed to fetch` usually means the dev server is down.
