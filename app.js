'use strict';
const MATCH = /4K60 Pro|Game Capture|Elgato/i;
const $ = id => document.getElementById(id);
const v = $('v'), msg = $('msg');

// ---------- Einstellungen ----------
const S = Object.assign({ quality: '1080', vol: 100, muted: false, delay: 0, pan: 0, sink: '', scale: 'contain', replayOn: true, replayLen: 30, barOff: false },
  JSON.parse(localStorage.getItem('captureViewer') || '{}'));
const save = () => localStorage.setItem('captureViewer', JSON.stringify(S));
const errors = [], saved = [];
addEventListener('error', e => errors.push(String(e.message)));
addEventListener('unhandledrejection', e => errors.push(String(e.reason)));

function toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 3000); }

// ---------- Audio-Graph ----------
const ctx = new AudioContext({ latencyHint: 'interactive' });
const delay = ctx.createDelay(1), pan = ctx.createStereoPanner(), gain = ctx.createGain(), analyser = ctx.createAnalyser();
delay.connect(pan); pan.connect(gain); gain.connect(ctx.destination);
analyser.fftSize = 1024;
let src = null;
const wake = () => ctx.state !== 'running' && ctx.resume();
['pointerdown', 'keydown'].forEach(e => addEventListener(e, wake));

function applyAudio() {
  delay.delayTime.value = S.delay / 1000;
  pan.pan.value = S.pan / 100;
  gain.gain.value = S.muted ? 0 : S.vol / 100;
  $('vol').value = S.vol; $('volTxt').textContent = S.vol + ' %';
  $('mute').classList.toggle('on', S.muted);
  $('delay').value = S.delay; $('delayTxt').textContent = S.delay + ' ms';
  $('pan').value = S.pan; $('panTxt').textContent = S.pan === 0 ? 'Mitte' : (S.pan < 0 ? 'L ' : 'R ') + Math.abs(S.pan);
}
const buf = new Uint8Array(analyser.fftSize), mi = document.querySelector('#meter i');
(function meter() {
  analyser.getByteTimeDomainData(buf);
  let p = 0; for (const b of buf) p = Math.max(p, Math.abs(b - 128));
  mi.style.width = Math.min(100, p / 128 * 130) + '%';
  requestAnimationFrame(meter);
})();

async function fillSinks() {
  const outs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput' && d.deviceId !== 'default');
  const sel = $('sink');
  sel.replaceChildren(new Option('Standard (Systemstandard)', ''), ...outs.map(d => new Option(d.label || d.deviceId, d.deviceId)));
  if (!outs.some(d => d.deviceId === S.sink)) S.sink = '';
  sel.value = S.sink;
  await ctx.setSinkId(S.sink).catch(e => { toast('Ausgabegerät nicht nutzbar: ' + e.message); S.sink = ''; sel.value = ''; });
}

// ---------- Verbindung ----------
let stream = null, vtrack = null, connecting = false;
const sleep = ms => new Promise(r => setTimeout(r, ms));

function teardown() {
  stopManual(); stopReplay();
  if (src) { src.disconnect(); src = null; }
  if (stream) { stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); stream = null; }
  v.srcObject = null; $('info').textContent = '–';
}

