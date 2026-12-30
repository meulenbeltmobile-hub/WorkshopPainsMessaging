import CUSTOMERS from './_customers.js';
// Research through the Cook API: competitors, participants and value propositions.
// The Cook key stays here, on the server: set COOK_API_KEY in the host's environment variables.
// Optional: set WORKSHOP_TOKEN to require a shared access code from the page.
//
// Cook's assistant cannot browse the web when it is called through the API, so this function
// reads the relevant website pages itself and gives their text to the assistant to analyse.
const COOK = 'https://api.trycook.ai/v1';

const COMPETITOR_FIELDS = {
  target: 'Who they target: industries, company size, buyer roles and problems',
  offer: 'What they sell: products, services, use cases and claimed outcomes',
  position: 'How they position it: core message, differentiators and the language they use',
  sales: 'How they sell: pricing where public, demos, trials, guarantees and the steps from first visit to purchase',
  attract: 'How they attract buyers: website, search content, social activity, events and visible advertising',
  proof: 'What supports their claims: customer examples, testimonials, reviews and published results',
  gaps: 'Where the gaps are: buyer questions they leave unanswered, underserved segments and opportunities to differentiate',
};

const clip = (v, n) => String(v || '').slice(0, n).trim();
const isUrl = s => typeof s === 'string' && /^https?:\/\/\S+$/i.test(s.trim());
const notFound = v => /^\s*(not found|n\/a|unknown|none)\b/i.test(String(v || ''));
const quote = t => '"""\n' + t + '\n"""';

// ---------- reading websites ----------
function normUrl(u) {
  u = String(u || '').trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try {
    const x = new URL(u);
    if (/^(localhost$|127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(x.hostname)) return '';
    return x.origin;
  } catch { return ''; }
}

function pageText(html) {
  const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
  const desc = (html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)/i) || [])[1] || '';
  const body = html
    .replace(/<(script|style|noscript|svg|iframe|template)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|section|tr|article|header|footer)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;|&#x27;/g, "'").replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
  return [title && 'Title: ' + title.trim(), desc && 'Description: ' + desc.trim(), body].filter(Boolean).join('\n');
}

async function getPage(url, ms) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, {
      signal: ctl.signal,
      redirect: 'follow',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AAIA-Workshop/1.0)', Accept: 'text/html' },
    });
    if (!r.ok || !/text\/html/i.test(r.headers.get('content-type') || '')) return '';
    return pageText((await r.text()).slice(0, 600000));
  } catch { return ''; } finally { clearTimeout(timer); }
}

async function readSite(site, paths, maxChars) {
  const origin = normUrl(site);
  if (!origin) return { text: '', pages: [] };
  const urls = [origin + '/', ...paths.map(p => origin + p)];
  const texts = await Promise.all(urls.map(u => getPage(u, 6000)));
  const pages = [];
  const seen = new Set();
  let text = '';
  texts.forEach((t, i) => {
    const key = t.slice(0, 300);
    if (!t || seen.has(key) || text.length >= maxChars) return;
    seen.add(key);
    pages.push(urls[i]);
    text += `\n\n=== ${urls[i]} ===\n` + t.slice(0, Math.max(0, maxChars - text.length));
  });
  return { text: text.trim(), pages };
}

const COMPANY_PATHS = ['/pricing', '/about', '/customers', '/solutions', '/product', '/en', '/fr'];
const PEOPLE_PATHS = ['/about', '/team', '/equipe', '/en/about', '/fr/equipe', '/about-us'];

