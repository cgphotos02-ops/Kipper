// Convierte los datos que Claude trae del conector de Metricool (guardados en data/metricool-raw/) en el mes
// correspondiente de data/social.json. Solo agrega o reemplaza la clave del mes indicado: nunca toca los otros meses.
// Uso: node scripts/gen-metricool.js 2026-11
//
// Archivos que lee (por marca, prov|nass):
//   <marca>_ig_ev_<mes>.json   evolución diaria de Instagram (IGEV*)
//   <marca>_fb_ev_<mes>.json   evolución diaria de Facebook (FBEV*)
//   <marca>_extra_<mes>.json   competidores, ciudades, países, edad/sexo, publicaciones, reels, ciudades FB, videos TikTok
const fs = require('fs');
const path = require('path');

const MES = process.argv[2];
if (!/^\d{4}-\d{2}$/.test(MES || '')) { console.error('Uso: node scripts/gen-metricool.js AAAA-MM'); process.exit(1); }
const RAW = path.join(__dirname, '..', 'data', 'metricool-raw');
const OUT = path.join(__dirname, '..', 'data', 'social.json');
const prevMonth = (function () { const p = MES.split('-').map(Number); const d = new Date(Date.UTC(p[0], p[1] - 2, 1)); return d.toISOString().slice(0, 7); })();
const PAISES = { CO: 'Colombia', ES: 'España', VE: 'Venezuela', US: 'Estados Unidos', AR: 'Argentina', MX: 'México', CL: 'Chile', BR: 'Brasil', EC: 'Ecuador', PE: 'Perú', PA: 'Panamá', DO: 'República Dominicana', CN: 'China', CA: 'Canadá' };
const r2 = function (n) { return Math.round(n * 100) / 100; };
const read = function (f) { const p = path.join(RAW, f); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null; };

// filas diarias -> objeto por métrica (suma) + último día
function evol(file) {
  const j = read(file);
  if (!j) return null;
  const rows = j.rows.slice().sort(function (a, b) { return String(a[a.length - 1]).localeCompare(String(b[b.length - 1])); });
  const sum = {}, last = {}, rowsBy = {};
  j.metrics.forEach(function (m, i) {
    sum[m] = rows.reduce(function (s, r) { return s + (+r[i] || 0); }, 0);
    const lr = rows.filter(function (r) { return r[i] != null; }).pop();
    last[m] = lr ? +lr[i] : null;
    rowsBy[m] = rows.map(function (r) { return r[i] == null ? null : +r[i]; });
  });
  return { sum: sum, last: last, by: rowsBy, days: rows.length };
}
function shortCaption(t) {
  t = String(t || '').split('\n').filter(function (l) { return l.trim(); })[0] || '';
  return t.length > 90 ? t.slice(0, 87).trim() + '…' : t;
}
function fecha(ts) { ts = String(ts); return ts.slice(0, 4) + '-' + ts.slice(4, 6) + '-' + ts.slice(6, 8); }

const social = JSON.parse(fs.readFileSync(OUT, 'utf8'));
const snapshot = JSON.stringify(Object.keys(social.accounts).map(function (k) {
  const a = social.accounts[k], o = {};
  ['instagram', 'facebook'].forEach(function (n) { o[n] = {}; Object.keys(a[n] || {}).forEach(function (m) { if (m !== MES) o[n][m] = a[n][m]; }); });
  return o;
}));

