'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const pd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const monday = d => addDays(d, -((d.getDay() + 6) % 7));
const fr = (d, o) => d.toLocaleDateString('fr-FR', o || { day: 'numeric', month: 'short' });
const F = Calc.fmt;
const snap = ids => ({ ev: ids.map(id => [id, events.find(e => e.id === id) || null]), recups: { ...recups }, dayPause: { ...dayPause } });
const restOf = k => (restCache = restCache || Object.fromEntries(Calc.rests(events).map(r => [r.date, r])))[k];
const opts = () => ({ normal: settings.normal * 60, pause: settings.pause, from: settings.from * 60, to: settings.to * 60, dayPause });
const THEMES = { violet: 'Violet', aurore: 'Aurore', neon: 'Néon', cloud: 'Cloud', cobalt: 'Cobalt', sunset: 'Sunset', vice: 'Vice (GTA)', auto: 'Auto' };
const TCOL = { violet: ['#4c2a85', '#b98cf5'], aurore: ['#13224f', '#3ef0d0'], neon: ['#1c230e', '#c6ff2e'], cloud: ['#2b2d42', '#ff6b4a'], cobalt: ['#2434e0', '#ff4d8d'], sunset: ['#d6336c', '#ff922b'], vice: ['#ff4f81', '#7b2ff7'], auto: ['#f0eee9', '#13224f'] };
const SW = k => `linear-gradient(135deg, ${TCOL[k][0]} 50%, ${TCOL[k][1]} 50%)`;
const VIEWS = { auj: 'Aujourd’hui', jour: 'Jour', semaine: 'Semaine', mois: 'Mois', annee: 'Année', bilan: 'Bilan', todo: 'À compléter', data: 'Données' };
let bscope = localStorage.getItem('bscope') || 'mois';
const unit = () => (view === 'bilan' ? bscope : view);
const dlg = $('#dlg');
const DEF = { normal: 7, pause: 60, from: 12, to: 14, week: 35, prep: 0, otMax: 220 };
let settings = { ...DEF }, dayPause = {}, recups = {}, undoSt = null;
let animKind = '', dtab = localStorage.getItem('dtab') || 'backup', templates = [], bRange = ['', ''], restCache = null, tags = [], entities = [], rooms = [], tagFilter = new Set(), bfilter = '', bgroup = 'total';
let db, events = [], view = 'mois', cur = new Date(), sel = iso(new Date()), q = '', editing = null, pending = null;

/* ---------- Stockage local (IndexedDB) ---------- */
const open = () => new Promise((ok, ko) => {
  const r = indexedDB.open('agenda-evenements', 2);
  r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('events')) d.createObjectStore('events', { keyPath: 'id' }); if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'key' }); };
  r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
});
const tx = (mode, fn, st = 'events') => new Promise((ok, ko) => {
  const t = db.transaction(st, mode), r = fn(t.objectStore(st));
  t.oncomplete = () => ok(r && r.result); t.onerror = () => ko(t.error); t.onabort = () => ko(t.error);
});
const load = async () => {
  restCache = null; events = await tx('readonly', s => s.getAll());
  for (const m of await tx('readonly', s => s.getAll(), 'meta')) { if (m.key === 'settings') settings = { ...DEF, ...m.value }; if (m.key === 'dayPause') dayPause = m.value || {}; if (m.key === 'tags') tags = m.value || []; if (m.key === 'entities') entities = m.value || []; if (m.key === 'rooms') rooms = m.value || []; if (m.key === 'templates') templates = m.value || []; if (m.key === 'recups') recups = m.value || {}; }
};
const putMeta = (key, value) => tx('readwrite', s => s.put({ key, value }), 'meta');
const save = ev => tx('readwrite', s => s.put(ev));
const del = id => tx('readwrite', s => s.delete(id));
const bulk = (list, replace) => tx('readwrite', s => { if (replace) s.clear(); list.forEach(e => s.put(e)); });

let hxEl = null;
function haptic() {
  try { if (navigator.vibrate) navigator.vibrate(8); } catch (e) {}
  try { // iPhone (Safari 17.4+) : la bascule d'un commutateur déclenche un léger retour haptique
    if (!hxEl) { hxEl = document.createElement('label'); hxEl.setAttribute('aria-hidden', 'true'); hxEl.style.cssText = 'position:fixed;left:-99px;top:0;opacity:0;pointer-events:none'; hxEl.innerHTML = '<input type="checkbox" switch tabindex="-1">'; document.body.appendChild(hxEl); }
    hxEl.click();
  } catch (e) {}
}
function toast(t, undo) {
  const e = $('#toast'); e.innerHTML = esc(t) + (undo ? ` <button data-act="undo">${undo}</button>` : ''); e.classList.toggle('act', !!undo); e.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('show'), undo ? 7000 : 2600);
}

/* ---------- Rendu ---------- */
const times = e => (e.start ? `${e.start} → ${e.end}` : (e.date <= iso(new Date()) ? 'À compléter' : 'Pas encore d’horaires')) + (Calc.durations(e).prep ? ` · prépa ${F(Calc.durations(e).prep)}` : '') + (Calc.durations(e).travel ? ` · trajet ${F(Calc.durations(e).travel)}` : '');
const evColor = e => (typeof byId === 'function' && e.entity && (byId('entities', e.entity) || {}).c) || 'var(--acc)';
const evSub = e => { const r = e.start && Calc.iv(e.start, e.end), D = Calc.durations(e); return (r ? F(r[1] - r[0]) : (e.date <= iso(new Date()) ? 'À compléter' : 'Pas encore d’horaires')) + (D.prep ? ` · prépa ${F(D.prep)}` : '') + (D.travel ? ` · trajet ${F(D.travel)}` : '') + (e.link || (e.photos || []).length ? ' · 📎' : ''); };
const evRow = e => `<div class="ev" data-id="${e.id}" style="--ec:${evColor(e)}"><div class="et">${e.start ? `<b>${e.start}</b><span>${e.end}</span>` : '<b>—</b>'}</div><i class="eb"></i><div class="ex"><strong>${esc(e.name)}</strong><span>${evSub(e)}</span>${metaChips(e)}</div></div>`;
function dayTL(k, list) {
  const timed = list.filter(e => Calc.iv(e.start, e.end)), allday = list.filter(e => !Calc.iv(e.start, e.end)), H = 52;
  let lo = 8, hi = 19;
  const items = timed.map(e => { const r = Calc.iv(e.start, e.end); lo = Math.min(lo, Math.floor(r[0] / 60)); hi = Math.max(hi, Math.min(24, Math.ceil(r[1] / 60))); return { e, s: r[0], t: Math.min(r[1], 1440) }; }).sort((a, b) => a.s - b.s || a.t - b.t);
  const out = []; let cl = [], cEnd = 0, ce = [];
  const flush = () => { const n = ce.length || 1; cl.forEach(i => { i.n = n; }); out.push(...cl); cl = []; ce = []; cEnd = 0; };
  for (const it of items) { if (cl.length && it.s >= cEnd) flush(); let c = ce.findIndex(x => x <= it.s); if (c < 0) { c = ce.length; ce.push(0); } ce[c] = it.t; it.c = c; cl.push(it); cEnd = Math.max(cEnd, it.t); }
  flush();
  const y = m => (m / 60 - lo) * H, now = new Date(), nm = now.getHours() * 60 + now.getMinutes();
  let g = ''; for (let h = lo; h <= hi; h++) g += `<div class="th" style="top:${(h - lo) * H}px"><span>${String(h % 24).padStart(2, '0')}:00</span></div>`;
  g += out.map(i => `<div class="tb" data-id="${i.e.id}" style="top:${y(i.s)}px;height:${Math.max(22, (i.t - i.s) / 60 * H - 2)}px;left:calc(48px + (100% - 52px) * ${i.c} / ${i.n});width:calc((100% - 52px) / ${i.n} - 3px);--ec:${evColor(i.e)}"><strong>${esc(i.e.name)}</strong><span>${i.e.start}–${i.e.end}</span></div>`).join('');
  if (k === iso(now) && nm >= lo * 60 && nm <= hi * 60) g += `<div class="now" style="top:${y(nm)}px"></div>`;
  return (allday.length ? `<div class="allday">${allday.map(evRow).join('')}</div>` : '') + (timed.length ? `<div class="tl" style="height:${(hi - lo) * H}px">${g}</div>` : '');
}
const stats = (n, S) => `<div class="stats">${[[n, 'Événements'], [F(S.span, 1), 'Temps event']].map(([v, l]) => `<div class="st"><b>${v}</b><span>${l}</span></div>`).join('')}<div class="st ot"><b>${F(S.ot, 1)}</b><span>Heures sup.</span></div></div>`;

