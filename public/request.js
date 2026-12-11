(function () {
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = Slop.esc;
  var openManual = function (name) { var d = $('[data-manual="' + name + '"]'); if (d) { d.hidden = false; d.open = true; } };
  var form = $('#form');
  var msg = $('.msg', form);
  var mode = localStorage.getItem('slop-mode') || 'karaoke';

  // karaoke or lyric swap
  var S = null;

  var owner = localStorage.getItem('slop-owner');
  if (!owner) { owner = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('slop-owner', owner); }
  var mine = JSON.parse(localStorage.getItem('slop-mine') || '[]');
  function saveMine() { localStorage.setItem('slop-mine', JSON.stringify(mine.slice(-20))); }

  form.singer.value = localStorage.getItem('slop-name') || '';

  function setMode(m) {
    mode = m;
    localStorage.setItem('slop-mode', m);
    document.querySelectorAll('[data-mode]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.mode === m)); });
    document.querySelectorAll('[data-for]').forEach(function (d) { d.hidden = d.dataset.for !== m; });
    msg.textContent = '';
  }
  document.querySelectorAll('[data-mode]').forEach(function (b) { b.addEventListener('click', function () { setMode(b.dataset.mode); }); });
  setMode(mode);

  document.querySelectorAll('[data-search]').forEach(function (b) {
    b.addEventListener('click', function () {
      var swap = b.dataset.search === 'swap';
      var q = swap ? form.musicFrom.value : form.title.value;
      if (!q.trim()) { msg.textContent = swap ? 'Fill in "music from" first.' : 'Type the song first.'; return; }
      if (useLink(swap)) return;
      var query = q.trim() + ' karaoke';
      var list = $('[data-yt="' + (swap ? 'swap' : 'karaoke') + '"]');
      var input = swap ? form.swapUrl : form.url;
      var outside = '';
      var wire = function () { openManual(swap ? 'swapUrl' : 'url'); };
      list.innerHTML = '<li class="empty">looking…</li>';
      fetch('/api/yt-search?q=' + encodeURIComponent(query)).then(function (r) { return r.json(); }).then(function (j) {
        if (j.error) throw new Error(j.error);
        if (!j.results.length) { list.innerHTML = '<li class="empty">Nothing found. Try other words.</li>' + outside; wire(); return; }
        list.innerHTML = j.results.map(function (x, i) {
          var len = x.duration ? Math.floor(x.duration / 60) + ':' + String(x.duration % 60).padStart(2, '0') : '';
          return '<li><button type="button" class="yt" data-i="' + i + '"><img alt="" loading="lazy" src="https://i.ytimg.com/vi/' + encodeURIComponent(x.id) + '/mqdefault.jpg"><span>' + esc(x.title) + '<small>' + esc([x.channel, len].filter(Boolean).join(' · ')) + '</small></span></button></li>';
        }).join('');
        list.querySelectorAll('[data-i]').forEach(function (b) {
          b.addEventListener('click', function () {
            var x = j.results[Number(b.dataset.i)];
            input.value = 'https://www.youtube.com/watch?v=' + x.id;
            input.dispatchEvent(new Event('input'));
            list.innerHTML = '<li class="empty">Picked: ' + esc(x.title) + '</li>';
          });
        });
      }).catch(function (err) { list.innerHTML = '<li class="empty">' + esc(err.message || 'Search is not answering.') + '</li>' + outside; wire(); });
    });
  });

  // YouTube links and search
  function useLink(swap) {
    var field = swap ? form.musicFrom : form.title;
    var v = field.value.trim();
    if (!/^(https?:\/\/)?([\w-]+\.)?(youtube\.com|youtu\.be)\//i.test(v) || !Shared.parseYouTube(v)) return false;
    var input = swap ? form.swapUrl : form.url;
    input.value = v;
    input.dispatchEvent(new Event('input'));
    field.value = '';
    $('[data-yt="' + (swap ? 'swap' : 'karaoke') + '"]').innerHTML = '<li class="empty">Got your YouTube link.</li>';
    return true;
  }
  form.title.addEventListener('input', function () { useLink(false); });
  form.musicFrom.addEventListener('input', function () { useLink(true); });

  function checkUrl(input, out, allowList) {
    var v = input.value.trim();
    var y = v ? Shared.parseYouTube(v) : null;
    var box = $('.check', form);
    if (allowList) box.hidden = !(y && y.videoId && y.listId);
    if (!v) { out.textContent = ''; return y; }
    if (!y) out.textContent = 'That does not look like a YouTube link yet.';
    else if (!allowList && !y.videoId) out.textContent = 'Use a single video for a swap, not a playlist.';
    else if (allowList && y.listId && !y.videoId) out.textContent = 'This queues the whole playlist as one turn.';
    else out.textContent = '';
    return y;
  }
  form.url.addEventListener('input', function () { checkUrl(form.url, $('[data-urlcheck]'), true); });
  form.swapUrl.addEventListener('input', function () { checkUrl(form.swapUrl, $('[data-swapcheck]'), false); });

  form.pairingId.addEventListener('change', function () { $('[data-own]').hidden = Boolean(form.pairingId.value); });

  $('[data-lyrics]').addEventListener('click', function () {
    var q = form.lyricsFrom.value.trim();
    var list = $('[data-results]');
    if (!q) { msg.textContent = 'Fill in "lyrics from" first.'; return; }
    list.innerHTML = '<li class="empty">looking…</li>';
    fetch('/api/lyrics-search?q=' + encodeURIComponent(q)).then(function (r) { return r.json(); }).then(function (j) {
      if (j.error) throw new Error(j.error);
      if (!j.results.length) { openManual('lyrics'); list.innerHTML = '<li class="empty">Nothing found. Paste the lyrics in below.</li>'; return; }
      list.innerHTML = j.results.map(function (x, i) {
        return '<li><button type="button" data-i="' + i + '">' + esc(x.track) + '<small>' + esc(x.artist) + '</small></button></li>';
      }).join('');
      list.querySelectorAll('button').forEach(function (b) {
        b.addEventListener('click', function () {
          var x = j.results[Number(b.dataset.i)];
          form.lyrics.value = x.lyrics;
          if (!form.lyricsFrom.value.includes(x.track)) form.lyricsFrom.value = x.track + ', ' + x.artist;
          list.innerHTML = '<li class="empty">Lyrics added: ' + esc(x.track + ', ' + x.artist) + '</li>';
        });
      });
    }).catch(function (err) { openManual('lyrics'); list.innerHTML = '<li class="empty">' + esc(err.message || 'Lyrics search is not answering.') + ' Paste them in below.</li>'; });
  });

  fetch('/api/music').then(function (r) { return r.json(); }).then(function (j) {
    if (!j.files.length) return;
    $('[data-files]').hidden = false;
    form.file.innerHTML = '<option value="">none</option>' + j.files.map(function (f) { return '<option>' + esc(f) + '</option>'; }).join('');
  }).catch(function () {});

  // gold ready button and submitting
  function isReady() {
    if (mode === 'karaoke') return Boolean(Shared.parseYouTube(form.url.value.trim()));
    if (form.pairingId.value) return true;
    var music = form.file.value || Shared.parseYouTube(form.swapUrl.value.trim());
    return Boolean(music && form.lyrics.value.trim());
  }
  setInterval(function () { $('.submit', form).classList.toggle('ready', isReady()); }, 300);

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    msg.textContent = '';
    var singer = form.singer.value.trim();
    if (!singer) { msg.textContent = 'Add your name.'; return; }
    localStorage.setItem('slop-name', singer);
    var body = { singer: singer, owner: owner, type: mode };
    if (mode === 'karaoke') {
      body.url = form.url.value.trim();
      body.title = form.title.value.trim();
      body.wholePlaylist = form.wholePlaylist.checked;
      if (!body.url) { msg.textContent = 'Find your song on YouTube and pick one, or paste a link.'; return; }
    } else if (form.pairingId.value) {
      body.pairingId = form.pairingId.value;
    } else {
      body.url = form.swapUrl.value.trim();
      body.file = form.file.value;
      body.lyricsFrom = form.lyricsFrom.value.trim();
      body.musicFrom = form.musicFrom.value.trim();
      body.lyrics = form.lyrics.value;
      if (!body.url && !body.file) { msg.textContent = 'Add a link to the music you want to sing over.'; return; }
      if (!body.lyrics.trim()) { openManual('lyrics'); msg.textContent = 'Find the lyrics, or paste them in.'; return; }
    }
    var btn = $('.submit', form);
    btn.disabled = true;
    Slop.api('add', body).then(function (j) {
      mine.push(j.id);
      saveMine();
      renderMine();
      form.file.value = '';
      ['url', 'title', 'swapUrl', 'lyricsFrom', 'musicFrom', 'lyrics'].forEach(function (k) { form[k].value = ''; });
      form.wholePlaylist.checked = false;
      form.pairingId.value = '';
      $('[data-own]').hidden = false;
      $('[data-urlcheck]').textContent = '';
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }).catch(function (err) { msg.textContent = err.message; }).then(function () { btn.disabled = false; });
  });

  // my songs and the queue
  function renderMine() {
    var box = $('#mine');
    if (!S) return;
    var q = Slop.queued(S);
    var cur = Slop.current(S);
    var html = '';
    mine.forEach(function (id) {
      var e = S.entries.find(function (x) { return x.id === id; });
      if (!e || (e.status !== 'queued' && e.status !== 'playing')) return;
      var line;
      if (e.status === 'playing') line = "You're up!";
      else {
        var ahead = q.indexOf(e) + (cur ? 1 : 0);
        line = ahead === 0 ? 'You are next.' : ahead === 1 ? '1 song before yours.' : ahead + ' songs before yours.';
      }
      html += '<div class="mine"><p class="big">' + esc(line) + '</p><p class="what">' + esc(e.singer) + ' · ' + esc(Slop.songLine(e)) + '</p>' +
        (e.warning ? '<p class="hint warn">' + esc(e.warning) + '</p>' : '') +
        (e.type === 'swap' && (e.status === 'playing' || q.indexOf(e) === 0) ? '<a class="btn remote-link" href="sing.html">Open the lyric remote</a>' : '') +
        (e.status === 'playing' && (S.phase === 'playing' || S.phase === 'paused') ? '<button type="button" data-selfpause="' + (S.phase === 'playing' ? '1' : '') + '">' + (S.phase === 'playing' ? 'Pause my song' : 'Keep going') + '</button>' : '') +
        (e.status === 'queued' ? '<button type="button" class="ghost" data-withdraw="' + e.id + '">take me off the list</button>' : '') + '</div>';
    });
    box.innerHTML = html;
    box.querySelectorAll('[data-selfpause]').forEach(function (b) {
      b.addEventListener('click', function () {
        b.disabled = true;
        Slop.api('selfPause', { owner: owner, pause: Boolean(b.dataset.selfpause) }).catch(function (err) { msg.textContent = err.message; b.disabled = false; });
      });
    });
    box.querySelectorAll('[data-withdraw]').forEach(function (b) {
      b.addEventListener('click', function () {
        Slop.api('withdraw', { id: b.dataset.withdraw, owner: owner }).catch(function (err) { msg.textContent = err.message; });
      });
    });
  }

  function renderQueue() {
    var cur = Slop.current(S);
    var q = Slop.queued(S);
    var rows = [];
    if (cur) rows.push('<li class="now"><span class="pos">now</span><span class="grow"><span class="who">' + esc(cur.singer) + '</span><span class="what">' + esc(Slop.songLine(cur)) + '</span></span></li>');
    q.forEach(function (e, i) {
      rows.push('<li><span class="pos">' + (i + 1) + '</span><span class="grow"><span class="who">' + esc(e.singer) + '</span><span class="what">' + esc(Slop.songLine(e)) + '</span></span></li>');
    });
    $('#queue').innerHTML = rows.join('') || '<li class="empty">Nobody yet.</li>';
  }

  function renderPairings() {
    var box = $('[data-pairings]');
    var keep = form.pairingId.value;
    box.hidden = !S.pairings.length;
    form.pairingId.innerHTML = '<option value="">make my own</option>' + S.pairings.map(function (p) {
      return '<option value="' + p.id + '">' + esc((p.lyricsFrom || '?') + ' to the music of ' + (p.musicFrom || '?')) + '</option>';
    }).join('');
    form.pairingId.value = S.pairings.some(function (p) { return p.id === keep; }) ? keep : '';
    $('[data-own]').hidden = Boolean(form.pairingId.value);
  }

  Slop.on('info', function (info) {
    document.querySelectorAll('[data-event]').forEach(function (n) { n.textContent = info.event[n.dataset.event] || ''; });
  });
  Slop.on('state', function (s) { S = s; renderMine(); renderQueue(); renderPairings(); });
  Slop.on('status', function (st) { $('.conn').hidden = st === 'live'; });
  Slop.connect();
})();
