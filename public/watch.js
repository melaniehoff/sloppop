(function () {
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var panel = $('#watch');
  if (!panel) return;
  var btn = $('[data-watch]', panel);
  var frame = $('[data-watch-frame]', panel);
  var note = $('[data-watch-note]', panel);
  var nowLine = $('[data-watch-now]', panel);

  var S = null;
  var watching = false;
  var key = null;
  var kind = null;
  var video = null;
  var yt = null;
  var ytReady = false;
  var ytApi = null;
  var offset = 0;
  var sync = null;

  function current() { return Slop.current(S); }

  // picking the video
  function wantFor(e) {
    if (!e || e.type !== 'karaoke' || (S.phase !== 'playing' && S.phase !== 'paused')) return null;
    var m = e.media || {};
    var r = e.restarts || 0;
    if (m.kind === 'video') {
      if (e.local && e.local.status === 'ready' && e.local.file) return { kind: 'file', key: e.id + ':f:' + r, file: e.local.file };
      var st = e.local && e.local.status;
      if (e.blocked || e.waitingForFile || st === 'downloading' || st === 'waiting') return { kind: 'none', key: e.id + ':n:' + r };
      return { kind: 'yt', key: e.id + ':y:' + m.videoId + ':' + r, videoId: m.videoId };
    }
    if (m.kind === 'playlist' && e.playlist && e.playlist.ids.length) {
      var vid = e.playlist.ids[e.playlist.index];
      if (vid) return { kind: 'yt', key: e.id + ':p:' + e.playlist.index + ':' + r, videoId: vid };
    }
    return null;
  }

  function loadYtApi() {
    if (ytApi) return ytApi;
    ytApi = new Promise(function (resolve) {
      if (window.YT && window.YT.Player) return resolve();
      window.onYouTubeIframeAPIReady = resolve;
      var s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(s);
    });
    return ytApi;
  }

  function clear() {
    if (video) { video.pause(); video.removeAttribute('src'); video.load(); video.remove(); video = null; }
    if (yt) { try { yt.destroy(); } catch (e) {} yt = null; ytReady = false; }
    frame.innerHTML = '';
    key = null;
    kind = null;
  }

  function build(w) {
    clear();
    key = w.key;
    kind = w.kind;
    if (w.kind === 'none') {
      frame.innerHTML = '<p class="hint" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;padding:1em;margin:0">This one is still getting ready. It shows here once it plays.</p>';
      return;
    }
    if (w.kind === 'file') {
      video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.preload = 'auto';
      video.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;background:#000';
      video.src = '/cache/' + encodeURIComponent(w.file);
      video.addEventListener('playing', tick);
      video.addEventListener('loadedmetadata', tick);
      frame.appendChild(video);
      tick();
      return;
    }
    var holder = document.createElement('div');
    holder.style.cssText = 'position:absolute;inset:0';
    frame.appendChild(holder);
    var mine = w.key;
    loadYtApi().then(function () {
      if (key !== mine) return;
      yt = new YT.Player(holder, {
        width: '100%',
        height: '100%',
        videoId: w.videoId,
        playerVars: { autoplay: 1, mute: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, rel: 0, playsinline: 1, modestbranding: 1 },
        events: {
          onReady: function () { ytReady = true; yt.mute(); tick(); },
          onError: function () {
            if (key !== mine) return;
            frame.innerHTML = '<p class="hint" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;padding:1em;margin:0">This one only plays on the big screen.</p>';
            yt = null;
          },
        },
      });
    });
  }

  // staying in sync with the projector
  function expected(n) {
    if (n.phase !== 'playing') return n.position;
    var serverNow = Date.now() + offset;
    return n.position + Math.max(0, serverNow - n.positionAt) / 1000;
  }

  var lead = 0.6;
  var pending = null;

  function settle(cur, t) {
    if (!pending) return;
    if (Date.now() - pending < 600) return;
    var miss = t - cur;
    lead = Math.max(0, Math.min(12, lead + miss));
    pending = null;
  }

  function tick() {
    if (!watching) return;
    var sent = Date.now();
    fetch('/api/now', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (n) {
      var got = Date.now();
      offset = n.now - (sent + got) / 2;
      var e = current();
      if (!e || n.id !== e.id) return;
      var t = expected(n) + (got - sent) / 2000;
      var playing = n.phase === 'playing';
      if (kind === 'file' && video) {
        if (!playing) {
          if (!video.paused) video.pause();
          if (video.readyState >= 1 && Math.abs(video.currentTime - t) > 0.5) video.currentTime = t;
          return;
        }
        if (video.paused) { video.play().catch(function () {}); }
        if (video.readyState < 1) return;
        if (video.seeking || video.readyState < 3) return;
        var d = t - video.currentTime;
        settle(video.currentTime, t);
        if (Math.abs(d) > 1) { video.playbackRate = 1; video.currentTime = t + (playing ? lead : 0); pending = Date.now(); }
        else if (Math.abs(d) > 0.25) video.playbackRate = d > 0 ? 1.1 : 0.9;
        else video.playbackRate = 1;
      }
      if (kind === 'yt' && yt && ytReady) {
        var st = yt.getPlayerState();
        var cur = yt.getCurrentTime ? yt.getCurrentTime() : 0;
        if (!playing) {
          if (st === YT.PlayerState.PLAYING) yt.pauseVideo();
          if (Math.abs(cur - t) > 0.5) yt.seekTo(t, true);
          return;
        }
        if (st !== YT.PlayerState.PLAYING && st !== YT.PlayerState.BUFFERING) { yt.playVideo(); }
        if (st !== YT.PlayerState.PLAYING) return;
        settle(cur, t);
        if (Math.abs(t - cur) > 1) { yt.seekTo(t + lead, true); pending = Date.now(); }
      }
    }).catch(function () {});
  }

  // watch button
  var autoFor = null;
  var hiddenFor = null;

  function isMine(e) {
    try { return JSON.parse(localStorage.getItem('slop-mine') || '[]').indexOf(e.id) !== -1; } catch (err) { return false; }
  }

  function setWatching(on) {
    if (on === watching) return;
    watching = on;
    clearInterval(sync);
    if (on) sync = setInterval(tick, 2000);
    else clear();
  }

  function render() {
    var e = current();
    var w = wantFor(e);
    if (autoFor && (!e || e.id !== autoFor)) { autoFor = null; setWatching(false); }
    panel.hidden = !w;
    if (!w) {
      if (watching) clear();
      return;
    }
    if (!watching && isMine(e) && hiddenFor !== e.id) { autoFor = e.id; setWatching(true); }
    nowLine.textContent = 'Now: ' + e.singer + ' · ' + Slop.songLine(e);
    btn.textContent = watching ? 'Hide the video' : 'Watch on my phone';
    frame.hidden = !watching;
    note.hidden = !watching;
    if (watching && w.key !== key) build(w);
    if (watching) tick();
  }

  btn.addEventListener('click', function () {
    var e = current();
    if (watching) {
      if (e) hiddenFor = e.id;
      autoFor = null;
      setWatching(false);
    } else {
      setWatching(true);
    }
    render();
  });

  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') tick(); });

  Slop.on('state', function (s) { S = s; render(); });
})();
