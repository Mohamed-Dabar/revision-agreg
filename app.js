{
const $ = s => document.querySelector(s);
const app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const md = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/==(.+?)==/g, '<mark>$1</mark>').replace(/\*([^*\s][^*]*?)\*/g, '<em>$1</em>');
const plain = s => String(s).replace(/\*\*|==|\*/g, '');
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pct = x => Math.round(x * 100);
const fr = (x, d = 1) => Number(x).toLocaleString('fr-FR', { maximumFractionDigits: d });
const dk = d => { const x = new Date(d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
const fdate = t => new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const nrm = s => String(s).split('').map(c => { const n = c.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); return n.length === 1 ? n : c.toLowerCase(); }).join('');
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} }
};

const MAT = {
  management: { nom: 'Management', c: '#24408e', ep: 'Écrit 1 · Leçon (oral 1)' },
  droit: { nom: 'Droit', c: '#8c1739', ep: 'Écrit 2 · Exposé de droit (oral 2)' },
  economie: { nom: 'Économie', c: '#12695e', ep: 'Écrit 2, partie économie' },
  'option-a': { nom: 'Option A · RH', c: '#b4530e', ep: 'Écrit 3 · Cas pratique (oral 3)' },
  concours: { nom: 'Concours & mémo', c: '#2b3f73', ep: 'Rapport du jury, réformes, méthode' }
};
const MK = Object.keys(MAT);
const F = window.F || [], S = window.S || [], EP = window.EP || {};
const FI = {}; F.forEach(f => FI[f.id] = f);
const SI = {}; S.forEach(s => SI[s.id] = s);
const fichesOf = m => F.filter(f => f.m === m);
const INT = [0, 1, 2, 4, 8, 16];
const EXAM0 = '2027-02-17';

/* ---------- état ---------- */
let P = ls.get('ra-p-v1', {});
let ST = ls.get('ra-st-v1', { days: {}, exam: null });
let EV = ls.get('ra-ev-v1', {});
let T = ls.get('ra-timer-v1', null);
const DEL = new Set(ls.get('ra-del-v1', []));
const saveP = () => ls.set('ra-p-v1', P);
const saveST = () => ls.set('ra-st-v1', ST);
const saveEV = () => ls.set('ra-ev-v1', EV);
const saveT = () => T ? ls.set('ra-timer-v1', T) : ls.del('ra-timer-v1');

