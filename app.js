'use strict';

// ---------- Datos ----------
// Todo se guarda en este celular (localStorage). Exportá un backup desde Ajustes.
// El token de GitHub va en otra clave para que nunca salga en backups ni en los envíos.
const KEY = 'gimnasio:data';
const TOKEN_KEY = 'gimnasio:token';
const DEFAULT_REPO = 'Battlenet84/gimnasio-datos';
const empty = () => ({ version: 2, workouts: [], meals: [], sports: [], routine: null, repo: DEFAULT_REPO, lastSent: null, review: null, health: {}, imported: [] });
let data = load();
let defaultRoutine = null;
data.sports = data.sports.filter(s => s.source !== 'watch');
// Se mejoró cómo se leen los "Anotar" (varias comidas juntas, "ayer"): se vuelven a importar todos.
if (!data.reimport2) {
  data.meals = (data.meals || []).filter(m => m.source !== 'atajo');
  data.sports = (data.sports || []).filter(s => s.source !== 'atajo');
  data.imported = []; data.reimport2 = true; localStorage.setItem(KEY, JSON.stringify(data));
}
// Migración a "Mandar sesión": lo que ya se mandó con el botón viejo queda como sesión enviada.
if (!data.sessionsMigrated) {
  if (data.lastSent) {
    const localDay = (d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)(new Date(data.lastSent));
    const sentDone = w => Object.values(w.entries || {}).some(s => s.some(x => x && x.done));
    data.workouts.forEach(w => { if (!w.sentAt && sentDone(w) && w.date <= localDay) w.sentAt = data.lastSent; });
    data.workouts = data.workouts.filter(w => sentDone(w) || w.date > localDay);
  }
  data.sessionsMigrated = true; localStorage.setItem(KEY, JSON.stringify(data));
}

function load() {
  try { return Object.assign(empty(), JSON.parse(localStorage.getItem(KEY)) || {}); }
  catch { return empty(); }
}
function save() { localStorage.setItem(KEY, JSON.stringify(data)); }
function routine() { return data.routine || defaultRoutine || { name: '', days: [] }; }

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => { const n = parseFloat(String(v).replace(',', '.')); return isNaN(n) ? null : n; };
const avg = a => a.length ? Math.round((a.reduce((t, x) => t + x, 0) / a.length) * 10) / 10 : null;
// ---------- Apple Salud (vía Atajo de iOS que sube salud/AAAA-MM-DD.json al repo privado) ----------
// Los valores pueden venir como texto ("7,2 h", "62 ms"): se toma el primer número y se normalizan unidades.
const firstNum = v => { const m = String(v ?? '').replace(',', '.').match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : null; };
function toMinutes(v) {
  let n = firstNum(v); if (n == null) return null;
  if (/h/i.test(String(v)) && !/min/i.test(String(v))) n *= 60;   // "7.2 h"
  else if (n > 1440) n /= 60;                                     // segundos
  else if (n > 0 && n < 24 && !/min/i.test(String(v))) n *= 60;   // horas sin unidad
  return Math.round(n);
}
const fmtHM = m => m == null ? '–' : `${Math.floor(m / 60)} h ${pad(m % 60)}`;
// Hora de acostarse: se guarda por la mañana en que te despertás (data.bedtimes[AAAA-MM-DD] = "HH:MM").
// Si es de 18 a 23:59 es la noche anterior; si es de 0 a 17:59, ese mismo día de madrugada.
function bedtimeMs(date) {
  const v = (data.bedtimes || {})[date];
  if (!v) return null;
  const [h, m] = v.split(':').map(Number);
  const [y, mo, d] = date.split('-').map(Number);
  return new Date(y, mo - 1, h >= 18 ? d - 1 : d, h, m).getTime();
}
const hm = ms => { const d = new Date(ms); return `${d.getHours()}:${pad(d.getMinutes())}`; };
// Sueño a partir de las muestras sueltas (si el atajo las manda): se une el tiempo dormido
// sin contar dos veces lo que se superpone (iPhone + Watch, etapas) y sin "En cama" ni "Despierto".
function sleepFromSamples(list) {
  const iso = v => String(v || '').trim().replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  const iv = list.filter(m => !/cama|bed|despiert|awake/i.test(String(m.valor || '')))
    .map(m => [new Date(iso(m.inicio)).getTime(), new Date(iso(m.fin)).getTime()])
    .filter(([a, b]) => !isNaN(a) && !isNaN(b) && b > a).sort((x, y) => x[0] - y[0]);
  // Atajos puede traer más de una noche: se toma solo la última (corte si hay más de 4 h sin dormir).
  const merged = [];
  for (const [a, b] of iv) {
    const last = merged[merged.length - 1];
    if (!last || a > last[1]) merged.push([a, b]); else last[1] = Math.max(last[1], b);
  }
  let start = merged.length - 1;
  while (start > 0 && merged[start][0] - merged[start - 1][1] < 4 * 36e5) start--;
  const night = merged.slice(Math.max(start, 0));
  const total = night.reduce((t, [a, b]) => t + (b - a), 0);
  return total ? { minutes: Math.round(total / 60000), onset: night[0][0], wake: night[night.length - 1][1] } : null;
}
function healthFor(date) {
  const h = (data.health || {})[date];
  if (!h) return null;
  let hrv = firstNum(h.vfc ?? h.vfc_ms);
  if (hrv != null && hrv < 1) hrv = hrv * 1000;   // Atajos la da en segundos
  const ss = Array.isArray(h.sueno_muestras) && h.sueno_muestras.length ? sleepFromSamples(h.sueno_muestras) : null;
  const bed = bedtimeMs(date);
  const latency = ss && bed != null && ss.onset > bed ? Math.round((ss.onset - bed) / 60000) : null;
  return { sleep: ss ? ss.minutes : toMinutes(h.sueno ?? h.sueno_min), onset: ss ? ss.onset : null, latency: latency != null && latency < 300 ? latency : null, hrv: hrv != null ? Math.round(hrv) : null, rhr: firstNum(h.fc_reposo) };
}
const SPORT_MAP = [[/soccer|f[uú]tbol|f[uú]t ?\d|fulbo|football/i, 'Fútbol'], [/tennis|tenis/i, 'Tenis']];
// Atajos a veces manda las listas como texto (un JSON por línea) en vez de matriz: se aceptan las dos.
function asList(v) {
  if (Array.isArray(v)) return v;
  if (typeof v !== 'string' || !v.trim()) return [];
  try { const a = JSON.parse(v); if (Array.isArray(a)) return a; } catch {}
  return v.split(/\n/).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(x => x && typeof x === 'object');
}
// Entrenamientos del Watch (de los archivos de salud), sin duplicados.
function watchWorkouts() {
  const seen = new Set(), out = [];
  Object.values(data.health || {}).forEach(h => asList(h.entrenos).forEach(w => {
    const id = String(w.inicio || '');
    // "Exercise Time" son los minutos de ejercicio (anillo verde), no entrenamientos iniciados.
    if (!id || seen.has(id) || /exercise time|tiempo de ejercicio/i.test(String(w.tipo)) || (toMinutes(w.duracion) ?? 0) <= 2) return;
    seen.add(id);
    const d = new Date(id);
    out.push({
      id, date: isNaN(d) ? id.slice(0, 10) : ymd(d),
      time: isNaN(d) ? '' : `${pad(d.getHours())}:${pad(d.getMinutes())}`,
      type: String(w.tipo || 'Entrenamiento'), minutes: toMinutes(w.duracion ?? w.min), kcal: Math.round(firstNum(w.calorias)) || null,
      guess: (SPORT_MAP.find(([re]) => re.test(String(w.tipo))) || [])[1] || null
    });
  }));
  return out.sort((a, b) => b.id.localeCompare(a.id));
}
// Partidos agendados en el Calendario (el atajo de Salud sube "agenda": [{titulo, inicio, fin}]).
const SPORT_EVENT = /f[uú]t|fulbo|tenis|partido|p[aá]del/i;
function agenda() { return cached('agenda', agendaRaw).map(e => ({ ...e })); }
function agendaRaw() {
  const seen = new Set(), out = [];
  let hr = null;
  // Pulso del evento: el que manda el atajo, o si no viene, las muestras de FC del Watch en ese horario.
  const hrIn = (a, b) => {
    hr = hr || [...hrSamples()];
    const v = hr.filter(([t]) => t >= a && t <= b).map(([, x]) => x);
    return v.length >= 3 ? { avg: Math.round(v.reduce((x, y) => x + y, 0) / v.length), max: Math.round(Math.max(...v)) } : null;
  };
  Object.keys(data.health || {}).sort().reverse().forEach(k => (data.health[k].agenda || []).forEach(ev => {
    const title = String(ev.titulo || '');
    // El atajo puede mandar todos los eventos del período: solo se usan los deportivos.
    if (!SPORT_EVENT.test(title)) return;
    // "2026-12-10T21:00:00-0300" (formato con Z de Atajos) → "-03:00", que Safari entiende.
    const iso = v => String(v || '').trim().replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
    const start = iso(ev.inicio);
    const id = start + '|' + title;
    if (!start || seen.has(id)) return;
    seen.add(id);
    const hasTime = /T\d/.test(start);
    const d = new Date(start);
    out.push({ id, start, title, hasTime,
      date: !hasTime || isNaN(d) ? start.slice(0, 10) : ymd(d), time: hasTime && !isNaN(d) ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : '',
      sport: (SPORT_MAP.find(([re]) => re.test(title)) || [])[1] || (/partido/i.test(title) ? 'Fútbol' : 'Otro'),
      end: iso(ev.fin),
      hrAvg: firstNum(ev.fc_media) ? Math.round(firstNum(ev.fc_media)) : null, hrMax: firstNum(ev.fc_max) ? Math.round(firstNum(ev.fc_max)) : null });
  }));
  out.forEach(e => {
    if (e.hrAvg || !e.hasTime) return;
    const a = Date.parse(e.start), b = Date.parse(e.end || e.start) + 15 * 60000;
    const h = isNaN(a) ? null : hrIn(a, b);
    if (h) { e.hrAvg = h.avg; e.hrMax = h.max; }
  });
  return out.sort((a, b) => a.start.localeCompare(b.start));
}
const addDays = (date, n) => { const [y, m, d] = date.split('-').map(Number); return ymd(new Date(y, m - 1, d + n)); };
// Intensidad según frecuencia cardíaca media durante el evento (FC máx estimada 220 − 25 años = 195).
const HR_MAX = 195;
function hrZone(avg) {
  if (!avg) return '';
  const pct = avg / HR_MAX;
  return pct < 0.6 ? 'suave' : pct < 0.7 ? 'moderada' : pct < 0.8 ? 'alta' : 'muy alta';
}
// Pulso de la sesión de gimnasio: muestras de FC del Watch (el atajo de Salud manda "fc_muestras"
// [{valor, fecha}] de las últimas 24 h) entre el primer tilde y "Mandar sesión".
// Cache: el pulso y la agenda solo cambian cuando llega un archivo de salud nuevo.
const healthKey = () => Object.keys(data.health || {}).length + JSON.stringify(data.healthFile || {});
const memo = {};
const cached = (name, fn) => { const k = healthKey(); if (!memo[name] || memo[name].k !== k) memo[name] = { k, v: fn() }; return memo[name].v; };
function hrSamples() { return cached('hr', hrSamplesRaw); }
function hrSamplesRaw() {
  const isoN = v => String(v || '').trim().replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  const seen = new Map();
  Object.values(data.health || {}).forEach(h => asList(h.fc_muestras).forEach(m => {
    const t = new Date(isoN(m.fecha || m.inicio)).getTime(), v = firstNum(m.valor);
    if (!isNaN(t) && v > 30 && v < 230) seen.set(t, v);
  }));
  return seen;
}
function sessionHR(w) {
  if (!w.sentAt) return null;
  const end = Date.parse(w.sentAt), start = w.startedAt ? Date.parse(w.startedAt) - 5 * 60000 : end - 75 * 60000;
  const vals = [...hrSamples()].filter(([t]) => t >= start && t <= end).map(([, v]) => v);
  if (vals.length < 3) return null;
  return { avg: Math.round(vals.reduce((a, b) => a + b, 0) / vals.length), max: Math.max(...vals), n: vals.length, min: Math.round((end - start) / 60000) };
}
const sessionHRText = w => { const h = sessionHR(w); return h ? `❤️ media ${h.avg} · máx ${h.max} lpm (${hrZone(h.avg)})` : ''; };
const hrLevel = avg => { const pct = avg / HR_MAX; return pct < 0.6 ? 2 : pct < 0.7 ? 3 : pct < 0.8 ? 4 : 5; };
// Cada partido agendado que ya terminó se carga solo en Deportes, con la duración del evento
// y la intensidad sacada de la frecuencia cardíaca del Watch. Si lo borrás, no vuelve a aparecer.
function importCalendarSports() {
  data.eventSeen = data.eventSeen || [];
  const now = Date.now();
  agenda().forEach(e => {
    const start = new Date(e.start), end = new Date(e.end);
    // Si se cargó antes de tener la frecuencia cardíaca, se completa cuando llega.
    const prev = data.sports.find(s => s.eventId === e.id);
    if (prev) {
      // Si corriste el horario en el calendario o llegó la FC después, se actualiza. Lo que pusiste vos a mano no se toca.
      const st = new Date(e.start), en = new Date(e.end);
      const m = e.hasTime && /T\d/.test(e.end) && !isNaN(en) ? Math.round((en - st) / 60000) : 0;
      if (m > 0 && prev.autoMinutes !== false) prev.minutes = m;
      if (e.hrAvg && (prev.intensity == null || prev.autoIntensity)) { prev.intensity = hrLevel(e.hrAvg); prev.autoIntensity = true; }
    }
    // Sin hora (solo fecha): se carga al día siguiente, con duración estimada de 60 min.
    const endsTimed = /T\d/.test(e.end) && !isNaN(end);
    const ended = e.hasTime ? (endsTimed ? end.getTime() : start.getTime() + 36e5) <= now : e.date < today();
    if (data.eventSeen.includes(e.id) || isNaN(start) || !ended) return;
    data.eventSeen.push(e.id);
    if (data.sports.some(s => s.eventId === e.id || (s.date === e.date && s.sport === e.sport))) return;
    const mins = e.hasTime && endsTimed ? Math.round((end - start) / 60000) : 0;
    const minutes = mins > 0 ? mins : 60;
    const entry = { id: uid(), date: e.date, sport: e.sport, minutes, intensity: e.hrAvg ? hrLevel(e.hrAvg) : null, autoIntensity: !!e.hrAvg, notes: '📅 ' + e.title, source: 'calendario', eventId: e.id };
    autoLink(entry); data.sports.push(entry);
  });
}
const hrText = e => e && e.hrAvg ? `❤️ media ${e.hrAvg} · máx ${e.hrMax ?? '?'} lpm · intensidad ${hrZone(e.hrAvg)}` : '';
const eventFor = s => agenda().find(e => (s.eventId ? e.id === s.eventId : e.date === s.date && e.sport === s.sport) && e.hrAvg);
const eventsOn = date => agenda().filter(e => e.date === date);
const linkedIds = () => new Set(data.sports.map(s => s.watchId).filter(Boolean));
// Si cargás un deporte a mano o por atajo y ese día hay un solo entrenamiento del Watch sin etiquetar, se vinculan.
function autoLink(entry) {
  if (entry.watchId) return;
  const linked = linkedIds();
  const cands = watchWorkouts().filter(w => w.date === entry.date && !linked.has(w.id));
  const same = cands.filter(w => w.guess === entry.sport);
  if (same.length === 1) entry.watchId = same[0].id;
  else if (cands.length === 1) entry.watchId = cands[0].id;
}

