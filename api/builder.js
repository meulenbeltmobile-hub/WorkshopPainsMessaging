// List builder: operator-only server function (not for customers).
//
// It is OFF unless OPERATOR_TOKEN is set in this deployment's environment variables: without it every call
// answers 404, so customer deployments have no list builder. Set it only on your own deployment, together with:
//   APOLLO_API_KEY  Apollo API key (Settings → Integrations → API). Company search costs 1 credit per page;
//                   people search is free; email enrichment costs credits per person found.
//   KASPR_API_KEY   Kaspr API key (optional). Enrichment from a LinkedIn profile URL, credits per email/phone.
//   COOK_API_KEY    already used by the workshop; here only to save approved persons as Cook prospects.
//
// The page (builder.html) sends the access code in the x-operator-token header.
const APOLLO = 'https://api.apollo.io/api/v1';
const KASPR = 'https://api.developers.kaspr.io/profile/linkedin';
const COOK = 'https://api.trycook.ai/v1';

const clip = (v, n = 200) => String(v ?? '').slice(0, n).trim();
const list = (v, n = 50, len = 120) => (Array.isArray(v) ? v : String(v || '').split(/[\n,;]+/))
  .map(x => clip(x, len)).filter(Boolean).slice(0, n);
const domainOf = u => {
  u = String(u || '').trim().toLowerCase();
  if (!u) return '';
  try { return new URL(/^https?:\/\//.test(u) ? u : 'https://' + u).hostname.replace(/^www\./, ''); } catch { return ''; }
};
const liUrl = u => {
  u = String(u || '').trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try {
    const x = new URL(u);
    if (!/(^|\.)linkedin\.com$/i.test(x.hostname)) return '';
    const m = x.pathname.match(/^\/in\/([^/?#]+)/i);
    return m ? 'https://www.linkedin.com/in/' + decodeURIComponent(m[1]).replace(/\/$/, '') : '';
  } catch { return ''; }
};

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// ---------- Apollo ----------
async function apollo(path, params, body) {
  if (!process.env.APOLLO_API_KEY) throw new HttpError(400, 'APOLLO_API_KEY is not set on this deployment');
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) v.forEach(x => qs.append(k + '[]', x));
    else qs.append(k, String(v));
  }
  const r = await fetch(`${APOLLO}${path}${qs.toString() ? '?' + qs : ''}`, {
    method: 'POST',
    headers: { 'x-api-key': process.env.APOLLO_API_KEY, 'Content-Type': 'application/json', 'Cache-Control': 'no-cache', Accept: 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = j.error || j.message || (Array.isArray(j.errors) && j.errors.join('; ')) || `Apollo answered ${r.status}`;
    throw new HttpError(r.status === 401 || r.status === 403 ? 502 : r.status === 429 ? 429 : 502, `Apollo: ${msg}`);
  }
  return j;
}

function shapeCompany(o) {
  const website = o.website_url || (o.primary_domain ? 'https://' + o.primary_domain : '');
  return {
    id: o.organization_id || o.id || '',
    name: o.name || '',
    domain: o.primary_domain || domainOf(website),
    website,
    linkedin: o.linkedin_url || '',
    employees: o.estimated_num_employees || o.num_employees || '',
    industry: o.industry || (Array.isArray(o.industries) ? o.industries[0] : '') || '',
    city: o.city || '',
    country: o.country || '',
    revenue: o.organization_revenue_printed || o.annual_revenue_printed || '',
  };
}

async function companies(b) {
  const params = {
    organization_locations: list(b.locations, 30),
    organization_not_locations: list(b.notLocations, 30),
    organization_num_employees_ranges: list(b.employees, 10).filter(x => /^\d+,\d+$/.test(x)),
    q_organization_keyword_tags: list(b.keywords, 30),
    q_not_organization_keyword_tags: list(b.notKeywords, 150),
    q_organization_name: clip(b.name, 120) || undefined,
    'revenue_range[min]': /^\d+$/.test(String(b.revenueMin || '')) ? b.revenueMin : undefined,
    'revenue_range[max]': /^\d+$/.test(String(b.revenueMax || '')) ? b.revenueMax : undefined,
    page: Math.max(1, Math.min(500, Number(b.page) || 1)),
    per_page: Math.max(1, Math.min(100, Number(b.perPage) || 25)),
  };
  const j = await apollo('/mixed_companies/search', params);
  const rows = [...(j.accounts || []), ...(j.organizations || [])].map(shapeCompany);
  const seen = new Set();
  const out = rows.filter(c => { const k = c.domain || c.name.toLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true; });
  const pg = j.pagination || {};
  return { companies: out, page: pg.page || params.page, totalPages: pg.total_pages || null, total: pg.total_entries ?? j.total_entries ?? null };
}

async function people(b) {
  const params = {
    organization_ids: list(b.organizationIds, 100, 60),
    q_organization_domains_list: list(b.domains, 100).map(domainOf).filter(Boolean),
    person_titles: list(b.titles, 30),
    include_similar_titles: b.strict ? 'false' : undefined,
    person_seniorities: list(b.seniorities, 12, 30),
    person_locations: list(b.locations, 30),
    page: Math.max(1, Math.min(500, Number(b.page) || 1)),
    per_page: Math.max(1, Math.min(100, Number(b.perPage) || 50)),
  };
  if (!params.organization_ids.length && !params.q_organization_domains_list.length)
    throw new HttpError(400, 'Approve at least one company first');
  const j = await apollo('/mixed_people/api_search', params);
  const out = (j.people || []).map(p => ({
    id: p.id || '',
    firstName: p.first_name || '',
    lastName: p.last_name || '',
    lastNameHint: p.last_name_obfuscated || '',
    title: p.title || '',
    linkedin: p.linkedin_url || '',
    hasEmail: !!p.has_email,
    company: p.organization?.name || '',
    companyId: p.organization_id || p.organization?.id || '',
  }));
  const pg = j.pagination || {};
  return { people: out, page: pg.page || params.page, totalPages: pg.total_pages || null, total: j.total_entries ?? pg.total_entries ?? null };
}

async function enrich(b) {
  const items = (Array.isArray(b.people) ? b.people : []).slice(0, 50);
  if (!items.length) throw new HttpError(400, 'No persons to enrich');
  const out = [];
  let credits = 0;
  for (let i = 0; i < items.length; i += 10) {
    const details = items.slice(i, i + 10).map(p => Object.fromEntries(Object.entries({
      id: clip(p.id, 60), first_name: clip(p.firstName, 80), last_name: clip(p.lastName, 80),
      organization_name: clip(p.company, 120), domain: domainOf(p.domain), linkedin_url: liUrl(p.linkedin),
    }).filter(([, v]) => v)));
    const j = await apollo('/people/bulk_match', { reveal_personal_emails: 'false', reveal_phone_number: 'false' }, { details });
    credits += Number(j.credits_consumed) || 0;
    (j.matches || []).forEach((m, k) => {
      const key = items[i + k]?.key;
      if (!m) { out.push({ key, found: false }); return; }
      out.push({
        key, found: true,
        firstName: m.first_name || '', lastName: m.last_name || '', title: m.title || '',
        email: m.email && !/^email_not_unlocked/i.test(m.email) ? m.email : '',
        emailStatus: m.email_status || '', linkedin: m.linkedin_url || '',
        company: m.organization?.name || '', domain: m.organization?.primary_domain || '',
      });
    });
  }
  return { results: out, credits };
}

// ---------- Kaspr ----------
// The response layout is read loosely: any e-mail found under a key naming a personal/direct address counts as
// personal, every other e-mail as work; any value under a key naming a phone counts as a phone.
function harvest(o, acc = { work: new Set(), personal: new Set(), phones: new Set() }, path = '') {
  if (o == null) return acc;
  if (Array.isArray(o)) { o.forEach(x => harvest(x, acc, path)); return acc; }
  if (typeof o === 'object') { for (const [k, v] of Object.entries(o)) harvest(v, acc, path + '.' + k); return acc; }
  const s = String(o).trim();
  if (/@[^@\s]+\.[a-z]{2,}$/i.test(s) && /^[^\s@]+@/.test(s)) (/(direct|personal|private)/i.test(path) ? acc.personal : acc.work).add(s.toLowerCase());
  else if (/phone|mobile/i.test(path) && /^\+?[\d ()./-]{7,}$/.test(s)) acc.phones.add(s);
  return acc;
}

async function kasprOne(p) {
  const r = await fetch(KASPR, {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.KASPR_API_KEY}`, 'accept-version': 'v2.0', 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ id: p.linkedin, name: p.name, dataToGet: p.phone ? ['workEmail', 'directEmail', 'phone'] : ['workEmail', 'directEmail'] }),
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 404) return { key: p.key, found: false };
  if (r.status === 401 || r.status === 403) throw new HttpError(502, 'Kaspr refused the key (check KASPR_API_KEY and API access)');
  if (r.status === 402) throw new HttpError(402, 'Kaspr: no credits left');
  if (r.status === 429) throw new HttpError(429, 'Kaspr: too many requests, try again in a minute');
  if (!r.ok) return { key: p.key, found: false, error: j.message || `Kaspr answered ${r.status}` };
  const h = harvest(j);
  return { key: p.key, found: !!(h.work.size || h.personal.size || h.phones.size), workEmail: [...h.work][0] || '', personalEmail: [...h.personal][0] || '', phone: [...h.phones][0] || '' };
}

async function kaspr(b) {
  if (!process.env.KASPR_API_KEY) throw new HttpError(400, 'KASPR_API_KEY is not set on this deployment');
  const items = (Array.isArray(b.people) ? b.people : []).slice(0, 25)
    .map(p => ({ key: p.key, linkedin: liUrl(p.linkedin), name: clip(p.name, 120), phone: !!b.phone }))
    .filter(p => p.linkedin && p.name);
  if (!items.length) throw new HttpError(400, 'Kaspr needs a LinkedIn profile URL and a full name');
  const out = [];
  for (let i = 0; i < items.length; i += 3) out.push(...await Promise.all(items.slice(i, i + 3).map(kasprOne)));
  return { results: out };
}

// ---------- Cook ----------
async function cook(op, args) {
  if (!process.env.COOK_API_KEY) throw new HttpError(400, 'COOK_API_KEY is not set on this deployment');
  const r = await fetch(COOK, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.COOK_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ op, args }),
  });
  const j = await r.json().catch(() => ({ ok: false, error: `Cook answered ${r.status}` }));
  if (!j.ok) throw new HttpError(502, 'Cook: ' + (j.error || 'error'));
  return j.result;
}

// Saves approved persons as LinkedIn prospects in Cook (crm.prospectImport). This sends no message and starts
// no outreach; the campaign itself is set up in Cook.
async function toCook(b) {
  const campaign = clip(b.campaign, 120);
  if (!campaign) throw new HttpError(400, 'Give the list a campaign name');
  const rows = (Array.isArray(b.people) ? b.people : []).map(p => ({
    profileUrl: liUrl(p.linkedin), name: clip(p.name, 120), company: clip(p.company, 120),
    description: clip([p.title, p.email && 'Email: ' + p.email, p.phone && 'Phone: ' + p.phone].filter(Boolean).join(' · '), 500),
  })).filter(r => r.profileUrl);
  if (!rows.length) throw new HttpError(400, 'Only persons with a LinkedIn profile URL can be saved to Cook');
  let saved = 0;
  const results = [];
  for (let i = 0; i < rows.length; i += 100) {
    const args = { campaign, platform: 'linkedin', rows: rows.slice(i, i + 100) };
    if (clip(b.clientId, 60)) args.client_id = clip(b.clientId, 60);
    const res = await cook('crm.prospectImport', args);
    results.push(res);
    saved += Number(res?.imported ?? res?.created ?? res?.count ?? 0) || 0;
  }
  return { sent: rows.length, saved, skipped: (b.people || []).length - rows.length, results };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  if (!process.env.OPERATOR_TOKEN) return res.status(404).json({ error: 'Not found' });
  if (req.headers['x-operator-token'] !== process.env.OPERATOR_TOKEN) return res.status(401).json({ error: 'Access code required' });
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Method not allowed' }); }
  try {
    const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    switch (b.action) {
      case 'status': return res.json({ apollo: !!process.env.APOLLO_API_KEY, kaspr: !!process.env.KASPR_API_KEY, cook: !!process.env.COOK_API_KEY });
      case 'companies': return res.json(await companies(b));
      case 'people': return res.json(await people(b));
      case 'enrich': return res.json(await enrich(b));
      case 'kaspr': return res.json(await kaspr(b));
      case 'cook': return res.json(await toCook(b));
      default: return res.status(400).json({ error: 'Unknown action' });
    }
  } catch (e) {
    return res.status([400, 402, 429].includes(e.status) ? e.status : 502).json({ error: e.message });
  }
}