const keysOf = f => {
  const r = [];
  (f.fc || []).forEach((_, i) => r.push(f.id + '-fc' + i));
  (f.qcm || []).forEach((_, i) => r.push(f.id + '-q' + i));
  (f.tr || []).forEach((_, i) => r.push(f.id + '-t' + i));
  (f.as || []).forEach((_, i) => r.push(f.id + '-a' + i));
  return r;
};
const isDue = (o, now) => now - o.t >= (INT[o.b] * 24 - 4) * 36e5;
function stat(fs) {
  let tot = 0, sum = 0, seen = 0, due = 0; const now = Date.now();
  for (const f of fs) {
    const pm = P[f.m] || {};
    for (const k of keysOf(f)) {
      tot++; const o = pm[k];
      if (o) { seen++; sum += Math.min(o.b, 4) / 4; if (!/-a\d+$/.test(k) && isDue(o, now)) due++; }
    }
  }
  return { tot, seen, due, m: tot ? sum / tot : 0 };
}
function rec(m, k, g) {
  const pm = P[m] || (P[m] = {});
  const o = pm[k] || { b: 0, n: 0, ok: 0 };
  const b = g === 2 ? Math.min(5, o.b + 1) : g === 1 ? Math.max(1, o.b) : 0;
  pm[k] = { b, t: Date.now(), n: o.n + 1, ok: o.ok + (g === 2 ? 1 : 0) };
  const d = dk(Date.now()); ST.days[d] = (ST.days[d] || 0) + 1;
  saveP(); saveST(); push(m); push('stats');
}
const examDate = () => { const s = (ST.exam && ST.exam.d) || EXAM0; const [y, mo, d] = s.split('-').map(Number); return new Date(y, mo - 1, d); };
const daysLeft = () => { const t = new Date(); t.setHours(0, 0, 0, 0); return Math.ceil((examDate() - t) / 864e5); };
function streak() {
  let n = 0; const d = new Date();
  if (!ST.days[dk(d)]) d.setDate(d.getDate() - 1);
  while (ST.days[dk(d)]) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

/* ---------- synchronisation (db privée + cache local) ---------- */
const SY = { db: null, base: '', loaded: {}, tm: {}, busy: {}, again: {}, state: 'wait' };
const SYTXT = { wait: 'Connexion…', ok: 'Synchronisé', local: 'Sur cet appareil', off: 'Synchro en attente', err: 'Synchro interrompue', net: 'Hors ligne' };
function setSync(s) {
  SY.state = s; const el = $('#sync'); if (!el) return;
  el.dataset.s = s; el.querySelector('span').textContent = SYTXT[s];
  el.title = s === 'ok' ? 'Ta progression est enregistrée sur ton compte : elle te suit du téléphone à l’ordinateur.' : s === 'local' ? 'Progression gardée dans ce navigateur seulement.' : 'Ta progression est gardée ici et sera envoyée dès que la connexion revient.';
}
const DOCS = [...MK, 'stats'];
const docPath = m => SY.base + '/' + (m === 'stats' ? 'stats' : 'progress-' + m);
function allLoaded() { return DOCS.every(m => SY.loaded[m]) && SY.loaded.ev; }
async function initSync() {
  setSync('wait');
  const to = setTimeout(() => { if (!allLoaded() && SY.state === 'wait') setSync('off'); }, 10000);
  try {
    if (!window.claude || !window.claude.use) { clearTimeout(to); setSync('local'); return; }
    const db = await window.claude.use('db'); const user = await window.claude.use('user');
    if (!db || !user) { clearTimeout(to); setSync('local'); return; }
    const uid = await user.id();
    if (!uid) { clearTimeout(to); setSync('local'); return; }
    SY.db = db; SY.base = 'data/users/' + uid;
    for (const m of DOCS) db.doc(docPath(m)).onSnapshot(s => onDoc(m, s, to), e => { setSync('err'); });
    db.collection(SY.base + '/lists/evals').onSnapshot(q => onEvals(q, to), e => { setSync('err'); });
  } catch (e) { clearTimeout(to); setSync('local'); }
}
function onDoc(m, snap, to) {
  const cache = !!(snap.metadata && snap.metadata.fromCache);
  if (cache && !snap.exists) return;
  const r = snap.exists ? snap.data() : null;
  let ch = false, need = false;
  if (m === 'stats') {
    const rd = (r && r.days) || {};
    for (const d in rd) if ((ST.days[d] || 0) < rd[d]) { ST.days[d] = rd[d]; ch = true; }
    for (const d in ST.days) if ((rd[d] || 0) < ST.days[d]) need = true;
    const re = r && r.exam;
    if (re && (!ST.exam || re.t > ST.exam.t)) { ST.exam = { d: re.d, t: re.t }; ch = true; }
    if (ST.exam && (!re || ST.exam.t > re.t)) need = true;
    if (ch) saveST();
  } else {
    const ri = (r && r.items) || {}; const pm = P[m] || (P[m] = {});
    for (const k in ri) if (!pm[k] || ri[k].t > pm[k].t) { pm[k] = { b: ri[k].b, t: ri[k].t, n: ri[k].n, ok: ri[k].ok }; ch = true; }
    for (const k in pm) if (!ri[k] || pm[k].t > ri[k].t) need = true;
    if (ch) saveP();
  }
  if (!cache) { SY.loaded[m] = true; if (need) push(m); }
  if (allLoaded()) { clearTimeout(to); if (SY.state !== 'err') setSync('ok'); }
  if (ch) passive();
}
function onEvals(q, to) {
  const cache = !!(q.metadata && q.metadata.fromCache);
  if (cache && !q.docs.length) return;
  const remote = {}; q.docs.forEach(d => { const x = d.data(); remote[d.id || x.id] = x; });
  let ch = false;
  for (const id in remote) {
    if (DEL.has(id)) continue;
    if (!EV[id]) { const x = remote[id]; EV[id] = { id, sid: x.sid, d: x.d, s: x.s, sur: x.sur, lv: (x.lv || []).slice(), note: x.note || '', tx: x.tx || '', sy: 1 }; ch = true; }
    else if (!EV[id].sy) { EV[id].sy = 1; ch = true; }
  }
  if (!cache) {
    for (const id in EV) if (!remote[id]) { if (EV[id].sy) { delete EV[id]; ch = true; } else pushEval(id); }
    SY.loaded.ev = true;
  }
  if (ch) { saveEV(); passive(); }
  if (allLoaded()) { clearTimeout(to); if (SY.state !== 'err') setSync('ok'); }
}
function push(m) {
  if (!SY.db || !SY.loaded[m]) return;
  clearTimeout(SY.tm[m]); SY.tm[m] = setTimeout(() => write(m), 1500);
}
async function write(m) {
  if (SY.busy[m]) { SY.again[m] = true; return; }
  SY.busy[m] = true;
  try {
    const data = m === 'stats' ? { days: ST.days, exam: ST.exam || null } : { items: P[m] || {} };
    await SY.db.doc(docPath(m)).set(JSON.parse(JSON.stringify(data)));
    if (SY.state !== 'ok' && allLoaded()) setSync('ok');
  } catch (e) { setSync(navigator.onLine === false ? 'net' : 'err'); }
  SY.busy[m] = false;
  if (SY.again[m]) { SY.again[m] = false; write(m); }
}
function flush() {
  if (!SY.db) return;
  DOCS.forEach(m => push(m));
  for (const id in EV) if (!EV[id].sy) pushEval(id);
}
window.addEventListener('online', () => { if (SY.db) { setSync(allLoaded() ? 'ok' : 'wait'); flush(); } });
window.addEventListener('offline', () => { if (SY.db || SY.state !== 'local') setSync('net'); });
async function pushEval(id) {
  if (!SY.db || !EV[id]) return;
  const { sy, ...x } = EV[id];
  try { await SY.db.doc(SY.base + '/lists/evals/' + id).set(JSON.parse(JSON.stringify(x))); if (EV[id]) { EV[id].sy = 1; saveEV(); } } catch (e) { setSync(navigator.onLine === false ? 'net' : 'err'); }
}
function delEval(id) {
  const was = EV[id]; delete EV[id]; DEL.add(id); saveEV(); ls.set('ra-del-v1', [...DEL]);
  if (SY.db && was) SY.db.doc(SY.base + '/lists/evals/' + id).delete().catch(() => {});
}

/* ---------- petits composants ---------- */
const bar = (p, c) => `<div class="bar"><i style="width:${Math.max(0, Math.min(100, p))}%;background:${c}"></i></div>`;
const mstyle = m => `--mc:${MAT[m] ? MAT[m].c : '#0b1b3a'}`;
const back = (href, label) => `<a class="back" href="${href}">← ${esc(label)}</a>`;
const epLabel = e => EP[e] ? EP[e].court : e;
const lastEval = sid => Object.values(EV).filter(e => e.sid === sid).sort((a, b) => b.d - a.d)[0];
const typeLbl = s => s.type === 'officiel' ? 'Annale ' + s.annee : s.type === 'blanc' ? 'Sujet blanc' : 'Tirage oral';
const hm = min => { const h = Math.floor(min / 60), m = Math.round(min % 60); return h ? h + ' h' + (m ? ' ' + String(m).padStart(2, '0') : '') : m + ' min'; };
const modes = f => `<div class="modes">
  <a class="pill" href="#fiche-${f.id}">Lire</a>
  <a class="pill" href="#fc-${f.id}">Flashcards <b>${(f.fc || []).length}</b></a>
  <a class="pill" href="#qcm-${f.id}">QCM <b>${(f.qcm || []).length}</b></a>
  <a class="pill" href="#trous-${f.id}">Trous <b>${(f.tr || []).length}</b></a>
  <a class="pill" href="#assoc-${f.id}">Associer</a></div>`;

/* ---------- vues ---------- */
let VIEW = '', KEY = null, TICK = null, SES = null, WL = null;
const PASSIVE = new Set(['home', 'mat', 'progres', 'sujets', 'fiche']);
function passive() { if (PASSIVE.has(VIEW)) route(true); }

function home() {
  VIEW = 'home';
  const g = stat(F), dl = daysLeft();
  const cards = MK.map(m => {
    const s = stat(fichesOf(m));
    return `<a class="mcard" href="#${m}" style="${mstyle(m)}">
      <span class="mc-ep">${esc(MAT[m].ep)}</span>
      <strong class="mc-nom">${esc(MAT[m].nom)}</strong>
      <span class="mc-n">${fichesOf(m).length} fiches · ${s.tot} éléments</span>
      <span class="mc-p"><b>${pct(s.m)} %</b> maîtrisé${s.due ? ` · ${s.due} à revoir` : ''}</span>
      ${bar(pct(s.m), '#fff')}</a>`;
  }).join('');
  const due = g.due, fresh = g.tot - g.seen;
  const ev = Object.values(EV).sort((a, b) => b.d - a.d);
  const last = ev[0];
  const days = []; for (let i = 13; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); days.push(ST.days[dk(d)] || 0); }
  const mx = Math.max(10, ...days);
  const tm = T && SI[T.sid] ? `<a class="run" href="#chrono-${T.sid}"><span>Chrono ${T.paused ? 'en pause' : 'en cours'}</span><strong>${esc(SI[T.sid].titre)}</strong><span>${clock(remaining(T))} restantes</span></a>` : '';
  app.innerHTML = `
  <section class="hero">
    <div class="wrap">
      <div class="hero-top">
        <div>
          <h1>Révision Agrégation</h1>
          <p class="sub">Économie et gestion · Option A, administration et ressources humaines · Session 2027</p>
        </div>
        <div class="count"><b>${dl > 0 ? 'J-' + dl : 'Jour J'}</b><span>avant les écrits<br><small>${examDate().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}, date à confirmer</small></span></div>
      </div>
      <div class="car-head"><h2>Tes matières</h2><div class="car-nav"><button class="icon" data-act="car" data-d="-1" aria-label="Matière précédente">‹</button><button class="icon" data-act="car" data-d="1" aria-label="Matière suivante">›</button></div></div>
    </div>
    <div class="car" id="car">${cards}</div>
  </section>
  <section class="wrap grid3">
    <article class="panel">
      <h2>Révision du jour</h2>
      <p class="big"><b>${due}</b> ${due > 1 ? 'éléments' : 'élément'} à revoir</p>
      <p class="mut">${fresh} jamais vus sur ${g.tot}. La série mélange flashcards, QCM et textes à trous, en priorité ce que tu oublies.</p>
      <a class="btn" href="#jour">Commencer une série de 20</a>
    </article>
    <article class="panel">
      <h2>Sujets & chrono</h2>
      ${tm}
      <p class="big"><b>${S.filter(s => s.type !== 'tirage').length}</b> sujets corrigés</p>
      <p class="mut">Annales 2025-2026 avec les attendus du jury, sujets blancs, tirages d'oral. ${last ? `Dernier : ${esc(SI[last.sid] ? SI[last.sid].titre : '')}, ${fr(last.s)}/${last.sur}.` : 'Chrono aux conditions de l’épreuve, corrigé, grille d’auto-évaluation.'}</p>
      <a class="btn" href="#sujets">Choisir un sujet</a>
    </article>
    <article class="panel">
      <h2>Progression</h2>
      <p class="big"><b>${pct(g.m)} %</b> maîtrisé · <b>${streak()}</b> j d'affilée</p>
      <div class="spark" aria-label="Activité des 14 derniers jours">${days.map(v => `<i style="height:${Math.max(4, v / mx * 100)}%" title="${v}"></i>`).join('')}</div>
      <a class="btn ghost" href="#progres">Voir le détail</a>
    </article>
  </section>`;
  const car = $('#car');
  car.addEventListener('keydown', e => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); carMove(e.key === 'ArrowRight' ? 1 : -1); } });
}
function carMove(d) { const car = $('#car'); if (!car) return; const c = car.querySelector('.mcard'); car.scrollBy({ left: d * (c ? c.offsetWidth + 14 : 280), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }

function mat(m) {
  VIEW = 'mat';
  const fs = fichesOf(m), s = stat(fs), i = MK.indexOf(m);
  const prev = MK[(i + MK.length - 1) % MK.length], next = MK[(i + 1) % MK.length];
  const suj = S.filter(x => EP[x.ep] && EP[x.ep].m === m && !x.simple);
  app.innerHTML = `
  <section class="band" style="${mstyle(m)}"><div class="wrap">
    ${back('#home', 'Accueil')}
    <h1>${esc(MAT[m].nom)}</h1>
    <p class="sub">${esc(MAT[m].ep)}</p>
    <div class="band-stats"><span><b>${pct(s.m)} %</b> maîtrisé</span><span><b>${s.seen}</b>/${s.tot} vus</span><span><b>${s.due}</b> à revoir</span></div>
    ${bar(pct(s.m), '#fff')}
    <div class="row"><a class="btn light" href="#mix-${m}">Série mélangée de la matière</a></div>
  </div></section>
  <section class="wrap">
    <div class="fgrid">${fs.map(f => { const t = stat([f]); return `
      <article class="fcard" style="${mstyle(m)}">
        <a class="fc-t" href="#fiche-${f.id}"><span class="code">${esc(f.id)}</span><strong>${md(f.t)}</strong></a>
        <p class="mut sm">${esc(f.ep || '')}</p>
        <div class="fc-m">${bar(pct(t.m), 'var(--mc)')}<span>${pct(t.m)} %${t.due ? ` · ${t.due} à revoir` : ''}</span></div>
        ${modes(f)}
      </article>`; }).join('')}</div>
    ${suj.length ? `<h2 class="h2">Sujets pour s'entraîner</h2><div class="slist">${suj.map(sujRow).join('')}</div>` : ''}
    <div class="pn"><a href="#${prev}">← ${esc(MAT[prev].nom)}</a><a href="#${next}">${esc(MAT[next].nom)} →</a></div>
  </section>`;
}

function fiche(id) {
  const f = FI[id]; if (!f) return home();
  VIEW = 'fiche';
  const fs = fichesOf(f.m), i = fs.indexOf(f), prev = fs[i - 1], next = fs[i + 1], t = stat([f]);
  app.innerHTML = `
  <section class="band" style="${mstyle(f.m)}"><div class="wrap">
    ${back('#' + f.m, MAT[f.m].nom)}
    <p class="code light">${esc(f.id)} · ${esc(f.ep || '')}</p>
    <h1>${md(f.t)}</h1>
    <div class="band-stats"><span><b>${pct(t.m)} %</b> maîtrisé</span><span><b>${t.seen}</b>/${t.tot} vus</span></div>
    <div class="row onband">${modes(f).replace('<a class="pill" href="#fiche-' + f.id + '">Lire</a>', '')}</div>
  </div></section>
  <article class="wrap read" style="${mstyle(f.m)}">
    ${f.intro ? `<p class="intro">${md(f.intro)}</p>` : ''}
    ${(f.sec || []).map(([h, l]) => `<section><h2>${md(h)}</h2><ul>${l.map(x => `<li>${md(x)}</li>`).join('')}</ul></section>`).join('')}
    <div class="endbox"><h2>Et maintenant, teste-toi</h2>${modes(f)}</div>
    <div class="pn">${prev ? `<a href="#fiche-${prev.id}">← ${esc(prev.id)} ${esc(plain(prev.t))}</a>` : '<span></span>'}${next ? `<a href="#fiche-${next.id}">${esc(next.id)} ${esc(plain(next.t))} →</a>` : ''}</div>
  </article>`;
}

/* ---------- séances (flashcards, QCM, trous, mix) ---------- */
function mkItem(f, type, i) {
  const it = { f, type, i, k: f.id + '-' + type + i, st: {} };
  if (type === 'q') it.o = shuffle(f.qcm[i][1].map((_, j) => j));
  if (type === 't') {
    const parts = f.tr[i].split(/\[([^\]]+)\]/);
    it.parts = parts; it.ans = parts.filter((_, j) => j % 2);
    const own = new Set(it.ans.map(nrm));
    let pool = [];
    f.tr.forEach((s, j) => { if (j !== i) (s.match(/\[([^\]]+)\]/g) || []).forEach(x => pool.push(x.slice(1, -1))); });
    if (pool.length < 2) F.filter(g => g.m === f.m && g !== f).forEach(g => (g.tr || []).forEach(s => (s.match(/\[([^\]]+)\]/g) || []).forEach(x => pool.push(x.slice(1, -1)))));
    pool = [...new Set(pool)].filter(x => !own.has(nrm(x)));
    it.bank = shuffle([...it.ans, ...shuffle(pool).slice(0, 2)]);
    it.st.fill = it.ans.map(() => null);
  }
  return it;
}
function poolOf(fs, types) {
  const r = [];
  fs.forEach(f => {
    if (types.includes('fc')) (f.fc || []).forEach((_, i) => r.push([f, 'fc', i]));
    if (types.includes('q')) (f.qcm || []).forEach((_, i) => r.push([f, 'q', i]));
    if (types.includes('t')) (f.tr || []).forEach((_, i) => r.push([f, 't', i]));
  });
  return r;
}
function smartPick(fs, n, types = ['fc', 'q', 't']) {
  const now = Date.now(), due = [], fresh = [], rest = [];
  poolOf(fs, types).forEach(x => { const o = (P[x[0].m] || {})[x[0].id + '-' + x[1] + x[2]]; if (!o) fresh.push(x); else if (isDue(o, now)) due.push([x, o.b]); else rest.push([x, o.b]); });
  const sel = [...shuffle(due).sort((a, b) => a[1] - b[1]).map(x => x[0]), ...shuffle(fresh), ...shuffle(rest).sort((a, b) => a[1] - b[1]).map(x => x[0])].slice(0, n);
  return shuffle(sel).map(x => mkItem(...x));
}
function startSession(o) { SES = { ...o, pos: 0, res: [] }; SES.q = o.build(); renderSes(); }
function study(mode, id) {
  const f = FI[id]; if (!f) return home();
  const type = mode === 'fc' ? 'fc' : mode === 'qcm' ? 'q' : 't';
  const name = mode === 'fc' ? 'Flashcards' : mode === 'qcm' ? 'QCM' : 'Texte à trous';
  startSession({ title: name + ' · ' + plain(f.t), m: f.m, back: '#fiche-' + f.id, backL: f.id + ' ' + plain(f.t),
    build: () => type === 'fc' ? smartPick([f], 99, ['fc']) : shuffle(poolOf([f], [type])).map(x => mkItem(...x)) });
}
function mix(m) {
  if (!MAT[m]) return home();
  startSession({ title: 'Série mélangée · ' + MAT[m].nom, m, back: '#' + m, backL: MAT[m].nom, build: () => smartPick(fichesOf(m), 20) });
}
function jour() { startSession({ title: 'Révision du jour', m: null, back: '#home', backL: 'Accueil', build: () => smartPick(F, 20) }); }

function renderSes() {
  VIEW = 'ses';
  const s = SES, it = s.q[s.pos];
  if (!it) return sesEnd();
  const m = it.f.m;
  const head = `<section class="band thin" style="${mstyle(s.m || m)}"><div class="wrap">
    ${back(s.back, s.backL)}
    <div class="ses-h"><h1>${esc(s.title)}</h1><span class="cnt">${s.pos + 1} / ${s.q.length}</span></div>
    ${bar(s.pos / s.q.length * 100, '#fff')}
  </div></section>`;
  const tag = `<p class="tag" style="${mstyle(m)}"><span>${esc(MAT[m].nom)}</span> ${esc(it.f.id)} · ${md(it.f.t)}</p>`;
  let body = '';
  if (it.type === 'fc') {
    const [q, a] = it.f.fc[it.i];
    body = `<div class="card fcq" style="${mstyle(m)}">${tag}<p class="q">${md(q)}</p>
      ${it.st.shown ? `<div class="ans">${md(a)}</div>` : ''}</div>
      ${it.st.shown ? `<div class="rate"><button class="r0" data-act="rate" data-g="0">À revoir<small>1</small></button><button class="r1" data-act="rate" data-g="1">Hésitant<small>2</small></button><button class="r2" data-act="rate" data-g="2">Su<small>3</small></button></div>`
        : `<button class="btn wide" data-act="show" style="${mstyle(m)}">Afficher la réponse <small>espace</small></button>`}`;
    KEY = e => { if (!it.st.shown && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); it.st.shown = 1; renderSes(); } else if (it.st.shown && '123'.includes(e.key)) grade(+e.key - 1); };
  } else if (it.type === 'q') {
    const [q, opts, ex] = it.f.qcm[it.i], p = it.st.pick;
    body = `<div class="card" style="${mstyle(m)}">${tag}<p class="q">${md(q)}</p>
      <div class="opts">${it.o.map((j, n) => `<button class="opt ${p != null ? (j === 0 ? 'ok' : j === p ? 'ko' : 'dim') : ''}" data-act="pick" data-j="${j}" ${p != null ? 'disabled' : ''}><span>${'ABCD'[n]}</span>${md(opts[j])}</button>`).join('')}</div>
      ${p != null ? `<div class="fb ${p === 0 ? 'ok' : 'ko'}"><strong>${p === 0 ? 'Exact.' : 'Raté.'}</strong> ${md(ex || '')}</div>` : ''}</div>
      ${p != null ? `<button class="btn wide" data-act="next" style="${mstyle(m)}">Continuer <small>entrée</small></button>` : ''}`;
    KEY = e => { if (p == null && '1234abcd'.includes(e.key.toLowerCase())) { const n = '1234'.includes(e.key) ? +e.key - 1 : 'abcd'.indexOf(e.key.toLowerCase()); if (it.o[n] != null) pick(it.o[n]); } else if (p != null && e.key === 'Enter') { e.preventDefault(); next(); } };
  } else {
    const st = it.st, chk = st.chk;
    let n = -1;
    const sent = it.parts.map((x, j) => {
      if (j % 2 === 0) return md(x);
      n++; const v = st.fill[n], w = v != null ? it.bank[v] : '';
      if (chk) { const good = nrm(w) === nrm(it.ans[n]); return `<span class="slot ${good ? 'ok' : 'ko'}">${esc(w || '…')}${good ? '' : ` <b>${esc(it.ans[n])}</b>`}</span>`; }
      return `<button class="slot ${v != null ? 'full' : ''}" data-act="unfill" data-n="${n}" aria-label="Trou ${n + 1}">${v != null ? esc(w) : '&nbsp;'}</button>`;
    }).join('');
    const used = new Set(st.fill.filter(v => v != null));
    const all = st.fill.every(v => v != null);
    body = `<div class="card" style="${mstyle(m)}">${tag}<p class="q trous">${sent}</p>
      ${chk ? `<div class="fb ${st.score === 2 ? 'ok' : 'ko'}"><strong>${st.score === 2 ? 'Parfait.' : st.score === 1 ? 'Presque.' : 'À revoir.'}</strong> ${st.nb}/${it.ans.length} trou${it.ans.length > 1 ? 's' : ''} juste${st.nb > 1 ? 's' : ''}.</div>`
        : `<div class="bank">${it.bank.map((w, j) => `<button class="chip" data-act="fill" data-j="${j}" ${used.has(j) ? 'disabled' : ''}>${esc(w)}</button>`).join('')}</div>`}</div>
      ${chk ? `<button class="btn wide" data-act="next" style="${mstyle(m)}">Continuer <small>entrée</small></button>`
        : `<div class="row"><button class="btn" data-act="check" style="${mstyle(m)}" ${all ? '' : 'disabled'}>Vérifier</button><button class="btn ghost" data-act="giveup" style="${mstyle(m)}">Je ne sais pas</button></div>`}`;
    KEY = e => { if (chk && e.key === 'Enter') { e.preventDefault(); next(); } else if (!chk && all && e.key === 'Enter') { e.preventDefault(); checkT(); } };
  }
  app.innerHTML = head + `<section class="wrap narrow ses">${body}</section>`;
}
function grade(g) { const it = SES.q[SES.pos]; rec(it.f.m, it.k, g); SES.res.push([it, g]); SES.pos++; renderSes(); }
function pick(j) { const it = SES.q[SES.pos]; if (it.st.pick != null) return; it.st.pick = j; rec(it.f.m, it.k, j === 0 ? 2 : 0); SES.res.push([it, j === 0 ? 2 : 0]); renderSes(); }
function next() { SES.pos++; renderSes(); window.scrollTo(0, 0); }
function checkT(giveup) {
  const it = SES.q[SES.pos], st = it.st;
  const nb = giveup ? 0 : it.ans.filter((a, n) => st.fill[n] != null && nrm(it.bank[st.fill[n]]) === nrm(a)).length;
  st.nb = nb; st.score = nb === it.ans.length ? 2 : nb > 0 ? 1 : 0; st.chk = 1;
  rec(it.f.m, it.k, st.score); SES.res.push([it, st.score]); renderSes();
}
function sesEnd() {
  KEY = null; VIEW = 'end';
  const s = SES, ok = s.res.filter(r => r[1] === 2).length, mid = s.res.filter(r => r[1] === 1).length, ko = s.res.filter(r => r[1] === 0);
  const qtext = it => it.type === 'fc' ? it.f.fc[it.i][0] : it.type === 'q' ? it.f.qcm[it.i][0] : it.f.tr[it.i].replace(/\[[^\]]+\]/g, '…');
  app.innerHTML = `<section class="band thin" style="${mstyle(s.m || 'concours')}"><div class="wrap">${back(s.back, s.backL)}<h1>${esc(s.title)}</h1></div></section>
  <section class="wrap narrow ses">
    <div class="card"><h2>Série terminée</h2>
      <div class="score3"><span class="s2"><b>${ok}</b>sus</span><span class="s1"><b>${mid}</b>hésitants</span><span class="s0"><b>${ko.length}</b>à revoir</span></div>
      ${ko.length ? `<h3>À retravailler</h3><ul class="miss">${ko.map(([it]) => `<li><a href="#fiche-${it.f.id}">${esc(it.f.id)}</a> ${md(qtext(it))}</li>`).join('')}</ul>` : '<p>Aucune erreur. Ces éléments reviendront plus tard, selon la répétition espacée.</p>'}
    </div>
    <div class="row">${ko.length ? '<button class="btn" data-act="redo">Refaire les erreurs</button>' : ''}<button class="btn ghost" data-act="again">Nouvelle série</button><a class="btn ghost" href="${s.back}">Retour</a></div>
  </section>`;
}

/* ---------- associer ---------- */
let AS = null;
function assoc(id) {
  const f = FI[id]; if (!f || !(f.as || []).length) return home();
  VIEW = 'assoc';
  if (!AS || AS.id !== id || AS.done) {
    const pm = P[f.m] || {};
    const idx = shuffle(f.as.map((_, i) => i)).sort((a, b) => ((pm[f.id + '-a' + a] || { b: -1 }).b) - ((pm[f.id + '-a' + b] || { b: -1 }).b)).slice(0, Math.min(5, f.as.length));
    AS = { id, idx: shuffle(idx), right: shuffle(idx), sel: null, done: false, ok: new Set(), err: new Set(), bad: null };
  }
  const a = AS;
  const side = (arr, s) => arr.map(i => `<button class="as ${a.ok.has(i) ? 'ok' : ''} ${a.sel && a.sel[0] === s && a.sel[1] === i ? 'sel' : ''} ${a.bad && a.bad.includes(s + i) ? 'ko' : ''}" data-act="as" data-s="${s}" data-i="${i}" ${a.ok.has(i) ? 'disabled' : ''}>${md(f.as[i][s === 'l' ? 0 : 1])}</button>`).join('');
  app.innerHTML = `<section class="band thin" style="${mstyle(f.m)}"><div class="wrap">${back('#fiche-' + f.id, f.id + ' ' + plain(f.t))}
    <div class="ses-h"><h1>Associer · ${md(f.t)}</h1><span class="cnt">${a.ok.size} / ${a.idx.length}</span></div>${bar(a.ok.size / a.idx.length * 100, '#fff')}</div></section>
  <section class="wrap ses" style="${mstyle(f.m)}">
    <p class="mut">Touche un élément à gauche, puis ce qui lui correspond à droite.</p>
    <div class="asg"><div>${side(a.idx, 'l')}</div><div>${side(a.right, 'r')}</div></div>
    ${a.done ? `<div class="fb ${a.err.size ? 'ko' : 'ok'}"><strong>${a.err.size ? a.err.size + ' erreur' + (a.err.size > 1 ? 's' : '') + '.' : 'Sans faute.'}</strong> Les paires ratées reviendront en priorité.</div>
      <div class="row"><button class="btn" data-act="asnew">Nouvelle série</button><a class="btn ghost" href="#fiche-${f.id}">Retour à la fiche</a></div>` : ''}
  </section>`;
}
function asClick(s, i) {
  const a = AS; if (a.done || a.ok.has(i)) return;
  a.bad = null;
  if (!a.sel || a.sel[0] === s) { a.sel = [s, i]; return assoc(a.id); }
  const [s0, i0] = a.sel; a.sel = null;
  if (i0 === i) a.ok.add(i);
  else { a.err.add(i0); a.err.add(i); a.bad = [s0 + i0, s + i]; }
  if (a.ok.size === a.idx.length) {
    a.done = true; const f = FI[a.id];
    a.idx.forEach(j => rec(f.m, f.id + '-a' + j, a.err.has(j) ? 0 : 2));
  }
  assoc(a.id);
}

/* ---------- recherche ---------- */
let QS = '';
function search() {
  VIEW = 'search';
  app.innerHTML = `<section class="band thin" style="--mc:#0b1b3a"><div class="wrap">${back('#home', 'Accueil')}<h1>Rechercher une notion</h1>
    <input id="q" type="search" placeholder="Auteur, article, notion… (ex. Mintzberg, L. 1134-1, Kuznets)" value="${esc(QS)}" autocomplete="off"></div></section>
    <section class="wrap" id="res"></section>`;
  const q = $('#q'); q.addEventListener('input', () => { QS = q.value; results(); }); q.focus(); results();
}
function results() {
  const r = $('#res'); const q = nrm(QS.trim());
  if (q.length < 2) { r.innerHTML = '<p class="mut">Tape au moins deux lettres. La recherche couvre toutes les fiches et les flashcards.</p>'; return; }
  const hits = [];
  F.forEach(f => {
    const txt = [[f.t, 'Titre'], [f.intro || '', 'Intro'], ...(f.sec || []).flatMap(([h, l]) => l.map(x => [x, plain(h)])), ...(f.fc || []).map(([a, b]) => [a + ' → ' + b, 'Flashcard'])];
    txt.forEach(([t, where]) => { const p = plain(t), i = nrm(p).indexOf(q); if (i >= 0) hits.push({ f, where, p, i }); });
  });
  const show = hits.slice(0, 60);
  r.innerHTML = `<p class="mut">${hits.length} résultat${hits.length > 1 ? 's' : ''}${hits.length > 60 ? ' (60 premiers)' : ''}</p>` + show.map(h => {
    const a = Math.max(0, h.i - 70), b = Math.min(h.p.length, h.i + q.length + 110);
    const snip = (a ? '…' : '') + esc(h.p.slice(a, h.i)) + '<mark>' + esc(h.p.slice(h.i, h.i + q.length)) + '</mark>' + esc(h.p.slice(h.i + q.length, b)) + (b < h.p.length ? '…' : '');
    return `<a class="hit" href="#fiche-${h.f.id}" style="${mstyle(h.f.m)}"><span class="tag"><span>${esc(MAT[h.f.m].nom)}</span> ${esc(h.f.id)} · ${esc(plain(h.f.t))} · ${esc(h.where)}</span><span>${snip}</span></a>`;
  }).join('');
}

/* ---------- sujets ---------- */
let SF = 'all';
const SFL = [['all', 'Tous'], ['E1', 'É1 management'], ['E2D', 'É2 droit'], ['E2E', 'É2 économie'], ['E3', 'É3 cas RH'], ['oral', 'Oraux']];
function sujRow(s) {
  const e = EP[s.ep], l = lastEval(s.id);
  return `<a class="srow" href="#sujet-${s.id}" style="${mstyle(e.m)}">
    <span class="badge">${esc(s.simple ? 'Entretien' : e.court)}</span>
    <span class="st"><strong>${esc(s.titre)}</strong><small>${esc(typeLbl(s))}${s.simple ? '' : ' · ' + hm(e.duree)}</small></span>
    <span class="sc">${l ? `<b>${fr(l.s)}</b>/${l.sur}` : ''}</span></a>`;
}
function sujets() {
  VIEW = 'sujets';
  const groups = [['E1'], ['E2D'], ['E2E'], ['E3'], ['O1', 'O2', 'O3']];
  const list = SF === 'all' ? groups : SF === 'oral' ? [['O1', 'O2', 'O3']] : [[SF]];
  app.innerHTML = `<section class="band" style="--mc:#0b1b3a"><div class="wrap">${back('#home', 'Accueil')}
    <h1>Sujets & entraînement</h1>
    <p class="sub">Écrits : É1 dissertation de management (5 h), É2 composition droit + économie (5 h, deux dossiers), É3 étude de cas option A (5 h). Oraux : 4 h de préparation, 30 min d'exposé, 30 min d'entretien. Chaque sujet a son chrono avec les étapes conseillées, un corrigé et une grille d'auto-évaluation.</p>
    <div class="chips">${SFL.map(([k, l]) => `<button class="fchip ${SF === k ? 'on' : ''}" data-act="sf" data-k="${k}" aria-pressed="${SF === k}">${l}</button>`).join('')}</div>
  </div></section>
  <section class="wrap">${list.map(g => {
    const ss = S.filter(s => g.includes(s.ep));
    const t = g.length > 1 ? 'Oraux · tirages 2026' : EP[g[0]].nom;
    return `<h2 class="h2">${esc(t)}</h2><div class="slist">${ss.map(sujRow).join('')}</div>`;
  }).join('')}
  <p class="mut sm note">Les annales et attendus viennent des sujets et rapports du jury publiés sur devenirenseignant.gouv.fr. Les sujets blancs et certains plans sont des propositions : c'est indiqué sur chaque corrigé.</p></section>`;
}
const tirKey = id => 'ra-tir-' + id;
function sujet(id) {
  const s = SI[id]; if (!s) return sujets();
  VIEW = 'sujet';
  const e = EP[s.ep], tir = ls.get(tirKey(id), null);
  app.innerHTML = `<section class="band" style="${mstyle(e.m)}"><div class="wrap">${back('#sujets', 'Sujets')}
    <p class="code light">${esc(typeLbl(s))} · ${esc(s.simple ? 'Entretien avec le jury' : e.nom)}</p>
    <h1>${esc(s.titre)}</h1>
    ${s.simple ? '' : `<p class="sub">Durée : ${hm(e.duree)}${e.oral ? ' (préparation 4 h, exposé 30 min, entretien 30 min)' : ''} · noté sur ${e.sur || 20}</p>
    <div class="row"><a class="btn light" href="#chrono-${s.id}">${T && T.sid === s.id ? 'Reprendre le chrono' : 'Lancer le chrono'}</a><a class="btn onband" href="#grille-${s.id}">M'auto-évaluer</a></div>`}
  </div></section>
  <section class="wrap narrow read" style="${mstyle(e.m)}">
    ${s.liste ? `<div class="card tirage"><h2>${s.simple ? 'Situation tirée au sort' : 'Sujet tiré au sort'}</h2>
      ${tir ? `<p class="drawn">${esc(tir.s)}</p>${tir.n ? `<p class="mut">Niveau imposé : ${esc(tir.n)}</p>` : ''}` : '<p class="mut">Comme le jour de l\'oral : un tirage parmi les sujets donnés en 2026.</p>'}
      <button class="btn" data-act="tirer" data-id="${s.id}">${tir ? 'Tirer un autre sujet' : 'Tirer au sort'}</button>
      <details><summary>Voir toute la liste (${s.liste.length})</summary><ul>${s.liste.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details></div>` : ''}
    ${s.enonce ? `<div class="card enonce"><h2>Énoncé</h2>${s.enonce.map(p => `<p>${md(p)}</p>`).join('')}
      ${s.pdf ? `<p><a href="${esc(s.pdf)}" target="_blank" rel="noopener">Sujet officiel complet avec les annexes (PDF) ↗</a></p>` : ''}</div>` : ''}
    ${s.simple ? '' : `<div class="card"><h2>Gestion du temps conseillée</h2><ol class="phases">${phaseRows(e.phases)}</ol></div>`}
    <details class="corr"><summary>${s.type === 'tirage' ? 'Méthode et attendus du jury' : 'Corrigé et plan détaillé'}<small>${s.type === 'tirage' ? '' : 'à ouvrir après ton entraînement'}</small></summary>
      <p class="src">${esc(s.source || '')}</p>
      ${s.corrige.map(([h, l]) => `<section><h2>${md(h)}</h2><ul>${l.map(x => `<li>${md(x)}</li>`).join('')}</ul></section>`).join('')}
    </details>
    ${s.simple ? '' : `<div class="card"><h2>Grille d'auto-évaluation</h2><ul class="crit">${e.grille.map(([c, p]) => `<li><span>${esc(c)}</span><b>${fr(p)} pt${p > 1 ? 's' : ''}</b></li>`).join('')}</ul><a class="btn" href="#grille-${s.id}">M'auto-évaluer</a></div>`}
  </section>`;
}
function phaseRows(ph, cur = -1) {
  let c = 0;
  return ph.map(([l, m], i) => { const a = c; c += m; return `<li class="${i < cur ? 'done' : i === cur ? 'cur' : ''}"><span class="pt">${hm2(a)} → ${hm2(c)}</span><span>${esc(l)}</span><b>${hm(m)}</b></li>`; }).join('');
}
const hm2 = min => Math.floor(min / 60) + ' h ' + String(min % 60).padStart(2, '0');

/* ---------- chrono ---------- */
const durOf = t => EP[SI[t.sid].ep].duree * 60000;
const elapsed = t => ((t.paused || Date.now()) - t.start - (t.pz || 0));
const remaining = t => Math.max(0, durOf(t) - elapsed(t));
const clock = ms => { const s = Math.ceil(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return h + ':' + String(m).padStart(2, '0') + ':' + String(x).padStart(2, '0'); };
let AC = null, LASTPH = null;
function beep() {
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.25].forEach(d => { const o = AC.createOscillator(), g = AC.createGain(); o.frequency.value = 880; g.gain.setValueAtTime(0.15, AC.currentTime + d); g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + d + 0.2); o.connect(g).connect(AC.destination); o.start(AC.currentTime + d); o.stop(AC.currentTime + d + 0.22); });
  } catch (e) {}
  try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (e) {}
}
async function wake(on) {
  try {
    if (on && !WL && navigator.wakeLock) WL = await navigator.wakeLock.request('screen');
    if (!on && WL) { await WL.release(); WL = null; }
  } catch (e) { WL = null; }
}
function chrono(id) {
  const s = SI[id]; if (!s || s.simple) return sujets();
  VIEW = 'chrono';
  const e = EP[s.ep], mine = T && T.sid === id, other = T && T.sid !== id && SI[T.sid];
  const tir = ls.get(tirKey(id), null);
  app.innerHTML = `<section class="band" style="${mstyle(e.m)}"><div class="wrap">${back('#sujet-' + id, s.titre)}
    <p class="code light">${esc(e.nom)} · ${hm(e.duree)}</p><h1>${esc(s.titre)}</h1>
    ${tir ? `<p class="sub">Sujet tiré : <strong>${esc(tir.s)}</strong>${tir.n ? ' · ' + esc(tir.n) : ''}</p>` : ''}
    <div id="clock" class="clock"></div>
    <div id="ctl" class="row"></div>
  </div></section>
  <section class="wrap narrow read" style="${mstyle(e.m)}">
    <div class="card"><h2>Étapes</h2><ol class="phases" id="phl"></ol></div>
    ${s.enonce ? `<details class="card"><summary>Relire l'énoncé</summary>${s.enonce.map(p => `<p>${md(p)}</p>`).join('')}${s.pdf ? `<p><a href="${esc(s.pdf)}" target="_blank" rel="noopener">Sujet officiel (PDF) ↗</a></p>` : ''}</details>` : ''}
    <p class="mut sm">Le chrono continue même si tu fermes l'application : il est gardé sur cet appareil. Un signal sonore marque chaque nouvelle étape quand l'écran est ouvert.</p>
  </section>`;
  const ctl = () => {
    const c = $('#ctl'); if (!c) return;
    const done = T && T.sid === id && remaining(T) <= 0;
    c.innerHTML = !T || T.sid !== id
      ? (other ? `<p class="warn">Un chrono tourne déjà pour « ${esc(SI[T.sid].titre)} ». Le démarrer ici l'arrêtera.</p><a class="btn onband" href="#chrono-${T.sid}">Revenir à l'autre</a>` : '') + `<button class="btn light" data-act="tstart" data-id="${id}">Démarrer l'épreuve</button>`
      : done ? `<a class="btn light" href="#grille-${id}">Temps écoulé : m'auto-évaluer</a><button class="btn onband" data-act="tstop">Effacer le chrono</button>`
      : (T.paused ? `<button class="btn light" data-act="tres">Reprendre</button>` : `<button class="btn light" data-act="tpause">Pause</button>`) + `<button class="btn onband" data-act="tend">Terminer et m'évaluer</button>`;
  };
  const draw = () => {
    const el = $('#clock'); if (!el) return;
    const t = T && T.sid === id ? T : null;
    const el2 = t ? elapsed(t) / 60000 : 0, rem = t ? remaining(t) : e.duree * 60000;
    let c = 0, cur = -1, phRem = 0;
    e.phases.forEach(([l, m], i) => { if (cur < 0 && el2 < c + m) { cur = i; phRem = (c + m - el2) * 60000; } c += m; });
    if (!t) cur = -1;
    if (t && rem <= 0) cur = e.phases.length;
    el.innerHTML = `<div class="big-clock" role="timer">${clock(rem)}</div>
      <p class="ph-now">${!t ? 'Prêt·e ? Le chrono démarre quand tu cliques.' : rem <= 0 ? 'Temps écoulé. Pose le stylo.' : `<strong>${esc(e.phases[cur][0])}</strong> · encore ${clock(phRem)}${t.paused ? ' · en pause' : ''}`}</p>
      <div class="segs">${e.phases.map(([l, m], i) => `<i style="flex:${m}" class="${i < cur ? 'done' : i === cur ? 'cur' : ''}" title="${esc(l)}"></i>`).join('')}</div>`;
    $('#phl').innerHTML = phaseRows(e.phases, cur);
    if (t && !t.paused && LASTPH !== null && cur !== LASTPH) { beep(); ctl(); }
    LASTPH = t ? cur : null;
  };
  CHR = { ctl, draw };
  LASTPH = null; ctl(); draw();
  TICK = setInterval(draw, 1000);
  if (T && T.sid === id && !T.paused) wake(true);
}
let CHR = null;
function tAct(a, id) {
  if (a === 'tstart') { T = { sid: id, start: Date.now(), paused: null, pz: 0 }; beep(); wake(true); }
  if (a === 'tpause' && T && !T.paused) { T.paused = Date.now(); wake(false); }
  if (a === 'tres' && T && T.paused) { T.pz += Date.now() - T.paused; T.paused = null; wake(true); }
  if (a === 'tend' || a === 'tstop') { const sid = T && T.sid; T = null; saveT(); wake(false); if (a === 'tend') { location.hash = '#grille-' + sid; return; } }
  saveT(); LASTPH = null; if (CHR) { CHR.ctl(); CHR.draw(); }
}

/* ---------- grille ---------- */
let GR = null;
const LV = [['Absent', 0], ['Insuffisant', 1 / 3], ['Correct', 2 / 3], ['Maîtrisé', 1]];
function grille(id) {
  const s = SI[id]; if (!s || s.simple) return sujets();
  VIEW = 'grille';
  const e = EP[s.ep], sur = e.sur || 20;
  if (!GR || GR.id !== id) GR = { id, lv: e.grille.map(() => null), note: '', saved: null };
  const g = GR, sc = e.grille.reduce((a, [c, p], i) => a + (g.lv[i] != null ? p * LV[g.lv[i]][1] : 0), 0);
  const all = g.lv.every(v => v != null), tir = ls.get(tirKey(id), null);
  const weak = e.grille.filter((_, i) => g.lv[i] != null && g.lv[i] < 2).map(c => c[0]);
  app.innerHTML = `<section class="band" style="${mstyle(e.m)}"><div class="wrap">${back('#sujet-' + id, s.titre)}
    <p class="code light">Auto-évaluation · ${esc(e.nom)}</p><h1>${esc(s.titre)}</h1>
    ${tir && s.liste ? `<p class="sub">${esc(tir.s)}</p>` : ''}
    <p class="gscore"><b>${fr(sc)}</b> / ${sur}</p></div></section>
  <section class="wrap narrow" style="${mstyle(e.m)}">
    ${g.saved ? `<div class="fb ok"><strong>Enregistré : ${fr(g.saved)}/${sur}.</strong> Retrouve l'historique dans ta progression. <a href="#progres">Voir ma progression</a></div>` : ''}
    <p class="mut">Compare ta copie au corrigé, puis situe-toi honnêtement sur chaque critère. Le barème est indicatif : il reprend les attentes des rapports du jury.</p>
    ${e.grille.map(([c, p], i) => `<fieldset class="crit-f"><legend>${esc(c)} <b>${fr(p)} pt${p > 1 ? 's' : ''}</b></legend>
      <div class="seg">${LV.map(([l], j) => `<button data-act="lv" data-i="${i}" data-j="${j}" class="${g.lv[i] === j ? 'on l' + j : ''}" aria-pressed="${g.lv[i] === j}">${l}</button>`).join('')}</div></fieldset>`).join('')}
    <label class="lab" for="gnote">Notes pour la prochaine fois</label>
    <textarea id="gnote" rows="3" placeholder="Ce qui a manqué, références à revoir…">${esc(g.note)}</textarea>
    ${weak.length ? `<div class="card"><h3>À travailler en priorité</h3><ul>${weak.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}
    <div class="row"><button class="btn" data-act="gsave" ${all ? '' : 'disabled'}>${all ? 'Enregistrer ' + fr(sc) + '/' + sur : 'Note chaque critère pour enregistrer'}</button><details class="corr inline"><summary>Revoir le corrigé</summary>${s.corrige.map(([h, l]) => `<section><h2>${md(h)}</h2><ul>${l.map(x => `<li>${md(x)}</li>`).join('')}</ul></section>`).join('')}</details></div>
  </section>`;
  $('#gnote').addEventListener('input', ev => { g.note = ev.target.value; });
}
function gsave() {
  const g = GR, s = SI[g.id], e = EP[s.ep];
  const sc = Math.round(e.grille.reduce((a, [c, p], i) => a + p * LV[g.lv[i]][1], 0) * 10) / 10;
  const tir = ls.get(tirKey(g.id), null);
  const id = 'ev' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  EV[id] = { id, sid: g.id, d: Date.now(), s: sc, sur: e.sur || 20, lv: g.lv.slice(), note: g.note || '', tx: tir && s.liste ? tir.s : '' };
  saveEV(); pushEval(id);
  const d = dk(Date.now()); ST.days[d] = (ST.days[d] || 0) + 1; saveST(); push('stats');
  GR = { id: g.id, lv: e.grille.map(() => null), note: '', saved: sc };
  grille(g.id); window.scrollTo(0, 0);
}

/* ---------- sauvegarde ---------- */
const HOSTED = !!(window.claude && window.claude.use);
let BKMSG = null;
if (!HOSTED) { try { navigator.storage && navigator.storage.persist && navigator.storage.persist().catch(() => {}); } catch (e) {} }
async function exportBk() {
  const name = 'revision-agreg-sauvegarde-' + dk(Date.now()) + '.json';
  const blob = new Blob([JSON.stringify({ app: 'revision-agreg', v: 1, d: Date.now(), P, ST, EV })], { type: 'application/json' });
  const done = () => { ls.set('ra-bk', Date.now()); BKMSG = ['ok', 'Sauvegarde créée. Range-la dans Fichiers ou iCloud Drive.']; progres(); };
  try {
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: 'Sauvegarde Révision Agrégation' }); return done(); }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); done();
}
function importBk(file) {
  const r = new FileReader();
  r.onload = () => {
    try { const x = JSON.parse(r.result); if (!x || x.app !== 'revision-agreg') throw 0; mergeBk(x); BKMSG = ['ok', 'Sauvegarde restaurée : elle a été fusionnée avec ta progression actuelle.']; }
    catch (e) { BKMSG = ['ko', 'Ce fichier n’est pas une sauvegarde de Révision Agrégation.']; }
    progres();
  };
  r.readAsText(file);
}
function mergeBk(x) {
  for (const m in (x.P || {})) {
    if (!MAT[m]) continue; const pm = P[m] || (P[m] = {});
    for (const k in x.P[m]) { const o = x.P[m][k]; if (o && typeof o.t === 'number' && (!pm[k] || o.t > pm[k].t)) pm[k] = { b: Math.min(5, Math.max(0, +o.b || 0)), t: o.t, n: +o.n || 0, ok: +o.ok || 0 }; }
  }
  const d = (x.ST && x.ST.days) || {};
  for (const k in d) if (/^\d{4}-\d\d-\d\d$/.test(k) && (ST.days[k] || 0) < +d[k]) ST.days[k] = +d[k];
  const ex = x.ST && x.ST.exam;
  if (ex && /^\d{4}-\d\d-\d\d$/.test(ex.d) && (!ST.exam || ex.t > ST.exam.t)) ST.exam = { d: ex.d, t: +ex.t };
  for (const id in (x.EV || {})) { const e = x.EV[id]; if (!EV[id] && !DEL.has(id) && e && SI[e.sid]) EV[id] = { id, sid: e.sid, d: +e.d, s: +e.s, sur: +e.sur, lv: Array.isArray(e.lv) ? e.lv.slice() : [], note: String(e.note || ''), tx: String(e.tx || '') }; }
  saveP(); saveST(); saveEV(); flush();
}