const restMode = () => data.restMode || 'serie';
// Entreno del Watch que corresponde a una sesión de gimnasio: mismo día y termina cerca de la hora de "Mandar sesión".
function gymWatch(w) {
  if (!w.sentAt) return null;
  const sent = Date.parse(w.sentAt);
  const linked = new Set(data.sports.map(s => s.watchId).filter(Boolean));
  const c = watchWorkouts().filter(x => x.date === w.date && !linked.has(x.id) && !x.guess).map(x => {
    const start = Date.parse(x.id), end = start + (x.minutes || 0) * 60000;
    return { x, gap: sent < start ? Infinity : Math.abs(sent - end) };
  }).filter(o => o.gap <= 90 * 60000).sort((a, b) => a.gap - b.gap)[0];
  return c ? c.x : null;
}
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
function fmtDate(s) {
  if (s === today()) return 'Hoy';
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return `${DIAS[dt.getDay()]} ${d}/${m}`;
}
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2200);
}
const doneSets = w => Object.values(w.entries || {}).reduce((t, s) => t + s.filter(x => x && x.done).length, 0);

// ---------- Navegación ----------
const view = document.getElementById('view');
const title = document.getElementById('title');
let tab = 'hoy';
const ui = { date: today(), dayId: null, mealType: 'Almuerzo', sport: 'Fútbol', intensity: 3, histEx: null, weekOffset: 0 };

document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
  tab = b.dataset.tab;
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('active', x === b));
  render(); window.scrollTo(0, 0);
}));
document.getElementById('settingsBtn').addEventListener('click', () => { tab = 'ajustes'; render(); });

function render() {
  const views = { hoy: renderHoy, comidas: renderComidas, deportes: renderDeportes, historial: renderHistorial, ajustes: renderAjustes };
  const titles = { hoy: 'Rutina', comidas: 'Comidas', deportes: 'Deportes', historial: 'Semana', ajustes: 'Ajustes' };
  title.textContent = titles[tab];
  views[tab]();
}