// ---------- prompts ----------
const TYPES = {
  competitor: {
    required: ['competitor'],
    site: b => b.url,
    paths: COMPANY_PATHS,
    max: 18000,
    prompt: b => [
      `Research the competitor "${b.competitor}"${b.url ? ` (${b.url})` : ''} for ${b.company || 'our company'}${b.website ? ` (${b.website})` : ''}${b.project ? `, project "${b.project}"` : ''}.`,
      `Look for information that helps decide who ${b.company || 'our company'} is really competing against, how ${b.company || 'our company'} can stand out, and what buyers will compare before choosing.`,
      b.siteText
        ? `Base your answer on this text from the competitor's website (${b.pages.join(', ')}), plus what you know with confidence:\n${quote(b.siteText)}`
        : 'Their website could not be read. Answer only from what you know with confidence; otherwise write "Not found".',
      'Cover each point in 2–4 short sentences. Write "Not found" where you have nothing reliable; do not guess.',
      ...Object.values(COMPETITOR_FIELDS).map(d => `* ${d}.`),
      'Answer ONLY with one JSON object, no other text, using exactly these keys: ' + Object.keys(COMPETITOR_FIELDS).join(', ') + ', sources (an array of URLs you used).',
    ].join('\n'),
    parse: o => {
      const fields = {};
      for (const k of Object.keys(COMPETITOR_FIELDS)) {
        const v = Array.isArray(o[k]) ? o[k].join(' ') : o[k];
        if (v && !notFound(v)) fields[k] = clip(v, 2000);
      }
      return { fields };
    },
  },
  person: {
    required: ['name'],
    site: b => b.website,
    paths: PEOPLE_PATHS,
    max: 8000,
    prompt: b => [
      `Find the public professional profile of "${b.name}"${b.company ? ` who works at ${b.company}` : ''}${b.website ? ` (${b.website})` : ''}${b.role ? `, possibly as ${b.role}` : ''}.`,
      'Report their LinkedIn profile URL and their current job title.',
      b.siteText ? `Text from the company website, which may name this person:\n${quote(b.siteText)}` : '',
      'Only report what you can match to this person with confidence; if several people share the name, prefer the one linked to the company, otherwise leave the field empty. Never invent a LinkedIn URL.',
      'Answer ONLY with one JSON object, no other text, with the keys: role (current job title), linkedin (full LinkedIn profile URL), confidence ("high", "medium" or "low"), sources (an array of URLs you used).',
    ].filter(Boolean).join('\n'),
    parse: o => ({
      fields: {
        role: notFound(o.role) ? '' : clip(o.role, 160),
        li: isUrl(o.linkedin) && /linkedin\.com\/in\//i.test(o.linkedin) ? clip(o.linkedin, 300) : '',
      },
      confidence: ['high', 'medium', 'low'].includes(o.confidence) ? o.confidence : 'low',
    }),
  },
  persona: {
    required: ['name'],
    convert: 'definition, role_in_organization, tasks_summary, tasks (array of objects with task, a short phrase starting with a verb, and in_practice, 1 or 2 sentences on what it means in practice), role_in_business_process, role_in_buying_decision',
    site: () => '',
    paths: [],
    max: 0,
    prompt: b => [
      'Use the fulfillment-icp-segmentation skill (ICP Segmentation) to profile one buyer persona.',
      `Company: ${b.company || 'not given'}${b.website ? ` (${b.website})` : ''}${b.project ? `, project "${b.project}"` : ''}.`,
      `Persona: "${b.name}".`,
      b.pmf ? `Product-market fit selected in the workshop:\n${quote(b.pmf)}` : '',
      b.icp ? `Ideal customer profile: ${b.icp}` : '',
      b.others ? `Other personas in this workshop (do not repeat their tasks): ${b.others}` : '',
      'Describe this persona as a real role in the target companies, grounded in this market. No invented statistics, companies or people.',
      'Answer ONLY with one JSON object, no other text, with exactly these keys:',
      '* definition: 2 or 3 sentences on who this persona is and where they work (kind of company, size, department, who they report to).',
      '* role_in_organization: 2 or 3 sentences on their goals, responsibilities and how their success is measured.',
      '* tasks_summary: one or two sentences summarising their work.',
      '* tasks: an array of 4 to 8 main recurring tasks, focused on the work the offer could help with. Each item is an object with: task (a short phrase starting with a verb) and in_practice (1 or 2 sentences on what this means in practice: what they actually do, with which people, documents or tools, and how often).',
      '* role_in_business_process: 2 or 3 sentences on where they sit in the business process: what they receive, what they produce, who they hand over to.',
      '* role_in_buying_decision: start with their role in two to four words (for example "Decision maker.", "Budget holder.", "Evaluator.", "Influencer.", "User." or "Gatekeeper."), then 1 or 2 sentences on what they need to say yes.',
    ].filter(Boolean).join('\n'),
    parse: o => {
      const t = v => (notFound(v) ? '' : clip(Array.isArray(v) ? v.join(' ') : v, 1500));
      return {
        fields: {
          definition: t(o.definition), role: t(o.role_in_organization), taskSummary: t(o.tasks_summary),
          process: t(o.role_in_business_process), buying: t(o.role_in_buying_decision),
        },
        tasks: (Array.isArray(o.tasks) ? o.tasks : []).map(x => ({ t: clip(typeof x === 'string' ? x : x?.task || x?.title || '', 160), p: typeof x === 'string' || notFound(x?.in_practice) ? '' : clip(x?.in_practice || x?.practice || '', 800) })).filter(x => x.t && !notFound(x.t)).slice(0, 10),
      };
    },
  },
  message: {
    required: ['name'],
    site: () => '',
    paths: [],
    max: 0,
    convert: 'message (the baseline message as one string)',
    prompt: b => [
      'Use the fulfillment-ads-architect skill (Ads Architect) to write ONE baseline message. Take the intake variables (ICP, offer, core problem, mechanism, proof) from the facts below; do not ask questions and skip the step-by-step approvals.',
      `Company offering the solution: ${b.company || 'not given'}${b.website ? ` (${b.website})` : ''}.`,
      `Persona: "${b.name}".`,
      b.pmf ? `Product-market fit:\n${quote(b.pmf)}` : '',
      b.icp ? `Ideal customer profile: ${b.icp}` : '',
      b.profile ? `Pain and evidence:\n${quote(b.profile)}` : '',
      'The message is a channel-neutral core that will later be adapted to each campaign (email, LinkedIn, ads). Write 3 to 5 sentences for a cold B2B audience: open on the pain in the persona\'s own language, state its consequence, say how the company solves it, add proof only from the evidence given, and end with a soft close without a specific call to action.',
      'Never invent figures, clients or results. If the evidence status is Hypothesis or Collecting, do not present it as a proven result. Follow the case study usage rule: no case study numbers as the promise.',
      'Answer ONLY with one JSON object, no other text, with the key message (one string).',
    ].filter(Boolean).join('\n'),
    parse: o => ({ fields: { message: notFound(o.message) ? '' : clip(Array.isArray(o.message) ? o.message.join(' ') : o.message, 2000) } }),
  },
  pains: {
    required: ['name'],
    site: () => '',
    paths: [],
    max: 0,
    convert: 'pains (an array of objects with name, perceived, consequences, workaround and task), most important first',
    prompt: b => [
      'Use the fulfillment-icp-segmentation skill (ICP Segmentation) to identify the pains of one buyer persona.',
      `Company offering the solution: ${b.company || 'not given'}${b.website ? ` (${b.website})` : ''}${b.project ? `, project "${b.project}"` : ''}.`,
      `Persona: "${b.name}".`,
      b.profile ? `Persona profile:\n${quote(b.profile)}` : '',
      b.pmf ? `Product-market fit selected in the workshop:\n${quote(b.pmf)}` : '',
      b.icp ? `Ideal customer profile: ${b.icp}` : '',
      b.others ? `Pains already listed for this persona (do not repeat them): ${b.others}` : '',
      'List 3 to 6 distinct pains this persona feels in their main tasks, in order of priority: the most acute and costly first. Ground them in this market; no invented statistics, companies or people.',
      'Answer ONLY with one JSON object, no other text, with the key pains: an array of objects with exactly these keys:',
      '* name: a short name for the pain, 2 to 6 words.',
      '* perceived: the pain as the persona would say it, in their own words, first person, 1 or 2 sentences.',
      '* consequences: the cost of the pain (time, money, risk, missed opportunities). Give figures only as clearly labelled estimates or ranges.',
      '* workaround: what they do today instead, 1 or 2 sentences.',
      '* task: the main task it relates to, copied from the profile, or an empty string.',
    ].filter(Boolean).join('\n'),
    parse: o => {
      const t = (v, n = 1200) => (notFound(v) ? '' : clip(Array.isArray(v) ? v.join(' ') : v, n));
      return { pains: (Array.isArray(o.pains) ? o.pains : []).map(x => ({ name: t(x?.name, 120), pain: t(x?.perceived), cost: t(x?.consequences), workaround: t(x?.workaround), task: t(x?.task, 160) })).filter(x => x.name || x.pain).slice(0, 8) };
    },
  },
  valueprop: {
    required: ['website'],
    site: b => b.website,
    paths: COMPANY_PATHS,
    max: 18000,
    needsSite: true,
    prompt: b => [
      `Analyse the website ${b.website}${b.company ? ` of ${b.company}` : ''} and identify its value propositions or products.`,
      `Here is the text of the website (${b.pages.join(', ')}):\n${quote(b.siteText)}`,
      'For each distinct value proposition, write a short title and one or two sentences saying what it offers, to whom, and the outcome claimed, using the language of the website.',
      'Give between 1 and 5 value propositions, the most important first. Do not invent offers that are not on the website.',
      'Answer ONLY with one JSON object, no other text, with the keys: value_propositions (an array of objects with title and text), sources (an array of URLs you used).',
    ].join('\n'),
    parse: o => ({
      items: (Array.isArray(o.value_propositions) ? o.value_propositions : [])
        .map(v => ({ title: clip(v?.title, 120), text: clip(v?.text, 800) }))
        .filter(v => v.title || v.text)
        .slice(0, 5),
    }),
  },
};