async function connect() {
  if (connecting) return; connecting = true;
  teardown();
  for (;;) {
    try {
      msg.textContent = 'Verbinde mit Capture Card …';
      let devs = await navigator.mediaDevices.enumerateDevices();
      if (!devs.some(d => d.label)) { // Gerätenamen gibt es erst nach einer Freigabe
        (await navigator.mediaDevices.getUserMedia({ video: true, audio: true })).getTracks().forEach(t => t.stop());
        devs = await navigator.mediaDevices.enumerateDevices();
      }
      const cam = devs.find(d => d.kind === 'videoinput' && MATCH.test(d.label));
      const mic = devs.find(d => d.kind === 'audioinput' && MATCH.test(d.label));
      if (!cam) throw new Error('Keine Capture Card gefunden.');
      const h = +S.quality;
      stream = await navigator.mediaDevices.getUserMedia({
        video: { deviceId: { exact: cam.deviceId }, width: { ideal: h * 16 / 9 }, height: { ideal: h }, frameRate: { ideal: 60 }, resizeMode: 'none' }, // native Auflösung wählen, sonst nimmt der Recorder das ungeskalte 4K-Bild
        audio: mic ? { deviceId: { exact: mic.deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 } : false,
      });
      break;
    } catch (e) {
      msg.textContent = 'Capture Card nicht verfügbar:\n' + e.message +
        '\n\nElgato Studio oder OBS schließen – die Karte kann nur eine App gleichzeitig nutzen.\nNeuer Versuch in 3 s …';
      await sleep(3000);
    }
  }
  vtrack = stream.getVideoTracks()[0];
  const lost = () => { toast('Verbindung verloren – verbinde neu …'); connecting = false; setTimeout(connect, 1000); };
  stream.getTracks().forEach(t => t.onended = lost);
  v.srcObject = new MediaStream([vtrack]);
  await v.play();
  if (stream.getAudioTracks().length) {
    src = ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
    src.connect(delay); src.connect(analyser);
  }
  msg.textContent = '';
  connecting = false;
  startReplay();
}

// Anzeige Auflösung/fps (gemessene Bildrate)
let frames = 0;
(function count() { v.requestVideoFrameCallback(() => { frames++; count(); }); })();
setInterval(() => {
  if (v.videoWidth) $('info').textContent = `${v.videoWidth}×${v.videoHeight} · ${frames} fps`;
  frames = 0;
}, 1000);

// ---------- Clips ----------
const MIMES = ['video/mp4;codecs=avc1.640033,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
const mime = MIMES.find(m => MediaRecorder.isTypeSupported(m));
const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
const pad = n => String(n).padStart(2, '0');
const stamp = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`; };

const idb = () => new Promise((ok, no) => { const r = indexedDB.open('captureViewer', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const idbGet = async k => { const d = await idb(); return new Promise(ok => { const r = d.transaction('k').objectStore('k').get(k); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); }); };
const idbSet = async (k, val) => { const d = await idb(); return new Promise(ok => { const t = d.transaction('k', 'readwrite'); t.objectStore('k').put(val, k); t.oncomplete = ok; }); };

// Electron-Bridge (window.capture) ersetzt Browser-Weg: saveFile(name, blob) -> Ort/Name, pickFolder() -> Ordnername
async function saveFile(name, blob) {
  if (window.capture?.saveFile) {
    try { const where = await window.capture.saveFile(name, blob); saved.push({ name, size: blob.size, where: 'bridge' }); toast('Clip gespeichert: ' + name); return where; }
    catch (e) { return toast('Speichern fehlgeschlagen: ' + e.message); }
  }
  try {
    const dir = await idbGet('dir');
    if (dir) {
      let p = await dir.queryPermission({ mode: 'readwrite' });
      if (p !== 'granted') p = await dir.requestPermission({ mode: 'readwrite' });
      if (p === 'granted') {
        const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await w.write(blob); await w.close();
        saved.push({ name, size: blob.size, where: 'ordner' }); toast('Clip gespeichert: ' + name); return;
      }
    }
  } catch (e) { console.warn('Ordner nicht nutzbar, lade herunter:', e.message); }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  saved.push({ name, size: blob.size, where: 'download' }); toast('Clip gespeichert: ' + name + ' (Downloads)');
}

function newRecorder() {
  const r = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: S.quality === '2160' ? 40e6 : 16e6 }); // Original-Ton, nicht der bearbeitete
  r.chunks = []; r.t0 = Date.now();
  r.ondataavailable = e => e.data.size && r.chunks.push(e.data);
  r.start(1000);
  return r;
}
function finish(r, name) { // Recorder stoppen; mit Namen speichern, sonst verwerfen
  return new Promise(ok => {
    r.onstop = () => { if (name) saveFile(name, new Blob(r.chunks, { type: mime })); ok(); };
    r.state !== 'inactive' ? r.stop() : r.onstop();
  });
}

let replays = [], tick = 0;
function rotate() {
  clearTimeout(tick);
  while (replays.length >= 2) finish(replays.shift());
  replays.push(newRecorder());
  tick = setTimeout(rotate, S.replayLen * 1000);
}
function startReplay() { stopReplay(); if (S.replayOn && stream) rotate(); }
function stopReplay() { clearTimeout(tick); replays.forEach(r => finish(r)); replays = []; }

async function saveReplay() {
  if (!replays.length) return toast('Instant Replay ist aus oder nicht bereit');
  const r = replays.shift();
  const name = `Clip_${stamp()}.${ext}`;
  rotate(); // Rotation sofort weiterführen (neuer Recorder, Timer neu)
  await finish(r, name);
}

let manual = null, manualTimer = 0;
function stopManual() {
  if (!manual) return;
  clearInterval(manualTimer); $('rec').classList.remove('on'); $('recTxt').textContent = 'Aufnahme';
  finish(manual, `Aufnahme_${stamp()}.${ext}`); manual = null;
}
function toggleManual() {
  if (manual) return stopManual();
  if (!stream) return;
  manual = newRecorder(); $('rec').classList.add('on');
  manualTimer = setInterval(() => { const s = Math.floor((Date.now() - manual.t0) / 1000); $('recTxt').textContent = `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; }, 500);
  $('recTxt').textContent = '00:00';
}

