/* Calculs partagés (téléphone + ordinateur). Les durées sont en minutes. */
(function (g) {
  const NORMAL = 420; // 7 h de travail effectif par jour (8 h de présence - 1 h de pause)
  const PAUSE = 60, LUNCH_FROM = 720, LUNCH_TO = 840; // pause déjeuner 1 h, plage 12h-14h
  const RE = /^([01]?\d|2[0-3]):[0-5]\d$/;
  const tm = s => (s && RE.test(s) ? +s.split(':')[0] * 60 + +s.split(':')[1] : null);
  // Intervalle [début, fin] en minutes ; si la fin est avant le début, elle tombe après minuit (+24 h)
  function iv(a, b) {
    const s = tm(a), e = tm(b);
    if (s === null || e === null) return null;
    return [s, e < s ? e + 1440 : e];
  }
  const len = i => (i ? i[1] - i[0] : 0);
  // Durée de l'union des intervalles : un même horaire n'est jamais compté deux fois
  function union(list) {
    const a = list.filter(Boolean).sort((x, y) => x[0] - y[0]);
    let tot = 0, cs = null, ce = null;
    for (const [s, e] of a) {
      if (cs === null) { cs = s; ce = e; }
      else if (s <= ce) ce = Math.max(ce, e);
      else { tot += ce - cs; cs = s; ce = e; }
    }
    return cs === null ? tot : tot + ce - cs;
  }
  // Préparation : durée en minutes saisie par événement (anciennes données : plage prepStart-prepEnd)
  const prepOf = ev => (ev.prep !== undefined ? Math.max(0, +ev.prep || 0) : len(iv(ev.prepStart, ev.prepEnd)));
  // Déplacement : minutes par événement, statistique seule (jamais dans le temps event ni les heures sup.)
  const travelOf = ev => Math.max(0, +ev.travel || 0);
  const durations = ev => ({ prep: prepOf(ev), travel: travelOf(ev), real: len(iv(ev.start, ev.end)) });
  // Regroupe par date (un événement qui passe minuit reste rattaché à sa date de début)
  function byDay(events, o = {}) {
    const NORM = o.normal ?? NORMAL, PA = o.pause ?? PAUSE, LF = o.from ?? LUNCH_FROM, LT = o.to ?? LUNCH_TO, dp = o.dayPause || {}, MODE = o.mode;
    const days = {};
    for (const ev of events) {
      const d = days[ev.date] || (days[ev.date] = { events: [], r: [], prep: 0, travel: 0 });
      d.events.push(ev);
      d.r.push(iv(ev.start, ev.end));
      d.prep += prepOf(ev);
      d.travel += travelOf(ev);
    }
    for (const k in days) {
      const d = days[k];
      d.events.sort((a, b) => (a.start || '99').localeCompare(b.start || '99'));
      d.real = d.presence = union(d.r); // temps sur site (sans double comptage)
      // Temps event : du début du 1er événement à la fin du dernier (coupures comprises)
      const rs = d.r.filter(Boolean);
      d.span = rs.length ? Math.max(...rs.map(i => i[1])) - Math.min(...rs.map(i => i[0])) : 0;
      // Pause déjeuner : 1 h déduite si vous êtes présent sur la plage 12h-14h,
      // moins l'éventuelle coupure déjà présente dans cette plage.
      const win = union(d.r.map(i => i && [Math.max(i[0], LF), Math.min(i[1], LT)]).filter(i => i && i[1] > i[0]));
      const gap = (LT - LF) - win;
      d.pause = Math.min(Math.max(0, PA - gap), win);
      d.manual = dp[k] !== undefined; // pause saisie à la main pour ce jour
      if (d.manual) d.pause = Math.min(dp[k], d.presence);
      if (MODE === 'event') { d.pause = 0; d.manual = false; d.total = d.span + d.prep; } // option : temps event + préparation, sans pause
      else d.total = d.presence - d.pause; // défaut : présence - pause (la préparation n'est PAS comptée)
      d.normal = Math.min(d.total, NORM);
      d.ot = Math.max(0, d.total - NORM);
    }
    return days;
  }
  function sum(list) {
    const s = { jours: list.length, span: 0, prep: 0, travel: 0, real: 0, presence: 0, pause: 0, total: 0, normal: 0, ot: 0 };
    for (const d of list) for (const k of ['span', 'prep', 'travel', 'real', 'presence', 'pause', 'total', 'normal', 'ot']) s[k] += d[k];
    return s;
  }
  function monthly(days) {
    const m = {};
    for (const k of Object.keys(days).sort()) {
      const key = k.slice(0, 7), d = days[k];
      const x = m[key] || (m[key] = { month: key, evenements: 0, days: [] });
      x.evenements += d.events.length;
      x.days.push(d);
    }
    return Object.values(m).map(x => ({ month: x.month, evenements: x.evenements, ...sum(x.days) }));
  }
  const fmt = (m, short) => {
    const h = Math.floor(m / 60), mm = m % 60;
    return short && mm === 0 ? h + 'h' : h + 'h' + String(mm).padStart(2, '0');
  };
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  // Vérifie un fichier JSON importé
  function validate(data) {
    const errors = [], warnings = [], events = [], seen = new Set();
    const arr = Array.isArray(data) ? data : data && data.events;
    if (!Array.isArray(arr)) return { ok: false, errors: ['Fichier invalide : la liste "events" est introuvable.'], warnings, events };
    arr.forEach((e, i) => {
      const p = 'Événement ' + (i + 1) + (e && e.name ? ' (« ' + e.name + ' »)' : '');
      if (!e || typeof e !== 'object') return errors.push(p + ' : format invalide');
      if (!e.name || typeof e.name !== 'string') return errors.push(p + ' : nom manquant');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date || '') || isNaN(new Date(e.date))) return errors.push(p + ' : date invalide');
      const ev = { id: String(e.id || uid()), name: e.name.trim(), date: e.date, comment: String(e.comment || '') };
      if (e.link) ev.link = String(e.link).slice(0, 500);
      if (Array.isArray(e.photos)) ev.photos = e.photos.filter(p => typeof p === 'string' && p.length <= 700000 && /^data:image\/(jpeg|png|webp);base64,/.test(p)).slice(0, 3);
      if (Array.isArray(e.tags)) ev.tags = e.tags.map(String).slice(0, 20);
      if (typeof e.entity === 'string' && e.entity) ev.entity = e.entity;
      if (Array.isArray(e.rooms)) ev.rooms = e.rooms.map(String).slice(0, 20);
      if (e.travel !== undefined) ev.travel = Number.isFinite(+e.travel) ? Math.max(0, Math.min(1440, Math.round(+e.travel))) : 0;
      if (e.prep !== undefined) ev.prep = Number.isFinite(+e.prep) ? Math.max(0, Math.min(1440, Math.round(+e.prep))) : 0;
      let bad = false;
      for (const k of ['prepStart', 'prepEnd', 'start', 'end']) {
        ev[k] = e[k] || '';
        if (ev[k] && tm(ev[k]) === null) { errors.push(p + ' : heure « ' + k + ' » invalide'); bad = true; }
      }
      if (bad) return;
      if (!ev.prepStart !== !ev.prepEnd) warnings.push(p + ' : préparation incomplète (ignorée dans les calculs)');
      if (!ev.start !== !ev.end) warnings.push(p + ' : horaires réels incomplets (ignorés dans les calculs)');
      if (seen.has(ev.id)) return warnings.push(p + ' : identifiant en double (ignoré)');
      seen.add(ev.id);
      events.push(ev);
    });
    const src = data && !Array.isArray(data) ? data : {}, dayPause = {}, st = src.settings;
    for (const [k, v] of Object.entries(src.dayPause || {})) if (/^\d{4}-\d{2}-\d{2}$/.test(k) && Number.isFinite(+v) && v >= 0 && v <= 480) dayPause[k] = +v;
    const settings = st && st.normal > 0 && st.normal <= 16 && st.pause >= 0 && st.to > st.from ? { normal: +st.normal, pause: +st.pause, from: +st.from, to: +st.to, week: st.week > 0 && st.week <= 80 ? +st.week : 35, prep: st.prep >= 0 && st.prep <= 600 ? +st.prep : 0, otMax: st.otMax > 0 && st.otMax <= 2000 ? +st.otMax : 220, calcMode: st.calcMode === 'event' ? 'event' : 'presence' } : null;
    const cleanList = a => { const out = []; for (const t of Array.isArray(a) ? a : []) if (t && t.id && t.name) out.push({ id: String(t.id), name: String(t.name).slice(0, 40), c: /^#[0-9a-fA-F]{6}$/.test(t.c) ? t.c : '#7c3aed' }); return out; };
    const recups = {}; for (const [k, v] of Object.entries(src.recups || {})) if (/^\d{4}-\d{2}-\d{2}$/.test(k) && Number.isFinite(+v) && v > 0 && v <= 1440) recups[k] = Math.round(+v);
    const ids = a => (Array.isArray(a) ? a.map(String) : []);
    const templates = (Array.isArray(src.templates) ? src.templates : []).filter(t => t && t.id && t.name).map(t => ({ id: String(t.id), name: String(t.name).slice(0, 60), start: RE.test(t.start || '') ? t.start : '', end: RE.test(t.end || '') ? t.end : '', prep: Math.max(0, Math.min(1440, Math.round(+t.prep || 0))), travel: Math.max(0, Math.min(1440, Math.round(+t.travel || 0))), entity: String(t.entity || ''), rooms: ids(t.rooms), tags: ids(t.tags) }));
    return { ok: errors.length === 0, errors, warnings, events, dayPause, recups, settings, tags: cleanList(src.tags), entities: cleanList(src.entities), rooms: cleanList(src.rooms), templates };
  }
  // Répartition par tag : un événement avec plusieurs tags compte dans chacun
  const TAGCOL = ['#7c3aed', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#14b8a6', '#64748b'];
  function groupStats(events, list, getIds, o, noneLabel) {
    const one = evs => { const s = sum(Object.values(byDay(evs, o))); s.n = evs.length; return s; };
    const rows = list.map(t => ({ tag: t, ...one(events.filter(e => getIds(e).includes(t.id))) })).filter(r => r.n);
    const none = events.filter(e => !getIds(e).length);
    if (none.length) rows.push({ tag: { id: '', name: noneLabel, c: '#94a3b8' }, ...one(none) });
    return rows.sort((a, b) => b.total - a.total);
  }
  const tagStats = (events, tags, o) => groupStats(events, tags, e => e.tags || [], o, 'Sans tag');
  // Export .ics (agenda du téléphone / ordinateur). Heures "flottantes" = heure locale.
  function toICS(events, o = {}) {
    const esc = t => String(t || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
    const ymd = d => d.replace(/-/g, ''), p2 = n => String(n).padStart(2, '0');
    const hm = t => { const [h, m] = t.split(':'); return p2(h) + m + '00'; };
    const nextDay = d => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + 1); return x.getFullYear() + p2(x.getMonth() + 1) + p2(x.getDate()); };
    const te = new TextEncoder();
    const fold = l => { // lignes de 75 octets maximum (UTF-8), coupure sur un caractère entier
      if (te.encode(l).length <= 75) return l;
      const out = []; let cur = '', n = 0, lim = 75;
      for (const ch of l) { const b = te.encode(ch).length; if (n + b > lim) { out.push(cur); cur = ''; n = 0; lim = 74; } cur += ch; n += b; }
      out.push(cur); return out.join('\r\n ');
    };
    const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
    const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Agenda Evenements//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Agenda Événements'];
    for (const e of events) {
      L.push('BEGIN:VEVENT', 'UID:' + e.id + '@agenda-evenements', 'DTSTAMP:' + stamp, 'SUMMARY:' + esc(e.name));
      const r = iv(e.start, e.end);
      if (r) L.push('DTSTART:' + ymd(e.date) + 'T' + hm(e.start), 'DTEND:' + (r[1] > 1440 ? nextDay(e.date) : ymd(e.date)) + 'T' + hm(e.end));
      else L.push('DTSTART;VALUE=DATE:' + ymd(e.date), 'DTEND;VALUE=DATE:' + nextDay(e.date));
      if (e.comment) L.push('DESCRIPTION:' + esc(e.comment));
      if (e.link && /^https?:\/\//i.test(e.link)) L.push('URL:' + String(e.link).replace(/[\r\n]/g, ''));
      if (o.alarm) { // rappel : nombre de minutes avant, ou 'eve' = la veille à 18 h
        const sm = r ? r[0] : 0, mins = o.alarm === 'eve' ? sm + 360 : +o.alarm;
        if (mins > 0) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc(e.name), 'TRIGGER:-PT' + mins + 'M', 'END:VALARM');
      }
      L.push('END:VEVENT');
    }
    L.push('END:VCALENDAR');
    return L.map(fold).join('\r\n') + '\r\n';
  }
  // Lecture d'un fichier .ics : on ne reprend que nom + date (+ horaire prévu noté en commentaire)
  function parseICS(text) {
    const unesc = x => String(x || '').replace(/\\[nN]/g, '\n').replace(/\\([,;\\])/g, '$1'), p2 = n => String(n).padStart(2, '0');
    const lines = String(text).replace(/\r?\n[ \t]/g, '').split(/\r?\n/), events = [];
    let cur = null, recurring = 0;
    const dt = x => {
      if (!x) return null;
      const m = x.val.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/); if (!m) return null;
      if (m[4] === undefined) return { date: `${m[1]}-${m[2]}-${m[3]}`, allDay: true };
      let d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
      if (m[7]) d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
      return { date: `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`, time: `${p2(d.getHours())}:${p2(d.getMinutes())}` };
    };
    const done = c => {
      const a = dt(c.DTSTART), b = dt(c.DTEND); if (!a) return;
      if (c.RRULE) recurring++;
      const name = unesc(c.SUMMARY && c.SUMMARY.val).trim() || 'Sans titre', uid = String((c.UID && c.UID.val) || name).replace(/[^A-Za-z0-9_.@-]/g, '_');
      const dates = [a.date];
      if (a.allDay && b && b.allDay) { const e0 = new Date(a.date + 'T12:00:00'); for (let i = 1; i < 31; i++) { const x = new Date(e0); x.setDate(x.getDate() + i); const k = `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())}`; if (k >= b.date) break; dates.push(k); } }
      const plan = !a.allDay && a.time ? `Prévu à l’agenda : ${a.time}${b && b.time ? '–' + b.time : ''}` : '';
      const desc = unesc(c.DESCRIPTION && c.DESCRIPTION.val).trim();
      for (const date of dates) events.push({ id: 'ics-' + uid + '-' + date, name, date, prepStart: '', prepEnd: '', start: '', end: '', comment: [plan, desc].filter(Boolean).join('\n') });
    };
    for (const l of lines) {
      if (l === 'BEGIN:VEVENT') cur = {};
      else if (l === 'END:VEVENT') { if (cur) done(cur); cur = null; }
      else if (cur) { const i = l.indexOf(':'); if (i > 0) cur[l.slice(0, i).split(';')[0].toUpperCase()] = { val: l.slice(i + 1) }; }
    }
    return { events, recurring };
  }
  // Repos entre deux journées : écart entre la fin de la dernière journée et le début de la suivante (< min minutes)
  function rests(events, min = 660) {
    const d = {};
    for (const e of events) { const i = iv(e.start, e.end); if (!i) continue; const x = d[e.date] || (d[e.date] = { s: i[0], e: i[1] }); x.s = Math.min(x.s, i[0]); x.e = Math.max(x.e, i[1]); }
    const ks = Object.keys(d).sort(), out = [];
    for (let j = 1; j < ks.length; j++) {
      const n = Math.round((new Date(ks[j] + 'T12:00:00Z') - new Date(ks[j - 1] + 'T12:00:00Z')) / 864e5), gap = n * 1440 + d[ks[j]].s - d[ks[j - 1]].e;
      if (gap < min) out.push({ date: ks[j], prev: ks[j - 1], gap: Math.max(0, gap) });
    }
    return out;
  }
  // Prévision de fin d'année : rythme des heures sup. depuis le 1er janvier, prolongé jusqu'au 31 décembre
  function forecast(otMin, year, now = new Date()) {
    if (+year !== now.getFullYear() || !(otMin > 0)) return null;
    const el = Math.floor((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(now.getFullYear(), 0, 1)) / 864e5) + 1;
    if (el < 30) return null;
    const n = (now.getFullYear() % 4 === 0 && now.getFullYear() % 100 !== 0) || now.getFullYear() % 400 === 0 ? 366 : 365;
    return Math.round(otMin / el * n);
  }
  // ---------- Import Excel / CSV ----------
  function parseCSV(t) {
    t = t.replace(/^﻿/, '');
    const first = t.split(/\r?\n/, 1)[0], delim = [';', '\t', ','].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let r = [], f = '', q = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"' && f === '') q = true;
      else if (c === delim) { r.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; r.push(f); f = ''; rows.push(r); r = []; }
      else f += c;
    }
    if (f !== '' || r.length) { r.push(f); rows.push(r); }
    return rows;
  }
  // Lecture minimale d'un .xlsx (zip « stored » ou « deflate »), première feuille uniquement
  async function readXlsx(buf) {
    const b = new Uint8Array(buf), dv = new DataView(buf), dec = new TextDecoder();
    let e = b.length - 22; while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('zip');
    const n = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true); const files = {};
    for (let i = 0; i < n; i++) {
      const m = dv.getUint16(p + 10, true), cs = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
      const name = dec.decode(b.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
      const st = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
      files[name] = { m, raw: b.subarray(st, st + cs) };
    }
    const get = async name => {
      const f = files[name]; if (!f) return null;
      if (f.m === 0) return dec.decode(f.raw);
      return dec.decode(await new Response(new Blob([f.raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    };
    const un = s => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-fA-F]+);/g, (m, x) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[x] || (x[1] === 'x' ? String.fromCharCode(parseInt(x.slice(2), 16)) : String.fromCharCode(+x.slice(1)))));
    const texts = x => [...x.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(m => un(m[1])).join('');
    const ss = [], sx = await get('xl/sharedStrings.xml');
    if (sx) for (const m of sx.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) ss.push(texts(m[1]));
    const sheet = Object.keys(files).filter(k => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => parseInt(a.replace(/\D/g, '')) - parseInt(b.replace(/\D/g, '')))[0];
    const xml = sheet && await get(sheet); if (!xml) throw new Error('feuille');
    const ci = r => { let k = 0; for (const ch of r.replace(/[^A-Za-z]/g, '').toUpperCase()) k = k * 26 + ch.charCodeAt(0) - 64; return k - 1; };
    const rows = [];
    for (const rm of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const row = [];
      for (const cm of (rm[1] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const at = cm[1], r = (at.match(/\br="([^"]+)"/) || [])[1], t = (at.match(/\bt="([^"]+)"/) || [])[1], inner = cm[2] || '', v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
        let val = '';
        if (t === 'inlineStr') val = texts(inner); else if (t === 's') val = ss[+v] ?? ''; else if (t === 'str' || t === 'b' || t === 'e') val = un(v || ''); else if (v !== undefined) val = +v;
        row[r ? ci(r) : row.length] = val;
      }
      rows.push(Array.from(row, x => (x === undefined ? '' : x)));
    }
    return rows;
  }
  const p2 = n => String(n).padStart(2, '0');
  function dateOf(v) {
    const ok = (y, mo, d) => { const t = new Date(Date.UTC(y, mo - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? `${y}-${p2(mo)}-${p2(d)}` : ''; };
    if (typeof v === 'number') { if (!(v > 20000 && v < 80000)) return ''; const d = new Date(Math.round((v - 25569) * 864e5)); return ok(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()); }
    const s = String(v ?? '').trim(); let m;
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return ok(+m[1], +m[2], +m[3]);
    if ((m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/))) return ok(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
    return '';
  }
  function timeOf(v) {
    if (typeof v === 'number') { if (!(v >= 0 && v < 1)) return ''; const t = Math.round(v * 1440) % 1440; return `${p2(Math.floor(t / 60))}:${p2(t % 60)}`; }
    const m = String(v ?? '').trim().match(/^(\d{1,2})\s*[h:Hh]\s*(\d{0,2})/);
    return m && +m[1] < 24 && +(m[2] || 0) < 60 ? `${p2(+m[1])}:${p2(+(m[2] || 0))}` : '';
  }
  // rows -> événements (noms de maison / salles / tags laissés en clair, l'application crée les listes)
  function rowsToEvents(rows) {
    const nz = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
    let hi = -1, col = {};
    for (let i = 0; i < Math.min(rows.length, 8) && hi < 0; i++) {
      const c = {};
      (rows[i] || []).forEach((h, j) => {
        const x = nz(h); if (!x) return;
        if (c.date === undefined && /^date/.test(x)) c.date = j;
        else if (c.name === undefined && /^(nom|evenement|titre|intitule|libelle|objet)/.test(x)) c.name = j;
        else if (c.start === undefined && /^(debut|start|heure de debut)/.test(x)) c.start = j;
        else if (c.end === undefined && /^(fin|end|heure de fin)/.test(x)) c.end = j;
        else if (c.prep === undefined && /^prepa/.test(x)) { c.prep = j; c.prepH = /\(h\)|heure/.test(x); }
        else if (c.travel === undefined && /^(trajet|deplacement)/.test(x)) { c.travel = j; c.travelH = /\(h\)|heure/.test(x); }
        else if (c.entity === undefined && /^(maison|entite)/.test(x)) c.entity = j;
        else if (c.rooms === undefined && /^salle/.test(x)) c.rooms = j;
        else if (c.comment === undefined && /^(comment|note|remarque)/.test(x)) c.comment = j;
        else if (c.tags === undefined && /^tag/.test(x)) c.tags = j;
      });
      if (c.date !== undefined && c.name !== undefined) { hi = i; col = c; }
    }
    if (hi < 0) return { events: [], skipped: 0, partial: 0, error: 'Colonnes « Date » et « Événement » (ou « Nom ») introuvables dans les premières lignes.' };
    const out = []; let skipped = 0, partial = 0;
    const list = v => String(v ?? '').split(/[,;|]/).map(x => x.trim()).filter(Boolean);
    for (const r of rows.slice(hi + 1)) {
      if (!r || r.every(x => String(x ?? '').trim() === '')) continue;
      const name = String(r[col.name] ?? '').trim(), date = dateOf(r[col.date]);
      if (!name || !date) { skipped++; continue; }
      let start = col.start === undefined ? '' : timeOf(r[col.start]), end = col.end === undefined ? '' : timeOf(r[col.end]);
      if (!start !== !end) { start = end = ''; partial++; }
      let prep = null;
      if (col.prep !== undefined) { const x = r[col.prep], n = typeof x === 'number' ? x : parseFloat(String(x ?? '').replace(',', '.')); prep = Number.isFinite(n) && n >= 0 ? Math.min(1440, Math.round(col.prepH ? n * 60 : n)) : 0; }
      let travel = 0;
      if (col.travel !== undefined) { const x = r[col.travel], n = typeof x === 'number' ? x : parseFloat(String(x ?? '').replace(',', '.')); travel = Number.isFinite(n) && n >= 0 ? Math.min(1440, Math.round(col.travelH ? n * 60 : n)) : 0; }
      out.push({ date, name: name.slice(0, 120), start, end, prep, travel, comment: col.comment === undefined ? '' : String(r[col.comment] ?? '').slice(0, 2000), entityName: col.entity === undefined ? '' : String(r[col.entity] ?? '').trim(), roomNames: col.rooms === undefined ? [] : list(r[col.rooms]), tagNames: col.tags === undefined ? [] : list(r[col.tags]) });
    }
    return { events: out, skipped, partial };
  }
  const api = { parseCSV, readXlsx, rowsToEvents, forecast, rests, groupStats, tagStats, TAGCOL, toICS, parseICS, NORMAL, tm, iv, union, durations, byDay, sum, monthly, fmt, uid, validate };
  if (typeof module !== 'undefined') module.exports = api; else g.Calc = api;
})(this);
