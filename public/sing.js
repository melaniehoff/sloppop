(function () {
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = Slop.esc;
  var S = null;
  var target = null;
  var dirty = false;
  var editingId = null;
  var pending = null;

  function lines(arr) { return (arr || []).map(function (l) { return '<span class="line">' + esc(l) + '</span>'; }).join(''); }

  function pickTarget() {
    var cur = Slop.current(S);
    if (cur && cur.type === 'swap') return cur;
    return null;
  }

  var mine = false;

  // Back, Next and jumping
  function move(delta) {
    if (!target || !mine) return;
    var n = Slop.chunks(target).length;
    var next = Math.max(0, Math.min(n - 1, (target.chunk || 0) + delta));
    if (next === target.chunk) return;
    target.chunk = next;
    pending = { id: target.id, chunk: next, at: Date.now() };
    renderLive();
    if (navigator.vibrate) navigator.vibrate(12);
    Slop.api('chunk', { id: target.id, index: next, owner: localStorage.getItem('slop-owner') }).catch(function (err) { $('.msg').textContent = err.message; });
  }
  function jump(i) {
    if (!target || !mine) return;
    var n = Slop.chunks(target).length;
    i = Math.max(0, Math.min(n - 1, i));
    if (i === (target.chunk || 0)) return;
    target.chunk = i;
    pending = { id: target.id, chunk: i, at: Date.now() };
    renderLive();
    if (navigator.vibrate) navigator.vibrate(8);
    Slop.api('chunk', { id: target.id, index: i, owner: localStorage.getItem('slop-owner') }).catch(function (err) { $('.msg').textContent = err.message; });
  }

  $('.next').addEventListener('click', function () { move(1); });
  $('.back').addEventListener('click', function () { move(-1); });
  document.addEventListener('keydown', function (ev) {
    if (ev.target.tagName === 'TEXTAREA' || ev.target.tagName === 'SELECT') return;
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown' || ev.key === 'PageDown' || ev.key === ' ') { ev.preventDefault(); move(1); }
    if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp' || ev.key === 'PageUp') { ev.preventDefault(); move(-1); }
  });

  $('.edit').addEventListener('input', function () { dirty = true; });
  $('.per').addEventListener('change', function () { dirty = true; });
  $('.save').addEventListener('click', function () {
    if (!target) return;
    var body = { id: target.id, lyrics: $('.edit').value, linesPerChunk: Number($('.per').value), owner: localStorage.getItem('slop-owner') };
    Slop.api('lyrics', body).then(function () {
      dirty = false;
      $('.msg').textContent = 'Saved.';
      setTimeout(function () { $('.msg').textContent = ''; }, 2500);
    }).catch(function (err) { $('.msg').textContent = err.message; });
  });

  // Next button or Scroll mode
  var mode = localStorage.getItem('slop-remote-mode') === 'scroll' ? 'scroll' : 'buttons';
  function setMode(m) {
    mode = m;
    localStorage.setItem('slop-remote-mode', m);
    document.body.dataset.mode = m;
    document.querySelectorAll('.modes button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.mode === m)); });
    if (target) renderLive();
  }
  document.querySelectorAll('.modes button').forEach(function (b) { b.addEventListener('click', function () { setMode(b.dataset.mode); }); });

  // scroll reel
  var reel = $('.reel');
  var reelKey = '';
  var touching = false;
  var settleTimer = null;
  var autoUntil = 0;

  function cues() { return reel.querySelectorAll('.cue'); }

  function centeredIndex() {
    var mid = reel.scrollTop + reel.clientHeight / 2;
    var best = 0, bestD = Infinity;
    cues().forEach(function (c, k) {
      var d = Math.abs(c.offsetTop + c.offsetHeight / 2 - mid);
      if (d < bestD) { bestD = d; best = k; }
    });
    return best;
  }

  function scrollToCue(i, smooth) {
    var c = cues()[i];
    if (!c) return;
    var top = c.offsetTop + c.offsetHeight / 2 - reel.clientHeight / 2;
    if (Math.abs(reel.scrollTop - top) < 2) return;
    autoUntil = Date.now() + (smooth ? 700 : 120);
    reel.scrollTo({ top: top, behavior: smooth ? 'smooth' : 'auto' });
  }

  function mark(i) {
    cues().forEach(function (c, k) {
      c.classList.toggle('on', k === i);
      c.classList.toggle('past', k < i);
    });
  }

  function settled() {
    settleTimer = null;
    if (touching || !target || mode !== 'scroll') return;
    var i = centeredIndex();
    if (!mine) {
      if (Date.now() > autoUntil) setTimeout(function () { if (!touching && target) scrollToCue(target.chunk || 0, true); }, 1500);
      return;
    }
    if (Date.now() < autoUntil && i !== (target.chunk || 0)) return;
    if (i !== (target.chunk || 0)) jump(i);
  }

  reel.addEventListener('scroll', function () {
    if (mine && target && (touching || Date.now() >= autoUntil)) mark(centeredIndex());
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settled, 160);
  }, { passive: true });
  reel.addEventListener('touchstart', function () { touching = true; autoUntil = 0; }, { passive: true });
  reel.addEventListener('touchend', function () {
    touching = false;
    clearTimeout(settleTimer);
    settleTimer = setTimeout(settled, 220);
  }, { passive: true });
  reel.addEventListener('touchcancel', function () { touching = false; }, { passive: true });
  reel.addEventListener('wheel', function () { autoUntil = 0; }, { passive: true });
  reel.addEventListener('click', function (ev) {
    var c = ev.target.closest('.cue');
    if (!c || !mine || mode !== 'scroll') return;
    var k = Number(c.dataset.k);
    scrollToCue(k, true);
    jump(k);
  });

  function renderLive() {
    var chunks = Slop.chunks(target);
    var i = Math.min(target.chunk || 0, Math.max(0, chunks.length - 1));
    var key = target.id + '|' + chunks.map(function (c) { return c.join('\n'); }).join('\n\n');
    var fresh = key !== reelKey;
    if (fresh) {
      reelKey = key;
      reel.innerHTML = chunks.length ? chunks.map(function (c, k) {
        return '<li class="cue" data-k="' + k + '">' + lines(c) + '</li>';
      }).join('') + '<li class="cue end" aria-hidden="true"><span class="line">end of the lyrics</span></li>' : '<li class="cue on"><span class="line">no lyrics yet</span></li>';
    }
    $('.count').textContent = chunks.length ? (i + 1) + ' of ' + chunks.length : 'no lyrics yet';
    $('.next').disabled = i >= chunks.length - 1;
    $('.back').disabled = i <= 0;
    $('.preview .now').innerHTML = lines(chunks[i]);
    $('.preview .soon').innerHTML = chunks[i + 1] ? lines(chunks[i + 1]) : '<span class="line">end of the lyrics</span>';
    var list = $('.chunks');
    list.innerHTML = chunks.map(function (c, k) {
      return '<li><button type="button" data-k="' + k + '" aria-current="' + (k === i) + '"' + (mine ? '' : ' disabled') + '><span class="n">' + (k + 1) + '</span>' + esc(c.join(' / ')) + '</button></li>';
    }).join('');
    list.querySelectorAll('button').forEach(function (b) { b.addEventListener('click', function () { jump(Number(b.dataset.k)); }); });
    reel.classList.toggle('locked', !mine);
    $('.scrollhint').hidden = !mine || !chunks.length;
    if (mode !== 'scroll' || touching || settleTimer) return;
    mark(i);
    scrollToCue(i, !fresh);
  }

  // drawing the page
  function render() {
    target = pickTarget();
    mine = Boolean(target && isMine(target));
    if (target && pending && pending.id === target.id && Date.now() - pending.at < 1500 && target.chunk !== pending.chunk) target.chunk = pending.chunk;
    $('#live').hidden = !target;
    $('.pad').hidden = !target || !mine;
    $('.readonly').hidden = !target || mine;
    $('.editor').hidden = !mine;
    $('.modes').hidden = !target || !mine;
    $('#idle').hidden = Boolean(target);
    if (target) {
      $('.top .who').textContent = target.singer;
      $('.top .pair').textContent = Slop.songLine(target);
      if (editingId !== target.id) { dirty = false; editingId = target.id; }
      if (!dirty) { $('.edit').value = target.lyrics || ''; $('.per').value = String(target.linesPerChunk || 2); }
      renderLive();
      renderPause();
      requestWake();
    } else {
      var cur = Slop.current(S);
      $('.top .who').textContent = cur ? 'Now: ' + cur.singer : '';
      $('.top .pair').textContent = cur ? Slop.songLine(cur) : '';
      var ups = Slop.queued(S).filter(function (e) { return e.type === 'swap'; });
      $('.upcoming').innerHTML = ups.map(function (e) {
        return '<li><span class="grow"><span class="who">' + esc(e.singer) + '</span><span class="what">' + esc(Slop.songLine(e)) + '</span></span></li>';
      }).join('') || '<li class="empty">No swaps in the queue yet.</li>';
    }
  }

  function isMine(e) {
    try { return JSON.parse(localStorage.getItem('slop-mine') || '[]').indexOf(e.id) !== -1; } catch (err) { return false; }
  }

  // pause my song and keeping the screen awake
  function renderPause() {
    var b = $('.selfpause');
    var show = target && isMine(target) && (S.phase === 'playing' || S.phase === 'paused');
    b.hidden = !show;
    if (!show) return;
    b.disabled = false;
    b.textContent = S.phase === 'playing' ? 'Pause my song' : 'Keep going';
    b.dataset.pause = S.phase === 'playing' ? '1' : '';
  }
  $('.selfpause').addEventListener('click', function () {
    var b = $('.selfpause');
    b.disabled = true;
    Slop.api('selfPause', { owner: localStorage.getItem('slop-owner'), pause: Boolean(b.dataset.pause) }).catch(function (err) { $('.msg').textContent = err.message; b.disabled = false; });
  });

  var wake = null;
  function requestWake() {
    if (wake || !navigator.wakeLock || document.visibilityState !== 'visible') return;
    navigator.wakeLock.request('screen').then(function (w) { wake = w; w.addEventListener('release', function () { wake = null; }); }).catch(function () {});
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && target) requestWake(); });

  setMode(mode);
  Slop.on('state', function (s) { S = s; render(); });
  Slop.on('status', function (st) { $('.conn').hidden = st === 'live'; });
  Slop.connect();
})();