// ---------- Cook routine: "Website product market positionings" ----------
// Started through its inbound webhook (COOK_POSITIONING_WEBHOOK), followed through workflows.runs / workflows.trace.
const POSITIONING_WORKFLOW = process.env.COOK_POSITIONING_WORKFLOW_ID || 'zh771111ny7ryrd6b0p534j8x18k8kse';

// Cook's API uses camelCase argument names; the docs sometimes show snake_case. Try both.
async function cookEither(op, ...variants) {
  let last;
  for (const args of variants) {
    try { return await cook(op, args); }
    catch (e) { last = e; if (!/required field|extra field|missing|ArgumentValidation/i.test(e.message)) throw e; }
  }
  throw last;
}

function positioningPrompt(analysis, b) {
  return [
    `Below is a website positioning analysis of ${b.company || 'a company'}${b.website ? ` (${b.website})` : ''}, made by a Cook research routine.`,
    'Extract each distinct product-market fit: one specific customer segment matched with one specific offering. Keep only what the analysis supports.',
    'For each, give: segment (who, as specific as the analysis allows), offering (product or capability), value_proposition (one or two sentences, using the analysis wording).',
    'Give between 1 and 5, the best supported first.',
    'Answer ONLY with one JSON object, no other text, with the key positionings (an array of objects with segment, offering and value_proposition).',
    quote(analysis),
  ].join('\n');
}