/* ---------- progression ---------- */
let DELC = null;
function progres() {
  VIEW = 'progres';
  const g = stat(F), ev = Object.values(EV).sort((a, b) => b.d - a.d);
  const days = []; for (let i = 27; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); days.push([d, ST.days[dk(d)] || 0]); }
  const mx = Math.max(10, ...days.map(x => x[1]));
  const byEp = {}; ev.forEach(e => { const s = SI[e.sid]; if (!s) return; const k = s.ep; (byEp[k] = byEp[k] || []).push(e.s / e.sur * 20); });
  app.innerHTML = `<section class="band" style="--mc:#0b1b3a"><div class="wrap">${back('#home', 'Accueil')}
    <h1>Ta progression</h1>
    <div class="kpis"><div><b>${pct(g.m)} %</b><span>maîtrise globale</span></div><div><b>${g.seen}</b><span>éléments vus sur ${g.tot}</span></div><div><b>${streak()}</b><span>jours d'affilée</span></div><div><b>${ev.length}</b><span>sujets auto-évalués</span></div></div>
    <p class="sub sync-note">${SY.state === 'ok' ? 'Enregistrée sur ton compte : la même progression sur ton téléphone et ton ordinateur.' : SY.state === 'local' ? (HOSTED ? 'Enregistrée dans ce navigateur seulement.' : 'Enregistrée sur cet appareil, utilisable sans connexion. Pense à faire une sauvegarde de temps en temps (en bas de page).') : SY.state === 'net' ? 'Hors ligne : tout ce que tu fais est gardé sur ce téléphone et sera envoyé sur ton compte au retour du réseau.' : 'Gardée sur cet appareil en attendant la synchronisation.'}</p>
  </div></section>
  <section class="wrap">
    <h2 class="h2">Activité sur 4 semaines</h2>
    <div class="act">${days.map(([d, v]) => `<div title="${d.toLocaleDateString('fr-FR')} : ${v}"><i style="height:${v ? Math.max(6, v / mx * 100) : 0}%"></i><span>${d.getDate() === 1 || d.getDay() === 1 ? d.getDate() : ''}</span></div>`).join('')}</div>
    <p class="mut sm">Questions et cartes travaillées par jour. Maîtrise : une carte compte pour 100 % après 4 bonnes réponses espacées.</p>
    <h2 class="h2">Par matière</h2>
    ${MK.map(m => { const s = stat(fichesOf(m)); return `<details class="pm" style="${mstyle(m)}"><summary><span class="pm-n">${esc(MAT[m].nom)}</span>${bar(pct(s.m), 'var(--mc)')}<span class="pm-v"><b>${pct(s.m)} %</b> · ${s.seen}/${s.tot} vus${s.due ? ' · ' + s.due + ' à revoir' : ''}</span></summary>
      <div class="pm-l">${fichesOf(m).map(f => { const t = stat([f]); return `<a href="#fiche-${f.id}"><span>${esc(f.id)} ${esc(plain(f.t))}</span>${bar(pct(t.m), 'var(--mc)')}<b>${pct(t.m)} %</b></a>`; }).join('')}</div></details>`; }).join('')}
    <h2 class="h2">Sujets auto-évalués</h2>
    ${Object.keys(byEp).length ? `<div class="avg">${Object.entries(byEp).map(([k, a]) => `<div style="${mstyle(EP[k].m)}"><span>${esc(EP[k].court)}</span><b>${fr(a.reduce((x, y) => x + y, 0) / a.length)}</b><small>/20 en moyenne · ${a.length} essai${a.length > 1 ? 's' : ''}</small></div>`).join('')}</div>` : ''}
    ${ev.length ? `<div class="hist">${ev.map(e => { const s = SI[e.sid]; return `<div class="hrow" style="${mstyle(s ? EP[s.ep].m : 'concours')}">
      <span class="badge">${esc(s ? (s.simple ? 'Entretien' : EP[s.ep].court) : '?')}</span>
      <span class="st"><strong>${esc(s ? s.titre : e.sid)}</strong><small>${fdate(e.d)}${e.tx ? ' · ' + esc(e.tx) : ''}${e.note ? ' · ' + esc(e.note) : ''}</small></span>
      <span class="sc"><b>${fr(e.s)}</b>/${e.sur}</span>
      <button class="del" data-act="del" data-id="${esc(e.id)}">${DELC === e.id ? 'Confirmer' : 'Supprimer'}</button></div>`; }).join('')}</div>` : '<p class="mut">Aucun sujet évalué pour l\'instant. Lance un chrono depuis <a href="#sujets">Sujets</a>, puis remplis la grille.</p>'}
    <h2 class="h2">Réglages</h2>
    <div class="card set"><label class="lab" for="exam">Date du premier écrit (pour le compte à rebours)</label>
      <input id="exam" type="date" value="${esc((ST.exam && ST.exam.d) || EXAM0)}">
      <p class="mut sm">Vérifie-la dans le calendrier officiel des concours dès sa publication.</p></div>
    <div class="card set" style="--mc:#0b1b3a"><h3>Sauvegarde</h3>
      <p class="mut sm">${HOSTED ? 'Tu peux importer ici une sauvegarde faite depuis la version iPhone hors ligne : elle sera fusionnée puis synchronisée sur ton compte.' : 'Ta progression est gardée sur cet appareil. Fais une sauvegarde de temps en temps : elle te permet de la récupérer, ou de la transférer sur un autre appareil.'}${ls.get('ra-bk', 0) ? ' Dernière sauvegarde : ' + fdate(ls.get('ra-bk', 0)) + '.' : ''}</p>
      <div class="row">${HOSTED ? '' : '<button class="btn" data-act="bkexp">Sauvegarder ma progression</button>'}<label class="btn ghost" for="bkimp" tabindex="0">Restaurer une sauvegarde</label><input id="bkimp" type="file" accept=".json,application/json" hidden></div>
      ${BKMSG ? `<p class="fb ${BKMSG[0]}">${esc(BKMSG[1])}</p>` : ''}</div>
  </section>`;
  $('#bkimp').addEventListener('change', ev => { const f = ev.target.files && ev.target.files[0]; if (f) importBk(f); });
  $('#exam').addEventListener('change', ev => { const v = ev.target.value; if (/^\d{4}-\d{2}-\d{2}$/.test(v)) { ST.exam = { d: v, t: Date.now() }; saveST(); push('stats'); } });
}