function dateField() {
  return `<div class="card"><label>Fecha</label><input type="date" id="date" value="${ui.date}" max="${today()}"></div>`;
}
function bindDate() {
  const el = document.getElementById('date');
  if (el) el.addEventListener('change', () => { ui.date = el.value || today(); render(); });
}
// Selector segmentado: [valor, etiqueta]
function seg(id, options, current) {
  return `<div class="seg" id="${id}">${options.map(([v, l]) =>
    `<button class="${String(v) === String(current) ? 'active' : ''}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
}
function bindSeg(id, onPick) {
  const btns = view.querySelectorAll(`#${CSS.escape(id)} button`);
  btns.forEach(b => b.addEventListener('click', () => {
    const wasActive = b.classList.contains('active');
    btns.forEach(x => x.classList.remove('active'));
    if (!wasActive) b.classList.add('active');
    onPick(wasActive ? null : b.dataset.v);
  }));
}

// ---------- Temporizador de descanso ----------
const timerEl = document.getElementById('timer');
const timer = { end: 0, id: null, audio: null };
function beep() {
  try {
    const ctx = timer.audio; if (!ctx) return;
    [0, 0.25, 0.5].forEach(t => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.25, ctx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.2);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.2);
    });
  } catch {}
}
function startTimer(sec) {
  if (!sec) return;
  // Con la pantalla bloqueada la web no suena: si está activado, se abre el atajo "Descanso",
  // que arranca el temporizador del iPhone (y avisa en el reloj).
  if (data.iosTimer) setTimeout(() => { location.href = `shortcuts://run-shortcut?name=Descanso&input=text&text=${sec}`; }, 300);
  // El audio en iPhone solo se habilita desde un toque del usuario: se crea acá.
  try { timer.audio = timer.audio || new (window.AudioContext || window.webkitAudioContext)(); timer.audio.resume(); } catch {}
  timer.end = Date.now() + sec * 1000;
  timerEl.hidden = false; timerEl.classList.remove('over');
  clearInterval(timer.id); timer.id = setInterval(tickTimer, 250); tickTimer();
}
function tickTimer() {
  const left = Math.ceil((timer.end - Date.now()) / 1000);
  const label = timerEl.querySelector('.t-time');
  if (left > 0) { label.textContent = `${Math.floor(left / 60)}:${pad(left % 60)}`; return; }
  clearInterval(timer.id);
  label.textContent = '¡Dale!'; timerEl.classList.add('over');
  beep(); if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
  setTimeout(() => { if (Date.now() >= timer.end) timerEl.hidden = true; }, 4000);
}
timerEl.querySelector('[data-t="-15"]').onclick = () => { timer.end -= 15000; tickTimer(); };
timerEl.querySelector('[data-t="+15"]').onclick = () => { timer.end += 15000; tickTimer(); };
timerEl.querySelector('[data-t="x"]').onclick = () => { clearInterval(timer.id); timerEl.hidden = true; };

// ---------- Rutina ----------
const EASE = [['facil', 'Fácil'], ['justo', 'Justo'], ['dificil', 'Difícil']];
// Qué toca hoy, decidido solo: el día de la rutina que hace más tiempo que no hacés (en orden A, B, C),
// sin piernas el día de un partido/tenis ni el día antes (ahí va B, o descanso si B fue ayer).
function suggestedDay() {
  const days = routine().days;
  if (!days.length) return null;
  const done = data.workouts.filter(w => doneSets(w) && w.date <= ui.date);
  if (done.some(w => w.date === ui.date && w.sentAt)) return { id: 'done', why: 'Hoy ya entrenaste. Mañana te digo qué toca.' };
  const lastOf = id => done.filter(w => w.dayId === id).map(w => w.date).sort().pop() || '';
  // Semana (lunes a domingo): primero los días que todavía no hiciste esta semana, en orden.
  const [y, m, d] = ui.date.split('-').map(Number), dow = (new Date(y, m - 1, d).getDay() + 6) % 7;
  const monday = addDays(ui.date, -dow);
  const pending = days.filter(x => !done.some(w => w.dayId === x.id && w.date >= monday));
  if (!pending.length) return { id: 'rest', why: `Ya hiciste los ${days.length} días de esta semana. El lunes arranca otra.` };
  const next = [...pending].sort((a, b) => lastOf(a.id).localeCompare(lastOf(b.id)))[0].id;
  const tod = eventsOn(ui.date), tom = eventsOn(addDays(ui.date, 1));
  const ev = tod.length ? `Hoy tenés ${tod.map(e => e.title).join(', ')}` : tom.length ? `Mañana tenés ${tom.map(e => e.title).join(', ')}` : '';
  if (ev && next !== 'B') {
    const lastB = lastOf('B');
    if (pending.some(d => d.id === 'B') && (!lastB || lastB < addDays(ui.date, -1))) return { id: 'B', why: `${ev}: hoy nada de piernas.` };
    return { id: 'rest', why: `${ev}: hoy nada de piernas, así que descansá.` };
  }
  return { id: next, why: ev ? `${ev}: hoy tren superior y sin llegar al límite.` : '' };
}
function currentWorkout(create) {
  // Solo la sesión abierta: una vez enviada ("Mandar sesión") queda cerrada y la próxima arranca limpia.
  let w = data.workouts.find(w => w.date === ui.date && w.dayId === ui.dayId && !w.sentAt);
  if (!w && create) {
    const day = routine().days.find(d => d.id === ui.dayId);
    w = { id: uid(), date: ui.date, dayId: ui.dayId, dayName: day ? day.name : ui.dayId, entries: {}, ease: {}, feel: {} };
    data.workouts.push(w);
  }
  if (w) { w.ease = w.ease || {}; w.feel = w.feel || {}; }
  return w;
}
// Última sesión anterior a `beforeDate` con series hechas de este ejercicio.
function lastSession(exId, beforeDate) {
  const w = data.workouts
    .filter(w => w.date < beforeDate && w.entries[exId] && w.entries[exId].some(s => s && s.done))
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  return w ? { date: w.date, sentAt: w.sentAt || w.date + 'T23:59', sets: w.entries[exId].filter(s => s && s.done), ease: (w.ease || {})[exId] || null } : null;
}
const targetReps = reps => { const n = String(reps).match(/\d+/g); return n ? Math.max(...n.map(Number)) : null; };

// Regla de progresión: si en la última sesión completaste todas las series con las
// repeticiones objetivo y no te costó, subí el peso. Si no, mantené.
function suggestion(ex, beforeDate) {
  if (ex.weighted === false) return null;
  const last = lastSession(ex.id, beforeDate);
  if (!last) return ex.start ? { type: 'start', weight: ex.start, text: `Para arrancar: ${ex.start} kg. Si te sobran más de 3 repeticiones, subí; si no llegás, bajá. Lo importante es la técnica.` } : null;
  const weights = last.sets.map(s => s.w).filter(w => w != null);
  if (!weights.length) return null;
  const lastW = Math.max(...weights);
  const target = targetReps(ex.reps);
  const timeBased = /\bs(eg)?\b|min/.test(String(ex.reps));
  if (!target || timeBased) return null;
  const complete = last.sets.length >= (ex.sets || 1) && last.sets.every(s => (s.r ?? 0) >= target);
  const inc = ex.increment || 2.5;
  if (complete && last.ease !== 'dificil') {
    const extra = last.ease === 'facil' ? '' : ' (o mantené si querés afianzar)';
    return { type: 'up', weight: lastW + inc, text: `Subí a ${lastW + inc} kg${extra}: la última vez completaste ${ex.sets}×${target}${last.ease === 'facil' ? ' y te resultó fácil' : ''}.` };
  }
  if (complete) return { type: 'keep', weight: lastW, text: `Mantené ${lastW} kg: completaste todo pero te costó.` };
  return { type: 'keep', weight: lastW, text: `Mantené ${lastW} kg hasta completar ${ex.sets}×${target}.` };
}

