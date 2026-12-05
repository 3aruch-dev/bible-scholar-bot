# Bible Scholar Bot

A mobile-first study workspace over a graph of 344,556 cross-references (OpenBible.info) across the Old Testament, the Apocrypha/Deuterocanon and the New Testament. The app contains no AI and holds no AI keys: "Ask Claude" opens claude.ai with a study prompt filled in, and users send it from their own Claude account.

- **Macro view**: every cross-reference as an arc over the canon, drawn in one instanced WebGL2 call. A log slider goes from the 1,000 strongest links to all of them.
- **Micro view**: radial 1-hop/2-hop ego network. Tap a node to select a link.
- **Ask Claude**: builds a prompt from the selected verse or link plus its strongest cross-references (references only, no licensed text) and opens `claude.ai/new?q=…`, or copies it.

## Layout

| Path | What |
|---|---|
| `supabase/migrations/0001_init.sql` | `verses_metadata`, `cross_references`, composite indexes |
| `etl/ingest.py` | Downloads WEB + OpenBible, builds `public/graph/{meta.json,edges.bin}`, optional one-time embedding pass to find Apocrypha links, loads Postgres |
| `app/api/passage` | ESV/NIV proxy, the only API route: origin check, guest session, rate limits, 1-hour Redis cache, whole chapters only |
| `lib/askClaude.ts` | Prompt builder for the Ask Claude button |
| `components/` | `ArcCanvas` (WebGL2), `EgoCanvas` (Canvas 2D), `AskClaude`, `Reader`, `Workspace` (split pane / bottom sheet) |

## Setup

1. `cp .env.example .env.local` and fill it in. Get the keys from: Supabase project, Upstash Redis, [ESV API](https://api.esv.org), [API.Bible](https://scripture.api.bible) (set `NIV_BIBLE_ID` to the NIV id your key is licensed for). [Voyage AI](https://voyageai.com) is optional and used only once by the ETL.
2. In Supabase: run `supabase/migrations/0001_init.sql`, then enable **Anonymous sign-ins** (Auth settings). Turn on CAPTCHA for anonymous sign-ins before going public.
3. Build data: `uv run etl/ingest.py --load` (needs `DATABASE_URL`). Add `--embed` (needs `VOYAGE_API_KEY`, a few cents, run once) to also link Apocrypha verses to their closest canonical verses. Without flags it only regenerates the graph assets.
4. `npm install && npm run dev`

Tests: `npm test` (graph, reference parsing, Ask Claude prompt, client IP keying) and `cd etl && uv run --with pytest --with numpy --with httpx pytest -q`.

## Before public launch

- [ ] Commercial/public licences confirmed with **Crossway (ESV)** and **Biblica (NIV via API.Bible)**. The free ESV API is non-commercial and requires the copyright notice we render.
- [ ] API.Bible usage reporting (FUMS) wired in, if your API.Bible agreement requires it. Not implemented.
- [ ] Supabase CAPTCHA on anonymous sign-ins; `ALLOWED_ORIGINS` set to the production domain.
- [ ] Sentry for errors (optional, not implemented).

## Data and licences

- Cross-references: OpenBible.info, CC-BY (attribution shown in the panel header).
- WEB (incl. deuterocanon): public domain, from eBible.org. "World English Bible" is a trademark of eBible.org.
- ESV/NIV text is never stored in Postgres or embeddings; it is cached in Redis for at most 1 hour and served `private, no-store`.

## Licence

Code: MIT (see `LICENSE`). Data keeps its own terms: WEB text is public domain; cross-references in `public/graph/` are from OpenBible.info under CC-BY. ESV and NIV text is not in this repository and is subject to Crossway/Biblica terms.