/* ---------- routeur ---------- */
const R = [
  [/^(home)?$/, () => home()],
  [/^(management|droit|economie|option-a|concours)$/, m => mat(m[1])],
  [/^fiche-(\w+)$/, m => fiche(m[1])],
  [/^(fc|qcm|trous)-(\w+)$/, m => study(m[1], m[2])],
  [/^assoc-(\w+)$/, m => { AS = null; assoc(m[1]); }],
  [/^mix-([\w-]+)$/, m => mix(m[1])],
  [/^jour$/, () => jour()],
  [/^recherche$/, () => search()],
  [/^sujets$/, () => sujets()],
  [/^sujet-([\w-]+)$/, m => sujet(m[1])],
  [/^chrono-([\w-]+)$/, m => chrono(m[1])],
  [/^grille-([\w-]+)$/, m => { if (GR && GR.id !== m[1]) GR = null; grille(m[1]); }],
  [/^progres$/, () => progres()]
];
function route(keep) {
  const h = decodeURIComponent(location.hash.slice(1));
  clearInterval(TICK); TICK = null; KEY = null; CHR = null;
  if (!h.startsWith('chrono-')) wake(false);
  const y = window.scrollY;
  for (const [re, fn] of R) { const m = h.match(re); if (m) { fn(m); break; } }
  if (!R.some(([re]) => re.test(h))) home();
  if (keep === true) window.scrollTo(0, y); else window.scrollTo(0, 0);
  const sec = /^(home)?$|^(management|droit|economie|option-a|concours)$|^fiche|^assoc|^fc-|^qcm-|^trous-|^mix-/.test(h) ? 'home' : /^jour/.test(h) ? 'jour' : /^suj|^chrono|^grille/.test(h) ? 'sujets' : h;
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('on', a.dataset.nav === sec));
}
window.addEventListener('hashchange', () => route());