// Peso de hoy, sin decisiones: manda el que puso el entrenador en la rutina (si es posterior a la última
// sesión de ese ejercicio); si no, la regla automática. Cansado: se repite lo de la última vez.
function todayWeight(ex, tired) {
  if (ex.weighted === false) return null;
  const last = lastSession(ex.id, ui.date), r = routine();
  if (ex.weight != null && (!last || !r.fecha || Date.parse(last.sentAt) < Date.parse(r.fecha))) return { weight: ex.weight, up: false, why: ex.weightNote || '' };
  const sg = suggestion(ex, ui.date);
  if (!sg) return null;
  if (sg.type === 'up' && tired) {
    const lw = Math.max(...last.sets.map(s => s.w).filter(w => w != null));
    return { weight: lw, up: false, why: 'Mismo peso que la última vez porque venís cansado.' };
  }
  return { weight: sg.weight, up: sg.type === 'up', why: sg.type === 'up' ? 'Subió porque la última vez completaste todo.' : '' };
}
function renderHoy() {
  const r = routine();
  if (!r.days.length) { view.innerHTML = `<div class="empty">No hay rutina cargada. Cargala desde Ajustes.</div>`; return; }
  const plan = suggestedDay();
  if (!ui.dayPicked) {
    const existing = data.workouts.find(w => w.date === ui.date && !w.sentAt && doneSets(w));
    ui.dayId = existing ? existing.dayId : plan.id;
  }
  // Para cambiar de día o cargar otra fecha (casi nunca hace falta).
  const picker = `<details class="card"><summary class="muted">Cambiar día o fecha</summary>
    <div class="chips" style="margin-top:10px">${r.days.map(d => `<button class="chip ${d.id === ui.dayId ? 'active' : ''}" data-day="${esc(d.id)}">${esc(d.name)}</button>`).join('')}</div>
    <input type="date" id="date" value="${ui.date}" max="${today()}"></details>`;
  const bindPicker = () => {
    view.querySelectorAll('[data-day]').forEach(b => b.addEventListener('click', () => { ui.dayId = b.dataset.day; ui.dayPicked = true; render(); }));
    bindDate();
  };
  const sentToday = data.workouts.filter(x => x.date === ui.date && x.sentAt);
  const sentHtml = sentToday.length ? `<div class="note ok">✓ ${sentToday.map(x => `${esc(x.dayName)} enviada a las ${hm(Date.parse(x.sentAt))}${gymWatch(x) ? ` · ⌚ ${gymWatch(x).minutes ?? '?'} min` : ''}${sessionHRText(x) ? '<br>' + sessionHRText(x) : ''}`).join('<br>✓ ')}</div>` : '';
  if (!r.days.some(d => d.id === ui.dayId)) {
    view.innerHTML = `${sentHtml}<div class="card"><h2>${ui.dayId === 'done' ? 'Listo por hoy 💪' : 'Hoy: descanso'}</h2><div class="muted">${esc(plan.why)}</div></div>${picker}`;
    bindPicker(); return;
  }
  const day = r.days.find(d => d.id === ui.dayId);
  const w = currentWorkout(false);
  const feel = (w && w.feel) || {};
  const tired = (feel.sleep && feel.sleep <= 2) || (feel.fatigue && feel.fatigue >= 4);

  let html = `<div class="card"><div class="muted">${ui.date === today() ? 'Hoy toca' : fmtDate(ui.date)}</div><h2 style="margin:4px 0">${esc(day.name)}</h2>
    ${plan.id === ui.dayId && plan.why ? `<div class="muted">📅 ${esc(plan.why)}</div>` : ''}</div>`;
  html = sentHtml + html;
  const hw = healthFor(ui.date);

  day.exercises.forEach((ex, idx) => {
    const sets = (w && w.entries[ex.id]) || [];
    const prev = lastSession(ex.id, ui.date);
    const sug = todayWeight(ex, tired);
    const n = Math.max(ex.sets || 3, sets.length);
    const prevTxt = prev
      ? `Última vez (${fmtDate(prev.date)}): ${prev.sets.map(s => (s.w != null ? `${s.w}kg×` : '') + (s.r ?? '?')).join(' · ')}${prev.ease ? ` · ${EASE.find(e => e[0] === prev.ease)[1].toLowerCase()}` : ''}`
      : 'Primera vez: elegí un peso con el que hagas las repeticiones con buena técnica.';
    html += `<div class="card" data-ex="${esc(ex.id)}">
      <div class="ex-head"><h2><span class="order">${idx + 1}</span>${esc(ex.name)}</h2><span class="target">${ex.sets}×${esc(ex.reps)}</span></div>
      <div class="muted" style="margin-bottom:6px">${[ex.perHand ? '<b>Peso por mancuerna</b>' : '', restMode() === 'serie' ? (ex.rest ? `Descanso ${ex.rest}s` : '<b>Sin descanso: pasá directo al siguiente</b>') : '', ex.notes ? esc(ex.notes) : ''].filter(Boolean).join(' · ')}</div>
      <div class="prev">${esc(prevTxt)}</div>
      ${sug ? `<div class="sug ${sug.up ? 'up' : 'keep'}">${sug.up ? '⬆︎ ' : ''}Hoy: ${sug.weight} kg${ex.perHand ? ' por mancuerna' : ''}${sug.why ? `<div class="sug-why">${esc(sug.why)}</div>` : ''}</div>` : ''}
      <details class="demo" ${prev ? '' : 'open'}><summary>Cómo se hace</summary>
        ${(ex.images || []).length ? `<div class="demo-imgs">${ex.images.map((src, k) => `<figure><img src="${esc(src)}" loading="lazy" alt=""><figcaption>${k === 0 ? 'Inicio' : 'Final'}</figcaption></figure>`).join('')}</div>` : ''}
        <a class="link" href="https://www.youtube.com/results?search_query=${encodeURIComponent(ex.name + ' técnica')}" target="_blank" rel="noopener">▶︎ Ver videos de técnica</a>
      </details>
      <div class="set-labels"><span>#</span><span>${ex.weighted === false ? 'Lastre kg' : ex.perHand ? 'Kg c/u' : 'Kg'}</span><span>Reps</span><span></span></div>`;
    for (let i = 0; i < n; i++) {
      const s = sets[i] || {};
      const p = prev && (prev.sets[i] || prev.sets[prev.sets.length - 1]);
      const wPh = sug ? sug.weight : (p && p.w != null ? p.w : (ex.weighted === false ? '—' : 'kg'));
      html += `<div class="set-row" data-i="${i}">
        <span class="n">${i + 1}</span>
        <input inputmode="decimal" data-f="w" value="${s.w ?? ''}" placeholder="${wPh}">
        <input inputmode="numeric" data-f="r" value="${s.r ?? ''}" placeholder="${p && p.r != null ? p.r : (targetReps(ex.reps) ?? '')}">
        <button class="check ${s.done ? 'done' : ''}" data-check aria-label="Serie hecha">✓</button>
      </div>`;
    }
    html += `<div class="row between" style="margin-top:8px"><button class="link" data-add>+ serie</button></div>
      <div style="margin-top:6px"><label>¿Cómo te resultó?</label>${seg('ease-' + ex.id, EASE, w && w.ease[ex.id])}</div></div>`;
  });

  html += `<div class="card stack"><h2>Al terminar</h2>
    <div><label>Esfuerzo de la sesión (1 suave · 10 al límite)</label>${seg('feel-rpe', [...Array(10)].map((_, i) => [i + 1, i + 1]), feel.rpe)}</div>
    <div><label>Nota para el entrenador (opcional)</label><textarea id="feel-note" placeholder="Ej: me molestó la rodilla en las zancadas">${esc(feel.note || '')}</textarea></div>
    <button class="btn" id="sendSession">Mandar sesión</button>
    <div class="muted" style="text-align:center">Tocalo al terminar: se envía esta sesión con la hora (para cruzarla con el reloj) y la pantalla queda limpia para la próxima.</div>
  </div>`;
  view.innerHTML = html + picker;
  document.getElementById('sendSession').addEventListener('click', sendSession);


  bindPicker();
  const setFeel = (k, v) => { const w = currentWorkout(true); w.feel[k] = v; save(); };
  bindSeg('feel-rpe', v => setFeel('rpe', v && +v));
  document.getElementById('feel-note').addEventListener('change', e => setFeel('note', e.target.value.trim()));

  view.querySelectorAll('.card[data-ex]').forEach(card => {
    const exId = card.dataset.ex;
    const ex = day.exercises.find(x => x.id === exId);
    const setsOf = () => { const w = currentWorkout(true); return (w.entries[exId] = w.entries[exId] || []); };
    bindSeg('ease-' + exId, v => { const w = currentWorkout(true); if (v) w.ease[exId] = v; else delete w.ease[exId]; save(); });
    card.querySelectorAll('.set-row').forEach(row => {
      const i = +row.dataset.i;
      row.querySelectorAll('input').forEach(inp => inp.addEventListener('change', () => {
        const sets = setsOf(); for (let k = 0; k <= i; k++) sets[k] = sets[k] || {};
        sets[i][inp.dataset.f] = num(inp.value);
        save();
      }));
      row.querySelector('[data-check]').addEventListener('click', e => {
        const sets = setsOf(); for (let k = 0; k <= i; k++) sets[k] = sets[k] || {};
        // Si el campo está vacío, usa lo sugerido (o lo de la vez anterior).
        row.querySelectorAll('input').forEach(inp => {
          const v = num(inp.value) ?? num(inp.placeholder);
          sets[i][inp.dataset.f] = v;
          if (v != null) inp.value = v;
        });
        sets[i].done = !sets[i].done;
        if (sets[i].done) { const cw = currentWorkout(true); if (!cw.startedAt) cw.startedAt = new Date().toISOString(); }
        e.currentTarget.classList.toggle('done', sets[i].done);
        save();
        if (!sets[i].done) return;
        if (restMode() === 'serie') return startTimer(ex.rest);
        // Por vuelta: el descanso arranca cuando tildaste la serie i de todos los ejercicios.
        const w = currentWorkout(true);
        const roundDone = day.exercises.every(x => ((w.entries[x.id] || [])[i] || {}).done);
        if (roundDone) { startTimer(Math.max(...day.exercises.map(x => x.rest || 0)) || 120); toast(`Vuelta ${i + 1} completa`); }
      });
    });
    card.querySelector('[data-add]').addEventListener('click', () => {
      const sets = setsOf();
      while (sets.length < (ex.sets || 3)) sets.push({});
      sets.push({}); save(); render();
    });
  });
}