function cal(days, first) {
  const m = first.getMonth(), t = iso(new Date()), last = new Date(first.getFullYear(), m + 1, 0);
  let h = '<div class="cal">' + ['LUN', 'MAR', 'MER', 'JEU', 'VEN', 'SAM', 'DIM'].map(x => `<i>${x}</i>`).join('');
  for (let d = monday(first); d <= last || (d.getDay() + 6) % 7 !== 0; d = addDays(d, 1)) {
    const k = iso(d), x = days[k], evs = x ? events.filter(e => e.date === k) : [];
    h += `<button data-sel="${k}" class="${d.getMonth() !== m ? 'out ' : ''}${k === t ? 'today ' : ''}${k === sel ? 'sel' : ''}"><span>${d.getDate()}</span><div class="dots">${evs.slice(0, 3).map(e => `<u style="background:${evColor(e)}"></u>`).join('')}</div>${x && x.ot ? `<em>+${F(x.ot, 1)}</em>` : ''}</button>`;
  }
  return h + '</div>';
}
function dayBlock(days, k, tl) {
  const x = days[k], list = events.filter(e => e.date === k).sort((a, b) => (a.start || '99').localeCompare(b.start || '99'));
  return `<section class="day"><h3>${fr(pd(k), { weekday: 'long', day: 'numeric', month: 'long' })}${x ? `<b>${F(x.span)}</b>` : ''}</h3>` +
    (x ? (tl ? dayTL(k, list) : list.map(evRow).join('')) +
      `<div class="chips"><span>Temps event ${F(x.span)}</span>${x.prep ? `<span>Prépa ${F(x.prep)}</span>` : ''}${x.travel ? `<span>Trajet ${F(x.travel)}</span>` : ''}<span class="${x.ot ? 'ot' : ''}">Heures sup. ${F(x.ot)}</span>${recups[k] ? `<span>Récup ${F(recups[k])}</span>` : ''}${restOf(k) ? `<span class="ot">⚠ Repos ${F(restOf(k).gap)} (&lt; 11 h)</span>` : ''}</div>` : '<p class="mut">Aucun événement ce jour.</p>') +
    (x ? `<button class="ghost" data-pause="${k}">Ajuster la pause${x.manual ? ' ✎' : ''}</button> ` : '') + `<button class="ghost" data-recup="${k}">Récup${recups[k] ? ' ✎' : ''}</button> <button class="ghost" data-add="${k}">+ Ajouter un événement</button></section>`;
}
function dataView() {
  const le = localStorage.getItem('lastExport'), old = !le || (Date.now() - new Date(le)) > 7 * 864e5, th = THEMES[localStorage.getItem('theme')] ? localStorage.getItem('theme') : 'violet';
  const inp = (id, l, v, st) => `<label>${l}<input type="number" id="${id}" value="${v}" step="${st}"></label>`;
  const tabs = [['backup', 'Sauvegarde'], ['rules', 'Règles'], ['entities', 'Maisons'], ['rooms', 'Salles'], ['tags', 'Tags'], ['models', 'Modèles'], ['look', 'Apparence']];
  if (!tabs.some(t => t[0] === dtab)) dtab = 'backup';
  const hint = '<p class="mut" style="margin:-4px 4px 10px">Touchez le rond pour changer la couleur. Renommer met à jour tous les événements ; supprimer retire l’élément partout.</p>';
  const body = {
    backup: `<div class="panel"><h3>Sauvegarde et export</h3>
    <p>${events.length} événement(s) enregistré(s) sur ce téléphone.</p>
    <p class="${old ? 'warn' : 'mut'}">${le ? 'Dernier export : ' + fr(new Date(le), { day: 'numeric', month: 'long', year: 'numeric' }) : 'Aucun export réalisé.'}${old ? ' — rappel hebdomadaire : pensez à exporter.' : ''}</p>
    <div class="btns"><button data-act="export">Partager / exporter (JSON)</button><button data-act="import">Importer / Restaurer</button></div>
    <p class="mut">Le fichier JSON contient événements, pauses et règles : c’est votre sauvegarde, la restauration et le transfert vers l’ordinateur.</p></div>
    <div class="panel"><h3>Autres formats</h3><div class="btns"><button class="ghost" data-act="xlsx">Exporter en Excel (.xlsx)</button><button class="ghost" data-act="ics">Vers l’agenda (.ics)</button><button class="ghost" data-act="icsimport">Depuis l’agenda (.ics)</button><button class="ghost" data-act="tabimport">Depuis Excel / CSV</button></div>
    <p class="mut">Excel : tous vos événements, avec un récapitulatif par jour et par mois. Le .ics échange avec l’agenda du téléphone. Ni l’un ni l’autre ne remplace la sauvegarde JSON.</p></div>
    <div class="panel"><h3>État du stockage</h3><p class="mut" id="persist">Vérification…</p></div>`,
    rules: `<div class="panel"><h3>Règles de calcul</h3><div class="row">${inp('s-n', 'Travail normal (h/jour)', settings.normal, '0.25')}${inp('s-p', 'Pause (min)', settings.pause, '5')}</div>
    <div class="row">${inp('s-f', 'Pause entre (h)', settings.from, '0.5')}${inp('s-t', 'et (h)', settings.to, '0.5')}</div>
    <div class="row">${inp('s-w', 'Objectif par semaine (h)', settings.week, '0.5')}${inp('s-pd', 'Préparation par défaut (min)', settings.prep, '5')}</div>
    <div class="row">${inp('s-om', 'Plafond heures sup. par an (h)', settings.otMax, '1')}</div>
    <div class="btns"><button data-act="savesettings">Enregistrer les règles</button></div>
    <p class="mut">S’applique à tout l’historique. Une pause se corrige aussi jour par jour avec le bouton « Ajuster la pause » de chaque journée.</p></div>`,
    entities: `<div class="panel"><h3>${LABELS.entities[0]}</h3>${listEditor('entities')}</div>${hint}`,
    rooms: `<div class="panel"><h3>${LABELS.rooms[0]}</h3>${listEditor('rooms')}</div>${hint}`,
    tags: `<div class="panel"><h3>${LABELS.tags[0]}</h3>${listEditor('tags')}</div>${hint}`,
    models: `<div class="panel"><h3>Modèles d’événements</h3>${templates.length ? templates.map(t => `<div class="trow"><span style="flex:1">${esc(t.name)} <small class="mut">${t.start ? t.start + '–' + t.end : 'sans horaire'}${t.prep ? ' · prépa ' + F(t.prep) : ''}</small></span><button class="ghost tdel" data-act="deltpl" data-k="${t.id}" aria-label="Supprimer">✕</button></div>`).join('') : '<p class="mut">Aucun modèle. Dans le formulaire d’un événement, « Enregistrer comme modèle » mémorise nom, horaires, préparation, maison, salles et tags.</p>'}</div>`,
    look: `<div class="panel"><h3>Apparence</h3><div class="thm">${Object.entries(THEMES).map(([k, v]) => `<button data-th="${k}" class="${k === th ? 'on' : ''}"><span class="sw" style="background:${SW(k)}"></span>${v}</button>`).join('')}</div></div>`
  };
  return `<div class="dtabs">${tabs.map(([k, l]) => `<button data-dtab="${k}" class="${k === dtab ? 'on' : ''}">${l}</button>`).join('')}</div>` + body[dtab];
}
function range(u) {
  if (u === 'jour') { const d = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate()); return [d, d, fr(d, { weekday: 'short', day: 'numeric', month: 'long' })]; }
  if (u === 'annee') return [new Date(cur.getFullYear(), 0, 1), new Date(cur.getFullYear(), 11, 31), String(cur.getFullYear())];
  if (u === 'semaine') { const f = monday(cur), t = addDays(f, 6); return [f, t, `${fr(f)} – ${fr(t, { day: 'numeric', month: 'short', year: 'numeric' })}`]; }
  return [new Date(cur.getFullYear(), cur.getMonth(), 1), new Date(cur.getFullYear(), cur.getMonth() + 1, 0), cur.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })];
}
function render() {
  if (view === 'bilan') normBG();
  const days = Calc.byDay(view === 'bilan' ? bilanEvents() : events, opts()), u = unit();
  let b = '';
  if (view !== 'data' && view !== 'todo' && view !== 'auj') {
    const [from, to, label] = range(u), a = iso(from), z = iso(to);
    $('#top').innerHTML = `<h1 data-nav="0" title="Revenir à aujourd’hui">${label}</h1><button data-nav="-1" aria-label="Précédent">‹</button><button data-nav="1" aria-label="Suivant">›</button><button data-act="search" aria-label="Rechercher">🔍</button>`;
    const ks = Object.keys(days).filter(k => k >= a && k <= z).sort(), PS = Calc.sum(ks.map(k => days[k]));
    if (view === 'bilan') b = bilan(days, ks, PS, u, from, to);
    else {
      if (view === 'jour') sel = a;
      b = stats(events.filter(e => e.date >= a && e.date <= z).length, PS) + (view === 'semaine' ? gauge(PS.span) : '') +
        (view === 'jour' ? dayBlock(days, a, true) : view === 'mois' ? cal(days, from) + dayBlock(days, sel) : view === 'annee' ? year(days, from) : Array.from({ length: 7 }, (_, i) => dayBlock(days, iso(addDays(from, i)))).join(''));
    }
  } else { $('#top').innerHTML = `<h1>${VIEWS[view]}</h1><button data-act="search" aria-label="Rechercher">🔍</button>`; b = view === 'todo' ? todoView() : view === 'auj' ? todayView() : dataView(); }
  $('#main').innerHTML = (view === 'todo' || view === 'auj' ? '' : banner()) + b;
  $('#vfab').innerHTML = `${VIEWS[view]} <span aria-hidden="true">▴</span>`;
  $('#vlist').innerHTML = Object.entries(VIEWS).map(([k, v]) => `<button data-view="${k}" class="${k === view ? 'on' : ''}">${v}${k === 'todo' && todoList().length ? ` (${todoList().length})` : ''}</button>`).join('');
  $('#fab').hidden = view === 'data' || view === 'todo';
  if (view === 'data' && $('#persist')) persistInfo();
  { const on = document.querySelector('.dtabs .on'); if (on && on.scrollIntoView) on.scrollIntoView({ inline: 'center', block: 'nearest' }); }
  if (animKind) { const m = $('#main'); m.classList.remove('a-r', 'a-l', 'a-up'); void m.offsetWidth; m.classList.add('a-' + animKind); animKind = ''; }
}
async function persistInfo() {
  let t = 'Stockage interne du navigateur (IndexedDB), conservé après fermeture et redémarrage.';
  try { if (navigator.storage && navigator.storage.persisted) t += (await navigator.storage.persisted()) ? ' Protection contre l’effacement automatique : active.' : ' Protection contre l’effacement : non accordée — installez l’application sur l’écran d’accueil et exportez chaque mois.'; } catch (e) {}
  const el = $('#persist'); if (el) el.textContent = t;
}

