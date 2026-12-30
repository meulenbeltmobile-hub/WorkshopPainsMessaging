# AAIA Persona Workshop – Cook integration plan

For: the Cook build of the Persona Workshop (one version per customer).
Package: `index.html` (the whole app), `api/research.js` (server function), `package.json`, `README.md`.
All Cook calls go through the Cook API: `POST https://api.trycook.ai/v1` with `{"op": "...", "args": {...}}` and `Authorization: Bearer <key>`.

## 0. Ground rules

| Rule | Why |
|---|---|
| The Cook API key never goes into `index.html`. It lives only on the server (`COOK_API_KEY`). | The page is shared with customers; a key in the page gives them the whole workspace. |
| The page calls only its own server: `/api/research` today, `/api/workshop` and the others listed below. | One place holds the key, checks access and limits what customers can trigger. |
| Customers are not Cook members. Protect the server routes with a per-customer access code (`WORKSHOP_TOKEN`), later a signed link per customer. | Otherwise anyone with the URL can spend Cook credits. |
| `assistant.ask` is limited to 60 calls per hour per key (bursts to 80). Everything that "researches" or "suggests" shares that budget. | Disable buttons while a request runs (already done) and cache results per competitor / person / website. |
| Ops marked "files a card" or "proposes" (publish, delete, workflows, webhooks) wait for a person to approve in Cook. | The page must show "waiting for approval in Cook", not "done". |

## 1. Hosting and publishing (do first)

| # | Where | What | Cook op(s) | Status |
|---|---|---|---|---|
| 1.1 | Whole app | Host the workshop as a Cook site, one per customer (or one site with a customer parameter). | `funnels.createSite` (build a preview site from the package files), `funnels.publishSite` (publish card), `funnels.readSite` | To build |
| 1.2 | Server key | Store `COOK_API_KEY` (and `WORKSHOP_TOKEN`) as site secrets, not in files. | `funnels.secretRequest` | To build |
| 1.3 | Sub-domain | Serve each customer's workshop on a sub-domain, e.g. `workshop.appliedaiinaction.com/kairntech`. | `funnels.domainConnect`, `funnels.domainList` | To build |
| 1.4 | Server function | Run `api/research.js` as the site's server route. If Cook sites cannot run server code, keep it on Vercel and point the page at it (`RESEARCH_API` constant at the top of the page script). | — | Decide |

## 2. Saving and sharing the workshop (replaces "saved on this device")

Today every answer is stored in the browser (`localStorage`), so two people never see the same workshop. This is the most important change.

| # | Where | What | Cook op(s) | Status |
|---|---|---|---|---|
| 2.1 | All pages | New server route `GET/PUT /api/workshop?customer=<slug>&project=<slug>`: load on open, save (debounced, about 2 s after the last edit) to the Cook drive. File: `clients/<client-slug>/workshops/<project-slug>.json`. Keep the JSON shape of the page's `data` object unchanged. | `drive.read`, `drive.write` (200 KB per file: enough for one workshop) | To build |
| 2.2 | All pages | Avoid overwriting a colleague: store `updatedAt` in the file; on PUT, refuse if the file changed since it was loaded and ask the person to reload. | `drive.read` before `drive.write` | To build |
| 2.3 | Header "Saved on this device" | Change to "Saved in Cook · 2 min ago" once 2.1 is live. | — | To build |
| 2.4 | Company name | Link the workshop to the Cook client (create it if missing) so files, deliverables and CRM records land on the right client. | `crm.clients`, `crm.clientCreate`, `crm.clientUpdate` (website, logo) | To build |

## 3. Research and suggestions (AI)

All of these go through `api/research.js` → `assistant.ask`, then the page polls `GET /api/research?type=…&thread=…` → `assistant.reply` every 5 s for up to 4 minutes. The assistant is asked to answer in strict JSON; the server parses it and only fills empty fields.

