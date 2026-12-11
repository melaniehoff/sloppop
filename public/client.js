(function () {
  var listeners = { state: [], info: [], status: [] };
  var es = null;
  var lastState = null;
  var lastInfo = null;
  var staleTimer = null;

  function emit(type, v) { listeners[type].forEach(function (fn) { fn(v); }); }

  function connect() {
    if (es) es.close();
    es = new EventSource(window.SLOP_SCREEN ? '/events?screen=' + encodeURIComponent(window.SLOP_SCREEN) : '/events');
    es.addEventListener('open', function () { emit('status', 'live'); });
    es.addEventListener('info', function (ev) { lastInfo = JSON.parse(ev.data); emit('info', lastInfo); });
    es.addEventListener('state', function (ev) { lastState = JSON.parse(ev.data); emit('status', 'live'); emit('state', lastState); });
    es.addEventListener('error', function () {
      emit('status', 'reconnecting');
      if (es.readyState === 2) { clearTimeout(staleTimer); staleTimer = setTimeout(connect, 2000); }
    });
  }

  var keepAlive = /^\/screen/.test(location.pathname);
  var sleepTimer = null;
  document.addEventListener('visibilitychange', function () {
    clearTimeout(sleepTimer);
    if (document.visibilityState === 'visible') {
      if (!es || es.readyState !== 1) connect();
    } else if (!keepAlive) {
      sleepTimer = setTimeout(function () {
        if (document.visibilityState !== 'visible' && es) { clearTimeout(staleTimer); es.close(); es = null; }
      }, 15000);
    }
  });
  window.addEventListener('online', connect);

  function api(action, body) {
    var b = Object.assign({}, body || {});
    var pin = localStorage.getItem('slop-pin');
    if (pin) b.pin = pin;
    return fetch('/api/' + action, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(b),
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var err = new Error(j.error || 'That did not work.'); err.status = r.status; throw err; }
        return j;
      });
    }, function () { throw new Error('Not connected. Check the Wi-Fi and try again.'); });
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function songLine(e) {
    if (!e) return '';
    if (e.type === 'swap') {
      var l = e.lyricsFrom || 'their lyrics';
      var m = e.musicFrom || e.mediaTitle || 'this track';
      return l + ' to the music of ' + m;
    }
    return e.title || e.mediaTitle || (e.media && e.media.kind === 'playlist' ? 'a YouTube playlist' : 'a YouTube video');
  }

  function current(s) {
    if (!s || !s.currentId) return null;
    return s.entries.find(function (e) { return e.id === s.currentId; }) || null;
  }
  function queued(s) { return s ? s.entries.filter(function (e) { return e.status === 'queued'; }) : []; }

  window.Slop = {
    on: function (type, fn) {
      listeners[type].push(fn);
      if (type === 'state' && lastState) fn(lastState);
      if (type === 'info' && lastInfo) fn(lastInfo);
    },
    connect: connect,
    api: api,
    esc: esc,
    songLine: songLine,
    current: current,
    queued: queued,
    chunks: function (e) { return Shared.chunkLyrics(e && e.lyrics, e && e.linesPerChunk); },
  };
})();
