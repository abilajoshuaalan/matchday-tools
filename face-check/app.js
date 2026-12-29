import { Human } from './vendor/human.esm.js';

// Score bands (similarity 0..1). Rough starting values: recalibrate on real photos.
export const BANDS = { same: 0.6, unsure: 0.45 };

const $ = (id) => document.getElementById(id);
const LOG_KEY = 'facecheck.log.v1';
const SQUAD_KEY = 'squadbook.v1';

const human = new Human({
  modelBasePath: new URL('models/', import.meta.url).href,
  debug: false,
  cacheSensitivity: 0,
  filter: { enabled: true, equalization: true },
  face: {
    enabled: true,
    detector: { rotation: true, maxDetected: 3, minConfidence: 0.3, return: false },
    mesh: { enabled: true },
    iris: { enabled: false },
    emotion: { enabled: false },
    antispoof: { enabled: false },
    liveness: { enabled: false },
    description: { enabled: true },
  },
  body: { enabled: false }, hand: { enabled: false }, object: { enabled: false },
  gesture: { enabled: false }, segmentation: { enabled: false },
});

const slots = { A: null, B: null }; // { img, embedding, label }
let ready = false;
let last = null;

function status(t) { $('status').textContent = t; }

async function init() {
  try {
    await human.load();
    await human.warmup();
    ready = true;
    status('Ready.');
  } catch (e) {
    status('Could not load face models: ' + e.message);
  }
  refresh();
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('bad image'));
    img.src = src;
  });
}

function fileToDataURL(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

// Detect the main face and return its descriptor, or an explanation.
export async function describe(img) {
  const res = await human.detect(img);
  const faces = (res.face || []).filter((f) => f.embedding && f.embedding.length);
  if (!faces.length) return { error: 'No face found. Use a clear front photo.' };
  faces.sort((a, b) => (b.box[2] * b.box[3]) - (a.box[2] * a.box[3]));
  const f = faces[0];
  const warn = [];
  if (faces.length > 1) warn.push('More than one face; using the biggest.');
  if (f.box[2] < 80) warn.push('Face is small; result less reliable.');
  if ((f.faceScore || f.score || 1) < 0.5) warn.push('Face not clear; result less reliable.');
  return { embedding: f.embedding, warn };
}

export function similarity(a, b) { return human.match.similarity(a, b); }

export function band(s) {
  // Wording never accuses: in testing, genuine same-person pairs sometimes scored low.
  if (s >= BANDS.same) return { cls: 'same', text: 'Strong match' };
  if (s >= BANDS.unsure) return { cls: 'unsure', text: 'Weak match: look carefully' };
  return { cls: 'diff', text: 'Tool found no match: look carefully and ask for National ID' };
}

async function setSlot(key, src, label) {
  const frame = $('frame' + key), hint = $('hint' + key);
  slots[key] = null;
  $('result').style.display = 'none';
  try {
    const img = await loadImage(src);
    frame.innerHTML = '';
    frame.appendChild(img);
    if (!ready) { hint.textContent = 'Models still loading…'; await waitReady(); }
    hint.textContent = 'Checking face…';
    const d = await describe(img);
    if (d.error) { hint.textContent = d.error; refresh(); return; }
    slots[key] = { embedding: d.embedding, label };
    hint.textContent = d.warn.length ? d.warn.join(' ') : 'Face found.';
  } catch (e) {
    frame.textContent = 'Could not open that picture.';
    hint.textContent = '';
  }
  refresh();
}

function waitReady() {
  return new Promise((resolve) => { const t = setInterval(() => { if (ready) { clearInterval(t); resolve(); } }, 200); });
}

function refresh() { $('compare').disabled = !(ready && slots.A && slots.B); }

let squad = [];
let current = -1;

function clearSlot(key) {
  slots[key] = null;
  $('frame' + key).textContent = key === 'A' ? 'From FUFA record or squad book' : 'Take a clear front photo';
  $('hint' + key).textContent = '';
  $('result').style.display = 'none';
  refresh();
}

function selectPlayer(i) {
  if (i < 0 || i >= squad.length) return;
  current = i;
  const p = squad[i];
  $('squad').value = p.id;
  clearSlot('B');
  setSlot('A', p.photo, `${p.num} ${p.name}`);
  const u = new URL(location.href); u.searchParams.set('player', p.id); history.replaceState(null, '', u);
  updateStepper();
}

function updateStepper() {
  const has = squad.length > 0;
  $('stepper').hidden = !has;
  if (!has) return;
  $('prevP').disabled = current <= 0;
  $('nextP').disabled = current >= squad.length - 1;
  const checked = new Set(readLog().map((r) => r.player));
  const done = squad.filter((p) => checked.has(`${p.num} ${p.name}`)).length;
  $('stepText').textContent = current >= 0 ? `Player ${current + 1} of ${squad.length} · ${done} checked` : `${squad.length} players · ${done} checked`;
}

function loadSquad() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(SQUAD_KEY)); } catch (e) { /* ignore */ }
  const all = (s && Array.isArray(s.players)) ? s.players.slice().sort((a, b) => (a.num || 0) - (b.num || 0)) : [];
  squad = all.filter((p) => p.photo);
  const sel = $('squad');
  if (!all.length) { sel.options[0].textContent = 'Squad book is empty on this phone'; updateStepper(); return; }
  all.forEach((p) => {
    const o = document.createElement('option');
    o.value = p.id;
    o.textContent = `${p.num} · ${p.name}${p.photo ? '' : ' (no photo)'}`;
    o.disabled = !p.photo;
    sel.appendChild(o);
  });
  sel.addEventListener('change', () => selectPlayer(squad.findIndex((x) => x.id === sel.value)));
  $('prevP').addEventListener('click', () => selectPlayer(current - 1));
  $('nextP').addEventListener('click', () => selectPlayer(current + 1));
  const want = new URLSearchParams(location.search).get('player');
  const i = want ? squad.findIndex((x) => x.id === want) : -1;
  if (i >= 0) selectPlayer(i); else updateStepper();
}