const MEALS = ['Desayuno', 'Almuerzo', 'Merienda', 'Cena', 'Colación'];
function renderComidas() {
  const list = data.meals.filter(m => m.date === ui.date).sort((a, b) => MEALS.indexOf(a.type) - MEALS.indexOf(b.type));
  const prot = list.reduce((t, m) => t + (m.protein || 0), 0);
  view.innerHTML = `${dateField()}
  <div class="card stack">
    <div class="seg" id="mealType">${MEALS.map(t => `<button class="${t === ui.mealType ? 'active' : ''}" data-v="${t}">${t === 'Colación' ? 'Snack' : t}</button>`).join('')}</div>
    <div><label>Qué comiste</label><textarea id="mealText" placeholder="Ej: 2 huevos, tostadas con palta, café con leche"></textarea></div>
    <div><label>Proteína aprox. en gramos (opcional)</label><input id="mealProt" inputmode="numeric" placeholder="Ej: 25"></div>
    <button class="btn" id="mealAdd">Guardar comida</button>
  </div>
  <div class="card">
    <div class="row between"><h2>${fmtDate(ui.date)}</h2>${prot ? `<span class="muted">Proteína: ${prot} g</span>` : ''}</div>
    ${list.length ? list.map(m => `<div class="list-item"><div><h3>${esc(m.type)}</h3><div>${esc(m.text)}</div>
      ${m.protein ? `<div class="muted">${m.protein} g proteína</div>` : ''}</div>
      <button class="del" data-del="${m.id}" aria-label="Borrar">✕</button></div>`).join('')
      : '<div class="empty">Todavía no cargaste comidas este día.</div>'}
  </div>`;
  bindDate();
  view.querySelectorAll('#mealType button').forEach(b => b.addEventListener('click', () => {
    ui.mealType = b.dataset.v;
    view.querySelectorAll('#mealType button').forEach(x => x.classList.toggle('active', x === b));
  }));
  document.getElementById('mealAdd').addEventListener('click', () => {
    const text = document.getElementById('mealText').value.trim();
    if (!text) { toast('Escribí qué comiste'); return; }
    data.meals.push({ id: uid(), date: ui.date, type: ui.mealType, text, protein: num(document.getElementById('mealProt').value) });
    save(); toast('Comida guardada'); render();
  });
  bindDelete('meals');
}

// ---------- Deportes ----------
const SPORTS = ['Fútbol', 'Tenis', 'Otro'];
const INTENSITY = { 1: 'Muy suave', 2: 'Suave', 3: 'Moderada', 4: 'Dura', 5: 'Al máximo' };
function renderDeportes() {
  const recent = [...data.sports].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);
  const linked = linkedIds();
  const wmap = Object.fromEntries(watchWorkouts().map(w => [w.id, w]));
  data.workouts.forEach(w => { const g = gymWatch(w); if (g) linked.add(g.id); });
  const pending = watchWorkouts().filter(w => !linked.has(w.id)).slice(0, 10);
  const lab = ui.labeling && wmap[ui.labeling];
  if (lab) ui.date = lab.date;
  const noInt = data.sports.filter(s => s.intensity == null && s.date >= addDays(today(), -14)).sort((a, b) => b.date.localeCompare(a.date));
  view.innerHTML = `
  ${noInt.length ? `<div class="card"><h2>¿Qué tan intenso fue?</h2>
    <div class="muted">1 muy suave · 2 suave · 3 moderada · 4 dura · 5 al máximo</div>
    ${noInt.map(s => `<div class="stack" style="margin-top:12px"><div><b>${esc(s.sport)} · ${s.minutes} min</b> <span class="muted">${fmtDate(s.date)}${s.notes ? ' · ' + esc(s.notes) : ''}</span></div>
      <div class="seg">${[1, 2, 3, 4, 5].map(i => `<button data-setint="${s.id}" data-v="${i}">${i}</button>`).join('')}</div></div>`).join('')}
  </div>` : ''}
  ${pending.length ? `<div class="card"><h2>⌚ Del Watch, sin etiquetar</h2>
    <div class="muted">Decime qué fue cada uno así el entrenador lo interpreta bien.</div>
    ${pending.map(w => `<div class="list-item"><div><h3>${esc(w.type)} · ${w.minutes ?? '?'} min</h3>
      <div class="muted">${fmtDate(w.date)}${w.time ? ' · ' + w.time : ''}</div></div>
      <button class="btn small ${ui.labeling === w.id ? '' : 'secondary'}" data-label="${esc(w.id)}">Etiquetar</button></div>`).join('')}
  </div>` : ''}
  ${dateField()}
  <div class="card stack" id="spForm">
    ${lab ? `<div class="watch">⌚ Etiquetando: ${esc(lab.type)} de ${fmtDate(lab.date)} ${esc(lab.time)} · ${lab.minutes ?? '?'} min <button class="link" id="spCancel">cancelar</button></div>` : ''}
    <div class="seg" id="sport">${SPORTS.map(s => `<button class="${s === ui.sport ? 'active' : ''}" data-v="${s}">${s}</button>`).join('')}</div>
    <div><label>Duración (minutos)</label><input id="spMin" inputmode="numeric" placeholder="Ej: 90" value="${lab && lab.minutes ? lab.minutes : ''}"></div>
    <div><label>Intensidad: <span id="spIntLabel">${INTENSITY[ui.intensity]}</span></label><div class="seg" id="spInt">${[1, 2, 3, 4, 5].map(i => `<button class="${i === ui.intensity ? 'active' : ''}" data-v="${i}">${i}</button>`).join('')}</div></div>
    <div><label>Notas (opcional)</label><input id="spNote" placeholder="Ej: partido 11, mucho sprint"></div>
    <button class="btn" id="spAdd">Guardar</button>
  </div>
  <div class="card"><h2>Últimas sesiones</h2>
    ${recent.length ? recent.map(s => { const w = s.watchId && wmap[s.watchId]; return `<div class="list-item"><div><h3>${esc(s.sport)} · ${s.minutes} min</h3>
      <div class="muted">${fmtDate(s.date)} · ${s.intensity ? `intensidad ${s.intensity}/5 (${INTENSITY[s.intensity].toLowerCase()})` : 'sin intensidad'}${s.notes ? ' · ' + esc(s.notes) : ''}</div>
      ${w ? `<div class="muted">⌚ ${esc(w.type)} · ${w.minutes ?? '?'} min${w.kcal ? ` · ${w.kcal} kcal` : ''}</div>` : ''}
      ${eventFor(s) ? `<div class="muted">${esc(hrText(eventFor(s)))}</div>` : ''}</div>
      <button class="del" data-del="${s.id}" aria-label="Borrar">✕</button></div>`; }).join('')
      : '<div class="empty">Todavía no cargaste deportes.</div>'}
  </div>`;
  bindDate();
  const seg = (id, key, cast) => view.querySelectorAll(`#${id} button`).forEach(b => b.addEventListener('click', () => {
    ui[key] = cast(b.dataset.v);
    view.querySelectorAll(`#${id} button`).forEach(x => x.classList.toggle('active', x === b));
  }));
  seg('sport', 'sport', String); seg('spInt', 'intensity', Number);
  view.querySelectorAll('#spInt button').forEach(b => b.addEventListener('click', () => { document.getElementById('spIntLabel').textContent = INTENSITY[b.dataset.v]; }));
  view.querySelectorAll('[data-setint]').forEach(b => b.addEventListener('click', () => {
    const s = data.sports.find(x => x.id === b.dataset.setint); if (!s) return;
    s.intensity = +b.dataset.v; s.autoIntensity = false; save(); toast(`Intensidad ${b.dataset.v}: ${INTENSITY[b.dataset.v].toLowerCase()}`); render();
  }));
  view.querySelectorAll('[data-label]').forEach(b => b.addEventListener('click', () => {
    ui.labeling = b.dataset.label; const w = wmap[ui.labeling]; if (w && w.guess) ui.sport = w.guess;
    render(); document.getElementById('spForm').scrollIntoView({ behavior: 'smooth' });
  }));
  document.getElementById('spCancel')?.addEventListener('click', () => { ui.labeling = null; render(); });
  document.getElementById('spAdd').addEventListener('click', () => {
    const minutes = num(document.getElementById('spMin').value);
    if (!minutes) { toast('Poné cuántos minutos'); return; }
    const entry = { id: uid(), date: ui.date, sport: ui.sport, minutes, intensity: ui.intensity, notes: document.getElementById('spNote').value.trim() };
    if (lab) entry.watchId = lab.id; else autoLink(entry);
    data.sports.push(entry); ui.labeling = null;
    save(); toast('Sesión guardada'); render();
  });
  bindDelete('sports');
}

function bindDelete(coll) {
  view.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
    if (!confirm('¿Borrar este registro?')) return;
    data[coll] = data[coll].filter(x => x.id !== b.dataset.del); save(); render();
  }));
}


