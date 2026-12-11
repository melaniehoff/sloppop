// setup and settings
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const qrcode = require('./lib/qrcode.js');
const { chunkLyrics, parseYouTube } = require('./public/shared.js');

const ROOT = __dirname;
const PUB = path.join(ROOT, 'public');
const MUSIC = path.join(ROOT, 'music');
const DATA = path.join(ROOT, 'data');
const STATE_FILE = path.join(DATA, 'state.json');
try {
  for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
} catch {}
const PORT = Number(process.env.PORT) || 4848;
const HOST_PIN = process.env.HOST_PIN || '';
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const PUBLIC_BLOCKED = ['/screen', '/screen.html', '/api/report', '/api/claimScreen'];

const EVENT = Object.assign(
  { title: 'Slop Pop', subtitle: 'Karaoke', presenter: 'Ime Soul', venue: 'Hex House', date: 'Dec 10' },
  readJson(path.join(ROOT, 'event.json'), {})
);

// saved state
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

const DEFAULT_STATE = {
  entries: [],
  currentId: null,
  phase: 'idle',
  intermissionUntil: null,
  settings: { autoAdvance: true, intermissionSec: 20 },
  pairings: [],
  notice: null,
  rev: 0,
};

let state = Object.assign({}, DEFAULT_STATE, readJson(STATE_FILE, {}));
state.settings = Object.assign({}, DEFAULT_STATE.settings, state.settings);

// video downloads and embed checks
const localVideo = require('./lib/local-video.js').create({ root: ROOT, onChange: localChanged });

function videoIdOf(e) {
  return e && e.media && e.media.kind === 'video' ? e.media.videoId : null;
}

function waitingOnFile(e) {
  const st = e.local && e.local.status;
  return (e.waitingForFile || e.blocked) && st !== 'ready' && st !== 'failed';
}

function nextUp() {
  return queued().find((x) => !waitingOnFile(x));
}

function ensureLocal(e) {
  const vid = videoIdOf(e);
  if (!vid) return;
  localVideo.fetchVideo(vid);
  e.local = localVideo.info(vid);
}

function localChanged(vid) {
  for (const e of state.entries) {
    if (videoIdOf(e) !== vid) continue;
    const before = e.local && e.local.status;
    e.local = localVideo.info(vid);
    const now = e.local && e.local.status;
    if (now === 'ready' && before !== 'ready') e.waitingForFile = false;
    if (now === 'failed' && before !== 'failed' && e.waitingForFile && e.status === 'queued') {
      e.waitingForFile = false;
      e.status = 'error';
      e.finishedAt = Date.now();
      e.error = e.local.error || 'The download failed.';
      state.notice = { text: `${e.singer}'s video would not download, so the host needs another link.`, at: Date.now() };
    }
  }
  if (state.heldForFile && state.phase === 'idle' && !state.currentId && state.settings.autoAdvance && nextUp()) {
    state.heldForFile = false;
    state.phase = 'intermission';
    state.intermissionUntil = Date.now() + 5000;
    scheduleIntermission();
  }
  broadcast();
}

async function checkEmbed(e) {
  const vid = videoIdOf(e);
  if (!vid) return;
  if (localVideo.has(vid)) { e.local = localVideo.info(vid); broadcast(); return; }
  const ok = await localVideo.embeddable(vid);
  if (ok === false && find(e.id)) {
    e.blocked = true;
    ensureLocal(e);
    broadcast();
  }
}

// saving and live updates to every screen
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.mkdirSync(DATA, { recursive: true });
    const tmp = STATE_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state, null, 1));
    fs.renameSync(tmp, STATE_FILE);
  }, 150);
}

const clients = new Set();
function publicState() {
  const { entries, ...rest } = state;
  return Object.assign({}, rest, {
    entries: entries.map(({ owner, ...e }) => e),
  });
}
function broadcast() {
  state.rev++;
  save();
  const msg = `event: state\ndata: ${JSON.stringify(publicState())}\n\n`;
  for (const res of clients) res.write(msg);
}

// addresses and QR codes
function lanAddress() {
  const nets = os.networkInterfaces();
  const order = Object.keys(nets).sort((a, b) => (a === 'en0' ? -1 : b === 'en0' ? 1 : 0));
  for (const name of order) {
    for (const n of nets[name] || []) {
      if (n.family === 'IPv4' && !n.internal) return n.address;
    }
  }
  return 'localhost';
}
function info(pub) {
  const base = PUBLIC_URL || `http://${lanAddress()}:${PORT}`;
  return {
    event: EVENT,
    urls: { request: base + '/', sing: base + '/sing', host: base + '/host', screen: base + '/screen' },
    pinRequired: Boolean(HOST_PIN && pub),
  };
}