// The run output exposed through the API is only the agent's first lines; the full analysis is the
// Library deliverable the routine saves. Find it (newest research deliverable whose title names the site
// or company) and read its file from the Cook drive.
const DELIVERABLE_DIR = process.env.COOK_DELIVERABLE_DIR || 'clients/applied-ai-in-action/deliverables/research';
async function latestAnalysis(b) {
  const res = await cook('deliverables.list', {});
  let items = Array.isArray(res) ? res : res?.items || res?.deliverables || res?.page || null;
  if (!Array.isArray(items)) {
    const txt = String(res?.text || (typeof res === 'string' ? res : ''));
    items = [...txt.matchAll(/(j[0-9a-z]{20,})\s*·\s*"([^"]+)"\s*·\s*(\w+)/g)].map(m => ({ id: m[1], title: m[2], type: m[3] }));
  }
  items = items.map(d => ({ id: String(d.id || d._id || ''), title: String(d.title || ''), type: String(d.type || d.collection || '') })).filter(d => d.id);
  const host = (normUrl(b.website) || '').replace(/^https?:\/\/(www\.)?/, '').split('.')[0].toLowerCase();
  const norm = t => t.toLowerCase().replace(/[^a-z0-9]/g, '');
  const research = items.filter(d => !d.type || d.type === 'research');
  const pick = research.find(d => host && norm(d.title).includes(norm(host))) || research.find(d => b.company && norm(d.title).includes(norm(b.company)));
  if (!pick) return null;
  const ls = await cook('drive.ls', { path: DELIVERABLE_DIR });
  const files = Array.isArray(ls) ? ls : ls?.entries || ls?.items || [];
  const f = files.find(x => String(x.name || '').endsWith('-' + pick.id.slice(-6) + '.md'));
  if (!f) return { title: pick.title, text: '' };
  const r = await cook('drive.read', { path: DELIVERABLE_DIR + '/' + f.name });
  return { title: pick.title, text: typeof r === 'string' ? r : r?.content || r?.text || '' };
}

