// e-Boekhouden-tussenserver voor het Visser Inspecties-dashboard (Cloudflare Worker)
//
// Waarom: e-Boekhouden staat niet toe dat een webpagina de API rechtstreeks aanroept.
// Deze worker doet dat namens het dashboard.
//
// Veiligheid:
//  - De e-Boekhouden-token staat als geheime instelling EB_TOKEN in Cloudflare, nooit in deze code.
//  - Elke aanvraag moet een geldige Microsoft-inlog van het dashboard meesturen
//    (Authorization: Bearer <Graph-token>). De worker vraagt Microsoft wie dat is en laat
//    alleen accounts van @visserinspecties.nl door (of de lijst in TOEGESTAAN, als die is ingesteld).
//  - Alleen LEZEN (GET) en alleen de onderdelen in LEESBAAR. Boeken of wijzigen kan niet.
//  - Alleen het dashboard-adres mag de worker vanuit de browser gebruiken (CORS).

const EB_API = 'https://api.e-boekhouden.nl/v1';
const HERKOMST = ['https://visserinspecties.github.io'];
const LEESBAAR = ['invoice', 'mutation', 'relation', 'ledger', 'costcenter'];

let ebSessie = null;      // { token, verloopt, kop }
const msCache = new Map(); // Graph-token -> { wie, tot }

function cors(req) {
  const o = req.headers.get('Origin') || '';
  return {
    'Access-Control-Allow-Origin': HERKOMST.includes(o) ? o : HERKOMST[0],
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}
function json(req, data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...cors(req), 'Content-Type': 'application/json; charset=utf-8' } });
}

// ---------- Wie is er ingelogd? (Microsoft) ----------
async function controleerInlog(req, env) {
  const kop = req.headers.get('Authorization') || '';
  const t = kop.replace(/^Bearer\s+/i, '').trim();
  if (!t) return { fout: 'Niet ingelogd bij het dashboard' };
  const c = msCache.get(t);
  if (c && c.tot > Date.now()) return { wie: c.wie };
  const r = await fetch('https://graph.microsoft.com/v1.0/me?$select=userPrincipalName,mail', { headers: { Authorization: 'Bearer ' + t } });
  if (!r.ok) return { fout: 'Microsoft-inlog ongeldig of verlopen (' + r.status + ')' };
  const me = await r.json();
  const wie = String(me.userPrincipalName || me.mail || '').toLowerCase();
  const lijst = String(env.TOEGESTAAN || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
  const mag = lijst.length ? lijst.includes(wie) : wie.endsWith('@visserinspecties.nl');
  if (!mag) return { fout: 'Account ' + wie + ' heeft geen toegang' };
  msCache.set(t, { wie, tot: Date.now() + 5 * 60 * 1000 });
  if (msCache.size > 50) msCache.delete(msCache.keys().next().value);
  return { wie };
}

// ---------- e-Boekhouden-sessie ----------
async function nieuweSessie(env) {
  if (!env.EB_TOKEN) throw new Error('Geheime instelling EB_TOKEN ontbreekt in Cloudflare');
  // "source" = korte code die de koppeling herkenbaar maakt; e-Boekhouden hanteert een (ongedocumenteerd) patroon
  let r, d;
  for (const source of ['Visser', 'VisserVI', 'Postman']) {
    r = await fetch(EB_API + '/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessToken: String(env.EB_TOKEN).trim().replace(/^["']|["']$/g, ''), source }),
    });
    d = await r.json().catch(() => ({}));
    if (d.code !== 'API_SESSION_002') break;
  }
  if (!r.ok || !d.token) throw new Error('e-Boekhouden weigert de token (' + r.status + '): ' + JSON.stringify(d).slice(0, 200));
  const sec = Number(d.expiresIn) || 3600;
  ebSessie = { token: d.token, verloopt: Date.now() + (sec - 60) * 1000, kop: ebSessie && ebSessie.kop };
}
async function ebGet(pad, env, opnieuw = true) {
  if (!ebSessie || ebSessie.verloopt < Date.now()) await nieuweSessie(env);
  const varianten = ebSessie.kop ? [ebSessie.kop] : ['kaal', 'bearer'];
  let r;
  for (const v of varianten) {
    r = await fetch(EB_API + pad, { headers: { Authorization: v === 'bearer' ? 'Bearer ' + ebSessie.token : ebSessie.token, Accept: 'application/json' } });
    if (r.status !== 401) { ebSessie.kop = v; break; }
  }
  if (r.status === 401 && opnieuw) { ebSessie = null; return ebGet(pad, env, false); }
  const tekst = await r.text();
  let data; try { data = JSON.parse(tekst); } catch (e) { data = { tekst: tekst.slice(0, 500) }; }
  return { status: r.status, data };
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
    if (req.method !== 'GET') return json(req, { fout: 'Alleen lezen is toegestaan' }, 405);

    const url = new URL(req.url);
    const inlog = await controleerInlog(req, env);
    if (inlog.fout) return json(req, { fout: inlog.fout }, 401);

    try {
      // /test → controleert de hele keten en telt een paar facturen
      if (url.pathname === '/' || url.pathname === '/test') {
        const r = await ebGet('/invoice?limit=3', env);
        return json(req, { ok: r.status === 200, ingelogd: inlog.wie, status: r.status, voorbeeld: r.data }, r.status === 200 ? 200 : 502);
      }
      // /invoice, /mutation, ... → doorgeven aan e-Boekhouden (alleen lezen)
      const deel = url.pathname.split('/').filter(Boolean)[0] || '';
      if (!LEESBAAR.includes(deel)) return json(req, { fout: 'Onbekend of niet toegestaan: /' + deel }, 404);
      const r = await ebGet(url.pathname + url.search, env);
      return json(req, r.data, r.status);
    } catch (e) {
      return json(req, { fout: String(e.message || e) }, 502);
    }
  },
};
