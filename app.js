'use strict';

// ---------- Datos ----------
// Todo se guarda en este celular (localStorage). Exportá un backup desde Ajustes.
const KEY = 'gimnasio:data';
const empty = () => ({ version: 1, workouts: [], meals: [], sports: [], routine: null });
let data = load();
let defaultRoutine = null;

function load() {
  try { return Object.assign(empty(), JSON.parse(localStorage.getItem(KEY)) || {}); }
  catch { return empty(); }
}
function save() { localStorage.setItem(KEY, JSON.stringify(data)); }
function routine() { return data.routine || defaultRoutine || { name: '', days: [] }; }

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const pad = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => { const n = parseFloat(String(v).replace(',', '.')); return isNaN(n) ? null : n; };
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
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 1800);
}

// ---------- Navegación ----------
const view = document.getElementById('view');
const title = document.getElementById('title');
let tab = 'hoy';
const ui = { date: today(), dayId: null, mealType: 'Almuerzo', sport: 'Fútbol', intensity: 3, histEx: null };

document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
  tab = b.dataset.tab;
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('active', x === b));
  render(); window.scrollTo(0, 0);
}));
document.getElementById('settingsBtn').addEventListener('click', () => { tab = 'ajustes'; render(); });

function render() {
  const views = { hoy: renderHoy, comidas: renderComidas, deportes: renderDeportes, historial: renderHistorial, ajustes: renderAjustes };
  const titles = { hoy: 'Rutina', comidas: 'Comidas', deportes: 'Deportes', historial: 'Historial', ajustes: 'Ajustes' };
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

// ---------- Rutina ----------
function suggestedDay() {
  const days = routine().days;
  if (!days.length) return null;
  const last = [...data.workouts].sort((a, b) => b.date.localeCompare(a.date))[0];
  if (!last) return days[0].id;
  const i = days.findIndex(d => d.id === last.dayId);
  return days[(i + 1) % days.length].id;
}
function currentWorkout(create) {
  let w = data.workouts.find(w => w.date === ui.date && w.dayId === ui.dayId);
  if (!w && create) {
    const day = routine().days.find(d => d.id === ui.dayId);
    w = { id: uid(), date: ui.date, dayId: ui.dayId, dayName: day ? day.name : ui.dayId, entries: {} };
    data.workouts.push(w);
  }
  return w;
}
function previousSets(exId) {
  const prev = data.workouts
    .filter(w => w.date < ui.date && w.entries[exId] && w.entries[exId].some(s => s && s.done))
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  return prev ? { date: prev.date, sets: prev.entries[exId].filter(s => s && s.done) } : null;
}

function renderHoy() {
  const r = routine();
  if (!r.days.length) { view.innerHTML = `<div class="empty">No hay rutina cargada. Cargala desde Ajustes.</div>`; return; }
  if (!ui.dayId || !r.days.some(d => d.id === ui.dayId)) {
    const existing = data.workouts.find(w => w.date === ui.date);
    ui.dayId = existing ? existing.dayId : suggestedDay();
  }
  const day = r.days.find(d => d.id === ui.dayId);
  const w = currentWorkout(false);

  let html = `<div class="chips">${r.days.map(d =>
    `<button class="chip ${d.id === ui.dayId ? 'active' : ''}" data-day="${esc(d.id)}">${esc(d.name)}</button>`).join('')}</div>`;
  html += `<div class="row between" style="margin-bottom:12px"><span class="muted">${esc(r.name)}</span>
    <input type="date" id="date" value="${ui.date}" max="${today()}" style="width:auto;padding:6px 8px;font-size:14px"></div>`;

  for (const ex of day.exercises) {
    const sets = (w && w.entries[ex.id]) || [];
    const prev = previousSets(ex.id);
    const n = Math.max(ex.sets || 3, sets.length);
    const prevTxt = prev
      ? `Última vez (${fmtDate(prev.date)}): ${prev.sets.map(s => (s.w != null ? `${s.w}kg×` : '') + (s.r ?? '?')).join(' · ')}`
      : 'Primera vez';
    html += `<div class="card" data-ex="${esc(ex.id)}">
      <div class="ex-head"><h2>${esc(ex.name)}</h2><span class="muted">${ex.sets}×${esc(ex.reps)}${ex.rest ? ` · ${ex.rest}s` : ''}</span></div>
      ${ex.notes ? `<div class="muted" style="margin-bottom:6px">${esc(ex.notes)}</div>` : ''}
      <div class="prev">${esc(prevTxt)}</div>
      <div class="set-labels"><span>#</span><span>${ex.weighted === false ? 'Lastre kg' : 'Kg'}</span><span>Reps</span><span></span></div>`;
    for (let i = 0; i < n; i++) {
      const s = sets[i] || {};
      const p = prev && (prev.sets[i] || prev.sets[prev.sets.length - 1]);
      html += `<div class="set-row" data-i="${i}">
        <span class="n">${i + 1}</span>
        <input inputmode="decimal" data-f="w" value="${s.w ?? ''}" placeholder="${p && p.w != null ? p.w : (ex.weighted === false ? '—' : 'kg')}">
        <input inputmode="numeric" data-f="r" value="${s.r ?? ''}" placeholder="${p && p.r != null ? p.r : esc(String(ex.reps).split(/[^0-9]/)[0] || '')}">
        <button class="check ${s.done ? 'done' : ''}" data-check aria-label="Serie hecha">✓</button>
      </div>`;
    }
    html += `<div class="row" style="margin-top:8px"><button class="link" data-add>+ serie</button></div></div>`;
  }
  view.innerHTML = html;

  view.querySelectorAll('[data-day]').forEach(b => b.addEventListener('click', () => { ui.dayId = b.dataset.day; render(); }));
  bindDate();
  view.querySelectorAll('.card[data-ex]').forEach(card => {
    const exId = card.dataset.ex;
    const setsOf = () => { const w = currentWorkout(true); return (w.entries[exId] = w.entries[exId] || []); };
    card.querySelectorAll('.set-row').forEach(row => {
      const i = +row.dataset.i;
      row.querySelectorAll('input').forEach(inp => inp.addEventListener('change', () => {
        const sets = setsOf(); sets[i] = sets[i] || {};
        sets[i][inp.dataset.f] = num(inp.value);
        save();
      }));
      row.querySelector('[data-check]').addEventListener('click', e => {
        const sets = setsOf(); sets[i] = sets[i] || {};
        for (let k = 0; k < i; k++) sets[k] = sets[k] || {};
        // Si el campo está vacío, usa lo sugerido (lo de la vez anterior).
        row.querySelectorAll('input').forEach(inp => {
          const v = num(inp.value) ?? num(inp.placeholder);
          sets[i][inp.dataset.f] = v;
          if (v != null) inp.value = v;
        });
        sets[i].done = !sets[i].done;
        e.currentTarget.classList.toggle('done', sets[i].done);
        save();
        if (sets[i].done && navigator.vibrate) navigator.vibrate(30);
      });
    });
    card.querySelector('[data-add]').addEventListener('click', () => {
      const sets = setsOf();
      const ex = day.exercises.find(x => x.id === exId);
      while (sets.length < Math.max(ex.sets || 3, sets.length)) sets.push({});
      sets.push({}); save(); render();
    });
  });
}

// ---------- Comidas ----------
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
function renderDeportes() {
  const recent = [...data.sports].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);
  view.innerHTML = `${dateField()}
  <div class="card stack">
    <div class="seg" id="sport">${SPORTS.map(s => `<button class="${s === ui.sport ? 'active' : ''}" data-v="${s}">${s}</button>`).join('')}</div>
    <div><label>Duración (minutos)</label><input id="spMin" inputmode="numeric" placeholder="Ej: 90"></div>
    <div><label>Intensidad</label><div class="seg" id="spInt">${[1, 2, 3, 4, 5].map(i => `<button class="${i === ui.intensity ? 'active' : ''}" data-v="${i}">${i}</button>`).join('')}</div></div>
    <div><label>Notas (opcional)</label><input id="spNote" placeholder="Ej: partido 11, mucho sprint"></div>
    <button class="btn" id="spAdd">Guardar</button>
  </div>
  <div class="card"><h2>Últimas sesiones</h2>
    ${recent.length ? recent.map(s => `<div class="list-item"><div><h3>${esc(s.sport)} · ${s.minutes} min</h3>
      <div class="muted">${fmtDate(s.date)} · intensidad ${s.intensity}/5${s.notes ? ' · ' + esc(s.notes) : ''}</div></div>
      <button class="del" data-del="${s.id}" aria-label="Borrar">✕</button></div>`).join('')
      : '<div class="empty">Todavía no cargaste deportes.</div>'}
  </div>`;
  bindDate();
  const seg = (id, key, cast) => view.querySelectorAll(`#${id} button`).forEach(b => b.addEventListener('click', () => {
    ui[key] = cast(b.dataset.v);
    view.querySelectorAll(`#${id} button`).forEach(x => x.classList.toggle('active', x === b));
  }));
  seg('sport', 'sport', String); seg('spInt', 'intensity', Number);
  document.getElementById('spAdd').addEventListener('click', () => {
    const minutes = num(document.getElementById('spMin').value);
    if (!minutes) { toast('Poné cuántos minutos'); return; }
    data.sports.push({ id: uid(), date: ui.date, sport: ui.sport, minutes, intensity: ui.intensity, notes: document.getElementById('spNote').value.trim() });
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

// ---------- Historial ----------
function weekStart() {
  const d = new Date(); const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dow);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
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
function renderHistorial() {
  const ws = weekStart();
  const gym = data.workouts.filter(w => w.date >= ws && Object.values(w.entries).some(s => s.some(x => x && x.done))).length;
  const sportMin = data.sports.filter(s => s.date >= ws).reduce((t, s) => t + s.minutes, 0);
  const mealDays = new Set(data.meals.filter(m => m.date >= ws).map(m => m.date)).size;

  const exercises = [];
  routine().days.forEach(d => d.exercises.forEach(e => { if (!exercises.some(x => x.id === e.id)) exercises.push(e); }));
  if (!ui.histEx && exercises.length) ui.histEx = exercises[0].id;
  const points = data.workouts
    .filter(w => w.entries[ui.histEx])
    .map(w => ({ date: w.date, y: Math.max(...w.entries[ui.histEx].filter(s => s && s.done && s.w != null).map(s => s.w)) }))
    .filter(p => isFinite(p.y)).sort((a, b) => a.date.localeCompare(b.date));

  const done = [...data.workouts].filter(w => Object.values(w.entries).some(s => s.some(x => x && x.done)))
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 15);

  view.innerHTML = `<div class="muted" style="margin-bottom:8px">Esta semana</div>
  <div class="stats">
    <div class="stat"><b>${gym}</b><span>gimnasio</span></div>
    <div class="stat"><b>${sportMin}</b><span>min deporte</span></div>
    <div class="stat"><b>${mealDays}</b><span>días con comidas</span></div>
  </div>
  <div class="card"><h2>Progreso de peso</h2>
    <select id="histEx">${exercises.map(e => `<option value="${esc(e.id)}" ${e.id === ui.histEx ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select>
    ${chart(points)}
    ${points.length ? `<div class="muted">Mejor: ${Math.max(...points.map(p => p.y))} kg</div>` : ''}
  </div>
  <div class="card"><h2>Entrenamientos</h2>
    ${done.length ? done.map(w => {
      const n = Object.values(w.entries).reduce((t, s) => t + s.filter(x => x && x.done).length, 0);
      return `<div class="list-item"><div><h3>${esc(w.dayName)}</h3><div class="muted">${fmtDate(w.date)} · ${n} series</div></div></div>`;
    }).join('') : '<div class="empty">Todavía no hay entrenamientos.</div>'}
  </div>`;
  document.getElementById('histEx')?.addEventListener('change', e => { ui.histEx = e.target.value; render(); });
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
  view.innerHTML = `<div class="card stack"><h2>Rutina</h2>
    <div class="muted">${esc(r.name)} · ${r.days.length} días${data.routine ? ' · cargada por vos' : ''}</div>
    <button class="btn secondary" id="rtImport">Cargar rutina (.json)</button>
    <button class="btn secondary" id="rtExport">Descargar rutina actual</button>
    ${data.routine ? '<button class="btn danger" id="rtReset">Volver a la rutina de la app</button>' : ''}
  </div>
  <div class="card stack"><h2>Backup</h2>
    <div class="muted">Tus datos se guardan solo en este celular. Descargá un backup cada tanto (se guarda en Archivos).</div>
    <div class="muted">${data.workouts.length} entrenamientos · ${data.meals.length} comidas · ${data.sports.length} deportes</div>
    <button class="btn" id="bkExport">Descargar backup</button>
    <button class="btn secondary" id="bkImport">Restaurar backup</button>
  </div>
  <div class="card stack"><h2>Instalar en el iPhone</h2>
    <div class="muted">En Safari tocá Compartir y después "Agregar a inicio". Así abre como app y funciona sin señal.</div>
  </div>`;
  document.getElementById('rtImport').onclick = () => pickJSON(j => {
    if (!validRoutine(j)) { toast('Ese archivo no tiene el formato de rutina'); return; }
    data.routine = j; ui.dayId = null; save(); toast('Rutina cargada'); render();
  });
  document.getElementById('rtExport').onclick = () => download('rutina.json', r);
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