| # | Page · button | What it fills | Cook op(s) | Status |
|---|---|---|---|---|
| 3.1 | 2 Competition · **Search** (per named competitor, not "Build internally") | The 7 research fields (who they target, what they sell, positioning, how they sell, how they attract buyers, proof, gaps) + sources | `assistant.ask`, `assistant.reply` (type `competitor`) | Built, to test live |
| 3.2 | 1 Context & goals · Participants **Find** | Role, LinkedIn URL, personal website, confidence | `assistant.ask`, `assistant.reply` (type `person`) | Built, to test live |
| 3.3 | 1 Context & goals · **Generate from website** | Up to 5 product-market fits (segment, offering, value proposition) + link to the full analysis in the Library. Starts the Cook routine **Website product market positionings** through its inbound webhook, follows the run until done, reads its analysis and extracts the entries. | Inbound webhook (`COOK_POSITIONING_WEBHOOK`), `workflows.runs`, `workflows.trace`, `assistant.ask`, `assistant.reply` (type `positioning`) | Built, to test live |
| 3.4 | 3 Persona & tasks · **Suggest** | Role in the organization, tasks, buying role. Today: fixed templates in the page for 6 role families. Replace with the assistant, using the company, website and selected value proposition. | `assistant.ask` (new type `persona`) | To build |
| 3.5 | 4 Task, Pain, … · short description | One-line task description. Today: a fixed list for suggested tasks only. | `assistant.ask` (new type `task`) | To build |
| 3.6 | 6 Messaging · **Suggest** | The message. Today: a sentence template built from pain, cost, capabilities and proof metric. Replace with the assistant, also giving it the persona, objections and the customer's knowledge in Cook. | `assistant.ask` (new type `message`), optionally `knowledge.search` for the customer's own wording | To build |
| 3.7 | 4 Task, Pain, … · Objections | Suggest a likely objection and response per selected competitor, from that competitor's research (3.1). | `assistant.ask` (new type `objection`) | Optional |
| 3.8 | 2 Competition | Show the competitor's running ads next to "How they attract buyers". | `research.adLibrary` (costs money: confirm first) | Optional |
| 3.9 | Research results | Replace 5-second polling by a callback when Cook finishes, if the host can receive webhooks. | `webhooks.events`, `webhooks.create` (files a card) | Optional |

## 4. Goals and integrations (page 1)

| # | Where | What | Cook op(s) | Status |
|---|---|---|---|---|
| 4.1 | Integrations list | Show which tools are already connected in Cook (CRM, Meta Business, calendar…) instead of a manual tick only; offer "Connect" links. | `integrations.catalog`, `integrations.connect` | To build |
| 4.2 | Calendar | List the connected booking calendars to pick from. | `booking.calendars` | To build |
| 4.3 | LinkedIn company / people | List connected social channels for the participants ticked under "LinkedIn people". | `social.channels` | To build |
| 4.4 | Objectives (meetings booked, pipeline value) | Read actual progress from Cook during the set-up period and show it next to the target. | `crm.meetings`, `crm.pipeline` | Later |

## 5. Campaigns (page 7) → Cook

**Principle (decided 2 Dec 2026): this app only prepares; Cook executes.** Each customer connects their own tools (CRM, mailbox, LinkedIn, Meta, YouTube, Search Console) in Cook. The app never needs to know which tools are connected. Each campaign has a *Campaign types* tick per channel (Email, LinkedIn personal, LinkedIn company page, Meta Business, YouTube, Google SEO) and one prepared *play* per ticked channel: the brief Cook turns into lists, sequences, posts or ads, with a person approving in Cook.

