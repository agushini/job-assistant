@AGENTS.md

# Web app (Next.js)

- Path alias: `@/*` maps to `./src/*` (see `tsconfig.json`)
- DB: PostgreSQL on Supabase via Drizzle ORM; schema in `src/db/schema.ts`
- `TEST_USER_ID` from `src/db/index.ts` stands in for auth until real auth is built
- Migrations: `drizzle-kit push` crashes against this database. Use `npx drizzle-kit generate`, then I paste the SQL into Supabase's SQL Editor. Use the pooled connection string (port 6543).
- `next.config.ts` needs `serverExternalPackages: ['pdf-parse']`
- `pdf-parse` v2 is class based: `new PDFParse({ data }).getText()`
- LLM routes (`parse-resume`, `map-fields`, `generate-answers`) each check `USE_LLM_API` and have a mock branch. Copy that pattern for any new LLM route.
- Field categories from `map-fields`: `factual | subjective_rating | open_ended | eeo`. EEO fields are excluded from the mapping call.
- Profile `PUT` deletes and reinserts child rows (accepted tradeoff; row IDs don't persist)
- Data design: JSONB for data edited as one block, separate tables for items edited independently