function positioningItems(answer) {
  const text = typeof answer === 'string' ? answer : answer?.answer || answer?.text || '';
  const m = String(text).match(/\{[\s\S]*\}/);
  if (!m) return [];
  try {
    const o = JSON.parse(m[0]);
    return (Array.isArray(o.positionings) ? o.positionings : [])
      .map(p => ({ segment: clip(p?.segment, 200), offering: clip(p?.offering, 160), text: clip(p?.value_proposition, 600) }))
      .filter(p => p.segment || p.offering || p.text)
      .slice(0, 5);
  } catch { return []; }
}

async function positioningStart(b) {
  const hook = process.env.COOK_POSITIONING_WEBHOOK;
  if (!hook) { const e = new Error('COOK_POSITIONING_WEBHOOK is not set on the server'); e.status = 500; throw e; }
  const url = normUrl(b.website);
  if (!url) { const e = new Error('Enter a valid website first'); e.status = 400; throw e; }
  const since = Date.now() - 5000;
  const r = await fetch(hook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, company: b.company, project: b.project }) });
  if (!r.ok) { const e = new Error(`The Cook routine did not accept the request (${r.status})`); e.status = 502; throw e; }
  return { type: 'positioning', status: 'running', thread_id: 'run:' + since, stage: 'Cook routine started' };
}

async function positioningPoll(token, b) {
  if (token.startsWith('ask:')) {
    const [, threadId, ...rest] = token.split(':');
    const link = decodeURIComponent(rest.join(':') || '');
    const res = await cook('assistant.reply', { threadId });
    if ((res?.status || 'running') === 'running') return { type: 'positioning', status: 'running', thread_id: token, stage: 'Turning the analysis into product-market fits' };
    if (res?.status === 'error') return { type: 'positioning', status: 'error', error: res.error || 'Cook could not read the analysis' };
    return { type: 'positioning', status: 'done', items: positioningItems(res?.answer ?? res), link };
  }
  const since = Number(token.slice(4)) || 0;
  const list = await cookEither('workflows.runs', { id: POSITIONING_WORKFLOW, limit: 10 }, { workflowId: POSITIONING_WORKFLOW, limit: 10 });
  const runs = (list?.runs || []).filter(x => !x.sandbox && (x.startedAt || x.createdAt || 0) >= since);
  const run = runs[runs.length - 1];
  if (!run) return { type: 'positioning', status: 'running', thread_id: token, stage: 'Waiting for the Cook routine to start' };
  if (run.status === 'failed' || run.status === 'error' || run.error) return { type: 'positioning', status: 'error', error: run.error || 'The Cook routine failed' };
  if (run.status !== 'done' && run.status !== 'finished') return { type: 'positioning', status: 'running', thread_id: token, stage: 'Cook is reading the website' };
  const trace = await cookEither('workflows.trace', { workflowRunId: run.id }, { id: run.id }, { runId: run.id });
  const out = (trace?.steps || []).map(st => typeof st.output === 'string' ? st.output : st.output ? JSON.stringify(st.output) : '').filter(Boolean).join('\n\n');
  let analysis = out, link = (out.match(/https?:\/\/[^\s)\]]*trycook[^\s)\]]*/i) || [])[0] || '';
  try {
    const full = await latestAnalysis(b);
    if (full && full.text) analysis = full.text;
    if (full && full.title) link = link || `Cook Library – “${full.title}”`;
  } catch { /* fall back to the run output */ }
  if (!analysis) return { type: 'positioning', status: 'error', error: 'The Cook routine finished without an analysis' };
  const ask = await cook('assistant.ask', { text: positioningPrompt(analysis.slice(0, 7000), b) });
  if ((ask?.status || (ask?.answer ? 'done' : 'running')) === 'running')
    return { type: 'positioning', status: 'running', thread_id: `ask:${ask.threadId || ask.thread_id}:${encodeURIComponent(link)}`, stage: 'Turning the analysis into product-market fits' };
  return { type: 'positioning', status: 'done', items: positioningItems(ask?.answer ?? ask), link };
}

