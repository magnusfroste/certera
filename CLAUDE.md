# CLAUDE.md

Guidance for working in this repo. Read before making changes.

## What this is

**certera.ink** (repo/package name: `diplomator`) — an AI diploma/certificate
generator with Hedera blockchain verification. Vite + React 18 + TypeScript SPA,
Tailwind + shadcn/ui, Supabase (Postgres + Auth + Edge Functions) backend.
Hosted on Lovable; the product URL is https://www.certera.ink.

## Commands

```bash
npm install
npm run dev       # Vite dev server (config binds host "::" / port 8080;
                  # this sandbox is IPv4-only, so launch with
                  # `npx vite --host 127.0.0.1 --port 5199 --strictPort`)
npm run build     # typecheck edge functions + vite build
npm run lint      # eslint — keep this at 0 errors
npm run test      # vitest run — unit tests under src/**/__tests__/
npm run preview   # preview a production build
npm run typecheck:functions  # tsc over supabase/functions/ (also part of build)
```

The functions typecheck exists because esbuild/vite leave unbound identifiers
as runtime globals — a missing import in an edge function once shipped as a
production `ReferenceError`. `tsconfig.functions.json` + the
`supabase/functions/deno-shim.d.ts` ambient shim (Deno global, `https:`/`npm:`
imports) let plain `tsc` catch that class of bug pre-merge.

