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
  resetCheck(`${p.num} ${p.name}`, p);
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
    if (key === 'A') { $('squad').value = ''; current = -1; updateStepper(); resetCheck('', null); }
    setSlot(key, src, key === 'A' ? (f.name || 'uploaded record photo') : null);
    input.value = '';
  });
}

const POINTS = [
  ['fifa', 'FIFA ID', 'Same on licence and record'],
  ['club', 'Club', 'Record "Current Organisation" is this club'],
  ['dob', 'Date of birth / age', 'Same on licence, record (and National ID)'],
  ['valid', 'Licence valid', '"Valid to" date not passed; not suspended'],
  ['face', 'Face', 'Player matches the record photo'],
  ['booklet', 'Official booklet', 'Card is from the FUFA booklet, normal format, player listed'],
];
let pts = {};
let faceScore = null;

function renderPoints() {
  $('points').innerHTML = POINTS.map(([k, t, d]) => `<div class="pt"><div class="q">${t}<small>${d}${k === 'face' && faceScore !== null ? ` · tool: ${faceScore}%` : ''}</small></div>` +
    `<div class="seg" role="group" aria-label="${t}">` +
    [['y', '✓', 'matches'], ['n', '✗', 'does not match'], ['u', '?', 'not sure']].map(([v, l, a]) =>
      `<button type="button" data-k="${k}" data-v="${v}" aria-label="${t} ${a}" aria-pressed="${pts[k] === v}" class="${pts[k] === v ? 'on' : ''}">${l}</button>`).join('') +
    '</div></div>').join('');
}
$('points').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-k]'); if (!b) return;
  pts[b.dataset.k] = pts[b.dataset.k] === b.dataset.v ? undefined : b.dataset.v;
  renderPoints();
});

function fmtDate(d) { const x = String(d || '').split('-'); return x.length === 3 ? `${x[2]}/${x[1]}/${x[0]}` : (d || '—'); }
function showRef(p) {
  const box = $('refbox');
  if (!p) { box.hidden = true; box.innerHTML = ''; return; }
  let club = '';
  try { club = (JSON.parse(localStorage.getItem(SQUAD_KEY)) || {}).club || ''; } catch (e) { /* ignore */ }
  const today = new Date().toISOString().slice(0, 10);
  const expired = p.valid && p.valid < today;
  box.hidden = false;
  box.innerHTML = 'Our saved copy of the record: ' +
    `FIFA ID <b>${esc(p.fifa || '—')}</b> · born <b>${esc(fmtDate(p.dob))}</b> · club <b>${esc(p.org || club || '—')}</b> · ` +
    `valid to <b class="${expired ? 'bad' : ''}">${esc(fmtDate(p.valid))}${expired ? ' (EXPIRED)' : ''}</b>` +
    (p.status && p.status !== 'Valid' ? ` · <span class="bad">${esc(p.status)}</span>` : '') +
    '<br><span class="small">Still open the live FUFA record: this copy may be out of date.</span>';
}

function resetCheck(name, player) {
  pts = {}; faceScore = null;
  $('pname').value = name || '';
  $('qrOut').textContent = '';
  showRef(player || null);
  renderPoints();
}

// Licence QR: read from a photo using the phone's built-in barcode reader, where available.
const qrSupported = 'BarcodeDetector' in window;
if (!qrSupported) { $('qrBox').querySelector('label').style.display = 'none'; $('qrOut').textContent = 'QR scan not supported in this browser (use Chrome on Android).'; }
$('qrFile').addEventListener('change', async () => {
  const f = $('qrFile').files[0]; $('qrFile').value = '';
  if (!f || !qrSupported) return;
  $('qrOut').textContent = 'Reading QR…';
  try {
    const img = await loadImage(await fileToDataURL(f));
    const codes = await new window.BarcodeDetector({ formats: ['qr_code'] }).detect(img);
    if (!codes.length) { $('qrOut').textContent = 'No QR code found. Hold the phone closer, in good light.'; return; }
    const text = codes[0].rawValue || '';
    const want = current >= 0 && squad[current] ? (squad[current].fifa || '') : '';
    const hit = want && text.toUpperCase().includes(want.toUpperCase());
    const isLink = /^https?:\/\//i.test(text);
    $('qrOut').innerHTML = `QR says: <b>${esc(text.length > 160 ? text.slice(0, 160) + '…' : text)}</b>` +
      (want ? (hit ? ` <span style="color:var(--accent);font-weight:600">contains FIFA ID ${esc(want)}</span>` : ` <span class="bad" style="color:var(--bad);font-weight:600">does not contain FIFA ID ${esc(want)}</span>`) : '') +
      (isLink ? '<br><span class="small">It is a web link. Open it only if it is a FUFA or FIFA address.</span>' : '');
  } catch (e) { $('qrOut').textContent = 'Could not read that photo.'; }
});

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
  faceScore = Math.round(s * 100);
  renderPoints();
  r.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});


document.querySelectorAll('.decide .btn').forEach((btn) => btn.addEventListener('click', () => {
  const name = $('pname').value.trim();
  if (!name) { $('pname').focus(); $('pname').placeholder = 'Enter the player name first'; return; }
  const sym = { y: '✓', n: '✗', u: '?' };
  const SHORT = { fifa: 'ID', club: 'Club', dob: 'DOB', valid: 'Valid', face: 'Face', booklet: 'Booklet' };
  const checks = POINTS.map(([k]) => `${SHORT[k]} ${sym[pts[k]] || '–'}`).join(', ');
  const log = readLog();
  log.push({ t: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), player: name,
    score: faceScore, hint: faceScore === null ? '' : band(faceScore / 100).text, checks, decided: btn.dataset.d });
  localStorage.setItem(LOG_KEY, JSON.stringify(log));
  renderLog();
  $('result').style.display = 'none';
  updateStepper();
  resetCheck('', null);
  if (current >= 0 && current < squad.length - 1) $('afterMsg').hidden = false;
}));

function readLog() { try { return JSON.parse(localStorage.getItem(LOG_KEY)) || []; } catch (e) { return []; } }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function renderLog() {
  const rows = readLog();
  $('log').innerHTML = rows.length
    ? rows.map((r) => `<tr><td>${esc(r.t)}</td><td>${esc(r.player)}</td><td>${r.score == null ? '–' : esc(r.score) + '%'}</td><td>${esc(r.checks || r.hint || '')}</td><td><strong>${esc(r.decided)}</strong></td></tr>`).join('')
    : '<tr><td colspan="5" class="small">No checks yet.</td></tr>';
}
$('printLog').addEventListener('click', () => window.print());
$('clearLog').addEventListener('click', () => { if (confirm('Clear the check log for this match?')) { localStorage.removeItem(LOG_KEY); renderLog(); } });

onFile($('fileA'), 'A');
onFile($('fileB'), 'B');
onFile($('camB'), 'B');
renderLog();
renderPoints();
loadSquad();
$('afterNext').addEventListener('click', () => { $('afterMsg').hidden = true; selectPlayer(current + 1); window.scrollTo({ top: 0, behavior: 'smooth' }); });


window.faceCheck = { describe, similarity, band, human, ready: () => ready };
init();
