# AAIA Persona Workshop

See **COOK_INTEGRATION.md** for where the Cook API is used and what remains to build.

A one-page workshop (`index.html`) plus one server function (`api/research.js`) that runs research through the Cook API: competitors, participants (LinkedIn, role, website) and value propositions from the customer website.

## Host in Cook

Preferred: build the site with Cook (`funnels.createSite` from these files), set `COOK_API_KEY` and `WORKSHOP_TOKEN` as site secrets (`funnels.secretRequest`), then publish (`funnels.publishSite`). If Cook sites cannot run `api/research.js`, host that function on Vercel as below and keep the page in Cook.

## Deploy on Vercel

1. In Cook: Settings → Developer → API keys → create a key (`ck_live_…`). It is shown once.
2. Create a Vercel project from this folder (`vercel` in this folder, or import it from GitHub). No build step; framework preset "Other".
3. In Vercel → Project → Settings → Environment Variables add:
   - `COOK_API_KEY` = your Cook key (never put it in `index.html`)
   - `WORKSHOP_TOKEN` (optional) = an access code; the page asks for it once before the first search
   - `COOK_POSITIONING_WEBHOOK` = the inbound webhook address of the Cook routine "Website product market positionings" (Cook → Routines → that routine → trigger). Used by "Generate from website". Keep it secret: anyone with it can start paid runs.
   - `COOK_POSITIONING_WORKFLOW_ID` (optional) = that routine's id, if it changes (default `zh771111ny7ryrd6b0p534j8x18k8kse`)
4. Redeploy. Optionally add a sub-domain, e.g. `workshop.appliedaiinaction.com`.

## How Search works

`index.html` → `POST /api/research` → Cook `assistant.ask` (research brief + competitor) → the page polls `GET /api/research?thread=…` (Cook `assistant.reply`) until the answer is in, then fills the seven fields it finds empty. Cook limits `assistant.ask` to 60 calls per hour per key.

Where the server is not available (opened as a file, or in a preview), Search copies the research request to paste into Cook instead.

The prospect list builder (Apollo, Kaspr) has moved to the separate leadlist repository.
