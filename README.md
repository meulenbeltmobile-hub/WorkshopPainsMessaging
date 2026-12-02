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

## List builder (operator only)

`builder.html` + `api/builder.js` build prospect lists from the workshop data in the same browser: companies from Apollo (filters taken from the ICP, never-include list starting with the customer and its competitors), CRM or other CSV exports, then persons from Apollo, pasted LinkedIn profiles or CSV, with optional emails from Apollo or Kaspr. Each company and person is approved or rejected; the approved persons are downloaded as CSV or saved in Cook as LinkedIn prospects (`crm.prospectImport`: no message is sent).

It is **off** unless `OPERATOR_TOKEN` is set: without it `/api/builder` answers 404 and the page shows "Not available". Set these only on your own deployment, never on a customer's:

- `OPERATOR_TOKEN` = the operator access code
- `APOLLO_API_KEY` = Apollo API key (company search: 1 credit per page; people search: free; email enrichment: credits per email found). Apollo's search endpoints need a paid plan.
- `KASPR_API_KEY` (optional) = Kaspr API key (credits per email or phone found). Kaspr needs a standard LinkedIn profile URL and the full name; Sales Navigator URLs do not work.

The page is not linked from the workshop. Open `/builder.html` on your deployment in the browser where the workshop was filled in.