// ---------- Semana (revisión semanal) ----------
function weekRange(offset) {
  const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 7 * offset);
  const end = new Date(d); end.setDate(d.getDate() + 6);
  return [ymd(d), ymd(end)];
}
function chart(points) {
  if (points.length < 2) return '<div class="muted" style="margin-top:8px">Necesitás al menos 2 sesiones para ver el gráfico.</div>';
  const W = 320, H = 140, P = 24;
  const ys = points.map(p => p.y); const min = Math.min(...ys), max = Math.max(...ys);
  const span = max - min || 1;
  const x = i => P + (i * (W - 2 * P)) / (points.length - 1);
  const y = v => H - P - ((v - min) * (H - 2 * P)) / span;
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.y).toFixed(1)}`).join(' ');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    <line class="grid" x1="${P}" x2="${W - P}" y1="${y(max)}" y2="${y(max)}"/><line class="grid" x1="${P}" x2="${W - P}" y1="${y(min)}" y2="${y(min)}"/>
    <text x="2" y="${y(max) + 3}">${max}</text><text x="2" y="${y(min) + 3}">${min}</text>
    <path class="line" d="${d}"/>${points.map((p, i) => `<circle class="dot" cx="${x(i)}" cy="${y(p.y)}" r="3.5"/>`).join('')}
    <text x="${P}" y="${H - 4}">${fmtDate(points[0].date)}</text><text x="${W - P}" y="${H - 4}" text-anchor="end">${fmtDate(points.at(-1).date)}</text>
  </svg>`;
}
function dates(from, to) {
  const out = []; const [y, m, d] = from.split('-').map(Number); const dt = new Date(y, m - 1, d);
  while (ymd(dt) <= to) { out.push(ymd(dt)); dt.setDate(dt.getDate() + 1); }
  return out;
}
function weekSummary(from, to) {
  const inWeek = x => x.date >= from && x.date <= to;
  const ws = data.workouts.filter(w => inWeek(w) && doneSets(w));
  const sp = data.sports.filter(inWeek);
  const ml = data.meals.filter(inWeek);
  const bySport = {};
  sp.forEach(s => (bySport[s.sport] = (bySport[s.sport] || 0) + s.minutes));
  const feels = k => ws.map(w => w.feel && w.feel[k]).filter(Boolean);
  const protDays = {};
  ml.filter(m => m.protein).forEach(m => (protDays[m.date] = (protDays[m.date] || 0) + m.protein));
  return {
    workouts: ws, sports: sp, bySport, mealDays: new Set(ml.map(m => m.date)).size,
    sleep: avg(feels('sleep')), fatigue: avg(feels('fatigue')), rpe: avg(feels('rpe')),
    protein: avg(Object.values(protDays)),
    hLat: avg(dates(from, to).map(healthFor).filter(h => h && h.latency != null).map(h => h.latency)),
    hSleep: avg(dates(from, to).map(healthFor).filter(h => h && h.sleep).map(h => h.sleep)),
    hHrv: avg(dates(from, to).map(healthFor).filter(h => h && h.hrv).map(h => h.hrv)),
    hRhr: avg(dates(from, to).map(healthFor).filter(h => h && h.rhr).map(h => h.rhr)), notes: ws.filter(w => w.feel && w.feel.note).map(w => ({ date: w.date, note: w.feel.note }))
  };
}
function renderHistorial() {
  const [from, to] = weekRange(ui.weekOffset);
  const s = weekSummary(from, to);
  const planned = routine().days.length;
  const sportTxt = Object.entries(s.bySport).map(([k, v]) => `${k} ${v} min`).join(' · ') || 'sin deportes';


  const exercises = [];
  routine().days.forEach(d => d.exercises.forEach(e => { if (!exercises.some(x => x.id === e.id)) exercises.push(e); }));
  if (!ui.histEx && exercises.length) ui.histEx = exercises[0].id;
  const points = data.workouts
    .filter(w => w.entries[ui.histEx])
    .map(w => ({ date: w.date, y: Math.max(...w.entries[ui.histEx].filter(s => s && s.done && s.w != null).map(s => s.w)) }))
    .filter(p => isFinite(p.y)).sort((a, b) => a.date.localeCompare(b.date));

  view.innerHTML = `
  <div class="chips">
    <button class="chip ${ui.weekOffset === 0 ? 'active' : ''}" data-wk="0">Esta semana</button>
    <button class="chip ${ui.weekOffset === 1 ? 'active' : ''}" data-wk="1">Semana pasada</button>
    <button class="chip ${ui.weekOffset === 2 ? 'active' : ''}" data-wk="2">Hace 2 semanas</button>
  </div>
  <div class="stats">
    <div class="stat"><b>${s.workouts.length}/${planned}</b><span>gimnasio</span></div>
    <div class="stat"><b>${s.sports.reduce((t, x) => t + x.minutes, 0)}</b><span>min deporte</span></div>
    <div class="stat"><b>${s.mealDays}/7</b><span>días con comidas</span></div>
  </div>
  <div class="card">
    <h2>Resumen</h2>
    <div class="list-item"><span>Deportes</span><span class="muted">${esc(sportTxt)}</span></div>
    <div class="list-item"><span>Sueño promedio</span><span class="muted">${s.sleep ?? '–'} / 5</span></div>
    <div class="list-item"><span>Cansancio promedio</span><span class="muted">${s.fatigue ?? '–'} / 5</span></div>
    <div class="list-item"><span>Esfuerzo promedio</span><span class="muted">${s.rpe ?? '–'} / 10</span></div>
    ${s.hSleep != null ? `<div class="list-item"><span>⌚ Sueño promedio</span><span class="muted">${fmtHM(Math.round(s.hSleep))}</span></div>` : ''}
    ${s.hLat != null ? `<div class="list-item"><span>Tiempo en dormirte</span><span class="muted">${Math.round(s.hLat)} min</span></div>` : ''}
    ${s.hHrv != null ? `<div class="list-item"><span>⌚ VFC promedio</span><span class="muted">${s.hHrv} ms</span></div>` : ''}
    ${s.hRhr != null ? `<div class="list-item"><span>⌚ FC en reposo</span><span class="muted">${s.hRhr} lpm</span></div>` : ''}
    <div class="list-item"><span>Proteína por día</span><span class="muted">${s.protein != null ? s.protein + ' g' : '–'}</span></div>
    ${s.notes.map(n => `<div class="list-item"><span class="muted">${fmtDate(n.date)}</span><span>${esc(n.note)}</span></div>`).join('')}
  </div>
  ${ui.weekOffset === 0 && agenda().filter(e => e.date >= today()).length ? `<div class="card"><h2>📅 Próximos</h2>
    ${agenda().filter(e => e.date >= today()).slice(0, 8).map(e => `<div class="list-item"><span>${esc(e.title)}</span><span class="muted">${fmtDate(e.date)}${e.time ? ' · ' + e.time : ''}</span></div>`).join('')}</div>` : ''}
  ${agenda().filter(e => e.date >= from && e.date <= to && e.date <= today() && e.hrAvg).length ? `<div class="card"><h2>❤️ Intensidad de los partidos</h2>
    ${agenda().filter(e => e.date >= from && e.date <= to && e.date <= today() && e.hrAvg).map(e => `<div class="list-item"><div><h3>${esc(e.title)}</h3><div class="muted">${fmtDate(e.date)} · ${esc(hrText(e))}</div></div></div>`).join('')}</div>` : ''}
  <div class="card stack">
    <button class="btn secondary" id="sendCoach">Enviar comidas y deportes</button>
    <div class="muted" style="text-align:center">${data.lastSent ? 'Último envío: ' + esc(new Date(data.lastSent).toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' })) : 'Todavía no enviaste datos'}</div>
  </div>
  <div class="card"><h2>Progreso de peso</h2>
    <select id="histEx">${exercises.map(e => `<option value="${esc(e.id)}" ${e.id === ui.histEx ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select>
    ${chart(points)}
    ${points.length ? `<div class="muted">Mejor: ${Math.max(...points.map(p => p.y))} kg</div>` : ''}
  </div>
  <div class="card"><h2>Entrenamientos de la semana</h2>
    ${s.workouts.length ? s.workouts.sort((a, b) => b.date.localeCompare(a.date)).map(w =>
      `<div class="list-item"><div><h3>${esc(w.dayName)}</h3><div class="muted">${fmtDate(w.date)}${w.sentAt ? ' · terminó ' + hm(Date.parse(w.sentAt)) : ''} · ${doneSets(w)} series${w.feel && w.feel.rpe ? ` · esfuerzo ${w.feel.rpe}/10` : ''}${gymWatch(w) ? ` · ⌚ ${gymWatch(w).minutes ?? '?'} min` : ''}</div>${sessionHRText(w) ? `<div class="muted">${sessionHRText(w)}</div>` : ''}</div></div>`).join('')
      : '<div class="empty">No hay entrenamientos esta semana.</div>'}
  </div>`;
  view.querySelectorAll('[data-wk]').forEach(b => b.addEventListener('click', () => { ui.weekOffset = +b.dataset.wk; render(); }));
  document.getElementById('histEx')?.addEventListener('change', e => { ui.histEx = e.target.value; render(); });
  document.getElementById('sendCoach').addEventListener('click', sendToCoach);
}

// ---------- Envío al entrenador (GitHub, repo privado) ----------
// La app sube datos.json al repo privado y lee de ahí revision.md (mensaje del
// entrenador) y rutina.json (rutina actualizada), si existen.
const b64encode = str => { const bytes = new TextEncoder().encode(str); let bin = ''; bytes.forEach(b => (bin += String.fromCharCode(b))); return btoa(bin); };
const b64decode = b64 => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0)));
async function gh(path, opts = {}) {
  const token = localStorage.getItem(TOKEN_KEY);
  const res = await fetch(`https://api.github.com/repos/${data.repo}/contents/${path}`, {
    ...opts,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) }
  });
  return res;
}
async function ghRead(path) {
  const res = await gh(path);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(res.status);
  const j = await res.json();
  return { sha: j.sha, text: b64decode(j.content) };
}
async function pullFromCoach() {
  const rev = await ghRead('revision.md');
  if (rev) data.review = { text: rev.text.trim(), fetchedAt: new Date().toISOString() };
  const rt = await ghRead('rutina.json');
  if (rt) {
    try {
      const r = JSON.parse(rt.text);
      if (validRoutine(r) && JSON.stringify(r) !== JSON.stringify(data.routine)) { data.routine = r; ui.dayId = null; toast('Rutina actualizada por el entrenador'); }
    } catch {}
  }
  await pullHealth().catch(() => {});
  await pullEntries().catch(() => {});
  save();
}
async function pullHealth() {
  const res = await gh('salud');
  if (!res.ok) return;
  // Un archivo por corrida (AAAA-MM-DD-HHmmss.json, o AAAA-MM-DD.json): por día vale el más nuevo.
  const latest = {};
  (await res.json()).filter(f => /^\d{4}-\d{2}-\d{2}(-\d{6})?\.json$/.test(f.name))
    .forEach(f => { const d = f.name.slice(0, 10); if (!latest[d] || f.name.replace('.json', '') > latest[d].replace('.json', '')) latest[d] = f.name; });
  data.health = data.health || {};
  data.healthFile = data.healthFile || {};
  for (const date of Object.keys(latest).sort().reverse().slice(0, 21)) {
    if (data.healthFile[date] === latest[date] && data.health[date]) continue;
    const r = await ghRead('salud/' + latest[date]).catch(() => null);
    if (r) { try { data.health[date] = JSON.parse(r.text); data.healthFile[date] = latest[date]; } catch {} }
  }
  importCalendarSports();
  data.sports.forEach(autoLink);
}
// Atajo "Anotar": texto libre dictado ("fútbol 90 minutos intensidad 4", "almorcé milanesa con puré").
const NUM_WORDS = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5 };
// Un mismo "Anotar" puede traer varias cosas: se corta donde arranca otra comida ("Desayuno…", "Almuerzo…",
// "Después de…") y "ayer" pasa al día anterior.
const SEG_START = /^(desayun|almuerz|almorc|merend|cena|cene|snack|colaci|(desp|deps|dps)\w* de\b|antes de|ayer|hoy)/i;
function parseEntry(text, date, fileName) {
  const segs = [];
  String(text).split(/\n|(?<=[.;])\s+/).map(l => l.trim()).filter(Boolean).forEach(l => {
    const plain = l.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (!segs.length || SEG_START.test(plain)) segs.push(l); else segs[segs.length - 1] += '\n' + l;
  });
  if (!segs.length) return [];
  const multi = segs.length > 1;
  return segs.map(seg => {
    const t = seg.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return parseQuick(seg, /\bayer\b/.test(t) ? addDays(date, -1) : date, fileName, multi);
  });
}
function parseQuick(text, date, fileName, multi = false) {
  const t = text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  // "me acosté" (sin hora: vale la hora en que lo anotaste), o con hora: "me acosté 0:45", "apagué todo 23:30".
  if (/acost|acuest|apague|a dormir|a la cama|buenas noches/.test(t)) {
    const fm = fileName.match(/-(\d{2})(\d{2})\d{2}\.json$/);
    const m = t.match(/(\d{1,2})(?:[:.h](\d{2})| y (media|cuarto))?/);
    let h, min;
    if (m) {
      h = +m[1]; min = m[2] ? +m[2] : m[3] === 'media' ? 30 : m[3] === 'cuarto' ? 15 : 0;
      if (h === 12) h = 0; else if (h >= 6 && h < 12) h += 12;   // "11" de noche = 23
    } else if (fm) { h = +fm[1]; min = +fm[2]; }
    if (h != null) {
      // Se guarda en el día en que te despertás: si te acostás de 18 a 23:59, es el día siguiente.
      const logged = fm ? +fm[1] : NaN;
      const morning = (!isNaN(logged) && logged >= 18) || (!m && h >= 18) ? addDays(date, 1) : date;
      return { tipo: 'acostarse', fecha: morning, hora: `${pad(h)}:${pad(min)}` };
    }
  }
  // Si habla de comida o bebida ("después de tenis tomé un Aquarius") es comida, no deporte.
  const food = /desayun|almuerz|almorc|merend|\bcena|\bcene|comi|tome\b|\bml\b|empanada|cafe|agua|aquarius|gatorade|powerade|jugo|fruta|alfajor/.test(t);
  const sport = food ? null : /tenis/.test(t) ? 'Tenis' : /futbol|partido|fulbo/.test(t) ? 'Fútbol' : /gimnasio|gym|corr(i|er)|nado|nadar|bici/.test(t) ? 'Otro' : null;
  if (sport) {
    let min = null, m;
    if ((m = t.match(/(\d+)\s*(min|minutos|')/))) min = +m[1];
    else if ((m = t.match(/(\d+|un|una|dos|tres)\s*horas?( y media)?/))) min = (NUM_WORDS[m[1]] || +m[1]) * 60 + (m[2] ? 30 : 0);
    else if (/hora y media/.test(t)) min = 90;
    else if (/media hora/.test(t)) min = 30;
    else if ((m = t.match(/\b(\d{2,3})\b/))) min = +m[1];
    const im = t.match(/intensidad\s*(\d|uno|dos|tres|cuatro|cinco)|(\d)\s*de\s*5/);
    const intensidad = im ? (NUM_WORDS[im[1]] || +(im[1] || im[2])) : null;
    return { tipo: 'deporte', deporte: sport, fecha: date, minutos: min || 0, intensidad, nota: text };
  }
  const hour = +(fileName.match(/-(\d{2})\d{4}\.json$/) || [])[1];
  const comida = multi && !/desayun|almuerz|almorc|merend|cena|cene|snack|colacion/.test(t) ? 'Colación' : /desayun/.test(t) ? 'Desayuno' : /almuerz|almorce/.test(t) ? 'Almuerzo' : /merend/.test(t) ? 'Merienda' : /cena|cene/.test(t) ? 'Cena'
    : /snack|colacion/.test(t) ? 'Colación' : isNaN(hour) ? 'Colación' : hour < 11 ? 'Desayuno' : hour < 16 ? 'Almuerzo' : hour < 20 ? 'Merienda' : 'Cena';
  const pm = t.match(/(\d+)\s*(g|gr|gramos)\s*(de\s*)?prot/);
  // "Alfajor" a secas = Terrabusi clásico negro, salvo que digas otra marca o tipo.
  const texto = /alfajor/.test(t) && !/terrabusi|havanna|guaymallen|jorgito|cachafaz|capitan|fantoche|milka|oreo|aguila|bon o bon|blanco|triple|maicena|glaseado|dulce de leche y|marca/.test(t)
    ? text.replace(/alfajor(es)?/i, m => `${m} (Terrabusi clásico negro)`) : text;
  return { tipo: 'comida', comida, fecha: date, texto, proteina: pm ? +pm[1] : null };
}
// Lo que cargás con los atajos (Fútbol, Tenis, Comida) llega como entradas/*.json.
async function pullEntries() {
  const res = await gh('entradas');
  if (!res.ok) return;
  data.imported = data.imported || [];
  const files = (await res.json()).filter(f => f.name.endsWith('.json') && !data.imported.includes(f.name));
  let n = 0;
  for (const f of files) {
    const r = await ghRead('entradas/' + f.name).catch(() => null);
    if (!r) continue;
    let e; try { e = JSON.parse(r.text); } catch { data.imported.push(f.name); continue; }
    const date = /^\d{4}-\d{2}-\d{2}/.test(String(e.fecha)) ? String(e.fecha).slice(0, 10) : f.name.slice(0, 10);
    const list = String(e.tipo || '').toLowerCase() === 'texto' ? parseEntry(String(e.texto || ''), date, f.name) : [e];
    for (const e of list) {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(e.fecha)) ? e.fecha : f.name.slice(0, 10);
    const tipo = String(e.tipo || '').toLowerCase();
    if (tipo === 'acostarse') {
      data.bedtimes = data.bedtimes || {}; data.bedtimes[e.fecha] = e.hora;
    } else if (tipo === 'comida') {
      data.meals.push({ id: uid(), date, type: MEALS.find(m => m.toLowerCase() === String(e.comida || '').toLowerCase()) || 'Colación', text: String(e.texto || ''), protein: firstNum(e.proteina), source: 'atajo', file: f.name });
    } else {
      const entry = { id: uid(), date, sport: String(e.deporte || 'Otro'), minutes: toMinutes(`${e.minutos} min`) || 0, intensity: firstNum(e.intensidad), notes: String(e.nota || ''), source: 'atajo', file: f.name };
      autoLink(entry); data.sports.push(entry);
    }
    n++;
    }
    data.imported.push(f.name);
  }
  if (n) toast(`${n} registro${n > 1 ? 's' : ''} cargado${n > 1 ? 's' : ''} desde atajos`);
}
// Sube todo a datos.json. Devuelve true si salió bien.
async function uploadData(message, extra) {
  if (!localStorage.getItem(TOKEN_KEY)) { toast('Primero configurá la conexión en Ajustes'); tab = 'ajustes'; render(); return false; }
  try {
    const payload = {
      exportedAt: new Date().toISOString(), routine: routine(),
      workouts: data.workouts.filter(w => doneSets(w)).map(w => extra && extra.id === w.id ? { ...w, ...extra } : { ...w, ...(sessionHR(w) ? { hr: sessionHR(w) } : {}) }),
      meals: data.meals, sports: data.sports, bedtimes: data.bedtimes || {}
    };
    const existing = await ghRead('datos.json');
    const res = await gh('datos.json', {
      method: 'PUT',
      body: JSON.stringify({ message, content: b64encode(JSON.stringify(payload, null, 2)), ...(existing ? { sha: existing.sha } : {}) })
    });
    if (!res.ok) throw new Error(res.status);
    data.lastSent = new Date().toISOString(); save();
    await pullFromCoach().catch(() => {});
    return true;
  } catch (e) {
    const code = String(e.message);
    toast(code === '401' ? 'El token no es válido o venció' : code === '404' ? 'No encuentro el repo: revisá Ajustes' : code === '403' ? 'El token no tiene permiso de escritura' : 'No se pudo enviar. ¿Tenés señal?');
    return false;
  }
}
async function sendToCoach() {
  const btn = document.getElementById('sendCoach');
  btn.disabled = true; btn.textContent = 'Enviando…';
  if (await uploadData(`Datos al ${today()}`)) toast('Enviado');
  render();
}
// "Mandar sesión": envía la sesión con la hora de fin y la cierra; la pantalla queda limpia.
async function sendSession() {
  const w = currentWorkout(false);
  if (!w || !doneSets(w)) { toast('Tildá al menos una serie antes de mandar'); return; }
  // Lo de "Antes de empezar" cargado en otro día de la rutina (p. ej. elegiste A y después B) se junta acá.
  const others = data.workouts.filter(x => x !== w && x.date === w.date && !x.sentAt && !doneSets(x));
  others.forEach(x => { w.feel = { ...(x.feel || {}), ...w.feel }; });
  const btn = document.getElementById('sendSession');
  btn.disabled = true; btn.textContent = 'Enviando…';
  const sentAt = new Date().toISOString();
  if (await uploadData(`Sesión ${w.date} ${w.dayId}`, { id: w.id, sentAt })) {
    w.sentAt = sentAt;
    data.workouts = data.workouts.filter(x => !others.includes(x));
    save(); ui.dayId = null; ui.dayPicked = false;
    clearInterval(timer.id); timerEl.hidden = true;
    toast('Sesión enviada ✓'); window.scrollTo(0, 0);
  }
  render();
}

// ---------- Ajustes ----------
function download(name, obj) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function pickJSON(cb) {
  const i = document.createElement('input'); i.type = 'file'; i.accept = 'application/json,.json';
  i.onchange = () => { const f = i.files[0]; if (!f) return; f.text().then(t => { try { cb(JSON.parse(t)); } catch { toast('El archivo no es válido'); } }); };
  i.click();
}
function validRoutine(r) {
  return r && Array.isArray(r.days) && r.days.every(d => d.id && d.name && Array.isArray(d.exercises) && d.exercises.every(e => e.id && e.name));
}
function renderAjustes() {
  const r = routine();
  const hasToken = !!localStorage.getItem(TOKEN_KEY);
  setTimeout(() => document.getElementById('iosTimer')?.addEventListener('change', e => { data.iosTimer = e.target.checked; save(); toast(e.target.checked ? 'Listo: el descanso abre el atajo Descanso' : 'Temporizador del iPhone apagado'); }));
  view.innerHTML = `<div class="card stack"><h2>Temporizador del iPhone</h2>
    <div class="muted">Para que el descanso suene con la pantalla bloqueada (y en el reloj). Necesita el atajo "Descanso".</div>
    <label class="row" style="gap:10px"><input type="checkbox" id="iosTimer" style="width:auto" ${data.iosTimer ? 'checked' : ''}> Usar el temporizador del iPhone</label>
  </div>
  <div class="card stack"><h2>Conexión con el entrenador</h2>
    <div class="muted">Tus datos se suben a un repo privado de tu GitHub, que solo vos y el entrenador leen.</div>
    <div><label>Repo privado</label><input id="repo" value="${esc(data.repo)}" autocapitalize="off" autocorrect="off"></div>
    <div><label>Token de GitHub ${hasToken ? '(guardado ✓)' : ''}</label><input id="token" type="password" placeholder="${hasToken ? '••••••••  (pegá uno nuevo para cambiarlo)' : 'github_pat_…'}" autocapitalize="off" autocorrect="off"></div>
    <button class="btn" id="saveConn">Guardar y probar</button>
    ${hasToken ? '<button class="link" id="delToken">Borrar token de este celular</button>' : ''}
  </div>
  <div class="card stack"><h2>Rutina</h2>
    <div class="muted">${esc(r.name)} · ${r.days.length} días${data.routine ? ' · personalizada' : ''}</div>
    <button class="btn secondary" id="rtImport">Cargar rutina (.json)</button>
    ${data.routine ? '<button class="btn danger" id="rtReset">Volver a la rutina de la app</button>' : ''}
  </div>
  <div class="card stack"><h2>Backup</h2>
    <div class="muted">Tus datos se guardan en este celular. Descargá un backup cada tanto (se guarda en Archivos). El token no se incluye.</div>
    <div class="muted">${data.workouts.length} entrenamientos · ${data.meals.length} comidas · ${data.sports.length} deportes</div>
    <button class="btn secondary" id="bkExport">Descargar backup</button>
    <button class="btn secondary" id="bkImport">Restaurar backup</button>
  </div>
  <div class="card stack"><h2>Instalar en el iPhone</h2>
    <div class="muted">En Safari tocá Compartir y después "Agregar a inicio". Así abre como app y funciona sin señal.</div>
  </div>`;
  document.getElementById('saveConn').onclick = async () => {
    const repo = document.getElementById('repo').value.trim().replace(/^https:\/\/github.com\//, '').replace(/\/$/, '');
    const tok = document.getElementById('token').value.trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { toast('El repo tiene que ser usuario/nombre'); return; }
    data.repo = repo; save();
    if (tok) localStorage.setItem(TOKEN_KEY, tok);
    if (!localStorage.getItem(TOKEN_KEY)) { toast('Pegá el token'); return; }
    const res = await fetch(`https://api.github.com/repos/${repo}`, { headers: { Authorization: `Bearer ${localStorage.getItem(TOKEN_KEY)}` } }).catch(() => null);
    if (!res) toast('Sin conexión, quedó guardado igual');
    else if (res.ok) { toast('Conectado ✓'); pullFromCoach().catch(() => {}); }
    else toast(res.status === 401 ? 'El token no es válido' : 'No encuentro ese repo con este token');
    render();
  };
  document.getElementById('delToken')?.addEventListener('click', () => { localStorage.removeItem(TOKEN_KEY); render(); });
  document.getElementById('rtImport').onclick = () => pickJSON(j => {
    if (!validRoutine(j)) { toast('Ese archivo no tiene el formato de rutina'); return; }
    data.routine = j; ui.dayId = null; save(); toast('Rutina cargada'); render();
  });
  document.getElementById('rtReset')?.addEventListener('click', () => { data.routine = null; ui.dayId = null; save(); render(); });
  document.getElementById('bkExport').onclick = () => download(`gimnasio-backup-${today()}.json`, data);
  document.getElementById('bkImport').onclick = () => pickJSON(j => {
    if (!j || !Array.isArray(j.workouts)) { toast('Ese archivo no es un backup'); return; }
    if (!confirm('Esto reemplaza los datos actuales. ¿Seguir?')) return;
    data = Object.assign(empty(), j); save(); toast('Backup restaurado'); render();
  });
}

// ---------- Inicio ----------
fetch('routine.json').then(r => r.json()).then(r => { defaultRoutine = r; }).catch(() => {}).finally(render);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
// Al abrir, si hay conexión configurada, trae mensaje y rutina del entrenador.
let lastPull = 0;
function maybePull() {
  if (!localStorage.getItem(TOKEN_KEY) || !navigator.onLine || Date.now() - lastPull < 60000) return;
  lastPull = Date.now();
  pullFromCoach().then(() => { if (!ui.dayPicked && !data.workouts.some(w => w.date === ui.date)) ui.dayId = null; if (!document.activeElement || !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) render(); }).catch(() => {});
}
maybePull();
document.addEventListener('visibilitychange', () => { if (!document.hidden) maybePull(); });
