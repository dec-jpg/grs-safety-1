// Site audits are carried out by Safety Simplified. This portal shows the ones they have approved for GRS sites:
// scores, open actions and the full reports, read from Tresor. Nobody starts an audit from here.
// Needs TRESOR_KEY (already set for the Tresor feed). TRESOR_URL is optional.
import { Router } from 'express';
import { wrap } from '../util.js';
import { query } from '../db/pool.js';
import { requireAuth } from '../auth.js';

const router = Router();
router.use(requireAuth);

const TRESOR = (process.env.TRESOR_URL || 'https://app.tresorhq.com').replace(/\/+$/, '');
const CLIENT = process.env.TRESOR_CLIENT || 'grs';
const EMPTY = { sites: [], actions: [] };

async function tresor(path) {
  const key = process.env.TRESOR_KEY || '';
  if (!key) throw Object.assign(new Error('Audits are not connected yet.'), { status: 503 });
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(`${TRESOR}/api/portal/${path}${path.includes('?') ? '&' : '?'}client=${encodeURIComponent(CLIENT)}`, { headers: { 'x-tresor-key': key }, signal: ctl.signal });
    if (r.status === 404) throw Object.assign(new Error('That audit is not here.'), { status: 404 });
    if (!r.ok) throw Object.assign(new Error('Audits could not be loaded just now.'), { status: 502 });
    return r;
  } catch (e) {
    if (e.status) throw e;
    throw Object.assign(new Error('Audits could not be loaded just now.'), { status: 502 });
  } finally { clearTimeout(t); }
}

// The list of published audits, kept for a minute. If Tresor cannot be reached the last good copy is used.
let cache = { at: 0, data: null };
async function published() {
  if (cache.data && Date.now() - cache.at < 60_000) return { ...cache.data, ok: true };
  try {
    const d = await (await tresor('audits')).json();
    cache = { at: Date.now(), data: { sites: d.sites || [], actions: d.actions || [], at: d.at } };
    return { ...cache.data, ok: true };
  } catch (e) {
    return cache.data ? { ...cache.data, ok: true, stale: true } : { ...EMPTY, ok: false, error: e.message };
  }
}

// Matching an audited site to a site on this portal: by the reference the audit tool took from this portal,
// or failing that (a site typed into the tool by hand) by its reference or name appearing in the site's name.
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function match(portalSites, auditSites) {
  const left = [...auditSites], out = new Map();
  for (const s of portalSites) {
    const ref = norm(s.ref), name = norm(s.name);
    let i = left.findIndex(a => a.portal_ref && a.portal_ref === s.ref);
    if (i < 0) i = left.findIndex(a => { if (a.portal_ref) return false; const n = norm(a.site); return n === name || (ref && (` ${n} `).includes(` ${ref} `)) || (name.length > 5 && n.includes(name)) || (n.length > 5 && name.includes(n)); });
    if (i >= 0) out.set(s.id, left.splice(i, 1)[0]);
  }
  return out;
}

router.get('/published', wrap(async (req, res) => res.json(await published())));

router.get('/report/:id', wrap(async (req, res) => {
  try { res.json(await (await tresor('audits/' + (Number(req.params.id) || 0))).json()); }
  catch (e) { res.status(e.status || 502).json({ error: e.message }); }
}));

router.get('/photo/:id', wrap(async (req, res) => {
  try {
    const r = await tresor('audit-photos/' + (Number(req.params.id) || 0));
    res.set('Content-Type', r.headers.get('content-type') || 'image/jpeg').set('Cache-Control', 'private, max-age=86400');
    res.send(Buffer.from(await r.arrayBuffer()));
  } catch (e) { res.status(e.status || 502).end(); }
}));

// ---- Dashboard summary: the figures on the Dashboard page, from the published audits ----
router.get('/summary', wrap(async (req, res) => {
  const pub = await published();
  const portal = (await query('SELECT id, ref, name FROM sites WHERE active = true ORDER BY ref')).rows;
  const by = match(portal, pub.sites);
  const day = d => new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' });
  const sites = portal.map(s => {
    const a = by.get(s.id), compliance = a && a.latest.score != null ? Math.round(a.latest.score) : null, open = a ? a.open_actions : 0;
    let status = 'ok';
    if (compliance != null && compliance < 90) status = 'bad';
    else if (open >= 3 || (compliance != null && compliance < 95)) status = 'warn';
    return { id: s.id, name: s.name, ref: s.ref, audit_id: a ? a.latest.id : null, audited: a ? day(a.latest.visited_at) : '—', audited_at: a ? a.latest.visited_at : null, compliance, open, status };
  });
  const count = r => pub.actions.filter(x => x.rating === r).length;
  const scores = pub.sites.map(s => s.latest.score).filter(v => v != null);
  const latest = pub.sites.map(s => ({ site: s.site, at: s.latest.visited_at })).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] || null;
  res.json({
    ok: pub.ok,
    headline: {
      compliance: scores.length ? Math.round(scores.reduce((a, v) => a + v, 0) / scores.length) : 0, complianceTrend: 0,
      sitesAudited: pub.sites.length, sitesTotal: Math.max(portal.length, pub.sites.length),
      openFindings: pub.actions.length, overdueFindings: 0,
      severity: { critical: count('high'), major: count('medium'), minor: pub.actions.length - count('high') - count('medium') },
      latest: latest ? { site: latest.site, on: day(latest.at) } : null
    },
    sites
  });
}));

export default router;