['prov', 'nass'].forEach(function (marca) {
  const key = marca === 'prov' ? 'proviser' : 'nass';
  const acc = social.accounts[key];
  const x = read(marca + '_extra_' + MES + '.json') || {};

  // ---------------- Instagram ----------------
  const ig = evol(marca + '_ig_ev_' + MES + '.json');
  if (ig) {
    const s = ig.sum, L = ig.last;
    const prev = (acc.instagram || {})[prevMonth];
    const followers = L.IGEV01;
    const posts = s.IGEV04, reels = s.IGEV22, stories = s.IGEV16;
    // alcance medio por historia ponderado por cantidad de historias del día
    let stReachTot = 0;
    ig.by.IGEV18.forEach(function (v, i) { if (v != null) stReachTot += v * (ig.by.IGEV16[i] || 0); });
    const content = {
      posts: { count: posts, engagement: s.IGEV11 ? r2((s.IGEV38 - s.IGEV25) / s.IGEV11 * 1000) : null, interactions: s.IGEV38 - s.IGEV25, avgReach: posts ? Math.round(s.IGEV11 / posts) : null, views: s.IGEV12, likes: s.IGEV13, saves: s.IGEV15, shares: s.IGEV40 },
      reels: { count: reels, engagement: s.IGEV26 ? r2(s.IGEV25 / s.IGEV26 * 1000) : null, interactions: s.IGEV25, avgReach: reels ? Math.round(s.IGEV26 / reels) : null, views: s.IGEV23, likes: s.IGEV27, comments: s.IGEV28, saves: s.IGEV29, shares: s.IGEV39 },
      stories: { count: stories, impressions: s.IGEV17, avgReach: stories ? r2(stReachTot / stories) : null }
    };
    const pieces = posts + reels;
    const out = {
      username: marca === 'prov' ? 'proviserseguridad' : 'nasstecnologia',
      followers: followers, following: L.IGEV02,
      followersDelta: prev && prev.followers != null ? followers - prev.followers : s.IGEV43 - s.IGEV44,
      acquired: s.IGEV43, lost: s.IGEV44,
      engagement: pieces ? r2(s.IGEV38 / pieces / followers * 100) : null,   // IGEV38 ya suma posts + reels
      engagementNote: 'estimado con los posts y reels del período (' + s.IGEV38 + ' interacciones ÷ ' + pieces + ' piezas ÷ seguidores, misma fórmula que la tabla de competidores)',
      views: s.IGEV05, avgDailyReach: Math.round(s.IGEV06 / ig.days), engagedAccounts: s.IGEV42,
      postsInPeriod: s.IGEV37, bestTime: null,
      source: 'Metricool (conector)', content: content, topPosts: [], hashtags: [], competitors: []
    };
    if (x.cities) out.cities = x.cities.slice().sort(function (a, b) { return +b[1] - +a[1]; }).slice(0, 5).map(function (c) { return [c[0], r2(+c[1] * 100)]; });
    if (x.countries) out.countries = x.countries.slice().sort(function (a, b) { return +b[1] - +a[1]; }).slice(0, 7).map(function (c) { return PAISES[c[0]] || c[0]; });
    if (x.ageGender) {
      const tot = x.ageGender.reduce(function (t, r) { return t + +r[2]; }, 0);
      const g = { M: 0, F: 0, U: 0 }, ages = {};
      x.ageGender.forEach(function (r) { g[r[1]] = (g[r[1]] || 0) + +r[2]; ages[r[0]] = (ages[r[0]] || 0) + +r[2]; });
      out.audience = {
        gender: [['Hombres', r2(g.M / tot * 100)], ['Mujeres', r2(g.F / tot * 100)], ['Sin especificar', r2(g.U / tot * 100)]],
        age: ['13-17', '18-24', '25-34', '35-44', '45-54', '55-64', '65+'].map(function (k) { return [k, r2((ages[k] || 0) / tot * 100)]; })
      };
    }
    if (x.competitors) {
      out.competitors = x.competitors.map(function (c) {
        const f = c[2] != null ? +c[2] : null, lk = c[5] != null ? +c[5] : null, cm = c[6] != null ? +c[6] : null;
        return { name: c[0], handle: '@' + c[1], followers: f, posts: c[3] != null ? +c[3] : null, reels: c[4] != null ? +c[4] : null,
          avgLikes: lk != null ? r2(lk) : null, avgComments: cm != null ? r2(cm) : null,
          engagement: (f && lk != null) ? r2((lk + (cm || 0)) / f * 100) : null };
      });
    } else if (prev && prev.competitors) out.competitors = prev.competitors;
    const top = [];
    (x.reels || []).forEach(function (r) { top.push({ date: fecha(r[0]), kind: 'Reel', reach: +r[2] || 0, views: +r[3] || 0, likes: +r[5] || 0, comments: +r[6] || 0, saves: +r[7] || 0, shares: +r[8] || 0, caption: shortCaption(r[1]), url: null }); });
    (x.posts || []).forEach(function (p) { top.push({ date: fecha(p[0]), kind: p[2] === 'FEED_IMAGE' ? 'Imagen' : 'Carrusel', reach: +p[3] || 0, views: +p[4] || 0, likes: +p[6] || 0, comments: +p[7] || 0, saves: +p[8] || 0, shares: +p[9] || 0, caption: shortCaption(p[1]), url: null }); });
    out.topPosts = top.sort(function (a, b) { return b.reach - a.reach; }).slice(0, 5);
    acc.instagram[MES] = out;
  }

  // ---------------- Facebook ----------------
  const fb = evol(marca + '_fb_ev_' + MES + '.json');
  if (fb) {
    const s = fb.sum, L = fb.last;
    const prev = (acc.facebook || {})[prevMonth];
    const followers = L.FBEV17;
    const posts = s.FBEV04, reels = s.FBEV21, stories = s.FBEV35;
    const out = {
      followers: followers,
      followersDelta: prev && prev.followers != null ? followers - (x.fbPrevFollowers || prev.followers) : s.FBEV47 - s.FBEV48,
      acquired: s.FBEV47, lost: s.FBEV48, views: s.FBEV49, pageVisits: s.FBEV03, postsInPeriod: posts + reels + stories,
      source: 'Metricool (conector)',
      content: {
        posts: { count: posts, engagement: x.fbAgg ? r2(x.fbAgg.engagement) : null, interactions: s.FBEV10, avgReach: x.fbAgg ? Math.round(x.fbAgg.avgReach) : null, views: s.FBEV12, reactions: s.FBEV13, shares: s.FBEV15, clicks: s.FBEV16 },
        reels: { count: reels, interactions: s.FBEV26, videoViews: s.FBEV22, likes: s.FBEV23 },
        stories: { count: stories }
      }
    };
    if (x.fbCities) out.cities = x.fbCities.slice().sort(function (a, b) { return +b[1] - +a[1]; }).slice(0, 5).map(function (c) { return [String(c[0]).split(',')[0], r2(+c[1] * 100)]; });
    acc.facebook[MES] = out;
  }

  // ---------------- TikTok (métricas del mes; Metricool las guarda desde el 30 nov 2026) ----------------
  const tt = evol(marca + '_tt_ev_' + MES + '.json');
  if (tt && tt.sum.TKEV12 > 0) {
    acc.tiktok = acc.tiktok || {};
    acc.tiktok.contenido = acc.tiktok.contenido || {};
    acc.tiktok.audiencia = acc.tiktok.audiencia || {};
    const prevC = acc.tiktok.contenido[MES], prevA = acc.tiktok.audiencia[MES];
    // si ese mes ya se cargó a mano desde TikTok Studio (más completo), no se pisa
    if (!prevC || prevC.source === 'Metricool (conector)') {
      const st = function (k) { return { total: Math.round(tt.sum[k] || 0), delta: null, deltaPct: null }; };
      acc.tiktok.contenido[MES] = {
        source: 'Metricool (conector)', updatedAt: new Date().toISOString().slice(0, 10), periodo: MES, ventana: tt.days + ' días con datos en el mes (Metricool)',
        stats: { visualizacionesVideos: st('TKEV12'), visualizacionesPerfil: st('TKEV09'), meGusta: st('TKEV13'), comentarios: st('TKEV14'), compartidos: st('TKEV15') }
      };
    }
    if (!prevA || prevA.source === 'Metricool (conector)') {
      acc.tiktok.audiencia[MES] = {
        source: 'Metricool (conector)', updatedAt: new Date().toISOString().slice(0, 10), periodo: MES,
        seguidores: { total: tt.last.TKEV07, netos: Math.round(tt.sum.TKEV08 || 0), ventana: tt.days + ' días con datos en el mes', netosDeltaPct: null }
      };
    }
  }

  // ---------------- TikTok (ranking de videos del mes) ----------------
  const prevTop = ((acc.tiktok || {}).topPosts || {})[MES];
  if (x.tiktokVideos && x.tiktokVideos.length && (!prevTop || prevTop.source === 'Metricool (conector)')) {   // no pisa rankings cargados a mano desde TikTok Studio
    acc.tiktok = acc.tiktok || {};
    acc.tiktok.topPosts = acc.tiktok.topPosts || {};
    const it = function (v, campo) { return { titulo: shortCaption(v[1]).slice(0, 70) + (shortCaption(v[1]).length > 70 ? '…' : ''), valor: +v[campo] || 0, totalViews: +v[2] || 0, fechaRelativa: fecha(v[0]) }; };
    const byViews = x.tiktokVideos.slice().sort(function (a, b) { return +b[2] - +a[2]; }).slice(0, 6).map(function (v) { return it(v, 2); });
    const byLikes = x.tiktokVideos.slice().sort(function (a, b) { return +b[3] - +a[3]; }).slice(0, 6).map(function (v) { return it(v, 3); });
    acc.tiktok.topPosts[MES] = { source: 'Metricool (conector)', updatedAt: new Date().toISOString().slice(0, 10), ventana: 'Videos publicados en el mes, con sus visualizaciones y me gusta acumulados (Metricool)', porVisualizaciones: byViews, porMeGusta: byLikes };
  }
});

