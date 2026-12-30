// One entry per customer app published on Cook. The app code is shared; only this configuration differs.
// slug: used by the Cook page (window.AAIA_CONFIG.slug) and in the API (X-Workshop-Customer header).
// seed: pre-filled workshop on the Cook drive (optional). record: the saved workshop that "Save to Cook" overwrites.
// The access code of each customer is NOT here (this repository is public): it is in the WORKSHOP_TOKENS
// environment variable of the shared Vercel project, as JSON: {"tokwise":"…","kairntech":"…","dcbrain":"…"}.
// The record paths are the ones the earlier Vercel sites use, so a workshop saved there opens on Cook too.
export default {
  tokwise: { name: 'TokWise', record: 'workshops/records/workshop-pains-messaging.json' },
  kairntech: { name: 'Kairntech', seed: 'workshops/kairntech-purchasing.json', record: 'workshops/records/kairntech-purchasing.json' },
  dcbrain: { name: 'DCbrain', seed: 'workshops/dcbrain.json', record: 'workshops/records/dcbrain-workshop.json' },
};
