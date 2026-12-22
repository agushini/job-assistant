@AGENTS.md

# Web app (Next.js)

- Path alias: `@/*` maps to `./src/*` (see `tsconfig.json`)
- DB: PostgreSQL on Supabase via Drizzle ORM; schema in `src/db/schema.ts`
- `TEST_USER_ID` from `src/db/index.ts` stands in for auth until real auth is built
- Migrations: edit `schema.ts` → `npx drizzle-kit generate` → review the new SQL in `src/db/migrations/` → `npx drizzle-kit migrate`. Commit the SQL and `meta/` files with the schema change.
  - `migrate` records applied files in `drizzle.__drizzle_migrations` and runs only new ones, so re-running is safe
  - Never paste a migration into Supabase's SQL Editor: `migrate` won't know it ran and will try it again
  - Don't use `drizzle-kit push`: it crashes against this database and leaves no migration history
  - The "schema drizzle already exists" and "relation __drizzle_migrations already exists" NOTICEs (code 42P07) on every `migrate` run are harmless
  - Pooled connection string (port 6543) works for both the app and `migrate`
- `next.config.ts` needs `serverExternalPackages: ['pdf-parse']`
- `pdf-parse` v2 is class based: `new PDFParse({ data }).getText()`
- LLM routes (`parse-resume`, `map-fields`, `generate-answers`) each check `USE_LLM_API` and have a mock branch. Copy that pattern for any new LLM route.
- Field categories from `map-fields`: `factual | subjective_rating | open_ended | eeo | screening`. EEO fields are excluded from the mapping call. `screening` answers must cite an allowed source or are blanked; work authorization, sponsorship and age accept only saved answers, never the resume (`src/lib/standard-answers.ts`).
- EEO answers live in `eeo_responses` (1:1 with profiles) behind `/api/eeo`, as canonical values from `src/lib/eeo.ts`. Never load them into an LLM prompt; fill EEO fields by code only.
- Profile `PUT` deletes and reinserts child rows (accepted tradeoff; row IDs don't persist)
- Data design: JSONB for data edited as one block, separate tables for items edited independently