// ---------- Ansicht ----------
let fsOn = false;
const fsUi = on => { fsOn = on; $('fs').classList.toggle('on', on); };
const toggleFs = () => window.capture ? window.capture.toggleFullScreen().then(fsUi) : document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
const toggleTop = () => window.capture.setAlwaysOnTop(!topOn).then(topUi);
let topOn = false;
const topUi = on => { topOn = on; $('top').classList.toggle('on', on); };
if (window.capture) { $('top').hidden = false; $('top').onclick = toggleTop; $('openDir').hidden = false; $('openDir').onclick = () => window.capture.openFolder(); }
const togglePip = () => (document.pictureInPictureElement ? document.exitPictureInPicture() : v.requestPictureInPicture()).catch(e => toast('Bild-im-Bild nicht möglich: ' + e.message));
v.addEventListener('dblclick', toggleFs);
const closePanels = () => document.querySelectorAll('.panel').forEach(x => x.classList.remove('open'));
v.addEventListener('click', closePanels);
// Leiste dauerhaft aus: Mausbewegung holt sie nicht zurück, nur H oder Rechtsklick
const barUi = () => document.body.classList.toggle('baroff', S.barOff);
function toggleBar() {
  S.barOff = !S.barOff; save(); barUi(); closePanels();
  if (S.barOff) toast('Leiste aus – H oder Rechtsklick blendet sie wieder ein');
}
$('barOff').onclick = toggleBar;
v.addEventListener('contextmenu', e => { e.preventDefault(); toggleBar(); });

let idleT = 0, menuOpen = false;
const panelOpen = () => document.querySelector('.panel.open');
function awake() {
  document.body.classList.remove('idle'); clearTimeout(idleT);
  idleT = setTimeout(() => (menuOpen || panelOpen() || $('bar').matches(':hover')) ? awake() : document.body.classList.add('idle'), 2500);
}
addEventListener('mousemove', awake);
document.querySelectorAll('select').forEach(s => {
  s.addEventListener('mousedown', () => menuOpen = true);
  ['change', 'blur'].forEach(e => s.addEventListener(e, () => menuOpen = false));
});
document.querySelectorAll('[data-panel]').forEach(b => b.onclick = () => {
  const p = $(b.dataset.panel), open = !p.classList.contains('open');
  document.querySelectorAll('.panel').forEach(x => x.classList.remove('open'));
  p.classList.toggle('open', open);
  // Panel unter seinem Knopf ausrichten
  if (open) { const r = b.getBoundingClientRect(); if (p.id !== 'pTon') { p.style.left = 'auto'; p.style.right = Math.max(4, innerWidth - r.right - 100) + 'px'; } }
});