function qrSvg(text, dark, light) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const m = 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + m},${r + m}h1v1h-1z`;
  }
  const s = n + m * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" shape-rendering="crispEdges"><rect width="${s}" height="${s}" fill="${light}"/><path d="${d}" fill="${dark}"/></svg>`;
}

// queue helpers
const id = () => crypto.randomBytes(5).toString('hex');
const find = (eid) => state.entries.find((e) => e.id === eid);
const current = () => (state.currentId ? find(state.currentId) : null);
const queued = () => state.entries.filter((e) => e.status === 'queued');
const clean = (s, max = 200) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, max);

function chunkCount(e) {
  return e.type === 'swap' ? chunkLyrics(e.lyrics || '', e.linesPerChunk || 2).length : 0;
}

// moving through the night (start, finish, intermission)
let interTimer = null;
function scheduleIntermission() {
  clearTimeout(interTimer);
  if (state.phase !== 'intermission' || !state.intermissionUntil) return;
  interTimer = setTimeout(() => {
    if (state.phase !== 'intermission') return;
    const n = nextUp();
    if (n) startEntry(n); else holdOrIdle();
    broadcast();
  }, Math.max(0, state.intermissionUntil - Date.now()));
}

function toIdle() {
  state.phase = 'idle';
  state.intermissionUntil = null;
  state.currentId = null;
  clearTimeout(interTimer);
}

function holdOrIdle() {
  toIdle();
  state.heldForFile = queued().length > 0;
}

function startEntry(e) {
  const c = current();
  if (c && c !== e && c.status === 'playing') c.status = 'queued';
  state.heldForFile = false;
  e.status = 'playing';
  e.error = null;
  state.currentId = e.id;
  state.phase = 'playing';
  state.intermissionUntil = null;
  e.startedAt = Date.now();
  e.positionAt = Date.now();
  clearTimeout(interTimer);
}

function afterFinish() {
  state.currentId = null;
  const n = nextUp();
  if (!n) return holdOrIdle();
  if (state.settings.autoAdvance && state.settings.intermissionSec > 0) {
    state.phase = 'intermission';
    state.intermissionUntil = Date.now() + state.settings.intermissionSec * 1000;
    scheduleIntermission();
  } else if (state.settings.autoAdvance) {
    startEntry(n);
  } else {
    toIdle();
  }
}

function finish(e, status) {
  e.status = status;
  e.finishedAt = Date.now();
  e.position = 0;
  afterFinish();
}

function moveTo(e, index) {
  const arr = state.entries;
  arr.splice(arr.indexOf(e), 1);
  arr.splice(Math.max(0, Math.min(index, arr.length)), 0, e);
}

function placeNext(e) {
  const q = queued().filter((x) => x !== e);
  const c = current();
  if (q.length) moveTo(e, state.entries.indexOf(q[0]));
  else if (c) moveTo(e, state.entries.indexOf(c) + 1);
  else moveTo(e, state.entries.length);
}

function playlistAdvance(e, fromIndex) {
  e.playlist.index = fromIndex + 1;
  e.position = 0;
  if (e.playlist.ids.length && e.playlist.index >= e.playlist.ids.length) return finish(e, 'done');
  const cut = queued().find((x) => x.cutIn);
  if (cut) {
    cut.cutIn = false;
    e.status = 'queued';
    placeNext(cut);
    moveTo(e, state.entries.indexOf(cut) + 1);
    afterFinish();
  }
}

// making a request
async function lookupTitle(e) {
  const m = e.media || {};
  let url;
  if (m.kind === 'video') url = `https://www.youtube.com/watch?v=${m.videoId}`;
  else if (m.kind === 'playlist') url = `https://www.youtube.com/playlist?list=${m.listId}`;
  else return;
  try {
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(6000) });
    if (r.ok) {
      const j = await r.json();
      e.mediaTitle = clean(j.title, 160);
      e.warning = null;
    } else if ((r.status === 401 || r.status === 403) && videoIdOf(e)) {
      e.blocked = true;
      ensureLocal(e);
    } else if (r.status === 401 || r.status === 403) {
      e.warning = 'This video can only play on YouTube. Try another upload.';
    } else if (r.status === 404 || r.status === 400) {
      e.warning = 'YouTube could not find this video. Check the link.';
    }
    broadcast();
  } catch {}
}