/* ---------- Formulaire et détail ---------- */
const safeUrl = u => /^https?:\/\//i.test(u) ? u : /^[\w-]+(\.[\w-]+)+(\/|$)/.test(u) ? 'https://' + u : '#';
function renderPhotos() {
  const el = $('#f-photos'); if (!el) return; const ps = editing.photos || [];
  el.innerHTML = `<div class="ph">${ps.map((p, i) => `<div class="phi"><img src="${p}" alt=""><button type="button" data-delphoto="${i}" aria-label="Retirer">✕</button></div>`).join('')}${ps.length < 3 ? '<button type="button" class="ghost" data-act="addphoto">+ Photo</button>' : ''}</div>`;
}
function shrink(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file), im = new Image();
    im.onload = () => { const k = Math.min(1, 1280 / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url); let q = .72, o = c.toDataURL('image/jpeg', q); while (o.length > 600000 && q > .35) { q -= .12; o = c.toDataURL('image/jpeg', q); } res(o); };
    im.onerror = () => { URL.revokeObjectURL(url); rej(new Error('image')); };
    im.src = url;
  });
}
function formDlg(ev) {
  editing = { ...ev, photos: [...(ev.photos || [])], tags: [...(ev.tags || [])], rooms: [...(ev.rooms || [])], entity: ev.entity || '' };
  const f = (id, l, v, t) => `<label>${l}<input type="${t || 'time'}" id="${id}" value="${esc(v)}"></label>`;
  dlg.innerHTML = `<h2>${events.some(e => e.id === ev.id) ? 'Modifier l’événement' : 'Nouvel événement'}</h2>
    ${!events.some(e => e.id === ev.id) && templates.length ? `<div class="mut fl">Modèles</div><div class="chips">${templates.map(t => `<button data-tpl="${t.id}">${esc(t.name)}</button>`).join('')}</div>` : ''}
    <label>Nom<input id="f-name" value="${esc(ev.name)}" placeholder="Ex. Congrès annuel"></label>${f('f-date', 'Date', ev.date, 'date')}${!events.some(e => e.id === ev.id) ? '<label>Jusqu’au (salon sur plusieurs jours, facultatif)<input type="date" id="f-date2" value=""></label><div id="f-days"></div>' : ''}
    <fieldset><legend>Horaires de l’événement</legend><div class="row">${f('f-s', 'Début', ev.start)}${f('f-e', 'Fin', ev.end)}</div></fieldset>
    <label>Préparation (minutes)<input type="number" id="f-prep" min="0" max="1440" step="5" inputmode="numeric" value="${Calc.durations(ev).prep}"></label>
    <div class="chips">${[0, 30, 60, 90, 120].map(m => `<button data-prep="${m}">${m ? (m < 60 ? m + ' min' : F(m, 1)) : 'Aucune'}</button>`).join('')}</div>
    <label>Temps de déplacement (minutes, facultatif)<input type="number" id="f-travel" min="0" max="1440" step="5" inputmode="numeric" value="${Calc.durations(ev).travel}"></label>
    <div class="chips">${[0, 15, 30, 60, 90].map(m => `<button data-travel="${m}">${m ? (m < 60 ? m + ' min' : F(m, 1)) : 'Aucun'}</button>`).join('')}</div>
    <div id="f-entities"></div><div id="f-rooms"></div><div id="f-tags"></div>
    <p id="f-calc" class="mut"></p><label>Lien (facultatif)<input type="url" id="f-link" inputmode="url" placeholder="https://…" value="${esc(ev.link || '')}"></label>
    <div class="mut fl">Photos / fiche technique (3 maximum)</div><div id="f-photos"></div>
    <label>Commentaires<textarea id="f-c" rows="2">${esc(ev.comment)}</textarea></label>
    <div class="btns"><button class="ghost" data-act="savetpl">☆ Enregistrer comme modèle</button></div>
    <div class="btns"><button class="ghost" data-act="close">Annuler</button><button data-act="save">Enregistrer</button></div>`;
  openDD = ''; calcForm(); renderFormTags(); renderPhotos(); dlg.showModal();
}
function calcForm() {
  const v = i => $('#' + i).value, s = Calc.tm(v('f-s')), e = Calc.tm(v('f-e'));
  $('#f-calc').textContent = `Durée : ${F(Calc.durations({ start: v('f-s'), end: v('f-e') }).real)}${s !== null && e !== null && e < s ? ' (finit après minuit)' : ''}${+v('f-prep') ? ` · Préparation : ${F(+v('f-prep'))}` : ''}${+v('f-travel') ? ` · Déplacement : ${F(+v('f-travel'))}` : ''}`;
}
const blank = d => { let t = {}; try { t = JSON.parse(localStorage.getItem('lastTimes') || '{}'); } catch (e) {} return { id: Calc.uid(), name: '', date: d || sel, prepStart: '', prepEnd: '', start: t.start || '', end: t.end || '', comment: '', prep: settings.prep }; };
function mdRender() {
  const a = $('#f-date').value, b = $('#f-date2') && $('#f-date2').value, box = $('#f-days'); if (!box) return;
  if (!a || !b || b <= a) { box.innerHTML = ''; return; }
  const ds = []; for (let d = pd(a), i = 0; iso(d) <= b && i < 31; d = addDays(d, 1), i++) ds.push(iso(d));
  const old = {}; box.querySelectorAll('[data-md]').forEach(i => { old[i.dataset.md + i.dataset.k] = i.value; });
  box.innerHTML = '<fieldset><legend>Horaires de chaque jour</legend>' + ds.map(k => `<div class="row"><label>${fr(pd(k), { weekday: 'short', day: 'numeric', month: 'short' })} · début<input type="time" data-md="${k}" data-k="s" value="${old[k + 's'] ?? $('#f-s').value}"></label><label>fin<input type="time" data-md="${k}" data-k="e" value="${old[k + 'e'] ?? $('#f-e').value}"></label></div>`).join('') + '<p class="mut">Un événement est créé par jour. La préparation est comptée le premier jour.</p></fieldset>';
}
async function saveForm() {
  const g = i => $('#' + i).value.trim();
  const ev = { ...editing, name: g('f-name'), date: g('f-date'), prepStart: '', prepEnd: '', link: g('f-link'), photos: (editing.photos || []).slice(0, 3), prep: Math.max(0, Math.min(1440, Math.round(+g('f-prep') || 0))), travel: Math.max(0, Math.min(1440, Math.round(+g('f-travel') || 0))), start: g('f-s'), end: g('f-e'), comment: g('f-c'), tags: editing.tags || [], entity: editing.entity || '', rooms: editing.rooms || [] };
  if (!ev.name || !ev.date) return toast('Le nom et la date sont obligatoires');
  if (!ev.start !== !ev.end) return toast('Renseignez le début ET la fin');
  let list = [ev]; const md = [...document.querySelectorAll('#f-days [data-md]')];
  if (md.length) {
    const by = {}; md.forEach(i => { (by[i.dataset.md] = by[i.dataset.md] || {})[i.dataset.k] = i.value; });
    list = Object.keys(by).sort().map((k, i) => ({ ...ev, id: i ? Calc.uid() : ev.id, date: k, start: by[k].s, end: by[k].e, prep: i ? 0 : ev.prep, travel: i ? 0 : ev.travel, photos: i ? [] : ev.photos }));
    if (list.some(x => !x.start !== !x.end)) return toast('Renseignez début ET fin pour chaque jour');
  }
  undoSt = snap(list.map(x => x.id));
  try { for (const x of list) await save(x); await load(); localStorage.setItem('lastTimes', JSON.stringify({ start: list[0].start, end: list[0].end })); } catch (e) { return toast('Échec de l’enregistrement'); }
  const clash = []; for (const x of list) { const a = Calc.iv(x.start, x.end); if (!a || !(x.rooms || []).length) continue;
    for (const o of events) { if (o.date !== x.date || o.id === x.id || o.id === ev.id && list.length === 1) continue; const b = Calc.iv(o.start, o.end), sh = (o.rooms || []).filter(r => x.rooms.includes(r)); if (b && sh.length && a[0] < b[1] && b[0] < a[1]) clash.push(`${(byId('rooms', sh[0]) || {}).name} (${o.name})`); } }
  ev.date = list[0].date; sel = ev.date; cur = pd(ev.date); dlg.close(); render(); toast((list.length > 1 ? `${list.length} jours enregistrés` : 'Enregistré') + (clash.length ? ` · ⚠ salle déjà prise : ${[...new Set(clash)].join(', ')}` : ''), 'Annuler');
}
function detail(id) {
  const e = events.find(x => x.id === id); if (!e) return;
  const d = Calc.durations(e), x = Calc.byDay(events, opts())[e.date];
  dlg.innerHTML = `<h2>${esc(e.name)}</h2><p class="mut">${fr(pd(e.date), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
    <p><b>Horaires</b> : ${e.start ? `${e.start} → ${e.end} (${F(d.real)})` : '—'}</p>${d.prep ? `<p><b>Préparation</b> : ${F(d.prep)}</p>` : ''}${d.travel ? `<p><b>Déplacement</b> : ${F(d.travel)}</p>` : ''}${detailMeta(e)}
    ${e.comment ? `<p>${esc(e.comment).replace(/\n/g, '<br>')}</p>` : ''}${e.link ? `<p><a href="${esc(safeUrl(e.link))}" target="_blank" rel="noopener noreferrer">🔗 ${esc(e.link.replace(/^https?:\/\//i, '').slice(0, 42))}</a></p>` : ''}${(e.photos || []).length ? `<div class="phs">${e.photos.map(p => `<img src="${p}" data-zoom alt="Photo">`).join('')}</div>` : ''}
    <div class="chips"><span>Temps event ${F(x.span)}</span><span class="${x.ot ? 'ot' : ''}">Sup. ${F(x.ot)}</span></div>
    <div class="btns"><button class="ghost" data-act="close">Fermer</button><button data-act="dup" data-id="${e.id}">Dupliquer</button><button data-act="edit" data-id="${e.id}">Modifier</button><button class="danger" data-act="del" data-id="${e.id}">Supprimer</button></div>`;
  dlg.showModal();
}

/* ---------- Export / import ---------- */
async function exportJSON() {
  const data = { app: 'agenda-evenements', version: 2, exportedAt: new Date().toISOString(), events, dayPause, recups, settings, tags, entities, rooms, templates };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), name = `agenda-${iso(new Date())}.json`;
  const file = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); localStorage.setItem('lastExport', new Date().toISOString()); return render(); } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
  localStorage.setItem('lastExport', new Date().toISOString()); toast('Fichier exporté'); render();
}
async function exportXLSX(src = E, suffix = '') {
  const E = src;
  const days = Calc.byDay(E, opts()), h = m => Math.round(m / 60 * 100) / 100, fd = k => k.split('-').reverse().join('/'), B = v => ({ v, b: 1 });
  const keys = Object.keys(days).sort(), mo = Calc.monthly(days), S = Calc.sum(keys.map(k => days[k]));
  const evs = E.slice().sort((a, b) => a.date.localeCompare(b.date) || (a.start || '').localeCompare(b.start || ''));
  const MN = k => fr(new Date(+k.slice(0, 4), +k.slice(5) - 1, 1), { month: 'long', year: 'numeric' });
  const sheets = [
    { name: 'Événements', rows: [['Date', 'Événement', 'Début', 'Fin', 'Durée (h)', 'Préparation (h)', 'Déplacement (h)', 'Maison', 'Salles', 'Commentaires', 'Tags', 'Lien'], ...evs.map(e => { const d = Calc.durations(e); return [fd(e.date), e.name, e.start, e.end, h(d.real), h(d.prep), h(d.travel), (byId('entities', e.entity) || {}).name || '', (e.rooms || []).map(i => (byId('rooms', i) || {}).name).filter(Boolean).join(', '), e.comment, (e.tags || []).map(i => (byId('tags', i) || {}).name).filter(Boolean).join(', '), e.link || '']; })] },
    { name: 'Jours', rows: [['Date', 'Événement(s)', 'Temps event (h)', 'Préparation (h)', 'Déplacement (h)', 'Heures sup. (h)'], ...keys.map(k => [fd(k), days[k].events.map(e => e.name).join(' / '), h(days[k].span), h(days[k].prep), h(days[k].travel), h(days[k].ot)]), [B('TOTAL'), '', B(h(S.span)), B(h(S.prep)), B(h(S.travel)), B(h(S.ot))]] },
    { name: 'Récap mensuel', rows: [['Mois', 'Événements', 'Jours d’activité', 'Temps event (h)', 'Préparation (h)', 'Déplacement (h)', 'Heures sup. (h)'], ...mo.map(m => [MN(m.month), m.evenements, m.jours, h(m.span), h(m.prep), h(m.travel), h(m.ot)]), [B('TOTAL'), B(E.length), B(S.jours), B(h(S.span)), B(h(S.prep)), B(h(S.travel)), B(h(S.ot))]] },
  ];
  const name = `agenda${suffix ? '-' + suffix : ''}-${iso(new Date())}.xlsx`, mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const blob = new Blob([makeXlsx(sheets)], { type: mime }), file = new File([blob], name, { type: mime });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1e4); toast('Fichier Excel prêt');
}
function icsDlg() {
  let o = {}; try { o = JSON.parse(localStorage.getItem('icsopt') || '{}'); } catch (e) {}
  const sl = (v, cur) => (v === (cur || '') ? ' selected' : '');
  dlg.innerHTML = `<h2>Export vers l’agenda</h2>
    <label>Période<select id="xe-per"><option value="up"${sl('up', o.per || 'up')}>À partir d’aujourd’hui</option><option value="all"${sl('all', o.per)}>Tout l’historique</option><option value="view"${sl('view', o.per)}>Mois affiché</option></select></label>
    <label>Rappel dans l’agenda<select id="xe-al"><option value=""${sl('', o.al)}>Aucun</option><option value="eve"${sl('eve', o.al)}>La veille à 18 h</option><option value="60"${sl('60', o.al)}>1 h avant</option><option value="30"${sl('30', o.al)}>30 min avant</option><option value="15"${sl('15', o.al)}>15 min avant</option></select></label>
    <p class="mut"><b>iPhone</b> : ouvrez l’appli dans <b>Safari</b> (pas l’icône de l’écran d’accueil), touchez « Ouvrir dans l’agenda », puis « Ajouter tout » en bas de l’écran. Si rien ne s’affiche : « Enregistrer / partager » → choisissez <b>Mail</b> ou <b>Messages</b> et envoyez-vous le fichier ; touchez ensuite la pièce jointe .ics reçue → « Ajouter tout ». Évitez « Enregistrer dans Fichiers » : iOS n’y propose pas l’import.</p>
    <div class="btns"><button class="ghost" data-act="close">Annuler</button><button class="ghost" data-act="icsgo" data-m="share">Enregistrer / partager</button><button data-act="icsgo" data-m="open">Ouvrir dans l’agenda</button></div>`;
  dlg.showModal();
}
async function exportICS(mode) {
  const per = $('#xe-per').value, al = $('#xe-al').value; try { localStorage.setItem('icsopt', JSON.stringify({ per, al })); } catch (e) {}
  const today = iso(new Date()), ms = iso(new Date(cur.getFullYear(), cur.getMonth(), 1)), me = iso(new Date(cur.getFullYear(), cur.getMonth() + 1, 0));
  const list = events.filter(e => per === 'all' || (per === 'up' ? e.date >= today : e.date >= ms && e.date <= me));
  if (!list.length) return toast('Aucun événement sur cette période');
  const text = Calc.toICS(list, { alarm: al }), name = `agenda-${today}.ics`, blob = new Blob([text], { type: 'text/calendar;charset=utf-8' });
  if (mode === 'open') {
    // 1) voie principale : le service worker sert « agenda-export.ics » en text/calendar, comme un vrai site
    try {
      if ('caches' in window && navigator.serviceWorker && navigator.serviceWorker.controller) {
        const c = await caches.open('agenda-ics'), base = new URL('agenda-export.ics', location.href).href;
        await c.put(new Request(base), new Response(text, { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="agenda.ics"' } }));
        dlg.close(); toast(`${list.length} événement(s) : touchez « Ajouter tout »`);
        setTimeout(() => { location.href = base + '?t=' + Date.now(); }, 250); return;
      }
    } catch (e) {}
    // 2) repli : adresse data: (iPhone) ou lien blob
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const url = ios && text.length < 1.5e6 ? 'data:text/calendar;charset=utf-8,' + encodeURIComponent(text) : URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; if (!ios) a.download = name; document.body.appendChild(a); a.click(); a.remove();
    dlg.close(); setTimeout(() => { if (url.startsWith('blob:')) URL.revokeObjectURL(url); }, 6e4); return toast(`${list.length} événement(s) exportés`);
  }
  const file = new File([blob], name, { type: 'text/calendar' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: name }); dlg.close(); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1e4); dlg.close(); toast('Fichier .ics prêt');
}
async function onTable(file) {
  if (!file) return;
  let rows = null;
  try {
    const buf = await file.arrayBuffer(), u = new Uint8Array(buf);
    if (u[0] === 0x50 && u[1] === 0x4b) rows = await Calc.readXlsx(buf);
    else { let t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { t = new TextDecoder('windows-1252').decode(buf); } rows = Calc.parseCSV(t); }
  } catch (e) { rows = null; }
  const r = rows ? Calc.rowsToEvents(rows) : { events: [], skipped: 0, partial: 0, error: 'Fichier illisible (formats acceptés : .xlsx et .csv).' };
  const key = e => `${e.date}|${e.name.toLowerCase()}|${e.start}|${e.end}`, have = new Set(events.map(key)), seen = new Set();
  const fresh = r.events.filter(e => { const k = key(e); if (have.has(k) || seen.has(k)) return false; seen.add(k); return true; });
  pending = { tab: fresh };
  const dup = r.events.length - fresh.length;
  dlg.innerHTML = `<h2>Import Excel / CSV</h2>` + (r.error ? `<p class="err">${esc(r.error)}</p><p class="mut">Attendu : une ligne d’en-têtes avec au moins Date et Événement ; facultatif : Début, Fin, Préparation, Maison, Salles, Tags, Commentaires.</p>`
    : `<p><b>${fresh.length}</b> événement(s) à ajouter${dup ? `, ${dup} déjà présent(s)` : ''}${r.skipped ? `, ${r.skipped} ligne(s) ignorée(s) (date ou nom illisible)` : ''}.</p>${r.partial ? `<p class="warn">${r.partial} ligne(s) avec un seul horaire : importées sans horaires.</p>` : ''}
    <table>${fresh.slice(0, 5).map(e => `<tr><td>${e.date.split('-').reverse().join('/')}</td><td style="text-align:left">${esc(e.name)}</td><td>${e.start ? e.start + '–' + e.end : '—'}</td></tr>`).join('')}</table>${fresh.length > 5 ? `<p class="mut">… et ${fresh.length - 5} autre(s).</p>` : ''}<p class="mut">Les Maisons, salles et tags inconnus sont créés dans vos listes.</p>`) +
    `<div class="btns"><button class="ghost" data-act="close">Annuler</button>${fresh.length ? '<button data-act="dotab">Ajouter</button>' : ''}</div>`;
  dlg.showModal();
}
async function onICS(file) {
  if (!file) return;
  let r; try { r = Calc.parseICS(await file.text()); } catch (e) { r = { events: [], recurring: 0 }; }
  const have = new Set(events.map(e => e.id)), td = new Date();
  pending = { ics: r.events.filter(e => !have.has(e.id)), sel: [] };
  dlg.innerHTML = `<h2>Import depuis l’agenda</h2><p class="mut">${r.events.length} événement(s) lu(s)${r.events.length - pending.ics.length ? `, ${r.events.length - pending.ics.length} déjà importé(s)` : ''}. Seuls le nom et la date sont repris ; vous saisirez ensuite les horaires réels (l’horaire prévu est noté en commentaire).</p>
    <div class="row"><label>Du<input type="date" id="i-from" value="${iso(new Date(td.getFullYear(), td.getMonth(), 1))}"></label><label>Au<input type="date" id="i-to" value="${iso(new Date(td.getFullYear() + 1, td.getMonth(), 0))}"></label></div>
    <div id="i-info"></div>${r.recurring ? `<p class="warn">${r.recurring} événement(s) récurrent(s) : seule la première occurrence est reprise.</p>` : ''}
    <div class="btns"><button class="ghost" data-act="close">Annuler</button><button data-act="doics" id="i-ok">Importer</button></div>`;
  icsPreview(); dlg.showModal();
}
function icsPreview() {
  const a = $('#i-from').value || '0000-00-00', b = $('#i-to').value || '9999-99-99';
  pending.sel = pending.ics.filter(e => e.date >= a && e.date <= b).sort((x, y) => x.date.localeCompare(y.date));
  const l = pending.sel;
  $('#i-info').innerHTML = `<p><b>${l.length}</b> événement(s) à ajouter sur cette période.</p>` + (l.length ? `<ul class="l">${l.slice(0, 6).map(e => `<li>${fr(pd(e.date), { day: 'numeric', month: 'short' })} — ${esc(e.name)}</li>`).join('')}${l.length > 6 ? `<li>… et ${l.length - 6} autre(s)</li>` : ''}</ul>` : '');
  $('#i-ok').disabled = !l.length;
}
async function onFile(file) {
  if (!file) return;
  let r; try { r = Calc.validate(JSON.parse(await file.text())); } catch (e) { r = { ok: false, errors: ['Ce fichier n’est pas un JSON valide.'], warnings: [], events: [] }; }
  pending = r;
  const list = (a, c) => a.length ? `<ul class="l ${c}">${a.slice(0, 6).map(x => `<li>${esc(x)}</li>`).join('')}${a.length > 6 ? `<li>… et ${a.length - 6} autre(s)</li>` : ''}</ul>` : '';
  dlg.innerHTML = `<h2>Vérification du fichier</h2><p>${r.events.length} événement(s) valide(s) sur ${r.events.length + r.errors.length}.</p>${list(r.errors, 'warn')}${list(r.warnings, '')}` +
    (r.ok ? `<div class="btns"><button data-act="close" class="ghost">Annuler</button><button data-act="merge">Fusionner</button><button class="danger" data-act="replace">Tout remplacer</button></div><p class="mut">Fusionner : ajoute et met à jour sans rien supprimer. Tout remplacer : efface les données actuelles.</p>` : `<p class="warn">Import impossible : corrigez le fichier.</p><div class="btns"><button data-act="close">Fermer</button></div>`);
  dlg.showModal();
}

/* ---------- Bilan, rappel, pause, réglages, thème ---------- */
function year(days, from) {
  const y = from.getFullYear(), t = iso(new Date());
  const mo = Object.fromEntries(Calc.monthly(Object.fromEntries(Object.keys(days).filter(k => k.startsWith(y + '-')).map(k => [k, days[k]]))).map(m => [m.month.slice(5), m]));
  let h = gaugeOT(days, String(y)) + `<input id="q" type="search" placeholder="Rechercher un événement (nom, mois, commentaire)" value="${esc(q)}">${tagFilterRow()}<div id="res">${results()}</div><div class="yr">`;
  for (let m = 0; m < 12; m++) {
    const first = new Date(y, m, 1), last = new Date(y, m + 1, 0).getDate(), off = (first.getDay() + 6) % 7, s = mo[pad(m + 1)];
    h += `<div class="mm"><button class="mt" data-ym="${y}-${pad(m + 1)}"><span>${fr(first, { month: 'long' })}</span>${s ? `<small>${s.evenements} évt · ${F(s.span, 1)}</small>` : ''}</button><div class="mg">${'<i></i>'.repeat(off)}`;
    for (let d = 1; d <= last; d++) { const k = `${y}-${pad(m + 1)}-${pad(d)}`, x = days[k]; h += `<button data-sel="${k}" aria-label="${k}" class="${x ? (x.ot ? 'o' : x.span ? 'e' : 'p') : ''}${k === t ? ' t' : ''}">${d}</button>`; }
    h += '</div></div>';
  }
  return h + '</div><p class="mut"><b class="lgd e"></b> jour avec événement · <b class="lgd o"></b> avec heures sup. · <b class="lgd p"></b> à compléter · touchez un jour ou un mois pour l’ouvrir</p>';
}
const BS = { jour: 'Jour', semaine: 'Semaine', mois: 'Mois', annee: 'Année' };
function bilan(days, ks, S, u, from, to) {
  const card = (v, l, o) => `<div class="st${o ? ' ot' : ''}"><b>${v}</b><span>${l}</span></div>`;
  const row = (a, e, p, ot) => `<tr><td>${a}</td><td>${e}</td><td>${p ? F(p) : '–'}</td><td class="${ot ? 'ot' : ''}">${F(ot)}</td></tr>`;
  const a = iso(from), z = iso(to); bRange = [a, z]; const grp = bgroup !== 'total', L = grp ? getList(bgroup) : [];
  let rows = '';
  if (u === 'annee') rows = Calc.monthly(Object.fromEntries(ks.map(k => [k, days[k]]))).map(m => row(fr(new Date(from.getFullYear(), +m.month.slice(5) - 1, 1), { month: 'long' }), F(m.span), m.prep, m.ot)).join('');
  else if (u !== 'jour') rows = ks.map(k => row(fr(pd(k), { weekday: 'short', day: 'numeric' }), F(days[k].span), days[k].prep, days[k].ot)).join('');
  const any = tags.length || entities.length || rooms.length;
  const gsel = any ? `<label style="margin:10px 0 0">Regrouper par<select id="bg"><option value="total">Total</option>${['tags', 'entities', 'rooms'].filter(k => getList(k).length).map(k => `<option value="${k}"${k === bgroup ? ' selected' : ''}>${LABELS[k][3]}</option>`).join('')}</select></label>${grp ? `
    <label style="margin:10px 0 0">Trier par ${LABELS[bgroup][2]}<select id="bt"><option value="">Tous</option>${L.map(t => `<option value="${t.id}"${bfilter === t.id ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}<option value="__none"${bfilter === '__none' ? ' selected' : ''}>${LABELS[bgroup][1]}</option></select></label>` : ''}` : '';
  const rep = grp && bfilter === '' && L.length ? Calc.groupStats(events.filter(e => e.date >= a && e.date <= z), L, e => gids(bgroup, e), opts(), LABELS[bgroup][1]) : [];
  return `<div class="stats s4${S.travel ? ' s5' : ''}">${card(bilanEvents().filter(e => e.date >= a && e.date <= z).length, 'Événements')}${card(F(S.span, 1), 'Temps event')}${card(F(S.prep, 1), 'Préparation')}${S.travel ? card(F(S.travel, 1), 'Déplacement') : ''}${card(F(S.ot, 1), 'Heures sup.', 1)}</div>` + `<div class="panel"><label style="margin:0">Période du bilan<select id="bs">${Object.entries(BS).map(([k, v]) => `<option value="${k}"${k === u ? ' selected' : ''}>${v}</option>`).join('')}</select></label>${gsel}</div>` +
    gaugeOT(Calc.byDay(events, opts()), String(from.getFullYear())) +
    cmpPanel(from, u, a, z) + cmp2Panel() +
    (rep.length ? `<div class="panel"><h3>Répartition par ${LABELS[bgroup][2]}</h3><table><tr><th>${LABELS[bgroup][3]}</th><th>Event</th><th>Sup.</th></tr>${rep.map(r => `<tr><td>${chip(r.tag, CCLS[bgroup])} <small class="mut">${r.n}</small></td><td>${F(r.span)}</td><td class="${r.ot ? 'ot' : ''}">${F(r.ot)}</td></tr>`).join('')}</table>${bgroup === 'entities' ? '' : '<p class="mut">Un événement avec plusieurs éléments compte dans chacun.</p>'}</div>` : '') +
    (rows ? `<div class="panel"><table><tr><th>${u === 'annee' ? 'Mois' : 'Jour'}</th><th>Event</th><th>Prépa</th><th>Sup.</th></tr>${rows}</table></div>` : '<p class="mut">Aucun événement sur cette période.</p>');
}
let cmp2 = (() => { try { return JSON.parse(localStorage.getItem('cmp2') || '{}'); } catch (e) { return {}; } })();
function cmp2Panel() {
  const c = cmp2, di = (id, l, v) => `<label>${l}<input type="date" id="${id}" value="${v || ''}"></label>`;
  let out = '<p class="mut">Choisissez les deux périodes, ou un raccourci.</p>';
  if (c.a1 && c.a2 && c.b1 && c.b2 && c.a1 <= c.a2 && c.b1 <= c.b2) {
    const evs = bilanEvents(), days = Calc.byDay(evs, opts());
    const ag = (a, z) => { const ks = Object.keys(days).filter(k => k >= a && k <= z); return { e: evs.filter(e => e.date >= a && e.date <= z).length, s: ks.reduce((t, k) => t + days[k].span, 0), p: ks.reduce((t, k) => t + days[k].prep, 0), o: ks.reduce((t, k) => t + days[k].ot, 0) }; };
    const A = ag(c.a1, c.a2), B = ag(c.b1, c.b2), dl = (v, h) => `<td class="${v > 0 ? 'ot' : ''}">${v === 0 ? '=' : (v > 0 ? '+' : '−') + (h ? F(Math.abs(v)) : Math.abs(v))}</td>`;
    out = `<table><tr><th></th><th>A</th><th>B</th><th>Écart</th></tr><tr><td>Événements</td><td>${A.e}</td><td>${B.e}</td>${dl(A.e - B.e, 0)}</tr>${[['Temps event', 's'], ['Préparation', 'p'], ['Heures sup.', 'o']].map(([l, f]) => `<tr><td>${l}</td><td>${F(A[f])}</td><td>${F(B[f])}</td>${dl(A[f] - B[f], 1)}</tr>`).join('')}</table><p class="mut">A − B : un écart positif signifie plus en A.</p>`;
  }
  return `<div class="panel"><h3>Comparer deux périodes</h3><div class="chips"><button data-cp="m">Ce mois vs mois précédent</button><button data-cp="y">Cette année vs précédente</button></div><div class="row">${di('c-a1', 'A : du', c.a1)}${di('c-a2', 'au', c.a2)}</div><div class="row">${di('c-b1', 'B : du', c.b1)}${di('c-b2', 'au', c.b2)}</div>${out}</div>`;
}
function cmpPanel(from, u, a, z) {
  const days = Calc.byDay(events, opts()), y = from.getFullYear(), m = String(from.getMonth() + 1).padStart(2, '0');
  const k1 = u === 'annee' ? String(y) : `${y}-${m}`, k0 = u === 'annee' ? String(y - 1) : `${y - 1}-${m}`;
  const lab = k => (u === 'annee' ? k : fr(new Date(+k.slice(0, 4), +k.slice(5) - 1, 1), { month: 'long', year: 'numeric' }));
  const agg = p => { const ks = Object.keys(days).filter(k => k.startsWith(p)); return { n: ks.length, s: ks.reduce((t, k) => t + days[k].span, 0), o: ks.reduce((t, k) => t + days[k].ot, 0) }; };
  const c = agg(k1), r = agg(k0), nr = Calc.rests(events).filter(x => x.date >= a && x.date <= z).length;
  const dl = v => `<td class="${v > 0 ? 'ot' : ''}">${v === 0 ? '=' : (v > 0 ? '+' : '−') + F(Math.abs(v))}</td>`;
  const tbl = r.n ? `<table><tr><th></th><th>${lab(k1)}</th><th>${lab(k0)}</th><th>Écart</th></tr>${[['Temps event', 's'], ['Heures sup.', 'o']].map(([l, f]) => `<tr><td>${l}</td><td>${F(c[f])}</td><td>${F(r[f])}</td>${dl(c[f] - r[f])}</tr>`).join('')}</table>` : `<p class="mut">Aucune donnée pour ${lab(k0)} : rien à comparer.</p>`;
  return `<div class="panel"><h3>Comparaison avec l’an dernier</h3>${tbl}${nr ? `<p class="warn">⚠ ${nr} journée(s) avec moins de 11 h de repos sur cette période.</p>` : ''}
    <div class="btns"><button class="ghost" data-act="xlsxb">Exporter en Excel</button><button class="ghost" data-act="print">PDF / Imprimer</button></div>
    <p class="mut">L’export reprend la période et le tri choisis ci-dessus (une seule Maison par exemple).</p></div>`;
}
const todoList = () => events.filter(e => !e.start && e.date <= iso(new Date())).sort((a, b) => a.date.localeCompare(b.date));
function todayView() {
  const now = new Date(), td = iso(now), nm = now.getHours() * 60 + now.getMinutes();
  const day = events.filter(e => e.date === td).sort((a, b) => (a.start || '99').localeCompare(b.start || '99'));
  const st = e => { const r = e.start && Calc.iv(e.start, e.end); return !r ? null : nm < r[0] ? ['Prochain', 'dans ' + F(r[0] - nm)] : nm <= r[1] ? ['En cours', 'fin dans ' + F(r[1] - nm)] : null; };
  let nx = day.find(e => st(e) && st(e)[0] === 'En cours') || day.find(e => st(e)), lab = '', cd = '';
  if (nx) { lab = st(nx)[0]; cd = st(nx)[1]; }
  else { nx = events.filter(e => e.date > td).sort((a, b) => a.date.localeCompare(b.date) || (a.start || '').localeCompare(b.start || ''))[0]; if (nx) { lab = 'Prochain événement'; cd = fr(pd(nx.date), { weekday: 'long', day: 'numeric', month: 'long' }); } }
  const hero = nx ? `<div class="hero2" data-id="${nx.id}"><small>${lab}</small><h2>${esc(nx.name)}</h2><div class="big">${nx.start ? nx.start + ' → ' + nx.end : 'Horaires à définir'}</div><div class="cd">${cd}</div>${metaChips(nx)}</div>` : '<div class="hero2"><small>Rien de prévu</small><h2>Journée libre</h2><div class="cd">Aucun événement à venir.</div></div>';
  return `<p class="mut" style="margin:2px 4px 10px">${fr(now, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>${hero}<div class="panel"><h3>Aujourd’hui</h3>${day.length ? day.map(evRow).join('') : '<p class="mut">Aucun événement aujourd’hui.</p>'}</div>`;
}
function todoView() {
  const l = todoList();
  if (!l.length) return '<div class="panel"><h3>Tout est à jour</h3><p class="mut">Tous vos événements passés ont leurs horaires réels.</p></div>';
  return `<div class="panel"><p>${l.length} événement(s) passé(s) sans horaires réels.</p><p class="mut">Saisissez début et fin ; une ligne laissée vide est ignorée.</p><div class="btns"><button class="ghost" data-act="tfill">Préremplir avec les derniers horaires</button></div></div>` +
    l.map(e => `<div class="panel todo"><strong>${esc(e.name)}</strong> <span class="mut">${fr(pd(e.date), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</span><div class="row"><label>Début<input type="time" data-ts="${e.id}"></label><label>Fin<input type="time" data-te="${e.id}"></label></div></div>`).join('') +
    '<div class="btns"><button data-act="tsave">Enregistrer</button></div>';
}
function banner() {
  if (!events.length) return '';
  const today = iso(new Date()), todo = events.filter(e => !e.start && e.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const h = todo.length ? `<div class="banner"><span>${todo.length} événement(s) passé(s) sans horaires réels.</span><button data-view="todo">Compléter</button></div>` : '';
  const tm = iso(addDays(new Date(), 1)), nx = events.filter(e => e.date === tm).sort((a, b) => (a.start || '99').localeCompare(b.start || '99'));
  const dm = nx.length ? `<div class="banner"><span>Demain : ${nx.slice(0, 3).map(e => esc((e.start ? e.start + ' ' : '') + e.name)).join(' · ')}${nx.length > 3 ? ` +${nx.length - 3}` : ''}</span><button data-add-sel="${tm}">Voir</button></div>` : '';
  const ref = localStorage.getItem('lastExport') || localStorage.getItem('firstUse'), n = ref ? Math.floor((Date.now() - new Date(ref)) / 864e5) : 0;
  return dm + h + (n < 7 ? '' : `<div class="banner"><span>${localStorage.getItem('lastExport') ? `Dernier export il y a ${n} jours.` : 'Vos données n’ont jamais été exportées.'}</span><button data-act="export">Partager</button></div>`);
}
const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function results() {
  const t = norm(q.trim()), tf = [...tagFilter]; if (!t && !tf.length) return '';
  const l = events.filter(e => (!t || norm(`${e.name} ${e.comment} ${e.date} ${fr(pd(e.date), { month: 'long', year: 'numeric' })} ${metaNames(e)}`).includes(t)) && tf.every(i => (e.tags || []).includes(i))).sort((a, b) => b.date.localeCompare(a.date));
  return `<p class="mut">${l.length} résultat(s)${l.length > 40 ? ' (40 premiers)' : ''}</p>` + l.slice(0, 40).map(e => `<div class="ev" data-id="${e.id}"><strong>${esc(e.name)}</strong><span>${fr(pd(e.date), { day: 'numeric', month: 'short', year: 'numeric' })} · ${times(e)}</span>${metaChips(e)}</div>`).join('');
}
function searchDlg() {
  dlg.innerHTML = '<h2>Rechercher</h2><input id="gq" type="search" placeholder="Nom, commentaire, tag, maison, salle, mois…" autocomplete="off"><div id="gres">' + gsearch() + '</div><div class="btns"><button class="ghost" data-act="close">Fermer</button></div>';
  dlg.showModal(); $('#gq').focus();
}
function gsearch() {
  const el = $('#gq'), sq = q, st = tagFilter; q = el ? el.value : ''; tagFilter = new Set();
  const h = results(); q = sq; tagFilter = st;
  return h || '<p class="mut">Tapez pour chercher dans tous vos événements, toutes vues confondues.</p>';
}
function gauge(total) {
  const goal = settings.week * 60, p = Math.min(100, Math.round(total / goal * 100)), diff = total - goal;
  return `<div class="gauge${diff > 0 ? ' over' : ''}"><div class="gl"><span><b>${F(total, 1)}</b> sur ${F(goal, 1)}</span><span class="mut">${p} %</span></div><div class="gb"><i style="width:${p}%"></i></div><small class="mut">${diff > 0 ? `+${F(diff)} au-dessus de l’objectif` : diff < 0 ? `Il reste ${F(-diff)}` : 'Objectif atteint'}</small></div>`;
}
function recupDlg(k) {
  const v = recups[k] || settings.normal * 60;
  dlg.innerHTML = `<h2>Récupération</h2><p class="mut">${fr(pd(k), { weekday: 'long', day: 'numeric', month: 'long' })}<br>Heures sup. récupérées ce jour-là : elles se déduisent de votre solde.</p>
    <div class="chips"><button data-rv="${settings.normal * 60}">Journée (${F(settings.normal * 60)})</button><button data-rv="${Math.round(settings.normal * 30)}">Demi-journée (${F(Math.round(settings.normal * 30))})</button></div>
    <label>Durée récupérée (minutes)<input type="number" id="r-min" min="5" max="1440" step="5" value="${v}"></label>
    <div class="btns"><button class="ghost" data-act="close">Annuler</button>${recups[k] ? `<button class="ghost" data-act="delrecup" data-k="${k}">Retirer</button>` : ''}<button data-act="saverecup" data-k="${k}">Enregistrer</button></div>`;
  dlg.showModal();
}
function pauseDlg(k) {
  const x = Calc.byDay(events, opts())[k]; if (!x) return;
  dlg.innerHTML = `<h2>Pause déjeuner</h2><p class="mut">${fr(pd(k), { weekday: 'long', day: 'numeric', month: 'long' })}<br>${x.manual ? 'Valeur saisie à la main.' : 'Calcul automatique : ' + F(x.pause)}</p>
    <label>Pause à déduire (minutes, 0 = aucune)<input type="number" id="p-min" min="0" max="480" step="5" value="${x.pause}"></label>
    <div class="btns"><button class="ghost" data-act="close">Annuler</button><button class="ghost" data-act="autopause" data-k="${k}">Automatique</button><button data-act="savepause" data-k="${k}">Enregistrer</button></div>`;
  dlg.showModal();
}
async function saveSettings() {
  const n = id => +$('#' + id).value, s = { normal: n('s-n'), pause: n('s-p'), from: n('s-f'), to: n('s-t'), week: n('s-w'), prep: n('s-pd'), otMax: n('s-om'), calcMode: 'presence' };
  if (!(s.normal > 0 && s.normal <= 16) || !(s.otMax > 0 && s.otMax <= 2000) || !(s.prep >= 0 && s.prep <= 600) || !(s.week > 0 && s.week <= 80) || !(s.pause >= 0 && s.pause <= 240) || !(s.from >= 0 && s.to > s.from && s.to <= 24)) return toast('Valeurs invalides');
  settings = s; await putMeta('settings', s); render(); toast('Règles enregistrées');
}
function applyTheme() {
  let t = localStorage.getItem('theme') || 'violet';
  if (!THEMES[t]) t = 'violet';
  if (t === 'auto') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'aurore' : 'cloud';
  document.documentElement.dataset.theme = t;
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
}
document.addEventListener('change', async e => {
  const el = e.target;
  if (/^c-[ab][12]$/.test(el.id)) { cmp2[el.id.slice(2)] = el.value; try { localStorage.setItem('cmp2', JSON.stringify(cmp2)); } catch (e) {} render(); }
  else if (el.id === 'bs') { bscope = el.value; localStorage.setItem('bscope', bscope); render(); }
  else if (el.id === 'bg') { bgroup = el.value; bfilter = ''; render(); }
  else if (el.id === 'bt') { bfilter = el.value; render(); }
  else if (el.dataset && el.dataset.tname) { const t = byId(el.dataset.lk, el.dataset.tname), v = el.value.trim(); if (t && v) { t.name = v.slice(0, 40); await putMeta(el.dataset.lk, getList(el.dataset.lk)); } else if (t) el.value = t.name; }
});

const LABELS = { tags: ['Tags', 'Sans tag', 'tag', 'Tag'], entities: ['Maisons', 'Sans maison', 'maison', 'Maison'], rooms: ['Salles', 'Sans salle', 'salle', 'Salle'] };
const getList = k => (k === 'tags' ? tags : k === 'entities' ? entities : rooms);
const setList = (k, v) => { if (k === 'tags') tags = v; else if (k === 'entities') entities = v; else rooms = v; };
const byId = (k, id) => getList(k).find(t => t.id === id);
const gids = (k, e) => (k === 'tags' ? e.tags || [] : k === 'entities' ? (e.entity ? [e.entity] : []) : e.rooms || []);
const CCLS = { tags: '', entities: 'en', rooms: 'rm' };
const chip = (t, cls) => `<i class="tg ${cls}" style="--tc:${t.c}">${esc(t.name)}</i>`;
const mergeTags = (a, b) => { const m = new Map(a.map(t => [t.id, t])); b.forEach(t => m.set(t.id, t)); return [...m.values()]; };
// Ligne 1 : entité (pleine) + salles (contour) ; ligne 2 : tags (teintés). Rien si vide.
function metaChips(e) {
  const en = e.entity && byId('entities', e.entity), rs = (e.rooms || []).map(i => byId('rooms', i)).filter(Boolean), tg = (e.tags || []).map(i => byId('tags', i)).filter(Boolean);
  const more = n => (n > 0 ? `<i class="tg more">+${n}</i>` : '');
  return (en || rs.length ? `<div class="tgs">${en ? chip(en, 'en') : ''}${rs.slice(0, 2).map(r => chip(r, 'rm')).join('')}${more(rs.length - 2)}</div>` : '') + (tg.length ? `<div class="tgs">${tg.slice(0, 3).map(t => chip(t, '')).join('')}${more(tg.length - 3)}</div>` : '');
}
const metaNames = e => [e.entity && byId('entities', e.entity), ...(e.rooms || []).map(i => byId('rooms', i)), ...(e.tags || []).map(i => byId('tags', i))].map(t => (t || {}).name || '').join(' ');
function detailMeta(e) {
  const en = e.entity && byId('entities', e.entity), rs = (e.rooms || []).map(i => byId('rooms', i)).filter(Boolean), tg = (e.tags || []).map(i => byId('tags', i)).filter(Boolean);
  const rows = [['Maison', en ? chip(en, 'en') : ''], ['Salles', rs.map(r => chip(r, 'rm')).join('')], ['Tags', tg.map(t => chip(t, '')).join('')]].filter(r => r[1]);
  return rows.length ? `<div class="dmeta">${rows.map(([l, h]) => `<div><span>${l}</span><div class="tgs">${h}</div></div>`).join('')}</div>` : '';
}
async function addItem(k, name) {
  const L = getList(k), ex = L.find(t => t.name.toLowerCase() === name.toLowerCase()); if (ex) return ex;
  const t = { id: Calc.uid(), name: name.slice(0, 40), c: Calc.TAGCOL[L.length % Calc.TAGCOL.length] };
  L.push(t); await putMeta(k, L); return t;
}
function tagFilterRow() {
  return tags.length ? `<div class="tgs" style="margin:0 0 8px">${tags.map(t => `<button class="tg sel${tagFilter.has(t.id) ? ' on' : ''}" style="--tc:${t.c}" data-tf="${t.id}">${esc(t.name)}</button>`).join('')}</div>` : '';
}
let openDD = '';
function renderFormTags() {
  const sel = { tags: new Set(editing.tags || []), entities: new Set(editing.entity ? [editing.entity] : []), rooms: new Set(editing.rooms || []) };
  const title = { entities: 'Maison', rooms: 'Salles', tags: 'Tags' };
  for (const k of ['entities', 'rooms', 'tags']) {
    const names = getList(k).filter(t => sel[k].has(t.id)).map(t => t.name), open = openDD === k;
    const val = names.length ? (names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ')) : '—';
    $('#f-' + k).innerHTML = `<div class="dd${open ? ' open' : ''}"><button type="button" class="ddb" data-dd="${k}" aria-expanded="${open}"><span class="ddl">${title[k]}</span><span class="ddv${names.length ? '' : ' none'}">${esc(val)}</span><span class="ddc">${open ? '▴' : '▾'}</span></button>` +
      (open ? `<div class="ddp tgs">${getList(k).map(t => `<button class="tg sel ${CCLS[k]}${sel[k].has(t.id) ? ' on' : ''}" style="--tc:${t.c}" data-ft="${t.id}" data-lk="${k}">${esc(t.name)}</button>`).join('')}<button class="tg add" data-act="newtag" data-lk="${k}">+ ${LABELS[k][2]}</button></div>` : '') + '</div>';
  }
}
const listEditor = k => `<div>${getList(k).map(t => `<div class="trow"><button class="tdot" data-tcol="${t.id}" data-lk="${k}" style="background:${t.c}" aria-label="Changer la couleur"></button><input data-tname="${t.id}" data-lk="${k}" value="${esc(t.name)}" maxlength="40"><button class="ghost tdel" data-tdel="${t.id}" data-lk="${k}" aria-label="Supprimer">✕</button></div>`).join('') || '<p class="mut">Rien pour l’instant.</p>'}</div>
  <div class="trow"><input id="t-new-${k}" placeholder="Nouveau : ${LABELS[k][2]}" maxlength="40"><button class="ghost" data-act="tadd" data-lk="${k}">Ajouter</button></div>`;
const listsPanels = () => ['entities', 'rooms', 'tags'].map(k => `<div class="panel"><h3>${LABELS[k][0]}</h3>${listEditor(k)}</div>`).join('') + '<p class="mut" style="margin:-4px 4px 10px">Touchez le rond pour changer la couleur. Renommer met à jour tous les événements ; supprimer retire l’élément des événements.</p>';
function gaugeOT(days, y) {
  const ot = Object.keys(days).filter(k => k.startsWith(y + '-')).reduce((s, k) => s + days[k].ot, 0), max = settings.otMax * 60, p = Math.min(100, Math.round(ot / max * 100)), left = max - ot;
  return `<div class="gauge${ot > max ? ' over' : p >= 80 ? ' warn' : ''}"><div class="gl"><span>Heures sup. ${y} : <b>${F(ot, 1)}</b> sur ${F(max, 1)}</span><span class="mut">${p} %</span></div><div class="gb"><i style="width:${p}%"></i></div><small class="mut">${left >= 0 ? `Il reste ${F(left)} avant le plafond annuel` : `Plafond dépassé de ${F(-left)}`}</small>${otExtra(ot, y, max)}</div>`;
}
function otExtra(ot, y, max) {
  const rc = Object.entries(recups).filter(([k]) => k.startsWith(y + '-')).reduce((s, [, v]) => s + v, 0), fc = Calc.forecast(ot, y);
  return (rc ? `<br><small class="mut">Récupéré : ${F(rc)} · <b>Solde d’heures sup. : ${F(ot - rc)}</b></small>` : '') +
    (fc ? `<br><small class="${fc > max ? 'warn' : 'mut'}">Prévision fin ${y} : ≈ ${F(fc, 1)}${fc > max ? ' (au-dessus du plafond)' : ''}</small>` : '');
}
function normBG() { if (bgroup !== 'total' && !getList(bgroup).length) { bgroup = 'total'; bfilter = ''; } else if (false) { const f = ['tags', 'entities', 'rooms'].find(k => getList(k).length); if (f && f !== bgroup) { bgroup = f; bfilter = ''; } } }
const bilanEvents = () => (bgroup === 'total' || bfilter === '' ? events : bfilter === '__none' ? events.filter(e => !gids(bgroup, e).length) : events.filter(e => gids(bgroup, e).includes(bfilter)));

/* ---------- Événements ---------- */
document.addEventListener('click', async e => {
  if (!e.target.closest('#vfab,#vlist')) $('#vlist').hidden = true;
  const t = e.target.closest('#vfab,[data-view],[data-nav],[data-sel],[data-add],[data-id],[data-act],[data-pause],[data-ym],[data-th],[data-dtab],[data-travel],[data-delphoto],[data-zoom],[data-add-sel],[data-cp],[data-dd],[data-recup],[data-rv],[data-tpl],[data-prep],[data-tf],[data-ft],[data-tcol],[data-tdel]'); if (!t) return;
  const d = t.dataset;
  if (t.id === 'vfab') { $('#vlist').hidden = !$('#vlist').hidden; if (!$('#vlist').hidden) $('#toast').classList.remove('show', 'act'); return; }
  if (d.dtab || d.view || d.nav !== undefined || d.sel || d.th || d.travel !== undefined || d.prep !== undefined) haptic();
  if (d.zoom !== undefined) { t.classList.toggle('zoom'); return; }
  if (d.delphoto !== undefined) { editing.photos.splice(+d.delphoto, 1); renderPhotos(); return; }
  if (d.dtab) { dtab = d.dtab; try { localStorage.setItem('dtab', dtab); } catch (e) {} return render(); }
  if (d.view) {
    animKind = 'up'; view = d.view; $('#vlist').hidden = true;
    if (view === 'jour') { const s = pd(sel); if (s.getFullYear() === cur.getFullYear() && s.getMonth() === cur.getMonth()) cur = s; }
    return render();
  }
  if (d.nav !== undefined) {
    const n = +d.nav, u = unit(); animKind = n > 0 ? 'r' : n < 0 ? 'l' : 'up';
    if (!n) { cur = new Date(); sel = iso(cur); }
    else if (u === 'jour') cur = addDays(cur, n);
    else if (u === 'semaine') cur = addDays(cur, 7 * n);
    else if (u === 'annee') cur = new Date(cur.getFullYear() + n, cur.getMonth(), 1);
    else cur = new Date(cur.getFullYear(), cur.getMonth() + n, 1);
    return render();
  }
  if (d.sel) { sel = d.sel; if (view === 'annee') { cur = pd(d.sel); view = 'mois'; } return render(); }
  if (d.ym) { const [yy, mm] = d.ym.split('-'); cur = new Date(+yy, +mm - 1, 1); view = 'mois'; return render(); }
  if (d.add) return formDlg(blank(d.add));
  if (d.pause) return pauseDlg(d.pause);
  if (d.recup) return recupDlg(d.recup);
  if (d.addSel) { sel = d.addSel; cur = pd(sel); view = 'jour'; return render(); }
  if (d.cp) {
    const y = cur.getFullYear(), m = cur.getMonth();
    cmp2 = d.cp === 'm' ? { a1: iso(new Date(y, m, 1)), a2: iso(new Date(y, m + 1, 0)), b1: iso(new Date(y, m - 1, 1)), b2: iso(new Date(y, m, 0)) } : { a1: `${y}-01-01`, a2: `${y}-12-31`, b1: `${y - 1}-01-01`, b2: `${y - 1}-12-31` };
    try { localStorage.setItem('cmp2', JSON.stringify(cmp2)); } catch (e) {} return render();
  }
  if (d.rv !== undefined) { $('#r-min').value = d.rv; return; }
  if (d.th) { localStorage.setItem('theme', d.th); applyTheme(); return render(); }
  if (d.prep !== undefined) { $('#f-prep').value = d.prep; return calcForm(); }
  if (d.travel !== undefined) { $('#f-travel').value = d.travel; return calcForm(); }
  if (d.tf) { if (tagFilter.has(d.tf)) tagFilter.delete(d.tf); else tagFilter.add(d.tf); return render(); }
  if (d.tpl) {
    const t = templates.find(x => x.id === d.tpl); if (!t) return;
    $('#f-name').value = t.name; $('#f-s').value = t.start; $('#f-e').value = t.end; $('#f-prep').value = t.prep; $('#f-travel').value = t.travel || 0;
    editing.entity = byId('entities', t.entity) ? t.entity : ''; editing.rooms = t.rooms.filter(i => byId('rooms', i)); editing.tags = t.tags.filter(i => byId('tags', i));
    calcForm(); return renderFormTags();
  }
  if (d.dd) { openDD = openDD === d.dd ? '' : d.dd; return renderFormTags(); }
  if (d.ft) {
    const k = d.lk;
    if (k === 'entities') { editing.entity = editing.entity === d.ft ? '' : d.ft; openDD = ''; }
    else { const on = new Set(editing[k]); if (on.has(d.ft)) on.delete(d.ft); else on.add(d.ft); editing[k] = [...on]; }
    return renderFormTags();
  }
  if (d.tcol) { const t = byId(d.lk, d.tcol); t.c = Calc.TAGCOL[(Calc.TAGCOL.indexOf(t.c) + 1) % Calc.TAGCOL.length]; await putMeta(d.lk, getList(d.lk)); return render(); }
  if (d.tdel) {
    const k = d.lk, t = byId(k, d.tdel); if (!t || !confirm(`Supprimer « ${t.name} » ? Il sera retiré des événements.`)) return;
    const strip = e => (k === 'tags' ? { ...e, tags: (e.tags || []).filter(x => x !== t.id) } : k === 'rooms' ? { ...e, rooms: (e.rooms || []).filter(x => x !== t.id) } : { ...e, entity: '' });
    const ch = events.filter(e => gids(k, e).includes(t.id)).map(strip);
    if (ch.length) await bulk(ch, false);
    setList(k, getList(k).filter(x => x.id !== t.id)); if (k === 'tags') tagFilter.delete(t.id); if (bgroup === k && bfilter === t.id) bfilter = '';
    await putMeta(k, getList(k)); await load(); return render();
  }
  switch (d.act) {
    case 'addphoto': return $('#pfile').click();
    case 'new': return formDlg(blank());
    case 'close': return dlg.close();
    case 'save': return saveForm();
    case 'edit': dlg.close(); return formDlg({ ...events.find(x => x.id === d.id) });
    case 'del': { undoSt = snap([d.id]); await del(d.id); await load(); dlg.close(); render(); return toast('Événement supprimé', 'Annuler'); }
    case 'undo': {
      const u = undoSt; if (!u) return; undoSt = null;
      for (const [id, prev] of u.ev) { if (prev) await save(prev); else await del(id); }
      recups = u.recups; dayPause = u.dayPause; await putMeta('recups', recups); await putMeta('dayPause', dayPause); await load();
      const f = u.ev.find(x => x[1]); if (f) { sel = f[1].date; cur = pd(sel); }
      if (dlg.open) dlg.close(); render(); return toast('Action annulée');
    }
    case 'dup': dlg.close(); return formDlg({ ...events.find(x => x.id === d.id), id: Calc.uid() });
    case 'savepause': undoSt = snap([]); dayPause[d.k] = Math.max(0, Math.min(480, +$('#p-min').value || 0)); await putMeta('dayPause', dayPause); dlg.close(); render(); return toast('Pause enregistrée', 'Annuler');
    case 'autopause': undoSt = snap([]); delete dayPause[d.k]; await putMeta('dayPause', dayPause); dlg.close(); render(); return toast('Pause automatique rétablie', 'Annuler');
    case 'saverecup': { const m = Math.round(+$('#r-min').value || 0); if (m < 1 || m > 1440) return toast('Durée invalide'); undoSt = snap([]); recups[d.k] = m; await putMeta('recups', recups); dlg.close(); render(); return toast('Récupération enregistrée', 'Annuler'); }
    case 'delrecup': undoSt = snap([]); delete recups[d.k]; await putMeta('recups', recups); dlg.close(); render(); return toast('Récupération retirée', 'Annuler');
    case 'tfill': { let t = {}; try { t = JSON.parse(localStorage.getItem('lastTimes') || '{}'); } catch (e) {} if (!t.start) return toast('Aucun horaire récent à reprendre');
      document.querySelectorAll('[data-ts]').forEach(i => { if (!i.value) i.value = t.start; }); document.querySelectorAll('[data-te]').forEach(i => { if (!i.value) i.value = t.end; }); return; }
    case 'tsave': {
      const up = []; let bad = 0;
      for (const e of todoList()) {
        const s0 = document.querySelector(`[data-ts="${e.id}"]`), e0 = document.querySelector(`[data-te="${e.id}"]`); if (!s0) continue;
        if (!s0.value && !e0.value) continue; if (!s0.value || !e0.value) { bad++; continue; }
        up.push({ ...e, start: s0.value, end: e0.value });
      }
      if (bad) return toast('Renseignez début ET fin sur chaque ligne');
      if (!up.length) return toast('Rien à enregistrer');
      undoSt = snap(up.map(x => x.id)); await bulk(up, false); await load(); render(); return toast(`${up.length} événement(s) complété(s)`, 'Annuler');
    }
    case 'savesettings': return saveSettings();
    case 'export': return exportJSON();
    case 'ics': return icsDlg();
    case 'icsgo': return exportICS(d.m);
    case 'search': return searchDlg();
    case 'xlsx': return exportXLSX();
    case 'xlsxb': { const sub = bgroup !== 'total' && bfilter && bfilter !== '__none' ? (byId(bgroup, bfilter) || {}).name : ''; return exportXLSX(bilanEvents().filter(e => e.date >= bRange[0] && e.date <= bRange[1]), (sub || '').replace(/[^\w\u00C0-\u017F-]+/g, '_')); }
    case 'print': return window.print();
    case 'savetpl': {
      const g = i => $('#' + i).value.trim(), name = g('f-name'); if (!name) return toast('Donnez d’abord un nom à l’événement');
      const t = { id: Calc.uid(), name, start: g('f-s'), end: g('f-e'), prep: Math.max(0, Math.round(+g('f-prep') || 0)), travel: Math.max(0, Math.round(+g('f-travel') || 0)), entity: editing.entity || '', rooms: editing.rooms || [], tags: editing.tags || [] };
      templates = [...templates.filter(x => x.name.toLowerCase() !== name.toLowerCase()), t]; await putMeta('templates', templates); return toast('Modèle enregistré');
    }
    case 'deltpl': templates = templates.filter(x => x.id !== d.k); await putMeta('templates', templates); return render();
    case 'tadd': { const i = $('#t-new-' + d.lk); if (i.value.trim()) await addItem(d.lk, i.value.trim()); return render(); }
    case 'newtag': {
      const k = d.lk, n = prompt(`Nom ${k === 'entities' ? 'de la maison' : k === 'rooms' ? 'de la salle' : 'du tag'}`);
      if (n && n.trim()) { const t = await addItem(k, n.trim()); if (k === 'entities') editing.entity = t.id; else editing[k] = [...new Set([...(editing[k] || []), t.id])]; }
      return renderFormTags();
    }
    case 'tabimport': $('#xfile').value = ''; return $('#xfile').click();
    case 'dotab': {
      const ids = [], evs = [];
      for (const x of pending.tab) {
        const entity = x.entityName ? (await addItem('entities', x.entityName)).id : '', rms = [], tgs = [];
        for (const n of x.roomNames) rms.push((await addItem('rooms', n)).id);
        for (const n of x.tagNames) tgs.push((await addItem('tags', n)).id);
        evs.push({ id: Calc.uid(), name: x.name, date: x.date, start: x.start, end: x.end, prepStart: '', prepEnd: '', prep: x.prep ?? settings.prep, travel: x.travel || 0, comment: x.comment, tags: [...new Set(tgs)], entity, rooms: [...new Set(rms)] });
      }
      undoSt = { ev: evs.map(e => [e.id, null]), recups: { ...recups }, dayPause: { ...dayPause } };
      await bulk(evs, false); await load(); dlg.close(); render(); return toast(`${evs.length} événement(s) importé(s)`, 'Annuler');
    }
    case 'icsimport': $('#icsfile').value = ''; return $('#icsfile').click();
    case 'doics': await bulk(pending.sel.map(e => ({ ...e, prep: settings.prep })), false); await load(); dlg.close(); render(); return toast(`${pending.sel.length} événement(s) ajouté(s) : complétez les horaires`);
    case 'import': $('#file').value = ''; return $('#file').click();
    case 'merge': case 'replace':
      if (d.act === 'replace' && !confirm('Remplacer TOUTES les données actuelles par celles du fichier ?')) return;
      await bulk(pending.events, d.act === 'replace');
      dayPause = d.act === 'replace' ? { ...pending.dayPause } : { ...dayPause, ...pending.dayPause }; await putMeta('dayPause', dayPause);
      recups = d.act === 'replace' ? { ...(pending.recups || {}) } : { ...recups, ...(pending.recups || {}) }; await putMeta('recups', recups);
      templates = d.act === 'replace' ? [...(pending.templates || [])] : [...templates, ...(pending.templates || []).filter(t => !templates.some(x => x.id === t.id))]; await putMeta('templates', templates);
      for (const k of ['tags', 'entities', 'rooms']) { setList(k, d.act === 'replace' ? [...(pending[k] || [])] : mergeTags(getList(k), pending[k] || [])); await putMeta(k, getList(k)); }
      if (d.act === 'replace' && pending.settings) { settings = { ...DEF, ...pending.settings }; await putMeta('settings', settings); } await load(); dlg.close(); render(); return toast(`${pending.events.length} événement(s) importé(s)`);
  }
  if (d.id) detail(d.id);
});
document.addEventListener('input', e => {
  if (e.target.id === 'q') { q = e.target.value; $('#res').innerHTML = results(); }
  else if (e.target.id === 'gq') $('#gres').innerHTML = gsearch();
  else if (e.target.id === 'f-date' || e.target.id === 'f-date2') { mdRender(); calcForm(); }
  else if (e.target.id && e.target.id.startsWith('i-')) icsPreview();
  else if (dlg.open && e.target.id && e.target.id.startsWith('f-')) calcForm();
});
$('#file').addEventListener('change', e => onFile(e.target.files[0]));
$('#icsfile').addEventListener('change', e => onICS(e.target.files[0]));
$('#xfile').addEventListener('change', e => onTable(e.target.files[0]));

(async () => {
  applyTheme(); if (!localStorage.getItem('firstUse')) localStorage.setItem('firstUse', new Date().toISOString());
  try { db = await open(); await load(); } catch (e) { $('#main').innerHTML = '<p class="warn">Stockage local indisponible. Évitez la navigation privée.</p>'; return; }
  render();
  if (/[?&]view=today/.test(location.search)) { history.replaceState(null, '', location.pathname); view = 'auj'; render(); }
  if (/[?&]new=1/.test(location.search)) { history.replaceState(null, '', location.pathname); formDlg(blank()); }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator) {
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) $('#upd').hidden = false; });
    navigator.serviceWorker.register('sw.js').then(r => r.update()).catch(() => {});
  }
})();

// v24 : photo de l'événement, rafraîchissement de « Aujourd'hui », balayage
$('#pfile').addEventListener('change', async e => {
  const fs = [...e.target.files]; e.target.value = '';
  for (const f of fs) { if ((editing.photos || []).length >= 3) break; try { editing.photos.push(await shrink(f)); } catch (x) { toast('Image illisible'); } }
  renderPhotos();
});
setInterval(() => { if (view === 'auj' && !dlg.open && !document.hidden) render(); }, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && view === 'auj' && !dlg.open) render(); });
(() => {
  let x0 = 0, y0 = 0, t0 = 0, ok = false;
  const m = $('#main');
  m.addEventListener('touchstart', e => { const t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; t0 = Date.now(); ok = e.touches.length === 1 && !e.target.closest('input,select,textarea,.scroll,.dtabs,table'); }, { passive: true });
  m.addEventListener('touchend', e => {
    if (!ok || dlg.open || !['jour', 'semaine', 'mois', 'annee', 'bilan'].includes(view)) return;
    const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    if (Date.now() - t0 > 700 || Math.abs(dx) < 70 || Math.abs(dx) < 1.8 * Math.abs(dy)) return;
    const b = document.querySelector(`#top [data-nav="${dx < 0 ? 1 : -1}"]`); if (b) b.click();
  }, { passive: true });
})();
