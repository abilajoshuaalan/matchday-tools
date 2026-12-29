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
    antispoof: { enabled: true },
    liveness: { enabled: true },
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
  return { embedding: f.embedding, warn, real: f.real, live: f.live };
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
    let msg = d.warn.length ? d.warn.join(' ') : 'Face found.';
    if (key === 'B') {
      const lv = realHint(d.real, d.live);
      if (lv) msg += ' ' + lv;
      runAbis();
    }
    hint.textContent = msg;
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


// ---------- Is he real? (hint only) ----------
// antispoof "real" and liveness "live" are 0..1 confidences from the library's models.
export function realHint(real, live) {
  if (typeof real !== 'number' && typeof live !== 'number') return '';
  const r = typeof real === 'number' ? real : 1, l = typeof live === 'number' ? live : 1;
  if (r >= 0.5 && l >= 0.5) return 'Real-face check: looks like a live face.';
  return 'Real-face check: may be a printed photo or a screen. Look closely.';
}

// ---------- Live camera with face guide and auto-capture ----------
const cam = { stream: null, target: 'B', facing: 'user', running: false, good: 0, last: null };
const NEED_GOOD = 4;

async function openCam(target) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { alert('This browser cannot open the camera. Use "Phone camera" instead.'); return; }
  cam.target = target;
  cam.facing = target === 'B' ? 'user' : 'environment';
  $('camTitle').textContent = target === 'B' ? 'Player now: look straight at the camera' : 'Record photo: point at the FUFA record screen';
  $('cam').hidden = false;
  document.body.style.overflow = 'hidden';
  await startStream();
}

async function startStream() {
  stopStream();
  $('camMsg').textContent = 'Starting camera…';
  try {
    cam.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: cam.facing, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
    const v = $('camVideo');
    v.srcObject = cam.stream;
    v.classList.toggle('mirror', cam.facing === 'user');
    await v.play();
    if (!ready) { $('camMsg').textContent = 'Loading face models…'; await waitReady(); }
    cam.running = true; cam.good = 0; cam.last = null;
    loop();
  } catch (e) {
    $('camMsg').textContent = 'Camera blocked or not available. Allow camera access, or use "Phone camera".';
  }
}

function stopStream() {
  cam.running = false;
  if (cam.stream) { cam.stream.getTracks().forEach((t) => t.stop()); cam.stream = null; }
}

function closeCam() {
  stopStream();
  $('cam').hidden = true;
  document.body.style.overflow = '';
}

// Quality rules: one face, big enough, centred, clear. Returns a message or '' when good.
export function judgeFrame(faces, vw, vh, target) {
  if (!faces.length) return target === 'B' ? 'Bring the face into the oval' : 'Point at the photo on the record screen';
  if (target === 'B' && faces.length > 1) return 'Only one person in the frame';
  const f = faces.slice().sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3])[0];
  const [x, y, w, h] = f.box;
  const minW = target === 'B' ? 0.28 : 0.12;
  if (w / vw < minW) return 'Move closer';
  if (w / vw > 0.85) return 'Move back a little';
  const cx = (x + w / 2) / vw - 0.5, cy = (y + h / 2) / vh - 0.45;
  if (Math.abs(cx) > 0.15 || Math.abs(cy) > 0.18) return 'Centre the face in the oval';
  if ((f.faceScore ?? f.score ?? 1) < 0.6) return 'Hold still, face the light';
  return '';
}

async function loop() {
  if (!cam.running) return;
  const v = $('camVideo');
  try {
    const res = await human.detect(v, { face: { description: { enabled: false }, liveness: { enabled: cam.target === 'B' }, antispoof: { enabled: cam.target === 'B' } } });
    const faces = res.face || [];
    const msg = judgeFrame(faces, v.videoWidth, v.videoHeight, cam.target);
    const ok = !msg;
    cam.good = ok ? cam.good + 1 : 0;
    $('oval').classList.toggle('good', ok);
    $('camMsg').textContent = ok ? `Hold still… ${'●'.repeat(cam.good)}${'○'.repeat(Math.max(0, NEED_GOOD - cam.good))}` : msg;
    if (cam.good >= NEED_GOOD) { capture(); return; }
  } catch (e) { /* skip frame */ }
  setTimeout(loop, 120);
}

function capture() {
  const v = $('camVideo');
  if (!v.videoWidth) return;
  const c = document.createElement('canvas');
  c.width = v.videoWidth; c.height = v.videoHeight;
  const g = c.getContext('2d');
  if (cam.facing === 'user') { g.translate(c.width, 0); g.scale(-1, 1); }
  g.drawImage(v, 0, 0);
  const url = c.toDataURL('image/jpeg', 0.9);
  const target = cam.target;
  closeCam();
  if (target === 'A') { $('squad').value = ''; current = -1; updateStepper(); }
  setSlot(target, url, target === 'A' ? ($('pname').value || 'record photo (camera)') : null);
}