function makeEntry(b) {
  const type = b.type === 'swap' ? 'swap' : 'karaoke';
  const e = {
    id: id(),
    type,
    singer: clean(b.singer, 60) || 'Guest',
    title: clean(b.title, 120),
    lyricsFrom: clean(b.lyricsFrom, 120),
    musicFrom: clean(b.musicFrom, 120),
    lyrics: type === 'swap' ? String(b.lyrics || '').slice(0, 20000) : '',
    linesPerChunk: Math.min(4, Math.max(1, Number(b.linesPerChunk) || 2)),
    chunk: 0,
    url: b.file ? null : clean(b.url, 400),
    media: null,
    playlist: null,
    position: 0,
    status: 'queued',
    cutIn: false,
    warning: null,
    error: null,
    addedAt: Date.now(),
    owner: clean(b.owner, 40) || null,
  };
  setMedia(e, b);
  return e;
}

function setMedia(e, b) {
  if (b.file) {
    const f = path.basename(String(b.file));
    if (!fs.existsSync(path.join(MUSIC, f))) throw new Error('That audio file is not in the music folder.');
    e.media = { kind: 'audio', file: f };
    e.mediaTitle = f.replace(/\.[^.]+$/, '');
    e.playlist = null;
    return;
  }
  const y = parseYouTube(String(b.url || ''));
  if (!y) throw new Error('That does not look like a YouTube link.');
  const wantList = y.listId && (b.wholePlaylist || !y.videoId);
  if (wantList && e.type === 'karaoke') {
    e.media = { kind: 'playlist', listId: y.listId, startVideoId: y.videoId || null };
    e.playlist = { ids: [], index: 0 };
  } else if (y.videoId) {
    e.media = { kind: 'video', videoId: y.videoId };
    e.playlist = null;
  } else {
    throw new Error('Lyric swaps need a single video link, not a playlist.');
  }
  e.mediaTitle = null;
  e.warning = null;
}

// who's allowed to do what
function canSteer(e, b) {
  if (b.host) return requireHost(b);
  if (!e.owner || e.owner !== b.owner) throw new Error("Only the singer's phone can move these lyrics.");
}

function requireHost(b) {
  if (HOST_PIN && b.__public && String(b.pin || '') !== HOST_PIN) {
    const err = new Error('Host PIN needed.');
    err.status = 403;
    throw err;
  }
}

