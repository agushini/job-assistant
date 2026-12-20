# job-assistant bot

### Work in progress!

The goal of this project is to have a bot that helps me apply to jobs quicker using AI to fill in all of the gaps in the form but also have the user be involved to avoid TOS problems. Currently in progress, works halfway but not the way that I am happy with yet!

## How to run locally

The project has two parts that run together:

- `job-app-assistant/`: Next.js web app and API routes (serves `http://localhost:3000`)
- `chrome-extension/`: Manifest V3 Chrome extension that calls the web app

### Prerequisites

- Node.js 20+ and npm
- A Supabase project (PostgreSQL database)
- An Anthropic API key and a Google Gemini API key (only needed when `USE_LLM_API=true`)
- Google Chrome

### 1. Set up the web app

```bash
cd job-app-assistant
npm install
```

Create `job-app-assistant/.env.local` with:

```bash
DATABASE_URL=postgres://user:password@host:6543/postgres
ANTHROPIC_API_KEY=your-anthropic-key
GOOGLEGENAI_API_KEY=your-gemini-key
# false = return mock data and make no paid LLM calls
USE_LLM_API=false
# also needs USE_LLM_API=true; gates the Sonnet screener-answer route
# (the most expensive call), so field mapping can run for real while answers stay mock
USE_SONNET=false
# true = if every free Gemini model fails, map fields with paid Claude Haiku;
# false = return a 503 error instead (keeps development free)
USE_CLAUDE_FALLBACK=false
```

Set up the database tables:

1. Use Supabase's **pooled** connection string (port `6543`) for `DATABASE_URL`
2. Create the tables by applying the migrations already in `job-app-assistant/src/db/migrations/`:

```bash
npx drizzle-kit migrate
```

#### Changing the database schema

1. Edit `src/db/schema.ts`
2. Run `npx drizzle-kit generate`. It writes a new `.sql` file to `src/db/migrations/` without touching the database
3. Read that SQL and check that it does what you expect
4. Run `npx drizzle-kit migrate` to apply it
5. Commit the new `.sql` file and the `meta/` folder along with the schema change

`migrate` records every applied file in the `drizzle.__drizzle_migrations` table and runs only files not recorded there yet, so running it again is safe.

> - Don't paste migrations into Supabase's SQL Editor: `migrate` won't know they ran and will try to apply them again
> - Don't use `drizzle-kit push`: it crashes against this database and leaves no migration history
> - The `schema "drizzle" already exists, skipping` NOTICEs that `migrate` prints are harmless

Start the dev server (keep it running while you use the extension):

```bash
npm run dev
```

- Open http://localhost:3000/upload to upload a resume, then http://localhost:3000/profile to review the profile
- Restart `npm run dev` after any change to `.env.local`
- Lint with `npm run lint`

### 2. Load the Chrome extension

1. Open `chrome://extensions` in Chrome
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and select the `chrome-extension/` folder
4. Open a job application on a supported site (Greenhouse, Lever, Workday, Ashby). The extension scans the form automatically and fills fields for you to review. It never submits the form.

After editing extension code, click the reload icon on the extension card in `chrome://extensions`, then hard-refresh the job page (`Ctrl+Shift+R`).

### 3. View the service worker and logs

The extension logs to two different consoles:

- **Background service worker** (`background.js`: API calls to the web app)
  1. Go to `chrome://extensions`
  2. On the Job Application Assistant card, click the **service worker** link next to "Inspect views"
  3. A DevTools window opens with its console. Look for `Background worker received message`, `map-fields responded` and `generate-answers responded`
  - If the link says **service worker (inactive)**, Chrome has put the worker to sleep. Reload the job page to wake it.
- **Content script** (`content.js`: field detection and filling)
  1. Open DevTools on the job page (`F12`)
  2. In the **Console** tab, look for `Found N NEW form field(s)` and `Received fill instructions`

### Troubleshooting

- `Failed to fetch` in the service worker console: the dev server isn't running at `http://localhost:3000`
- Nothing happens on a job page: check that the URL matches a site in `manifest.json` `content_scripts.matches`, and reload the extension
- Answers look generic or canned: `USE_LLM_API` is `false`, so the API routes return mock data instead of calling the LLMs

#### Known problems / To Dos
* ~~Does not work well with dropdowns with pre existing values~~
* Need to make sure that sonnet has all of the context necessary to fill out these open ended questions.
* No auth currently
* UI for managing profile needs a complete overhaul, barebones right now to just get all the pieces working (includes the extension)
* Still no EEO handling
* Deal with greenhouse intergration button
* Deal with parse time after resume has been uploaded because there may be some times that the resume being parsed fills in some fields automattically
* Combobox dropdowns with several options starting with the same short answer (e.g. "Yes, I am authorized" vs "Yes, but I need sponsorship") pick the shortest match instead of leaving it blank for review
* ~~Dropdowns and combo boxes don't currently get a confidence highlight when filled~~