const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

// download settings
const FORMAT = 'bv*[height<=720][vcodec^=avc1]+ba[ext=m4a]/b[height<=720][vcodec^=avc1]/bv*[height<=720]+ba/b[height<=720]/b';
const SORT = 'vcodec:h264,res:720,acodec:m4a';
const MAX_JOBS = 2;
const TIME_LIMIT = 6 * 60 * 1000;

function readKey(root) {
  if (process.env.YOUTUBE_API_KEY) return process.env.YOUTUBE_API_KEY.trim();
  try {
    const m = fs.readFileSync(path.join(root, '.env'), 'utf8').match(/^\s*YOUTUBE_API_KEY\s*=\s*(\S+)/m);
    return m ? m[1].replace(/^["']|["']$/g, '') : '';
  } catch { return ''; }
}

// download queue
function create({ root, onChange }) {
  const dir = path.join(root, 'cache');
  fs.mkdirSync(dir, { recursive: true });
  const key = readKey(root);
  const jobs = new Map();
  const waiting = [];
  let running = 0;

  const fileFor = (videoId) => videoId + '.mp4';
  const has = (videoId) => fs.existsSync(path.join(dir, fileFor(videoId)));

  async function embeddable(videoId) {
    if (!key) return null;
    try {
      const r = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=status&id=${videoId}&key=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(6000) });
      if (!r.ok) return null;
      const j = await r.json();
      const item = j.items && j.items[0];
      if (!item) return false;
      return item.status && item.status.embeddable !== false;
    } catch { return null; }
  }

  function pump() {
    while (running < MAX_JOBS && waiting.length) run(waiting.shift());
  }

  function run(job) {
    running++;
    job.status = 'downloading';
    onChange(job.videoId);
    const out = path.join(dir, job.videoId + '.%(ext)s');
    const args = ['--no-playlist', '--no-warnings', '--newline', '--no-part', '-f', FORMAT, '-S', SORT, '--merge-output-format', 'mp4', '-o', out, '--', 'https://www.youtube.com/watch?v=' + job.videoId];
    let child;
    try { child = spawn('yt-dlp', args, { stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch { return done(job, 'yt-dlp is not installed on this laptop.'); }
    let errText = '';
    let lastTick = 0;
    const timer = setTimeout(() => { errText = 'The download took too long.'; child.kill('SIGKILL'); }, TIME_LIMIT);
    child.stdout.on('data', (buf) => {
      const m = String(buf).match(/(\d+(?:\.\d+)?)%/g);
      if (!m) return;
      job.progress = Math.round(parseFloat(m[m.length - 1]));
      if (Date.now() - lastTick > 1500) { lastTick = Date.now(); onChange(job.videoId); }
    });
    child.stderr.on('data', (buf) => { errText = (errText + String(buf)).slice(-600); });
    child.on('error', () => { clearTimeout(timer); done(job, 'yt-dlp is not installed on this laptop.'); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0 && has(job.videoId)) return done(job, null);
      const line = errText.split('\n').map((s) => s.replace(/^ERROR:\s*/, '').trim()).filter(Boolean).pop();
      done(job, errText === 'The download took too long.' ? errText : (line ? 'Download failed: ' + line.slice(0, 160) : 'Download failed.'));
    });
  }

  function done(job, error) {
    if (job.finished) return;
    job.finished = true;
    running = Math.max(0, running - 1);
    job.status = error ? 'failed' : 'ready';
    job.error = error;
    onChange(job.videoId);
    pump();
  }

  function fetchVideo(videoId) {
    if (!/^[\w-]{11}$/.test(videoId)) return null;
    if (has(videoId)) return { status: 'ready' };
    let job = jobs.get(videoId);
    if (job && job.status !== 'failed' && job.status !== 'ready') return job;
    job = { videoId, status: 'waiting', progress: 0, error: null };
    jobs.set(videoId, job);
    waiting.push(job);
    pump();
    return job;
  }

  function info(videoId) {
    if (has(videoId)) return { status: 'ready', file: fileFor(videoId) };
    const job = jobs.get(videoId);
    if (!job || job.status === 'ready') return null;
    return { status: job.status, progress: job.progress || 0, error: job.error || null };
  }

  return { dir, hasKey: Boolean(key), embeddable, fetchVideo, info, has };
}

module.exports = { create };