// actions (everything phones, host and projector can ask for)
const actions = {
  add(b) {
    let e;
    if (b.pairingId) {
      const p = state.pairings.find((x) => x.id === b.pairingId);
      if (!p) throw new Error('That pairing is gone.');
      e = makeEntry(Object.assign({}, p, { type: 'swap', singer: b.singer, owner: b.owner }));
    } else {
      e = makeEntry(b);
    }
    if (e.type === 'swap' && !chunkLyrics(e.lyrics, e.linesPerChunk).length) throw new Error('Paste some lyrics first.');
    state.entries.push(e);
    lookupTitle(e);
    checkEmbed(e);
    if (state.phase === 'idle' && !state.currentId && state.settings.autoAdvance && state.entries.some((x) => x.status === 'done' || x.status === 'skipped') && nextUp()) {
      state.heldForFile = false;
      state.phase = 'intermission';
      state.intermissionUntil = Date.now() + Math.max(5, state.settings.intermissionSec || 0) * 1000;
      scheduleIntermission();
    }
    return { id: e.id };
  },
  withdraw(b) {
    const e = find(b.id);
    if (!e || !e.owner || e.owner !== b.owner || e.status !== 'queued') throw new Error('Only queued requests from this phone can be removed.');
    state.entries.splice(state.entries.indexOf(e), 1);
  },
  chunk(b) {
    const e = find(b.id) || current();
    if (!e || e.type !== 'swap') throw new Error('No lyric swap to control.');
    canSteer(e, b);
    const n = chunkCount(e);
    const target = b.index != null ? Number(b.index) : (e.chunk || 0) + (Number(b.delta) || 0);
    if (!Number.isFinite(target)) throw new Error('That is not a lyric line.');
    e.chunk = Math.max(0, Math.min(n - 1, target));
  },
  lyrics(b) {
    const e = find(b.id);
    if (!e || e.type !== 'swap') throw new Error('Not a lyric swap.');
    canSteer(e, b);
    e.lyrics = String(b.lyrics || '').slice(0, 20000);
    if (b.linesPerChunk) e.linesPerChunk = Math.min(4, Math.max(1, Number(b.linesPerChunk)));
    e.chunk = Math.max(0, Math.min(chunkCount(e) - 1, e.chunk));
  },
  report(b) {
    const e = find(b.id);
    if (!e || e.id !== state.currentId) return { quiet: true };
    if (b.kind === 'position') {
      e.position = Number(b.t) || 0;
      e.positionAt = Date.now();
      if (e.playlist && b.index != null) e.playlist.index = Number(b.index);
      save();
      return { quiet: true };
    }
    if (b.kind === 'playlist') {
      if (!e.playlist || e.playlist.ids.length) return { quiet: true };
      const ids = (b.ids || []).filter((x) => /^[\w-]{11}$/.test(x)).slice(0, 500);
      if (!ids.length) {
        e.error = 'This playlist is empty, private, or cannot be embedded.';
        state.notice = { text: `${e.singer}: the playlist would not load, so we moved on.`, at: Date.now() };
        return finish(e, 'error');
      }
      e.playlist.ids = ids;
      if (e.media.startVideoId && e.playlist.index === 0) {
        const i = ids.indexOf(e.media.startVideoId);
        if (i > 0) e.playlist.index = i;
      }
      return;
    }
    if ((b.kind === 'ended' || b.kind === 'error') && e.playlist && b.index != null && Number(b.index) !== e.playlist.index) return { quiet: true };
    if (b.kind === 'ended') {
      if (e.playlist) return playlistAdvance(e, e.playlist.index);
      return finish(e, 'done');
    }
    if (b.kind === 'error') {
      if (e.playlist && e.playlist.ids.length) {
        e.playlist.skipped = (e.playlist.skipped || 0) + 1;
        return playlistAdvance(e, e.playlist.index);
      }
      const st = e.local && e.local.status;
      if (videoIdOf(e) && st === 'ready' && !b.local) return { quiet: true };
      if (videoIdOf(e) && st !== 'ready' && st !== 'failed' && !b.local) {
        ensureLocal(e);
        if (e.local && e.local.status === 'ready') { e.position = 0; e.restarts = (e.restarts || 0) + 1; return; }
        e.waitingForFile = true;
        e.status = 'queued';
        e.position = 0;
        const after = queued().find((x) => x !== e && !waitingOnFile(x));
        state.entries.splice(state.entries.indexOf(e), 1);
        if (after) state.entries.splice(state.entries.indexOf(after) + 1, 0, e); else state.entries.push(e);
        state.notice = { text: `YouTube won't play ${e.singer}'s video here, so the laptop is downloading it. They're up again as soon as it's ready.`, at: Date.now() };
        return afterFinish();
      }
      if (st === 'failed' && !b.local) e.error = e.local.error || 'This video would not play or download.';
      else e.error = e.warning || clean(b.message, 200) || 'This video would not play.';
      state.notice = { text: `${e.singer}'s video would not play here, so we moved on. The host can swap in another link.`, at: Date.now() };
      return finish(e, 'error');
    }
  },

  start(b) {
    requireHost(b);
    const e = b.id ? find(b.id) : nextUp() || queued()[0];
    if (!e) throw new Error('Nothing in the queue.');
    if (e.status === 'done' || e.status === 'error' || e.status === 'skipped') e.status = 'queued';
    startEntry(e);
  },
  claimScreen(b) {
    const id = clean(b.id, 40);
    if (!id) throw new Error('No screen id.');
    state.screenId = id;
  },
  selfPause(b) {
    const e = current();
    if (!e || !e.owner || e.owner !== b.owner) throw new Error('Only the singer\'s phone can pause this song.');
    if (b.pause && state.phase === 'playing') state.phase = 'paused';
    else if (!b.pause && state.phase === 'paused') { state.phase = 'playing'; e.positionAt = Date.now(); }
  },
  pause(b) {
    requireHost(b);
    if (state.phase === 'playing') state.phase = 'paused';
  },
  resume(b) {
    requireHost(b);
    if (state.phase === 'paused') { state.phase = 'playing'; const e = current(); if (e) e.positionAt = Date.now(); }
  },
  skip(b) {
    requireHost(b);
    const e = current();
    if (e) finish(e, 'skipped');
    else if (state.phase === 'intermission') { const n = nextUp(); if (n) startEntry(n); }
  },
  nextVideo(b) {
    requireHost(b);
    const e = current();
    if (e && e.playlist) playlistAdvance(e, e.playlist.index);
  },
  restart(b) {
    requireHost(b);
    const e = current();
    if (!e) return;
    e.position = 0;
    e.positionAt = Date.now();
    e.restarts = (e.restarts || 0) + 1;
    if (e.type === 'swap') e.chunk = 0;
    state.phase = 'playing';
  },
  stop(b) {
    requireHost(b);
    const e = current();
    if (e) { e.status = 'queued'; placeNext(e); }
    toIdle();
  },
  intermission(b) {
    requireHost(b);
    const e = current();
    if (e) { e.status = 'queued'; placeNext(e); }
    state.currentId = null;
    state.phase = 'intermission';
    state.intermissionUntil = Date.now() + (state.settings.intermissionSec || 20) * 1000;
    scheduleIntermission();
  },
  hold(b) {
    requireHost(b);
    if (state.phase === 'intermission') { state.phase = 'idle'; state.intermissionUntil = null; clearTimeout(interTimer); }
  },
  move(b) {
    requireHost(b);
    const e = find(b.id);
    if (!e || e.status !== 'queued') return;
    const q = queued();
    const i = q.indexOf(e);
    const j = i + (Number(b.dir) < 0 ? -1 : 1);
    if (j < 0 || j >= q.length) return;
    const other = q[j];
    const ai = state.entries.indexOf(e);
    const bi = state.entries.indexOf(other);
    state.entries[ai] = other;
    state.entries[bi] = e;
  },
  cutIn(b) {
    requireHost(b);
    const e = find(b.id);
    if (!e) return;
    if (e.status !== 'queued') e.status = 'queued';
    const c = current();
    e.cutIn = Boolean(c && c.playlist);
    placeNext(e);
  },
  remove(b) {
    requireHost(b);
    const e = find(b.id);
    if (!e) return;
    if (e.id === state.currentId) { finish(e, 'skipped'); }
    state.entries.splice(state.entries.indexOf(e), 1);
  },
  requeue(b) {
    requireHost(b);
    const e = find(b.id);
    if (!e) return;
    e.status = 'queued';
    e.error = null;
    e.chunk = 0;
    e.position = 0;
    e.waitingForFile = false;
    if (e.local && e.local.status === 'failed') { e.local = null; if (e.blocked) ensureLocal(e); }
    if (e.playlist) e.playlist.index = 0;
    moveTo(e, state.entries.length);
  },
  update(b) {
    requireHost(b);
    const e = find(b.id);
    if (!e) throw new Error('Entry not found.');
    for (const k of ['singer', 'title', 'lyricsFrom', 'musicFrom']) if (k in b) e[k] = clean(b[k], 120);
    if ('lyrics' in b && e.type === 'swap') e.lyrics = String(b.lyrics).slice(0, 20000);
    if (b.linesPerChunk) e.linesPerChunk = Math.min(4, Math.max(1, Number(b.linesPerChunk)));
    if ((b.url && b.url !== e.url) || b.file) {
      setMedia(e, b);
      e.url = b.url || null;
      e.position = 0;
      if (e.status === 'error') e.status = 'queued';
      e.error = null;
      e.blocked = false;
      e.waitingForFile = false;
      e.local = null;
      lookupTitle(e);
      checkEmbed(e);
    }
    e.chunk = Math.max(0, Math.min(Math.max(0, chunkCount(e) - 1), e.chunk));
  },
  settings(b) {
    requireHost(b);
    if ('autoAdvance' in b) state.settings.autoAdvance = Boolean(b.autoAdvance);
    if ('intermissionSec' in b) state.settings.intermissionSec = Math.max(0, Math.min(300, Number(b.intermissionSec) || 0));
  },
  savePairing(b) {
    requireHost(b);
    const e = find(b.id);
    if (!e || e.type !== 'swap') throw new Error('Only lyric swaps can be saved.');
    const p = {
      id: id(),
      lyricsFrom: e.lyricsFrom,
      musicFrom: e.musicFrom,
      title: e.title,
      url: e.url || '',
      file: e.media && e.media.kind === 'audio' ? e.media.file : '',
      lyrics: e.lyrics,
      linesPerChunk: e.linesPerChunk,
    };
    state.pairings.push(p);
    return { id: p.id };
  },
  deletePairing(b) {
    requireHost(b);
    state.pairings = state.pairings.filter((p) => p.id !== b.id);
  },
  clearPlayed(b) {
    requireHost(b);
    state.entries = state.entries.filter((e) => e.status === 'queued' || e.status === 'playing');
  },
};

