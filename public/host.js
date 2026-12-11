(function () {
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = Slop.esc;
  var S = null;
  var INFO = null;
  var editors = {};

  // buttons and actions
  function toast(text) {
    var t = $('.toast');
    t.textContent = text;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.textContent = ''; }, 3500);
  }

  function act(action, body) {
    return Slop.api(action, body).catch(function (err) {
      if (err.status === 403) { $('#pin').hidden = false; toast('Enter the host PIN first.'); }
      else toast(err.message);
      throw err;
    });
  }

  $('#pin').addEventListener('submit', function (ev) {
    ev.preventDefault();
    localStorage.setItem('slop-pin', ev.target.pin.value.trim());
    $('#pin').hidden = true;
    toast('PIN saved on this device.');
  });

  function confirmTap(btn, fn) { fn(); }

  function confirmButton(label, key, fn) {
    return button(label, function () { fn(); });
  }

  function button(label, onClick, cls) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    if (cls) b.className = cls;
    b.addEventListener('click', function () { onClick(b); });
    return b;
  }

  // now playing
  function renderNow() {
    var e = Slop.current(S);
    var q = Slop.queued(S);
    var t = $('#transport');
    t.innerHTML = '';
    var phaseText = {
      playing: 'playing',
      paused: 'paused',
      intermission: 'intermission',
      idle: q.length ? 'waiting screen, ready for the next turn' : 'waiting screen, queue is empty',
    }[S.phase];
    if (e) {
      $('.now-who').textContent = e.singer;
      var what = Slop.songLine(e);
      if (e.playlist && e.playlist.ids.length) what += ' · video ' + (e.playlist.index + 1) + ' of ' + e.playlist.ids.length;
      $('.now-what').textContent = what;
      $('.now-phase').textContent = phaseText;
      if (S.phase === 'paused') t.appendChild(button('Resume', function () { act('resume'); }, 'hot'));
      else t.appendChild(button('Pause', function () { act('pause'); }));
      t.appendChild(confirmButton('Skip', 'skip', function () { act('skip'); }));
      t.appendChild(confirmButton('Restart', 'restart', function () { act('restart'); }));
      if (e.playlist) t.appendChild(button('Next video', function () { act('nextVideo'); }));
      t.appendChild(button('Intermission', function () { act('intermission'); }));
      t.appendChild(button('Waiting screen', function () { act('stop'); }));
    } else {
      var n = q[0];
      $('.now-who').textContent = n ? 'Next: ' + n.singer : 'Nobody on';
      $('.now-what').textContent = n ? Slop.songLine(n) : 'Share the QR code and the queue fills up.';
      var phase = phaseText;
      if (S.phase === 'intermission' && S.intermissionUntil) phase = 'intermission, starts in ' + Math.max(0, Math.ceil((S.intermissionUntil - Date.now()) / 1000)) + 's';
      $('.now-phase').textContent = phase;
      if (n) t.appendChild(button('Start now', function () { act('start'); }, 'hot'));
      if (S.phase === 'intermission') t.appendChild(button('Hold', function () { act('hold'); }));
      if (n && S.phase === 'idle') t.appendChild(button('Intermission', function () { act('intermission'); }));
    }

    var swap = e && e.type === 'swap';
    $('.lyric-backup').hidden = !swap;
    if (swap) {
      var chunks = Slop.chunks(e);
      $('.lyric-count').textContent = (e.chunk + 1) + ' / ' + chunks.length;
      $('.lyric-now').textContent = (chunks[e.chunk] || []).join(' / ');
    } else $('.lyric-now').textContent = '';
  }

  document.querySelectorAll('[data-chunk]').forEach(function (b) {
    b.addEventListener('click', function () {
      var e = Slop.current(S);
      if (e) Slop.api('chunk', { id: e.id, delta: Number(b.dataset.chunk), host: true }).catch(function (err) { toast(err.message); });
    });
  });

  setInterval(function () { if (S && S.phase === 'intermission') renderNow(); }, 1000);

  $('#auto').addEventListener('change', function (ev) { act('settings', { autoAdvance: ev.target.checked }); });
  $('#inter').addEventListener('change', function (ev) { act('settings', { intermissionSec: Number(ev.target.value) }); });

  // queue rows and editing
  function editorFor(e) {
    var box = document.createElement('div');
    box.className = 'editor';
    var swap = e.type === 'swap';
    var url = e.url || '';
    box.innerHTML =
      '<label class="field"><span>name</span><input data-k="singer" value="' + esc(e.singer) + '"></label>' +
      (swap
        ? '<label class="field"><span>lyrics from</span><input data-k="lyricsFrom" value="' + esc(e.lyricsFrom) + '"></label>' +
          '<label class="field"><span>music from</span><input data-k="musicFrom" value="' + esc(e.musicFrom) + '"></label>'
        : '<label class="field"><span>song</span><input data-k="title" value="' + esc(e.title || e.mediaTitle || '') + '"></label>') +
      '<label class="field"><span>YouTube link</span><input data-k="url" inputmode="url" value="' + esc(url) + '" placeholder="' + (e.media && e.media.kind === 'audio' ? 'using ' + esc(e.media.file) : '') + '"></label>' +
      (swap
        ? '<label class="field"><span>lyrics</span><textarea data-k="lyrics">' + esc(e.lyrics) + '</textarea></label>' +
          '<label class="check">lines on screen <select data-k="linesPerChunk" style="width:auto">' + [1, 2, 3, 4].map(function (n) { return '<option' + (n === (e.linesPerChunk || 2) ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select></label>'
        : '') +
      '<div class="buttons"></div>';
    var bar = $('.buttons', box);
    bar.appendChild(button('Save', function () {
      var body = { id: e.id };
      box.querySelectorAll('[data-k]').forEach(function (inp) { body[inp.dataset.k] = inp.value; });
      if (body.url === url) delete body.url;
      act('update', body).then(function () { delete editors[e.id]; toast('Saved.'); render(); });
    }, 'hot'));
    if (swap) bar.appendChild(button('Save as pairing', function () { act('savePairing', { id: e.id }).then(function () { toast('Saved as a pairing guests can pick.'); }); }));
    bar.appendChild(button('Close', function () { delete editors[e.id]; render(); }));
    return box;
  }

  function row(e, i, kind) {
    var li = document.createElement('li');
    var label = e.type === 'swap' ? 'swap' : e.media && e.media.kind === 'playlist' ? 'playlist' : 'karaoke';
    var status = kind === 'played' ? { done: 'sang', skipped: 'skipped', error: 'did not play' }[e.status] : '';
    var warn = e.error || e.warning;
    var loc = e.local && kind !== 'played' ? {
      waiting: 'download waiting',
      downloading: 'downloading' + (e.local.progress ? ' ' + e.local.progress + '%' : ''),
      ready: 'downloaded',
      failed: 'download failed',
    }[e.local.status] : '';
    if (e.local && e.local.status === 'failed' && kind !== 'played' && !warn) warn = e.local.error;
    li.innerHTML = '<div class="head"><span class="pos">' + (kind === 'played' ? '' : i + 1) + '</span><span class="grow"><span class="who">' + esc(e.singer) + '</span><span class="kind">' + label + (status ? ' · ' + status : '') + (loc ? ' · ' + loc : '') + (e.cutIn ? ' · cuts in after this video' : '') + '</span>' +
      '<span class="what">' + esc(Slop.songLine(e)) + '</span>' + (warn ? '<span class="warn">' + esc(warn) + '</span>' : '') + '</span></div>';
    var acts = document.createElement('div');
    acts.className = 'acts';
    if (kind === 'queue') {
      acts.appendChild(button('Up', function () { act('move', { id: e.id, dir: -1 }); }));
      acts.appendChild(button('Down', function () { act('move', { id: e.id, dir: 1 }); }));
      var cur = Slop.current(S);
      acts.appendChild(button(cur && cur.playlist ? 'After this video' : 'Make next', function () { act('cutIn', { id: e.id }); }));
      acts.appendChild(confirmButton('Play now', 'start:' + e.id, function () { act('start', { id: e.id }); }));
    } else {
      acts.appendChild(button('Queue again', function () { act('requeue', { id: e.id }); }));
    }
    acts.appendChild(button(editors[e.id] ? 'Editing' : 'Edit', function () {
      if (editors[e.id]) delete editors[e.id]; else editors[e.id] = editorFor(e);
      render();
    }));
    acts.appendChild(confirmButton('Remove', 'remove:' + e.id, function () { act('remove', { id: e.id }); }));
    li.appendChild(acts);
    if (editors[e.id]) li.appendChild(editors[e.id]);
    return li;
  }

  function fill(list, items, empty) {
    var ol = $(list);
    ol.innerHTML = '';
    if (!items.length) ol.innerHTML = '<li class="empty">' + empty + '</li>';
    items.forEach(function (li) { ol.appendChild(li); });
  }

  // drawing the page
  function render() {
    if (!S) return;
    renderNow();
    $('#auto').checked = S.settings.autoAdvance;
    if (document.activeElement !== $('#inter')) $('#inter').value = S.settings.intermissionSec;
    var q = Slop.queued(S);
    var played = S.entries.filter(function (e) { return e.status === 'done' || e.status === 'skipped' || e.status === 'error'; }).reverse();
    var cur = Slop.current(S);
    Object.keys(editors).forEach(function (k) { if (!S.entries.some(function (e) { return e.id === k; })) delete editors[k]; });
    var queueRows = q.map(function (e, i) { return row(e, i, 'queue'); });
    if (cur && editors[cur.id]) { var li = row(cur, -1, 'queue'); $('.pos', li).textContent = 'now'; queueRows.unshift(li); }
    fill('#queue', queueRows, 'Empty. Guests add songs from the QR code.');
    fill('#played', played.map(function (e) { return row(e, 0, 'played'); }), 'Nothing yet.');
    $('#clear-played').hidden = !played.length;
    var pr = S.pairings.map(function (p) {
      var li = document.createElement('li');
      li.innerHTML = '<div class="head"><span class="pos"></span><span class="grow"><span class="what">' + esc((p.lyricsFrom || '?') + ' to the music of ' + (p.musicFrom || '?')) + '</span></span></div>';
      var acts = document.createElement('div');
      acts.className = 'acts';
      acts.appendChild(confirmButton('Delete', 'del:' + p.id, function () { act('deletePairing', { id: p.id }); }));
      li.appendChild(acts);
      return li;
    });
    fill('#pairings', pr, 'None saved yet.');
  }

  $('#clear-played').addEventListener('click', function (ev) { confirmTap(ev.target, function () { act('clearPlayed'); }); });

  Slop.on('info', function (info) {
    INFO = info;
    document.querySelectorAll('[data-event]').forEach(function (n) { n.textContent = info.event[n.dataset.event] || ''; });
    document.querySelectorAll('[data-url]').forEach(function (n) { n.textContent = info.urls[n.dataset.url].replace(/^https?:\/\//, ''); });
    if (info.pinRequired && !localStorage.getItem('slop-pin')) $('#pin').hidden = false;
  });
  Slop.on('state', function (s) { S = s; render(); });
  Slop.on('status', function (st) { $('.conn').hidden = st === 'live'; });
  Slop.connect();
})();
