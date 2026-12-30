// Builds the small page that each customer's Cook site serves. The page holds only the customer's settings and
// loads the shared app from the central deployment, so every release reaches all customers at once.
// Usage: node cook-sites/build.mjs            (writes cook-sites/<slug>/index.html for every customer)
import fs from 'fs';
import CUSTOMERS from '../api/_customers.js';
const API = process.env.AAIA_API || 'https://workshop-pains-messaging.vercel.app';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
for (const [slug, c] of Object.entries(CUSTOMERS)) {
  const cfg = { slug, customer: c.name, api: API };
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${esc(c.name)} · Persona Workshop | AAIA</title>
<style>body{font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;color:#1E2A4A;background:#f5f7fb;display:grid;place-items:center;min-height:100vh;margin:0}p{margin:0}</style></head>
<body><p id="aaia-load">Loading the ${esc(c.name)} workshop…</p>
<script>
window.AAIA_CONFIG=${JSON.stringify(cfg)};
fetch(AAIA_CONFIG.api+'/index.html',{cache:'no-store'}).then(function(r){if(!r.ok)throw new Error(r.status);return r.text()}).then(function(h){
 h=h.replace(/<head>/i,'<head><script>window.AAIA_CONFIG='+JSON.stringify(window.AAIA_CONFIG)+'<\\/script>');
 document.open();document.write(h);document.close();
}).catch(function(){document.getElementById('aaia-load').textContent='The workshop could not be loaded. Check your connection, then reload the page.'});
</script></body></html>
`;
  fs.mkdirSync(new URL(`./${slug}/`, import.meta.url), { recursive: true });
  fs.writeFileSync(new URL(`./${slug}/index.html`, import.meta.url), html);
  console.log('cook-sites/' + slug + '/index.html');
}
