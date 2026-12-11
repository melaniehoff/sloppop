(function () {
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = Slop.esc;

  // state
  var S = null;
  var INFO = null;
  var player = null;
  var playerReady = false;
  var activated = false;
  var loadedKey = null;
  var loadedKind = null;
  var endedKey = null;
  var pendingWant = null;
  var lastChunkKey = null;
  var screenId = sessionStorage.getItem('slop-screen') || Math.random().toString(36).slice(2, 12);
  sessionStorage.setItem('slop-screen', screenId);
  window.SLOP_SCREEN = screenId;
  var standby = false;
  var listTries = 0;

  var views = { lounge: $('#lounge'), karaoke: $('#karaoke'), swap: $('#swap') };
  var frame = $('#yt-frame');
  var audio = $('#audio');
  var setup = $('#setup');
  var video = document.createElement('video');
  video.playsInline = true;
  video.preload = 'auto';
  video.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;background:#000;display:none';
  frame.appendChild(video);
  var fxLayer = document.createElement('div');
  fxLayer.className = 'fx';
  frame.appendChild(fxLayer);
  var edgeLayer = document.createElement('div');
  edgeLayer.className = 'fx-edge';
  frame.appendChild(edgeLayer);

  // setup screen and keyboard
  function showLocal(on) {
    video.style.display = on ? 'block' : 'none';
    var ifr = frame.querySelector('iframe');
    if (ifr) ifr.style.display = on ? 'none' : '';
  }

  function waitingOnFile(x) {
    var st = x.local && x.local.status;
    return (x.waitingForFile || x.blocked) && st !== 'ready' && st !== 'failed';
  }

  try {
    var ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'running') { activated = true; setup.hidden = true; }
    ctx.close();
  } catch (e) {}

  setup.addEventListener('click', function () {
    activated = true;
    setup.hidden = true;
    audio.muted = false;
    if (S) sync();
  });

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'f' || ev.key === 'F') {
      if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(function () {});
      return;
    }
    var e = Slop.current(S);
    if (!e || e.type !== 'swap') return;
    if (['ArrowRight', 'ArrowDown', 'PageDown', 'Enter'].indexOf(ev.key) >= 0) { ev.preventDefault(); Slop.api('chunk', { id: e.id, delta: 1, host: true }); }
    if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].indexOf(ev.key) >= 0) { ev.preventDefault(); Slop.api('chunk', { id: e.id, delta: -1, host: true }); }
  });

  var pointerTimer;
  document.addEventListener('mousemove', function () {
    document.body.classList.add('pointer');
    clearTimeout(pointerTimer);
    pointerTimer = setTimeout(function () { document.body.classList.remove('pointer'); }, 3000);
  });

  window.onYouTubeIframeAPIReady = function () {
    player = new YT.Player('yt', {
      width: '100%',
      height: '100%',
      playerVars: { autoplay: 0, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, rel: 0, playsinline: 1, modestbranding: 1 },
      events: {
        onReady: function () { playerReady = true; if (pendingWant) { var w = pendingWant; pendingWant = null; loadWant(w); } applyPlayState(); },
        onStateChange: onYtState,
        onError: onYtError,
      },
    });
  };

  var touchedAt = 0;
  window.addEventListener('blur', function () {
    if (document.activeElement && document.activeElement.tagName === 'IFRAME') {
      touchedAt = Date.now();
      if (!activated) { activated = true; setup.hidden = true; }
      setTimeout(function () { window.focus(); document.activeElement.blur(); }, 300);
    }
  });

  var remote = $('#remote');

  // on-screen remote
  function remoteButton(label, fn, cls, confirm) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    if (cls) b.className = cls;
    b.addEventListener('click', function () {
      if (confirm && !b.dataset.armed) {
        b.dataset.armed = '1';
        b.textContent = 'Click again';
        setTimeout(function () { if (b.dataset.armed) { delete b.dataset.armed; b.textContent = label; } }, 2500);
        return;
      }
      fn();
    });
    remote.appendChild(b);
  }
  function renderRemote(e, q) {
    if (remote.querySelector('[data-armed]')) return;
    remote.innerHTML = '';
    var call = function (action, body) { return function () { Slop.api(action, body).catch(function () {}); }; };
    if (e && (S.phase === 'playing' || S.phase === 'paused')) {
      if (e.type === 'swap') {
        remoteButton('Back', call('chunk', { id: e.id, delta: -1, host: true }));
        remoteButton('Next line', call('chunk', { id: e.id, delta: 1, host: true }), 'hot');
      }
      if (S.phase === 'paused') remoteButton('Resume', call('resume'), 'hot');
      else remoteButton('Pause', call('pause'));
      if (e.playlist) remoteButton('Next video', call('nextVideo'));
      remoteButton('Restart', call('restart'), null, true);
      remoteButton('Skip', call('skip'), null, true);
    } else if (q.length) {
      remoteButton('Start now', call('start'), 'hot');
      if (S.phase === 'intermission') remoteButton('Hold', call('hold'));
    }
  }

  // reporting back to the server
  var unloading = false;
  var retriedKey = null;
  var lastWant = null;
  var lastTime = 0;
  window.addEventListener('beforeunload', function () { unloading = true; });
  var loadedIndex = null;

  function report(kind, extra) {
    var e = Slop.current(S);
    if (!e || unloading || standby) return;
    if ((kind === 'ended' || kind === 'error') && loadedIndex != null) extra = Object.assign({ index: loadedIndex }, extra || {});
    Slop.api('report', Object.assign({ id: e.id, kind: kind }, extra || {})).catch(function () {});
  }

  // waiting-room mix
  var bedOn = false;
  var bedTimer = null;
  var bedLast = null;
  var bedFade = null;
  var bedWantFade = false;
  function bedPool() {
    var seen = {};
    return (S ? S.entries : []).filter(function (x) {
      var v = x.media && x.media.kind === 'video' && x.status !== 'error' ? x.media.videoId : null;
      if (!v || seen[v]) return false;
      seen[v] = 1;
      return true;
    }).map(function (x) { return x.media.videoId; });
  }
  function bedVolume(to, ms, done) {
    clearInterval(bedFade);
    var from = player.getVolume ? player.getVolume() : to;
    var steps = Math.max(1, Math.round(ms / 100));
    var k = 0;
    bedFade = setInterval(function () {
      k++;
      try { player.setVolume(Math.round(from + (to - from) * k / steps)); } catch (e) {}
      if (k >= steps) { clearInterval(bedFade); if (done) done(); }
    }, 100);
  }
  function bedNext() {
    clearTimeout(bedTimer);
    if (!bedOn) return;
    var pool = bedPool();
    if (!pool.length || !player || !playerReady) { bedTimer = setTimeout(bedNext, 3000); return; }
    var choices = pool.length > 1 ? pool.filter(function (v) { return v !== bedLast; }) : pool;
    var vid = choices[Math.floor(Math.random() * choices.length)];
    bedLast = vid;
    try {
      if (localStorage.getItem('slop-test-mute')) player.mute();
      player.setVolume(0);
      player.loadVideoById({ videoId: vid, startSeconds: 35 + Math.floor(Math.random() * 50) });
      bedWantFade = true;
    } catch (e) {}
    bedTimer = setTimeout(function () {
      if (!bedOn) return;
      bedVolume(0, 1800, bedNext);
    }, 33000);
  }
  window.slopBed = function () { return { bedOn: bedOn, ready: playerReady, activated: activated, pool: bedPool().length, state: player && playerReady ? player.getPlayerState() : null, vol: player && playerReady ? player.getVolume() : null, muted: player && playerReady ? player.isMuted() : null, last: bedLast, phase: S && S.phase }; };
  function bedStart() {
    if (bedOn) return;
    bedOn = true;
    bedTimer = setTimeout(bedNext, 800);
  }
  function bedStop() {
    if (!bedOn) return;
    bedOn = false;
    clearTimeout(bedTimer);
    clearInterval(bedFade);
    if (player && playerReady) { try { player.stopVideo(); player.setVolume(100); } catch (e) {} }
  }

  // YouTube player
  function onYtState(ev) {
    if (bedOn) {
      if (ev.data === YT.PlayerState.ENDED) bedNext();
      if (ev.data === YT.PlayerState.PLAYING && bedWantFade) { bedWantFade = false; setTimeout(function () { if (bedOn) bedVolume(50, 1500); }, 300); }
      return;
    }
    var e = Slop.current(S);
    if (!e) return;
    if (ev.data === YT.PlayerState.ENDED && loadedKind === 'yt' && endedKey !== loadedKey) {
      endedKey = loadedKey;
      report('ended');
    }
    if (ev.data === YT.PlayerState.CUED && loadedKind === 'ytlist') readPlaylist();
    var touched = Date.now() - touchedAt < 2000;
    if (touched && ev.data === YT.PlayerState.PAUSED && S.phase === 'playing') { Slop.api('pause').catch(function () {}); return; }
    if (touched && ev.data === YT.PlayerState.PLAYING && S.phase === 'paused') { Slop.api('resume').catch(function () {}); return; }
    if (ev.data === YT.PlayerState.PLAYING && S.phase === 'paused') player.pauseVideo();
    if (ev.data === YT.PlayerState.PAUSED && S.phase === 'playing' && activated) {
      setTimeout(function () { if (S.phase === 'playing' && player.getPlayerState() === YT.PlayerState.PAUSED) player.playVideo(); }, 400);
    }
  }

  function onYtError(ev) {
    if (bedOn) { clearTimeout(bedTimer); bedTimer = setTimeout(bedNext, 800); return; }
    var msgs = {
      2: 'The video link is broken.',
      5: 'The browser could not play this video.',
      100: 'The video is private or removed.',
      101: 'This video can only play on YouTube.',
      150: 'This video can only play on YouTube.',
      153: 'YouTube would not play this video.',
    };
    if (endedKey === loadedKey) return;
    if ((ev.data === 5 || ev.data === 2) && retriedKey !== loadedKey && lastWant && lastWant.kind === 'yt') {
      retriedKey = loadedKey;
      var w = Object.assign({}, lastWant, { start: lastTime || lastWant.start });
      setTimeout(function () { if (loadedKey === w.key) loadWant(w); }, 1200);
      return;
    }
    endedKey = loadedKey;
    report('error', { message: msgs[ev.data] || 'YouTube error ' + ev.data });
  }

  // choosing and loading what plays
  var listReading = null;
  function readPlaylist() {
    if (listReading === loadedKey) return;
    listReading = loadedKey;
    listTries = 0;
    var key = loadedKey;
    (function attempt() {
      if (loadedKey !== key || loadedKind !== 'ytlist') return;
      var ids = player.getPlaylist && player.getPlaylist();
      if (ids && ids.length) { report('playlist', { ids: ids }); return; }
      if (listTries++ < 10) setTimeout(attempt, 600);
      else report('playlist', { ids: [] });
    })();
  }

  function wantFor(e) {
    if (!e || (S.phase !== 'playing' && S.phase !== 'paused')) return null;
    var m = e.media || {};
    var r = e.restarts || 0;
    if (m.kind === 'audio') return { kind: 'audio', key: e.id + ':a:' + m.file + ':' + r, file: m.file, start: e.position || 0 };
    if (m.kind === 'video' && e.local && e.local.status === 'ready' && e.local.file) return { kind: 'file', key: e.id + ':f:' + m.videoId + ':' + r, file: e.local.file, start: e.position || 0 };
    if (m.kind === 'video') return { kind: 'yt', key: e.id + ':v:' + m.videoId + ':' + r, videoId: m.videoId, start: e.position || 0 };
    if (m.kind === 'playlist') {
      var p = e.playlist || { ids: [], index: 0 };
      if (!p.ids.length) return { kind: 'ytlist', key: e.id + ':list:' + r, listId: m.listId };
      var vid = p.ids[p.index];
      if (!vid) return null;
      return { kind: 'yt', key: e.id + ':p' + p.index + ':' + vid + ':' + r, videoId: vid, start: e.position || 0, index: p.index };
    }
    return null;
  }

  function stopAll() {
    if (player && playerReady) { try { player.stopVideo(); } catch (e) {} }
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    video.pause();
    video.removeAttribute('src');
    video.load();
    showLocal(false);
    frame.classList.remove('on');
  }

  function loadWant(w) {
    if (w.kind === 'file') {
      showLocal(true);
      video.src = '/cache/' + encodeURIComponent(w.file);
      video.addEventListener('loadedmetadata', function once() {
        video.removeEventListener('loadedmetadata', once);
        if (w.start > 1) video.currentTime = w.start;
      });
      return;
    }
    if (w.kind === 'audio') {
      audio.src = '/music/' + encodeURIComponent(w.file);
      audio.currentTime = 0;
      audio.addEventListener('loadedmetadata', function once() {
        audio.removeEventListener('loadedmetadata', once);
        if (w.start > 1) audio.currentTime = w.start;
      });
      return;
    }
    if (!playerReady) { pendingWant = w; return; }
    if (w.kind === 'ytlist') {
      listReading = null;
      player.cuePlaylist({ listType: 'playlist', list: w.listId });
      return;
    }
    var opts = { videoId: w.videoId, startSeconds: w.start > 2 ? Math.floor(w.start) : 0 };
    if (S.phase === 'paused' || !activated) player.cueVideoById(opts); else player.loadVideoById(opts);
  }

  function applyPlayState() {
    var playing = S && S.phase === 'playing' && activated;
    if (loadedKind === 'audio') {
      if (playing && audio.paused && audio.src) audio.play().catch(function () { showSetup(); });
      if (!playing && !audio.paused) audio.pause();
    } else if (loadedKind === 'file') {
      if (playing && video.paused && video.getAttribute('src') && !video.ended) video.play().catch(function () { showSetup(); });
      if (!playing && !video.paused) video.pause();
    } else if (loadedKind === 'yt' && player && playerReady) {
      var st = player.getPlayerState();
      if (playing && st !== YT.PlayerState.PLAYING && st !== YT.PlayerState.BUFFERING && st !== YT.PlayerState.ENDED) player.playVideo();
      if (!playing && st === YT.PlayerState.PLAYING) player.pauseVideo();
    }
  }

  function showSetup() {
    activated = false;
    setup.hidden = false;
  }

  audio.addEventListener('ended', function () {
    if (loadedKind === 'audio' && endedKey !== loadedKey) { endedKey = loadedKey; report('ended'); }
  });
  audio.addEventListener('error', function () {
    if (loadedKind === 'audio' && audio.getAttribute('src') && endedKey !== loadedKey) { endedKey = loadedKey; report('error', { message: 'The audio file would not play.' }); }
  });
  video.addEventListener('ended', function () {
    if (loadedKind === 'file' && endedKey !== loadedKey) { endedKey = loadedKey; report('ended'); }
  });
  video.addEventListener('error', function () {
    if (loadedKind === 'file' && video.getAttribute('src') && endedKey !== loadedKey) { endedKey = loadedKey; report('error', { message: 'The downloaded video would not play.', local: true }); }
  });

  setInterval(function () {
    if (standby) return;
    var e = Slop.current(S);
    if (!e || S.phase !== 'playing') return;
    var t = null;
    if (loadedKind === 'audio' && !audio.paused) t = audio.currentTime;
    if (loadedKind === 'file' && !video.paused) t = video.currentTime;
    if (loadedKind === 'yt' && player && playerReady && player.getPlayerState() === YT.PlayerState.PLAYING) t = player.getCurrentTime();
    if (t != null) lastTime = t;
    if (t != null) report('position', { t: t, index: e.playlist ? e.playlist.index : undefined });
  }, 3000);

  window.addEventListener('pagehide', function () {
    unloading = true;
    var e = Slop.current(S);
    if (!e || S.phase !== 'playing') return;
    var t = null;
    if (loadedKind === 'audio') t = audio.currentTime;
    if (loadedKind === 'file') t = video.currentTime;
    if (loadedKind === 'yt' && player && playerReady) t = player.getCurrentTime();
    if (t == null || t < 1) return;
    var body = JSON.stringify({ id: e.id, kind: 'position', t: t, index: e.playlist ? e.playlist.index : undefined });
    navigator.sendBeacon('/api/report', new Blob([body], { type: 'application/json' }));
  });

  // syncing with the server
  function sync() {
    var e = Slop.current(S);
    var w = wantFor(e);
    var key = w ? w.key : null;
    if (w) bedStop(); else if (!standby) bedStart();
    if (key !== loadedKey) {
      stopAll();
      loadedKey = key;
      loadedKind = w ? w.kind : null;
      loadedIndex = w && w.index != null ? w.index : null;
      lastWant = w;
      lastTime = w ? w.start : 0;
      if (w) loadWant(w);
    }
    applyPlayState();
    render();
  }

  function render() {
    var e = Slop.current(S);
    var all = Slop.queued(S);
    var q = all.filter(function (x) { return !waitingOnFile(x); }).concat(all.filter(waitingOnFile));
    var mode = 'lounge';
    if (e && (S.phase === 'playing' || S.phase === 'paused')) mode = e.type === 'swap' ? 'swap' : 'karaoke';
    Object.keys(views).forEach(function (k) { views[k].hidden = k !== mode; });

    if (mode === 'lounge') renderLounge(q);
    if (mode === 'karaoke') renderKaraoke(e, q);
    if (mode === 'swap') renderSwap(e);

    var slot = mode === 'karaoke' ? $('#slot-karaoke') : mode === 'swap' && e.media.kind !== 'audio' ? $('#slot-swap') : null;
    if (slot) dressFrame(e);
    placeFrame(slot);
    renderRemote(e, q);
    renderNotice();
  }

  // video effects (invert and tile patterns)
  var FX_TILES = ['leopard', 'wave', 'plaid', 'satin', 'beads', 'quilt', 'sunrug', 'clips', 'blanket', 'mattress'];
  var fxFor = null;
  function dressFrame(e) {
    if (!e || e.id === fxFor) return;
    fxFor = e.id;
    var h = 0;
    for (var i = 0; i < e.id.length; i++) h = (h * 31 + e.id.charCodeAt(i)) >>> 0;
    var a = h % FX_TILES.length;
    var b = (a + 1 + (h >>> 4) % (FX_TILES.length - 1)) % FX_TILES.length;
    frame.style.setProperty('--fx-a', 'url(look/tile-' + FX_TILES[a] + '.jpg)');
    frame.style.setProperty('--fx-b', 'url(look/tile-' + FX_TILES[b] + '.jpg)');
    var r = function (n, salt) { return (((h >>> salt) ^ Math.imul(h, salt * 2 + 1)) >>> 0) % n; };
    var LAYOUTS = ['corners', 'ring', 'curtains', 'blinds', 'checker', 'spots'];
    var SIZES = [9, 16, 28];
    var BLENDS = [['screen', 'difference'], ['overlay', 'screen'], ['difference', 'multiply'], ['luminosity', 'screen']];
    var bl = BLENDS[r(BLENDS.length, 9)];
    frame.dataset.layout = LAYOUTS[r(LAYOUTS.length, 3)];
    frame.dataset.color = String(r(3, 13));
    frame.style.setProperty('--fx-size', 'calc(var(--u) * ' + SIZES[r(SIZES.length, 6)] + ')');
    frame.style.setProperty('--fx-blend-a', bl[0]);
    frame.style.setProperty('--fx-blend-b', bl[1]);
    var seed = h || 1;
    var rnd = function () { seed = (seed + 0x6D2B79F5) >>> 0; var t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    var blobs = [];
    var X = function (t) { return 'calc(var(--pad) + (100% - 2 * var(--pad)) * ' + t.toFixed(3) + ')'; };
    var blob = function (x, y, rad) { blobs.push('radial-gradient(circle at ' + x + ' ' + y + ', #000 0 ' + rad.toFixed(1) + 'vmin, transparent calc(' + rad.toFixed(1) + 'vmin + 1px))'); };
    var n, k, t, rad, out;
    n = 8 + Math.floor(rnd() * 5);
    for (k = 0; k < n; k++) { t = (k + 0.15 + rnd() * 0.7) / n; rad = 5 + rnd() * 9; out = rad * (0.72 + rnd() * 0.25); blob(X(t), 'calc(var(--pad) - ' + out.toFixed(1) + 'vmin)', rad); }
    [0, 1].forEach(function (right) {
      var m = 4 + Math.floor(rnd() * 3);
      for (var j = 0; j < m; j++) {
        var ty = (j + 0.15 + rnd() * 0.7) / m;
        var r2 = ty < 0.5 ? 5 + rnd() * 8 : 3 + rnd() * 4;
        var o2 = r2 * (0.7 + rnd() * 0.28);
        var xs = right ? 'calc(100% - var(--pad) + ' + o2.toFixed(1) + 'vmin)' : 'calc(var(--pad) - ' + o2.toFixed(1) + 'vmin)';
        blob(xs, X(ty).replace(/100%/, '100%'), r2);
      }
    });
    n = 4 + Math.floor(rnd() * 4);
    for (k = 0; k < n; k++) { t = (k + 0.15 + rnd() * 0.7) / n; rad = 1.5 + rnd() * 2; out = rad * rnd() * 0.5; blob(X(t), 'calc(100% - var(--pad) - ' + out.toFixed(1) + 'vmin)', rad); }
    var c = (b + 1 + (h >>> 7) % (FX_TILES.length - 2)) % FX_TILES.length;
    if (c === a) c = (c + 1) % FX_TILES.length;
    edgeLayer.style.backgroundImage = 'url(look/tile-' + FX_TILES[c] + '.jpg)';
    edgeLayer.style.maskImage = blobs.join(', ');
    edgeLayer.style.webkitMaskImage = blobs.join(', ');
  }

  function placeFrame(slot) {
    if (!slot) { frame.classList.remove('on'); return; }
    var r = slot.getBoundingClientRect();
    frame.style.left = r.left + 'px';
    frame.style.top = r.top + 'px';
    frame.style.width = r.width + 'px';
    frame.style.height = r.height + 'px';
    frame.classList.add('on');
  }

  window.addEventListener('resize', function () { if (S) render(); });

  // lounge, karaoke and swap screens
  function songHtml(e) {
    if (e.type === 'swap') {
      return '<span>' + esc(e.lyricsFrom || 'their lyrics') + '</span> <em>to the music of</em> <span>' + esc(e.musicFrom || e.mediaTitle || 'this track') + '</span>';
    }
    return esc(Slop.songLine(e));
  }

  var countTimer = null;
  function renderLounge(q) {
    var lounge = views.lounge;
    var next = q[0];
    lounge.classList.toggle('has-next', Boolean(next));
    var box = $('.next', lounge);
    box.hidden = !next;
    clearInterval(countTimer);
    if (next) {
      $('.next-cue', lounge).textContent = S.phase === 'intermission' ? 'next to the mic' : 'up next';
      var nameEl = $('.next-name', lounge);
      nameEl.textContent = next.singer;
      nameEl.style.fontSize = 'calc(var(--u) * ' + Math.max(4.5, Math.min(10, 230 / Math.max(1, next.singer.length))).toFixed(2) + ')';
      $('.next-song', lounge).innerHTML = songHtml(next);
      $('.next-remote', lounge).hidden = next.type !== 'swap';
      var count = $('.next-count', lounge);
      var tick = function () {
        if (S.phase === 'intermission' && S.intermissionUntil) {
          var s = Math.max(0, Math.ceil((S.intermissionUntil - Date.now()) / 1000));
          count.textContent = 'starting in ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
        } else {
          count.textContent = 'come find the mic';
        }
      };
      tick();
      if (S.phase === 'intermission') countTimer = setInterval(tick, 250);
    }
    var later = q.slice(next ? 1 : 0, (next ? 1 : 0) + 4);
    var more = q.length - (next ? 1 : 0) - later.length;
    $('.later', lounge).innerHTML = later.map(function (x) {
      return '<li><span class="n">' + esc(x.singer) + '</span><span class="s">' + esc(Slop.songLine(x)) + '</span></li>';
    }).join('') + (more > 0 ? '<li class="more">and ' + more + ' more</li>' : '');
  }

  function renderKaraoke(e, q) {
    var v = views.karaoke;
    $('.singer', v).textContent = e.singer;
    var song = Slop.songLine(e);
    if (e.playlist && e.playlist.ids.length) song += '  ·  ' + (e.playlist.index + 1) + ' of ' + e.playlist.ids.length;
    $('.song', v).textContent = song;
    $('.paused', v).hidden = S.phase !== 'paused';
    var n = q[0];
    $('.upnext', v).innerHTML = n ? 'next <b>' + esc(n.singer) + '</b>' : '';
  }

  function renderSwap(e) {
    var v = views.swap;
    v.classList.toggle('audio', e.media.kind === 'audio');
    $('.singer', v).textContent = e.singer;
    $('.pair-l', v).textContent = e.lyricsFrom || 'their lyrics';
    $('.pair-m', v).innerHTML = '<em>to the music of</em><span>' + esc(e.musicFrom || e.mediaTitle || 'this track') + '</span>';
    $('.paused', v).hidden = S.phase !== 'paused';
    var chunks = Slop.chunks(e);
    var i = Math.min(e.chunk || 0, Math.max(0, chunks.length - 1));
    var now = chunks[i] || [];
    var soon = chunks[i + 1];
    var nowEl = $('.now', v);
    var soonEl = $('.soon', v);
    var html = function (lines) { return lines.map(function (l) { return '<span class="line">' + esc(l) + '</span>'; }).join(''); };
    var key = e.id + ':' + i + ':' + now.join('|');
    if (key !== lastChunkKey) {
      nowEl.innerHTML = html(now);
      nowEl.classList.remove('enter');
      void nowEl.offsetWidth;
      nowEl.classList.add('enter');
      lastChunkKey = key;
    }
    if (soon) { soonEl.innerHTML = html(soon); soonEl.classList.remove('end'); }
    else { soonEl.innerHTML = chunks.length ? '<span class="end-bar"></span>' : ''; soonEl.classList.add('end'); }
    $('.progress', v).textContent = chunks.length ? (i + 1) + ' / ' + chunks.length : '';
    var audioMode = e.media.kind === 'audio';
    fit(nowEl, audioMode ? 8.5 : 6.4, 2.6);
    if (soon) fit(soonEl, audioMode ? 3.6 : 3.1, 1.6);
  }

  function fit(el, maxU, minU) {
    var u = Math.min(window.innerWidth / 100, window.innerHeight * 1.7778 / 100);
    el.classList.remove('wrap');
    el.style.fontSize = maxU * u + 'px';
    var avail = el.parentElement.clientWidth - parseFloat(getComputedStyle(el.parentElement).paddingLeft) - parseFloat(getComputedStyle(el.parentElement).paddingRight);
    var widest = 0;
    el.querySelectorAll('.line').forEach(function (l) { widest = Math.max(widest, l.scrollWidth); });
    if (widest > avail) {
      var size = Math.max(minU * u, maxU * u * avail / widest * 0.98);
      el.style.fontSize = size + 'px';
      if (size <= minU * u) el.classList.add('wrap');
    }
  }

  var noticeTimer = null;
  function renderNotice() {
    var n = S.notice;
    var el = $('#notice');
    clearTimeout(noticeTimer);
    if (n && Date.now() - n.at < 12000) {
      el.textContent = n.text;
      el.hidden = false;
      noticeTimer = setTimeout(function () { el.hidden = true; }, 12000 - (Date.now() - n.at));
    } else el.hidden = true;
  }

  // one projector at a time, and connecting
  Slop.on('info', function (info) {
    INFO = info;
    var ev = info.event;
    document.querySelectorAll('[data-event]').forEach(function (n) { n.textContent = ev[n.dataset.event] || ''; });
    $('.setup-title').textContent = ev.title;
    $('.credit').textContent = [ev.presenter && 'presented by ' + ev.presenter, ev.venue, ev.date].filter(Boolean).join('  ·  ');
    $('.join-url').textContent = info.urls.request.replace(/^https?:\/\//, '').replace(/\/$/, '');
  });
  function goStandby() {
    if (standby) return;
    standby = true;
    bedStop();
    stopAll();
    if (player && playerReady) { try { player.mute(); } catch (e) {} }
    setup.hidden = true;
    var box = document.createElement('div');
    box.id = 'standby';
    box.innerHTML = '<p>Another projector window is playing.</p><button type="button">Use this window instead</button>';
    box.querySelector('button').addEventListener('click', function () {
      Slop.api('claimScreen', { id: screenId }).then(function () { location.reload(); });
    });
    document.body.appendChild(box);
  }

  Slop.on('state', function (s) {
    S = s;
    if (s.screenId && s.screenId !== screenId) return goStandby();
    if (standby) return;
    sync();
  });
  Slop.on('status', function (st) { $('.conn').hidden = st === 'live'; });
  Slop.api('claimScreen', { id: screenId }).catch(function () {}).then(function () { Slop.connect(); });
})();