// ---------- Cook ----------
async function cook(op, args) {
  const r = await fetch(COOK, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.COOK_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ op, args }),
  });
  const j = await r.json().catch(() => ({ ok: false, error: `Cook answered ${r.status}` }));
  if (!j.ok) { const e = new Error(j.error || 'Cook error'); e.status = r.status; throw e; }
  return j.result;
}

function extract(type, answer) {
  const text = typeof answer === 'string' ? answer : answer?.answer || answer?.text || answer?.content || answer?.message || '';
  const m = String(text).match(/\{[\s\S]*\}/);
  if (!m) return { raw: clip(text, 4000) };
  try {
    const o = JSON.parse(m[0]);
    const sources = Array.isArray(o.sources) ? o.sources.filter(isUrl).slice(0, 15) : [];
    return { ...TYPES[type].parse(o), sources };
  } catch { return { raw: clip(text, 4000) }; }
}

function shape(type, result) {
  const status = result?.status || (result?.answer ? 'done' : 'running');
  const out = { type, status, thread_id: result?.thread_id || result?.threadId };
  if (status === 'done') Object.assign(out, extract(type, result?.answer ?? result));
  if (status === 'error') out.error = result?.error || 'The research failed in Cook';
  return out;
}

// The persona skill may answer with a written report instead of JSON: ask Cook once more to turn it into JSON.
async function toJsonIfProse(type, out, stage) {
  if (!TYPES[type]?.convert || out.status !== 'done' || out.fields || out.pains || !out.raw || stage === '2') return out;
  const ask = await cook('assistant.ask', { text: [
    `Turn this text into ONE JSON object, no other text, with exactly these keys: ${TYPES[type].convert}. Use only what the text says; use an empty string where it says nothing.`,
    quote(out.raw.slice(0, 7000)),
  ].join('\n') });
  const next = shape(type, ask);
  return next.status === 'done' ? next : { ...next, stage: 2 };
}


// Saved workshop on the Cook drive: one record per deployment, overwritten on each save.
// WORKSHOP_RECORD sets its path; by default it is named after this Vercel project.
// Named copies go next to it, in an exports folder, and are never overwritten.
const MAX_DOC = 190000; // drive.write keeps 200 KB
function recordPath() {
  if (process.env.WORKSHOP_RECORD) return process.env.WORKSHOP_RECORD;
  const host = (process.env.VERCEL_PROJECT_PRODUCTION_URL || '').split('.')[0];
  const slug = (host || process.env.VERCEL_PROJECT_ID || 'workshop').toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  return `workshops/records/${slug}.json`;
}
async function readDrive(path) {
  try {
    const f = await cook('drive.read', { path });
    const text = f && (typeof f === 'string' ? f : f.content);
    return text ? text : null;
  } catch (e) {
    if (e.status === 404 || /not\s*found|no such|does not exist|missing/i.test(e.message)) return null;
    throw e;
  }
}
function validDoc(doc) {
  return doc && typeof doc === 'object' && doc.format === 'aaia-workshop-v1' && doc.data && typeof doc.data === 'object' && doc.document && doc.document.id;
}

