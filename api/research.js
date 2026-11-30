// Research through the Cook API: competitors, participants and value propositions.
// The Cook key stays here, on the server: set COOK_API_KEY in the host's environment variables.
// Optional: set WORKSHOP_TOKEN to require a shared access code from the page.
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

const TYPES = {
  competitor: {
    required: ['competitor'],
    prompt: b => [
      `Research the competitor "${b.competitor}"${b.url ? ` (${b.url})` : ''} for ${b.company || 'our company'}${b.website ? ` (${b.website})` : ''}${b.project ? `, project "${b.project}"` : ''}.`,
      `Use current public information from the web. Look for information that helps decide who ${b.company || 'our company'} is really competing against, how ${b.company || 'our company'} can stand out, and what buyers will compare before choosing.`,
      'Cover each point in 2–4 short sentences. Say "Not found" where nothing public exists; do not guess.',
      ...Object.values(COMPETITOR_FIELDS).map(d => `* ${d}.`),
      'Answer ONLY with one JSON object, no other text, using exactly these keys: ' + Object.keys(COMPETITOR_FIELDS).join(', ') + ', sources (an array of URLs you used).',
    ].join('\n'),
    parse: o => {
      const fields = {};
      for (const k of Object.keys(COMPETITOR_FIELDS)) if (o[k]) fields[k] = clip(Array.isArray(o[k]) ? o[k].join(' ') : o[k], 2000);
      return { fields };
    },
  },
  person: {
    required: ['name'],
    prompt: b => [
      `Find the public professional profile of "${b.name}"${b.company ? ` who works at ${b.company}` : ''}${b.website ? ` (${b.website})` : ''}${b.role ? `, possibly as ${b.role}` : ''}.`,
      'Look for their LinkedIn profile URL, their current job title, and a personal website if they have one.',
      'Only report what you can match to this person with confidence; if several people share the name, prefer the one linked to the company, otherwise leave the field empty.',
      'Answer ONLY with one JSON object, no other text, with the keys: role (current job title), linkedin (full LinkedIn profile URL), website (personal website URL), confidence ("high", "medium" or "low"), sources (an array of URLs you used).',
    ].join('\n'),
    parse: o => ({
      fields: {
        role: clip(o.role, 160),
        li: isUrl(o.linkedin) && /linkedin\.com\//i.test(o.linkedin) ? clip(o.linkedin, 300) : '',
        site: isUrl(o.website) ? clip(o.website, 300) : '',
      },
      confidence: ['high', 'medium', 'low'].includes(o.confidence) ? o.confidence : 'low',
    }),
  },
  valueprop: {
    required: ['website'],
    prompt: b => [
      `Analyse the website ${b.website}${b.company ? ` of ${b.company}` : ''} and identify its value propositions or products.`,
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

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!process.env.COOK_API_KEY) return res.status(500).json({ error: 'COOK_API_KEY is not set on the server' });
  if (process.env.WORKSHOP_TOKEN && req.headers['x-workshop-token'] !== process.env.WORKSHOP_TOKEN)
    return res.status(401).json({ error: 'Access code required' });
  try {
    if (req.method === 'POST') {
      const raw = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
      const type = TYPES[raw.type] ? raw.type : 'competitor';
      const b = Object.fromEntries(['competitor', 'url', 'company', 'website', 'project', 'name', 'role'].map(k => [k, clip(raw[k], 200)]));
      const missing = TYPES[type].required.find(k => !b[k]);
      if (missing) return res.status(400).json({ error: `${missing} is required` });
      const result = await cook('assistant.ask', { text: TYPES[type].prompt(b), wait_seconds: 45 });
      return res.json(shape(type, result));
    }
    if (req.method === 'GET') {
      const thread_id = clip(req.query.thread, 200);
      const type = TYPES[req.query.type] ? req.query.type : 'competitor';
      if (!thread_id) return res.status(400).json({ error: 'thread is required' });
      return res.json(shape(type, await cook('assistant.reply', { thread_id })));
    }
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    return res.status(e.status === 429 ? 429 : 502).json({ error: e.message });
  }
}