// serving files
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.otf': 'font/otf', '.ttf': 'font/ttf', '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.aac': 'audio/aac',
  '.mp4': 'video/mp4', '.webm': 'video/webm',
};
const AUDIO_EXT = ['.mp3', '.m4a', '.wav', '.ogg', '.flac', '.aac'];
const PAGES = { '/': 'request.html', '/screen': 'screen.html', '/sing': 'sing.html', '/host': 'host.html' };

function sendFile(req, res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const range = req.headers.range && /bytes=(\d*)-(\d*)/.exec(req.headers.range);
    const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
    if (range && (range[1] || range[2])) {
      let start, end;
      if (!range[1]) { start = Math.max(0, st.size - Number(range[2])); end = st.size - 1; }
      else { start = Number(range[1]); end = range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1; }
      if (!st.size || start >= st.size || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
        return res.end();
      }
      res.writeHead(206, Object.assign(headers, { 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 }));
      fs.createReadStream(file, { start, end }).pipe(res);
    } else {
      res.writeHead(200, Object.assign(headers, { 'Content-Length': st.size }));
      fs.createReadStream(file).pipe(res);
    }
  });
}

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 256 * 1024) { reject(new Error('Too much text.')); req.destroy(); }
      else chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new Error('Bad request.')); }
    });
  });
}