// ---------- Bedienung ----------
const setVol = x => { S.vol = Math.max(0, Math.min(200, x)); S.muted = false; applyAudio(); save(); };
$('vol').oninput = e => setVol(+e.target.value);
$('mute').onclick = () => { S.muted = !S.muted; applyAudio(); save(); };
$('delay').oninput = e => { S.delay = +e.target.value; applyAudio(); save(); };
$('pan').oninput = e => { S.pan = +e.target.value; applyAudio(); save(); };
$('sink').onchange = e => { S.sink = e.target.value; ctx.setSinkId(S.sink).catch(x => toast('Ausgabegerät nicht nutzbar: ' + x.message)); save(); };
$('quality').onchange = e => { S.quality = e.target.value; save(); connecting = false; connect(); };
$('scale').onchange = e => { S.scale = e.target.value; v.style.objectFit = S.scale; save(); };
const replayUi = () => { $('replayOn').checked = S.replayOn; $('replayLen').value = S.replayLen; $('clipTxt').textContent = `Clip ${S.replayLen} s`; };
$('replayOn').onchange = e => { S.replayOn = e.target.checked; save(); startReplay(); };
$('replayLen').onchange = e => { S.replayLen = +e.target.value; replayUi(); save(); startReplay(); };
$('clip').onclick = saveReplay;
$('rec').onclick = toggleManual;
$('pip').onclick = togglePip;
$('fs').onclick = toggleFs;
let dirName = '';
async function pickFolder() {
  try {
    if (window.capture?.pickFolder) dirName = await window.capture.pickFolder() || dirName;
    else { const d = await showDirectoryPicker({ mode: 'readwrite' }); await idbSet('dir', d); dirName = d.name; }
    dirUi();
  } catch (e) { if (e.name !== 'AbortError') toast('Ordner nicht wählbar: ' + e.message); }
}
$('dir').onclick = pickFolder;
const dirUi = async () => {
  if (!dirName && window.capture?.getFolder) dirName = await window.capture.getFolder();
  if (!dirName && !window.capture) dirName = (await idbGet('dir'))?.name || '';
  $('dirName').textContent = dirName ? 'Ordner: ' + dirName : 'Kein Ordner gewählt – Clips landen im Downloads-Ordner.';
};

addEventListener('keydown', e => {
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  const k = e.key.toLowerCase(), arrow = k === 'arrowup' || k === 'arrowdown';
  if (arrow && /^(INPUT|SELECT)$/.test(e.target.tagName)) return;
  const act = { f: toggleFs, f11: toggleFs, p: togglePip, m: () => $('mute').click(), c: saveReplay, r: toggleManual,
    t: () => window.capture && toggleTop(),
    h: toggleBar,
    arrowup: () => setVol(S.vol + 5), arrowdown: () => setVol(S.vol - 5),
    escape: () => { closePanels(); if (fsOn) toggleFs(); } }[k];
  if (act) { e.preventDefault(); act(); awake(); } // preventDefault verhindert auch die Buchstaben-Suche im fokussierten Dropdown
});
document.addEventListener('change', e => e.target.tagName === 'SELECT' && e.target.blur());
if (!window.capture) document.addEventListener('fullscreenchange', () => $('fs').classList.toggle('on', !!document.fullscreenElement));
navigator.mediaDevices.addEventListener('devicechange', fillSinks);

// ---------- Start ----------
applyAudio(); replayUi(); dirUi(); barUi();
$('quality').value = S.quality; $('scale').value = S.scale; v.style.objectFit = S.scale;
connect().then(fillSinks);
awake();

window.__status = () => ({ w: v.videoWidth, h: v.videoHeight, t: v.currentTime, ctx: ctx.state, sink: ctx.sinkId, mime, info: $('info').textContent,
  outputs: [...$('sink').options].map(o => o.text), replays: replays.length, manual: !!manual, saved, errors, msg: msg.textContent,
  audio: stream ? stream.getAudioTracks().map(t => t.label) : null, vol: S.vol, bar: !document.body.classList.contains('idle') });
window.__saveClip = saveReplay;