// Which workshop a request is for. With a customer slug (the Cook pages send it), settings come from
// _customers.js and WORKSHOP_TOKENS; without one (the earlier Vercel sites), from this project's variables.
function tenant(req) {
  const slug = String(req.headers['x-workshop-customer'] || req.query?.c || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!slug) return { seed: process.env.WORKSHOP_SEED, record: recordPath(), token: process.env.WORKSHOP_TOKEN, needsToken: false };
  const cfg = CUSTOMERS[slug];
  if (!cfg) return { unknown: slug };
  let tokens = {};
  try { tokens = JSON.parse(process.env.WORKSHOP_TOKENS || '{}'); } catch (e) { tokens = {}; }
  return { slug, seed: cfg.seed, record: cfg.record || `workshops/records/${slug}.json`, token: tokens[slug], needsToken: true };
}
// Cook pages live on another address than this API, so the browser needs permission (CORS).
function allowOrigin(origin) {
  return /^https:\/\/[a-z0-9-]+\.f\.trycook\.app$/i.test(origin) || /^https:\/\/[a-z0-9-]+\.preview\.bl\.run$/i.test(origin)
    || /^https:\/\/[a-z0-9.-]+\.vercel\.app$/i.test(origin) || /^http:\/\/localhost(:\d+)?$/i.test(origin)
    || String(process.env.WORKSHOP_ORIGINS || '').split(',').map(x => x.trim()).filter(Boolean).includes(origin);
}

