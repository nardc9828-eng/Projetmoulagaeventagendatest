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
  const durations = ev => ({ prep: prepOf(ev), real: len(iv(ev.start, ev.end)) });
  // Regroupe par date (un événement qui passe minuit reste rattaché à sa date de début)
  function byDay(events, o = {}) {
    const NORM = o.normal ?? NORMAL, PA = o.pause ?? PAUSE, LF = o.from ?? LUNCH_FROM, LT = o.to ?? LUNCH_TO, dp = o.dayPause || {}, MODE = o.mode;
    const days = {};
    for (const ev of events) {
      const d = days[ev.date] || (days[ev.date] = { events: [], r: [], prep: 0 });
      d.events.push(ev);
      d.r.push(iv(ev.start, ev.end));
      d.prep += prepOf(ev);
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
    const s = { jours: list.length, span: 0, prep: 0, real: 0, presence: 0, pause: 0, total: 0, normal: 0, ot: 0 };
    for (const d of list) for (const k of ['span', 'prep', 'real', 'presence', 'pause', 'total', 'normal', 'ot']) s[k] += d[k];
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
      if (Array.isArray(e.tags)) ev.tags = e.tags.map(String).slice(0, 20);
      if (typeof e.entity === 'string' && e.entity) ev.entity = e.entity;
      if (Array.isArray(e.rooms)) ev.rooms = e.rooms.map(String).slice(0, 20);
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
    const templates = (Array.isArray(src.templates) ? src.templates : []).filter(t => t && t.id && t.name).map(t => ({ id: String(t.id), name: String(t.name).slice(0, 60), start: RE.test(t.start || '') ? t.start : '', end: RE.test(t.end || '') ? t.end : '', prep: Math.max(0, Math.min(1440, Math.round(+t.prep || 0))), entity: String(t.entity || ''), rooms: ids(t.rooms), tags: ids(t.tags) }));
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
  function toICS(events) {
    const esc = t => String(t || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
    const ymd = d => d.replace(/-/g, ''), p2 = n => String(n).padStart(2, '0');
    const hm = t => { const [h, m] = t.split(':'); return p2(h) + m + '00'; };
    const nextDay = d => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + 1); return x.getFullYear() + p2(x.getMonth() + 1) + p2(x.getDate()); };
    const fold = l => l.length <= 73 ? l : l.match(/.{1,73}/g).join('\r\n ');
    const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
    const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Agenda Evenements//FR', 'CALSCALE:GREGORIAN'];
    for (const e of events) {
      L.push('BEGIN:VEVENT', 'UID:' + e.id + '@agenda-evenements', 'DTSTAMP:' + stamp, 'SUMMARY:' + esc(e.name));
      const r = iv(e.start, e.end);
      if (r) L.push('DTSTART:' + ymd(e.date) + 'T' + hm(e.start), 'DTEND:' + (r[1] > 1440 ? nextDay(e.date) : ymd(e.date)) + 'T' + hm(e.end));
      else L.push('DTSTART;VALUE=DATE:' + ymd(e.date), 'DTEND;VALUE=DATE:' + nextDay(e.date));
      if (e.comment) L.push('DESCRIPTION:' + esc(e.comment));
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
  const api = { forecast, rests, groupStats, tagStats, TAGCOL, toICS, parseICS, NORMAL, tm, iv, union, durations, byDay, sum, monthly, fmt, uid, validate };
  if (typeof module !== 'undefined') module.exports = api; else g.Calc = api;
})(this);