// nunca se tocan los otros meses
const after = JSON.stringify(Object.keys(social.accounts).map(function (k) {
  const a = social.accounts[k], o = {};
  ['instagram', 'facebook'].forEach(function (n) { o[n] = {}; Object.keys(a[n] || {}).forEach(function (m) { if (m !== MES) o[n][m] = a[n][m]; }); });
  return o;
}));
if (after !== snapshot) { console.error('Error: se modificó otro mes. No se guardó nada.'); process.exit(1); }
fs.writeFileSync(OUT, JSON.stringify(social, null, 2) + '\n');
['proviser', 'nass'].forEach(function (k) {
  const i = social.accounts[k].instagram[MES], f = social.accounts[k].facebook[MES];
  if (i) console.log(k, 'IG', MES, '· seguidores', i.followers, '(' + (i.followersDelta >= 0 ? '+' : '') + i.followersDelta + ') · visualizaciones', i.views, '· alcance/día', i.avgDailyReach, '· piezas', i.postsInPeriod, '· interacción', i.engagement + '%');
  if (f) console.log(k, 'FB', MES, '· seguidores', f.followers, '(' + (f.followersDelta >= 0 ? '+' : '') + f.followersDelta + ') · visualizaciones', f.views, '· visitas', f.pageVisits, '· piezas', f.postsInPeriod);
});
console.log('OK → data/social.json (solo ' + MES + ')');