/* ---------- événements ---------- */
app.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act, d = b.dataset;
  if (a === 'car') carMove(+d.d);
  else if (a === 'show') { SES.q[SES.pos].st.shown = 1; renderSes(); }
  else if (a === 'rate') grade(+d.g);
  else if (a === 'pick') pick(+d.j);
  else if (a === 'next') next();
  else if (a === 'fill') { const st = SES.q[SES.pos].st, n = st.fill.indexOf(null); if (n >= 0) { st.fill[n] = +d.j; renderSes(); } }
  else if (a === 'unfill') { const st = SES.q[SES.pos].st; st.fill[+d.n] = null; renderSes(); }
  else if (a === 'check') checkT();
  else if (a === 'giveup') checkT(true);
  else if (a === 'redo') { const ko = SES.res.filter(r => r[1] === 0).map(r => mkItem(r[0].f, r[0].type, r[0].i)); startSession({ ...SES, title: SES.title.replace(/^(Erreurs · )?/, 'Erreurs · '), build: () => shuffle(ko) }); }
  else if (a === 'again') startSession(SES);
  else if (a === 'as') asClick(d.s, +d.i);
  else if (a === 'asnew') { AS.done = true; assoc(AS.id); }
  else if (a === 'sf') { SF = d.k; sujets(); }
  else if (a === 'tirer') { const s = SI[d.id]; const x = { s: s.liste[Math.floor(Math.random() * s.liste.length)], n: s.niveaux ? s.niveaux[Math.floor(Math.random() * s.niveaux.length)] : '' }; ls.set(tirKey(d.id), x); sujet(d.id); }
  else if (/^t(start|pause|res|end|stop)$/.test(a)) tAct(a, d.id);
  else if (a === 'lv') { GR.lv[+d.i] = +d.j; GR.saved = null; const y = window.scrollY; grille(GR.id); window.scrollTo(0, y); }
  else if (a === 'gsave') gsave();
  else if (a === 'bkexp') exportBk();
  else if (a === 'del') { if (DELC === d.id) { DELC = null; delEval(d.id); } else DELC = d.id; const y = window.scrollY; progres(); window.scrollTo(0, y); }
});
document.addEventListener('keydown', e => {
  if (e.target.closest('input,textarea,select') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.closest('button,a') && (e.key === ' ' || e.key === 'Enter')) return;
  if (KEY) KEY(e);
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && VIEW === 'chrono' && T && !T.paused) wake(true); });

route();
initSync();
}