export default async function handler(req, res) {
  const origin = req.headers.origin || '';
  if (origin && allowOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Workshop-Token, X-Workshop-Customer');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Max-Age', '600');
  }
  if (req.method === 'OPTIONS') return res.status(204).end ? res.status(204).end() : res.status(204).json({});
  const T0 = tenant(req);
  if (T0.unknown) return res.status(404).json({ error: `Unknown workshop "${T0.unknown}"` });
  res.setHeader('Cache-Control', 'no-store');
  // Pre-filled workshop for this deployment: WORKSHOP_SEED is the path of a JSON file on the Cook drive.
  // The file stays on the Cook drive (not in the public repository) and is served only with the access code.
  if (req.method === 'GET' && req.query?.seed && !T0.seed) return res.status(404).json({ error: 'No pre-filled workshop' });
  if (!process.env.COOK_API_KEY) return res.status(500).json({ error: 'COOK_API_KEY is not set on the server' });
  // A first-time visitor may check, without the access code, whether a saved workshop exists (yes or no only).
  if (req.method === 'GET' && req.query?.record && req.query?.probe) {
    try { return res.json({ exists: !!(await readDrive(T0.record)) }); } catch (e) { return res.json({ exists: false }); }
  }
  if (T0.needsToken && !T0.token) return res.status(503).json({ error: `The access code for this workshop is not set up yet (WORKSHOP_TOKENS: ${T0.slug})` });
  if (T0.token && req.headers['x-workshop-token'] !== T0.token)
    return res.status(401).json({ error: 'Access code required' });
  try {
    if (req.method === 'GET' && req.query?.record) {
      const text = await readDrive(T0.record);
      if (!text) return res.json({ record: null });
      try { return res.json({ record: JSON.parse(text) }); } catch (e) { return res.status(502).json({ error: 'The saved workshop on Cook is not valid JSON' }); }
    }
    if (req.method === 'POST' && (req.body?.type === 'record' || req.body?.type === 'snapshot' || /"type"\s*:\s*"(record|snapshot)"/.test(typeof req.body === 'string' ? req.body.slice(0, 200) : ''))) {
      const raw = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
      const doc = raw.doc;
      if (!validDoc(doc)) return res.status(400).json({ error: 'Not a workshop document' });
      const content = JSON.stringify(doc);
      if (content.length > MAX_DOC) return res.status(413).json({ error: `The workshop is too large to save on Cook (${Math.round(content.length / 1000)} KB, limit ${MAX_DOC / 1000} KB)` });
      if (raw.type === 'record') {
        const path = T0.record;
        const curText = await readDrive(path);
        let cur = null; try { cur = curText ? JSON.parse(curText) : null; } catch (e) { cur = null; }
        const cd = cur && cur.document;
        const same = cd && cd.id === doc.document.id && Number(cd.version) === Number(raw.baseVersion);
        if (cd && !same && !raw.force) return res.status(409).json({ error: 'The saved workshop on Cook has changed', current: { id: cd.id, version: cd.version, updatedAt: cd.updatedAt, company: cd.company, project: cd.project } });
        // The saved record's version always moves forward, whichever browser saves.
        const savedAt = new Date().toISOString();
        doc.document = { ...doc.document, version: Math.max(Number(doc.document.version) || 0, (Number(cd && cd.version) || 0) + 1), updatedAt: savedAt };
        await cook('drive.write', { path, content: JSON.stringify(doc) });
        return res.json({ ok: true, path, document: doc.document, savedAt });
      }
      const base = T0.record.replace(/\.json$/i, '');
      const name = String(raw.name || doc.document.company || 'workshop').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 _-]+/g, ' ').trim().replace(/\s+/g, '-').slice(0, 60) || 'workshop';
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      let path = `${base}/exports/${name}-${stamp}.json`;
      for (let n = 2; await readDrive(path); n++) path = `${base}/exports/${name}-${stamp}-${n}.json`;
      await cook('drive.write', { path, content });
      return res.json({ ok: true, path });
    }
    if (req.method === 'GET' && req.query?.seed) {
      const f = await cook('drive.read', { path: T0.seed });
      const text = f && (typeof f === 'string' ? f : f.content);
      if (!text) return res.status(404).json({ error: 'Pre-filled workshop not found' });
      return res.json({ data: JSON.parse(text) });
    }
    if (req.method === 'POST') {
      const raw = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
      if (raw.type === 'positioning') return res.json(await positioningStart({ website: clip(raw.website, 200), company: clip(raw.company, 120), project: clip(raw.project, 120) }));
      const type = TYPES[raw.type] ? raw.type : 'competitor';
      const T = TYPES[type];
      const b = Object.fromEntries(['competitor', 'url', 'company', 'website', 'project', 'name', 'role'].map(k => [k, clip(raw[k], 200)]));
      Object.assign(b, Object.fromEntries(['pmf', 'icp', 'others'].map(k => [k, clip(raw[k], 1200)])), { profile: clip(raw.profile, 3500) });
      const missing = T.required.find(k => !b[k]);
      if (missing) return res.status(400).json({ error: `${missing} is required` });
      const read = await readSite(T.site(b), T.paths, T.max);
      b.pages = read.pages;
      // Cook accepts at most 8,000 characters per question: trim the website text to fit.
      b.siteText = '';
      const room = 7700 - T.prompt({ ...b, siteText: 'x' }).length;
      b.siteText = read.text.slice(0, Math.max(0, room));
      for (const k of ['profile', 'others', 'icp', 'pmf']) { const over = T.prompt(b).length - 7900; if (over > 0 && b[k]) b[k] = b[k].slice(0, Math.max(0, b[k].length - over)); }
      if (T.needsSite && !read.text) return res.status(422).json({ error: `The website ${T.site(b)} could not be read` });
      const result = await cook('assistant.ask', { text: T.prompt(b) });
      return res.json({ ...(await toJsonIfProse(type, shape(type, result), req.query?.stage)), pages: read.pages });
    }
    if (req.method === 'GET') {
      const thread_id = clip(req.query.thread, 200);
      if (!thread_id) return res.status(400).json({ error: 'thread is required' });
      if (req.query.type === 'positioning') return res.json(await positioningPoll(thread_id, { company: clip(req.query.company, 120), website: clip(req.query.website, 200) }));
      const type = TYPES[req.query.type] ? req.query.type : 'competitor';
      return res.json(await toJsonIfProse(type, shape(type, await cook('assistant.reply', { threadId: thread_id })), req.query.stage));
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    return res.status([400, 429, 500].includes(e.status) ? e.status : 502).json({ error: e.message });
  }
}