// song and lyrics search
const ytCache = new Map();
let ytRunning = 0;
function ytSearch(q) {
  const hit = ytCache.get(q.toLowerCase());
  if (hit && Date.now() - hit.at < 15 * 60 * 1000) return Promise.resolve(hit.results);
  if (ytRunning >= 4) return Promise.reject(new Error('Search is busy. Try again in a moment.'));
  ytRunning++;
  return new Promise((resolve, reject) => {
    const { execFile } = require('child_process');
    execFile('yt-dlp', ['--flat-playlist', '-J', '--no-warnings', 'ytsearch8:' + q], { timeout: 15000, maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
      ytRunning--;
      if (err) return reject(new Error('YouTube search is not answering.'));
      try {
        const results = (JSON.parse(out).entries || []).filter((x) => /^[\w-]{11}$/.test(x.id || '')).map((x) => ({
          id: x.id, title: clean(x.title, 140), channel: clean(x.channel || x.uploader, 80), duration: Number(x.duration) || 0,
        }));
        ytCache.set(q.toLowerCase(), { at: Date.now(), results });
        resolve(results);
      } catch { reject(new Error('YouTube search is not answering.')); }
    });
  });
}

async function lyricsSearch(q) {
  const r = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(q)}`, {
    headers: { 'User-Agent': 'slop-pop-karaoke (local event app)' },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error('Lyrics search is not answering.');
  const list = await r.json();
  return list.filter((x) => x.plainLyrics).slice(0, 8).map((x) => ({
    track: x.trackName, artist: x.artistName, lyrics: x.plainLyrics,
  }));
}

// the web server
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const pub = req.headers['x-slop-public'] === '1';
  try {
    if (pub && (PUBLIC_BLOCKED.includes(p) || p.startsWith('/music/'))) { res.writeHead(403); return res.end('Not here.'); }
    if (p === '/events') {
      let ref = '';
      try { ref = new URL(req.headers.referer || '').pathname; } catch {}
      if (ref.startsWith('/screen') && !url.searchParams.get('screen')) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
        res.write(`retry: 60000\nevent: info\ndata: ${JSON.stringify(info(pub))}\n\n`);
        res.write(`event: state\ndata: ${JSON.stringify(Object.assign(publicState(), { phase: 'idle', currentId: null, entries: [] }))}\n\n`);
        const ping = setInterval(() => res.write(': ping\n\n'), 20000);
        req.on('close', () => clearInterval(ping));
        return;
      }
      if (url.searchParams.get('screen')) console.log(new Date().toISOString(), 'projector connected', url.searchParams.get('screen'), 'in charge:', state.screenId);
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(`retry: 1500\nevent: info\ndata: ${JSON.stringify(info(pub))}\n\n`);
      res.write(`event: state\ndata: ${JSON.stringify(publicState())}\n\n`);
      clients.add(res);
      const ping = setInterval(() => res.write(': ping\n\n'), 20000);
      req.on('close', () => { clearInterval(ping); clients.delete(res); });
      return;
    }
    if (p === '/api/now') {
      const e = current();
      return json(res, 200, { now: Date.now(), phase: state.phase, id: e ? e.id : null, position: e ? e.position || 0 : 0, positionAt: e ? e.positionAt || 0 : 0, restarts: e ? e.restarts || 0 : 0, index: e && e.playlist ? e.playlist.index : null });
    }
    if (p === '/api/state') return json(res, 200, { info: info(pub), state: publicState() });
    if (p === '/api/music') {
      const files = fs.existsSync(MUSIC) ? fs.readdirSync(MUSIC).filter((f) => AUDIO_EXT.includes(path.extname(f).toLowerCase())).sort() : [];
      return json(res, 200, { files });
    }
    if (p === '/api/yt-search') {
      const q = clean(url.searchParams.get('q'), 120);
      if (!q) return json(res, 400, { error: 'Type a song name.' });
      return json(res, 200, { results: await ytSearch(q) });
    }
    if (p === '/api/lyrics-search') {
      const q = clean(url.searchParams.get('q'), 120);
      if (!q) return json(res, 400, { error: 'Type a song name.' });
      return json(res, 200, { results: await lyricsSearch(q) });
    }
    if (p === '/qr.svg') {
      const target = { request: info().urls.request, sing: info().urls.sing }[url.searchParams.get('to')] || info().urls.request;
      const dark = /^#[0-9a-f]{3,8}$/i.test(url.searchParams.get('dark') || '') ? url.searchParams.get('dark') : '#000';
      const light = /^#[0-9a-f]{3,8}$/i.test(url.searchParams.get('light') || '') ? url.searchParams.get('light') : '#fff';
      res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-cache' });
      return res.end(qrSvg(target, dark, light));
    }
    if (p.startsWith('/api/') && req.method === 'POST') {
      const name = p.slice(5);
      const fn = Object.prototype.hasOwnProperty.call(actions, name) && actions[name];
      if (!fn) return json(res, 404, { error: 'Unknown action.' });
      const b = await readBody(req);
      b.__public = pub;
      const out = fn(b) || {};
      if (!out.quiet) broadcast();
      return json(res, 200, Object.assign({ ok: true }, out));
    }
    if (p.startsWith('/cache/')) {
      const f = path.basename(decodeURIComponent(p.slice(7)));
      return sendFile(req, res, path.join(localVideo.dir, f));
    }
    if (p.startsWith('/music/')) {
      const f = path.basename(decodeURIComponent(p.slice(7)));
      return sendFile(req, res, path.join(MUSIC, f));
    }
    const rel = PAGES[p] || decodeURIComponent(p).replace(/^\/+/, '');
    const file = path.normalize(path.join(PUB, rel));
    if (!file.startsWith(PUB + path.sep)) { res.writeHead(403); return res.end(); }
    return sendFile(req, res, file);
  } catch (err) {
    return json(res, err.status || 400, { error: err.message || 'Something went wrong.' });
  }
});

// startup
for (const e of state.entries) {
  const vid = videoIdOf(e);
  if (!vid || !e.local) continue;
  if (localVideo.has(vid)) e.local = localVideo.info(vid);
  else if (e.status === 'queued' || e.status === 'playing') { e.local = null; ensureLocal(e); }
  else e.local = null;
}

if (state.phase === 'intermission') {
  if (!state.intermissionUntil || state.intermissionUntil < Date.now()) state.intermissionUntil = Date.now() + 5000;
  scheduleIntermission();
}

process.on('uncaughtException', (err) => { console.error(new Date().toISOString(), 'kept running after error:', err); });
process.on('unhandledRejection', (err) => { console.error(new Date().toISOString(), 'kept running after rejection:', err); });

server.listen(PORT, '0.0.0.0', () => {
  const i = info();
  console.log(`\n  ${EVENT.title} ${EVENT.subtitle} is running\n`);
  console.log(`  projector  http://localhost:${PORT}/screen`);
  console.log(`  host       ${i.urls.host}`);
  console.log(`  requests   ${i.urls.request}`);
  console.log(`  singer     ${i.urls.sing}\n`);
  if (HOST_PIN) console.log('  host PIN is on\n');
});