$('liveB').addEventListener('click', () => openCam('B'));
$('camA').addEventListener('click', () => openCam('A'));
$('camClose').addEventListener('click', closeCam);
$('camShot').addEventListener('click', capture);
$('camFlip').addEventListener('click', () => { cam.facing = cam.facing === 'user' ? 'environment' : 'user'; startStream(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('cam').hidden) closeCam(); });

// ---------- Small ABIS: search the whole squad (1:N) ----------
const squadEmb = new Map(); // player id -> embedding

async function ensureSquadEmb(onProgress) {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(SQUAD_KEY)); } catch (e) { /* ignore */ }
  const all = (s && Array.isArray(s.players)) ? s.players.filter((p) => p.photo) : [];
  let i = 0;
  for (const p of all) {
    i++;
    const key = p.id + ':' + p.photo.length;
    if (!squadEmb.has(key)) {
      try {
        const d = await describe(await loadImage(p.photo));
        squadEmb.set(key, d.embedding ? { p, emb: d.embedding } : { p, emb: null });
      } catch (e) { squadEmb.set(key, { p, emb: null }); }
    }
    if (onProgress) onProgress(i, all.length);
  }
  const keys = new Set(all.map((p) => p.id + ':' + p.photo.length));
  return [...squadEmb.entries()].filter(([k]) => keys.has(k)).map(([, v]) => v);
}

export function rankMatches(emb, people) {
  return people.filter((x) => x.emb).map((x) => ({ p: x.p, s: similarity(emb, x.emb) })).sort((a, b) => b.s - a.s);
}

async function runAbis() {
  const box = $('abis');
  if (!slots.B) { box.hidden = true; return; }
  box.hidden = false; box.className = 'abis';
  box.textContent = 'Searching our squad…';
  const people = await ensureSquadEmb((i, n) => { box.textContent = `Searching our squad… ${i}/${n}`; });
  if (!slots.B) { box.hidden = true; return; }
  const ranked = rankMatches(slots.B.embedding, people);
  if (!ranked.length) { box.textContent = 'Squad search: no squad photos with a usable face on this phone.'; return; }
  const top = ranked.slice(0, 3);
  const sel = current >= 0 ? squad[current] : null;
  const selHit = sel ? ranked.find((r) => r.p.id === sel.id) : null;
  let warn = '';
  if (sel && top[0].p.id !== sel.id && top[0].s >= BANDS.unsure && (!selHit || top[0].s - selHit.s >= 0.1)) {
    warn = `<div class="bad">Looks more like #${esc(top[0].p.num)} ${esc(top[0].p.name)} than the selected player #${esc(sel.num)} ${esc(sel.name)}. Check carefully.</div>`;
    box.classList.add('warn');
  } else if (top[0].s < BANDS.unsure) {
    warn = '<div>No strong match in our squad. If he claims to be our player, check carefully.</div>';
  }
  box.innerHTML = '<b>Squad search (whole squad):</b> ' +
    top.map((r) => `#${esc(r.p.num)} ${esc(r.p.name)} ${Math.round(r.s * 100)}%`).join(' · ') + warn +
    '<div class="small">A hint only, like the face score.</div>';
}

$('scanBtn').addEventListener('click', async () => {
  const out = $('scanOut');
  if (!ready) { out.textContent = 'Models still loading…'; await waitReady(); }
  out.textContent = 'Reading squad photos…';
  const people = (await ensureSquadEmb((i, n) => { out.textContent = `Reading squad photos… ${i}/${n}`; })).filter((x) => x.emb);
  const noFace = squadEmb.size ? [...squadEmb.values()].filter((x) => !x.emb).map((x) => `#${x.p.num} ${x.p.name}`) : [];
  if (people.length < 2) { out.textContent = 'Need at least two squad photos with a clear face.'; return; }
  const pairs = [];
  for (let i = 0; i < people.length; i++) for (let j = i + 1; j < people.length; j++) {
    const s = similarity(people[i].emb, people[j].emb);
    if (s >= BANDS.same) pairs.push({ a: people[i].p, b: people[j].p, s });
  }
  pairs.sort((x, y) => y.s - x.s);
  out.innerHTML = `Checked ${people.length} photos.` +
    (pairs.length
      ? '<br><span style="color:var(--bad);font-weight:600">Look-alikes to check by eye:</span><br>' + pairs.map((x) => `#${esc(x.a.num)} ${esc(x.a.name)} ↔ #${esc(x.b.num)} ${esc(x.b.name)}: ${Math.round(x.s * 100)}%`).join('<br>')
      : '<br>No look-alike pairs found.') +
    (noFace.length ? `<br>No clear face in: ${esc(noFace.join(', '))}` : '');
});

window.faceCheck = { describe, similarity, band, human, ready: () => ready, judgeFrame, rankMatches, realHint, slots, runAbis };
init();