Email play fields: companies from the selected CRM and/or a new target list (criteria come from the campaign's target segment); persons extracted from the selected CRM and/or a new list, plus roles to target; optional per-company personalisation (ABM) with guidance; sender; CTA. Content creation (the emails, their number and spacing, batches) is done in Cook.

Each campaign block (ranked by score) becomes a set of Cook objects. Every step should create **drafts** in Cook and let a person approve; nothing is sent from the page.

| # | Campaign field | Cook object | Cook op(s) | Status |
|---|---|---|---|---|
| 5.1 | Target segment (country, size, vertical, other) + persona | A CRM list for the segment; prospects imported into it | `crm.listCreate`, `crm.prospectImport` or `crm.leadsImport`, `crm.listAddLeads` | To build |
| 5.2 | Message, qualification question, competitors / objections | An email sequence (draft) using the message; objections and responses as reply guidance | `crm.sequenceCreate` (then `crm.sequenceActivate` after approval), `workflows.emailTemplates` | To build |
| 5.3 | CTA | A booking page for the CTA ("Book a 20-minute diagnostic") | `booking.create` (draft), `booking.publish` | To build |
| 5.4 | Offer to propose + value proposition | A landing page on the customer sub-domain, linked to the booking page | `funnels.createSite`, `funnels.bindBooking`, `funnels.publishSite` | To build |
| 5.5 | Targeting signal | Signal-based routine: when a signal is seen, add the account to the list and start the sequence | `workflows.create` (always created switched off), `workflows.test`, `workflows.propose` | Later |
| 5.6 | Button per block | "Send to Cook" creates 5.1–5.4 as drafts and stores the returned ids in the block, so a second press updates instead of duplicating | the ops above | To build |

## 6. Summary, export and knowledge

| # | Where | What | Cook op(s) | Status |
|---|---|---|---|---|
| 6.1 | Workshop summary · Export | The page's file download is blocked in some viewers. Publish the summary as a Library deliverable on the customer instead, and give a read-only share link. | `deliverables.create`, `deliverables.update` (new version on each export), `deliverables.share` | To build |
| 6.2 | Validated content | Save validated pains, messages and objections to Cook knowledge so Cook's agents and setters reuse them in outreach. | `knowledge.upsert` | To build |
| 6.3 | Competition | Save each competitor's research as a knowledge doc on the customer. | `knowledge.upsert` | Optional |

## 7. Server routes to add (summary)

| Route | Calls | For |
|---|---|---|
| `POST/GET /api/research` | `assistant.ask`, `assistant.reply` | 3.1–3.7 (exists; add types `persona`, `task`, `message`, `objection`) |
| `GET/PUT /api/workshop` | `drive.read`, `drive.write`, `crm.clients`, `crm.clientCreate` | 2.1–2.4 |
| `GET /api/integrations` | `integrations.catalog`, `booking.calendars`, `social.channels` | 4.1–4.3 |
| `POST /api/campaign` | `crm.listCreate`, `crm.prospectImport`, `crm.sequenceCreate`, `booking.create`, `funnels.createSite` | 5.1–5.6 |
| `POST /api/export` | `deliverables.create`, `deliverables.share`, `knowledge.upsert` | 6.1–6.3 |

## 8. Test checklist before customers use it

1. One real competitor search, one participant search and one website analysis: check that Cook's answer parses into the fields (the server accepts a JSON object anywhere in the answer).
2. Two people editing the same workshop: the second save must not erase the first (2.2).
3. Wrong or missing access code: every route answers 401 and spends nothing.
4. 61st research call in an hour: the page shows Cook's 429 message, not a broken state.
5. "Send to Cook" twice on the same campaign: updates, no duplicates.

## Saved workshop on the Cook drive

- **Draft cache:** every change is kept in the browser (localStorage) as a draft.
- **Save to Cook** (header button) overwrites one record per deployment on the Cook drive. By default it is `workshops/records/<vercel-project>.json`; set `WORKSHOP_RECORD` to choose another path. The record holds `format`, `document` and `data` (no per-person `uiState`).
- **Conflicts:** if someone else saved since this browser last loaded or saved, the app asks before overwriting. The record's `document.version` always moves forward.
- **Loading:** a first-time visitor gets the saved record (or, if there is none, the `WORKSHOP_SEED` pre-filled file). A browser with no unsaved changes picks up a newer record automatically; one with unsaved changes sees a banner to load it or keep its draft.
- **Named copies:** "Save a named copy on Cook" writes `…/<record>/exports/<name>-<date-time>.json` and never replaces an existing file. "Export workshop file" downloads a file named with the date, time and version, so exports never share a name.

## One Cook site per customer, one shared code base

- **Shared app and API:** the Vercel project `workshop-pains-messaging` serves the app (`index.html`) and the API (`/api/research`) for every customer. A push to `main` updates all customers at once.
- **Customer list:** `api/_customers.js` holds each customer's slug, display name, pre-filled file (`seed`) and saved workshop (`record`) on the Cook drive. Add a customer there.
- **Access codes:** set the `WORKSHOP_TOKENS` environment variable on the shared Vercel project, as JSON: `{"tokwise":"…","kairntech":"…","dcbrain":"…"}`. A customer without a code is refused (503). Each code only opens its own customer's data.
- **Cook pages:** `node cook-sites/build.mjs` writes `cook-sites/<slug>/index.html`, a 1 KB page with the customer's settings that loads the shared app. Publish that page as the customer's Cook site (site_create, then site_publish). It only needs republishing if the customer's settings change, not for app releases.
- **Allowed addresses:** the API answers pages on `*.f.trycook.app`, Cook previews (`*.preview.bl.run`), `*.vercel.app` and localhost. Add a custom domain with `WORKSHOP_ORIGINS` (comma-separated).
- The earlier per-customer Vercel projects keep working unchanged (no customer slug: they use their own variables).