function onFile(input, key) {
  input.addEventListener('change', async () => {
    const f = input.files[0];
    if (!f) return;
    const src = await fileToDataURL(f);
    if (key === 'A') { $('squad').value = ''; current = -1; updateStepper(); }
    setSlot(key, src, key === 'A' ? (f.name || 'uploaded record photo') : null);
    input.value = '';
  });
}

$('compare').addEventListener('click', () => {
  if (!slots.A || !slots.B) return;
  $('afterMsg').hidden = true;
  const s = similarity(slots.A.embedding, slots.B.embedding);
  const b = band(s);
  const r = $('result');
  r.className = 'result ' + b.cls;
  r.style.display = 'block';
  $('score').textContent = Math.round(s * 100) + '%';
  $('verdict').textContent = b.text;
  $('explain').textContent = 'Now look at both faces yourselves: eyes, nose, ears, hairline, scars. If unsure, ask for the National ID and record a protest before kick-off.';
  last = { t: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), player: slots.A.label || '', score: Math.round(s * 100), hint: b.text };
  r.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});

document.querySelectorAll('.decide .btn').forEach((btn) => btn.addEventListener('click', () => {
  if (!last) return;
  const log = readLog();
  log.push({ ...last, decided: btn.dataset.d });
  localStorage.setItem(LOG_KEY, JSON.stringify(log));
  last = null;
  renderLog();
  $('result').style.display = 'none';
  updateStepper();
  if (current >= 0 && current < squad.length - 1) {
    $('afterMsg').hidden = false;
  }
}));

function readLog() { try { return JSON.parse(localStorage.getItem(LOG_KEY)) || []; } catch (e) { return []; } }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function renderLog() {
  const rows = readLog();
  $('log').innerHTML = rows.length
    ? rows.map((r) => `<tr><td>${esc(r.t)}</td><td>${esc(r.player)}</td><td>${esc(r.score)}%</td><td>${esc(r.hint)}</td><td><strong>${esc(r.decided)}</strong></td></tr>`).join('')
    : '<tr><td colspan="5" class="small">No checks yet.</td></tr>';
}
$('printLog').addEventListener('click', () => window.print());
$('clearLog').addEventListener('click', () => { if (confirm('Clear the check log for this match?')) { localStorage.removeItem(LOG_KEY); renderLog(); } });

onFile($('fileA'), 'A');
onFile($('fileB'), 'B');
onFile($('camB'), 'B');
renderLog();
loadSquad();
$('afterNext').addEventListener('click', () => { $('afterMsg').hidden = true; selectPlayer(current + 1); window.scrollTo({ top: 0, behavior: 'smooth' }); });


window.faceCheck = { describe, similarity, band, human, ready: () => ready };
init();