There is a small unit-test suite: `npm run test` (vitest, files under
`src/**/__tests__/*.test.ts`, config in `vitest.config.ts` — it only maps the
`@/` alias so the app's dev-server plugins stay out of test runs). Vitest is
pinned to v3 because vitest 5 requires vite 6 and this project is on vite 5.
Add a focused test next to the existing ones when you change a rule the user
cares about. Verify everything else by building, linting, and driving the
running app (see "Verifying" below). Keep `npm run build`, `npm run lint` and
`npm run test` green before committing.

## Architecture

- `src/pages/` — routed pages (13 routes in `src/App.tsx`; lazy-loaded with a
  retry wrapper). Public pages: `/`, `/diploma/:id`, `/embed/:id`, `/verify/:id`.
  App pages gated by Supabase auth.
- `src/contexts/DiplomaContext.tsx` — the core state: current diploma
  `{html, css, dsl}`, chat messages, session persistence, and the undo history
  stack (`commitDesign`/`undoDesign`). Async work reads from refs to avoid stale
  closures — follow that pattern when adding state used in callbacks.
- `src/hooks/useGeneration.ts` — orchestrates generation; calls the edge function
  via `src/services/anthropicService.ts`.
- `supabase/functions/generate-diploma/` — the real generation logic. Renders a
  curated **DSL** (palettes, typography, compositions, seals…) to HTML/CSS
  server-side; iterations re-emit the DSL so designs stay on-template. Contains
  output escaping, contrast/length guardrails, and a multi-provider fallback
  chain. This file is large — read the section banners before editing.
- `supabase/functions/hedera-sign/` — signs to Hedera; requires auth.
- `src/integrations/supabase/` — generated client + types (`Tables<'…'>`).

Path alias: `@/` → `src/` (see `components.json` / `tsconfig`).

## Model answers in the wrong shape

Some OpenAI-compatible endpoints accept a JSON schema without enforcing it, so
a model may answer with the right content under other field names
(`header.orgName`, the title in the header). `_shared/dslNormalize.ts` moves
such answers into the DSL's shape, and `generate-diploma` treats a design that
still lacks `header.institutionName` or `body.title` as a failed attempt so the
next provider tries (an incomplete design is used only when none does better).
Custom providers also get the schema written into the system prompt.

## Page format (A4)

`supabase/functions/_shared/diplomaFormat.ts` (re-exported by
`src/lib/diplomaFormat.ts`) owns the format rules. The renderer only caps the
width (800px landscape, 620px portrait); every place a diploma is shown wraps
it in an `.a4-sheet` (`sheetCss`) that gives it at least A4 height — studio
preview, `DiplomaFrame`, `/embed/:id` and the PDF. The sheet is display-only:
never put it in stored CSS, or signed diplomas' content hashes change. The
format is decided server-side in `generate-diploma`: words in the latest chat
message ("make it portrait") win, then the app's format setting, then the
model's pick. The app's format control follows the design's CSS.

## Public API and MCP tools

`supabase/functions/api` is the certificate API (documented on `/developers`,
served at `api.certera.ink` through the Cloudflare worker). It owns templates,
issuing, the daily limit and idempotency. The MCP tools in `src/lib/mcp/` are
thin callers of that API with the signed-in person's token (`certeraApi`), so
rules live in one place. `supabase/functions/mcp/index.ts` is generated from
`src/lib/mcp/` by `npm run build` — edit the sources, commit both. Imported
designs (`POST /v1/templates`) are free-form HTML with no DSL: validated by
`_shared/templateImport.ts` (static content only) and never re-rendered.

## Security invariants — do not regress

- **Never render stored/generated diploma HTML with `dangerouslySetInnerHTML`.**
  Use the sandboxed `DiplomaFrame` component (or a `sandbox` iframe). Stored
  diploma HTML is attacker-controllable.
- **Escape** all model/user text when building HTML in `generate-diploma`
  (`esc()`); validate colors as hex.
- **Trust the JWT, not the request body**, for auth in edge functions
  (guests are derived from token absence; guest rate limit is server-side).

## Deploy workflow (IMPORTANT — learned the hard way)

Lovable is connected to GitHub. After a PR merges to `main`:

- **Code sync + preview rebuild happen automatically** — Lovable's
  `latest_commit_sha` follows `main` and the `id-preview-…lovable.app` rebuilds.
- **Production is NOT published automatically.** `www.certera.ink` keeps serving
  the old bundle until you explicitly publish. Trigger the Lovable
  `deploy_project` tool (MCP) to publish, then confirm the served
  `assets/index-*.js` hash changed.
- **Edge functions and DB migrations only need action when the diff touched
  `supabase/functions/` or `supabase/migrations/`.** A frontend/docs-only PR
  needs only the `deploy_project` publish — no function redeploy, no migrations.
  When functions/migrations *did* change, deploy them (Lovable can run the
  migration + `supabase functions deploy`) before/with the frontend publish,
  since the client and backend must be compatible.

## Verifying the running app

Drive the running app. Chromium is preinstalled at `/opt/pw-browsers/chromium`.
The sandbox's egress proxy (`$HTTPS_PROXY`) must relay Supabase calls: launch
Chromium normally and use Playwright `page.route('https://*.supabase.co/**', …)`
to proxy those requests through `undici`'s `ProxyAgent` with
`NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt`. Generation hits the **live**
deployed edge function, so it works end-to-end from a dev server.

## Env / secrets

- Frontend `.env`: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`
  (NOT `…ANON_KEY`), `VITE_SUPABASE_PROJECT_ID`.
- Edge-function secrets: `ANTHROPIC_API_KEY` (default provider) + optional
  `OPENAI_/GEMINI_/OPENROUTER_API_KEY`, `FIRECRAWL_API_KEY` (URL scraping),
  `HEDERA_ACCOUNT_ID` / `HEDERA_PRIVATE_KEY` / `HEDERA_TOPIC_ID`.

## Dependencies

- `package.json` `overrides` pin `dompurify`, `fflate`, `ws` and `lodash` to
  patched releases (advisory fixes reached through transitive deps of jspdf,
  @supabase/supabase-js and recharts). Don't lower them; bump to the newest
  patched release instead. The security scanner reads `bun.lock`, so after any
  dependency change run `bun install` (not only `npm install`) and re-check.
- `jspdf` is kept on the latest major (4.x) — the PDF export lives in
  `src/lib/diplomaPdf.ts` (used by `SharePanel` and the public `/diploma/:id`
  page; `new jsPDF(...)` + `addImage` + `save`). Re-verify after each major
  bump by downloading from `/diploma/:id` and checking the file. It lays the
  stored HTML out in an iframe sandboxed without `allow-scripts` and draws on
  a canvas created in that frame (canvas text uses the fonts of the document
  that owns the canvas) — keep both.

## Conventions

- UI strings are English; keep dark-mode-safe colors (use theme tokens or
  `dark:` variants, not hardcoded `bg-white`/`text-blue-600`).
- Give icon-only buttons `aria-label`s.
- `src/components/ui/` is generated shadcn — don't hand-edit for features.
