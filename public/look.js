(function () {
  var TILES = ['quilt', 'leopard', 'satin', 'wave', 'mattress', 'sunrug', 'beads', 'plaid', 'blanket', 'clips'];
  var COVERS = ['dancehall-cd', 'cover-14', 'deffa-cd', 'woye-poster', 'cover-57', 'cover-18', 'cover-38', 'cover-60', 'cover-29', 'cover-04', 'cover-61', 'cover-22', 'cover-15', 'cover-76', 'cover-56', 'cover-48', 'cover-72'];
  var root = document.documentElement;
  var isScreen = document.body.classList.contains('screen');

  // phone backgrounds and album covers
  function sungCount(s) {
    var mine = JSON.parse(localStorage.getItem('slop-mine') || '[]');
    var done = JSON.parse(localStorage.getItem('slop-sung') || '[]');
    s.entries.forEach(function (e) {
      if ((e.status === 'done' || e.status === 'skipped') && mine.indexOf(e.id) !== -1 && done.indexOf(e.id) === -1) done.push(e.id);
    });
    localStorage.setItem('slop-sung', JSON.stringify(done.slice(-50)));
    return done.length;
  }

  function dressPhone(n) {
    root.style.setProperty('--tile', 'url(look/tile-' + TILES[n % TILES.length] + '.jpg)');
    var cover = document.querySelector('.look-cover');
    if (cover) cover.src = 'look/' + COVERS[n % COVERS.length] + '.jpg';
  }

  if (!isScreen) {
    dressPhone(JSON.parse(localStorage.getItem('slop-sung') || '[]').length);
    Slop.on('state', function (s) { dressPhone(sungCount(s)); });
    return;
  }

  var frames = document.querySelectorAll('.look-bg img');
  fetch('look/slides.json').then(function (r) { return r.json(); }).then(function (list) {
    var order = [];
    var shown = 0;
    function pick() {
      if (!order.length) order = list.slice().sort(function () { return Math.random() - 0.5; });
      return order.pop();
    }
    function advance() {
      var img = frames[shown % 2];
      var other = frames[(shown + 1) % 2];
      var src = pick();
      var pre = new Image();
      pre.onload = pre.onerror = function () {
        img.src = src;
        img.style.transition = 'none';
        img.classList.remove('on');
        void img.offsetWidth;
        img.style.transition = '';
        img.classList.add('on');
        other.classList.remove('on');
        shown++;
        setTimeout(advance, 7000);
      };
      pre.src = src;
    }
    advance();
  });

  var card = document.querySelector('.look-card');
  var burst = document.querySelector('.look-burst');
  var lastId;
  var hideTimer;

  // song cards
  function showCard(e) {
    var swap = e.type === 'swap';
    card.querySelector('.t').textContent = swap ? (e.lyricsFrom || 'Lyric swap') : (e.title || e.mediaTitle || 'Karaoke');
    card.querySelector('.s').textContent = swap ? 'to the music of ' + (e.musicFrom || e.mediaTitle || 'this track') : '';
    card.querySelector('.by').textContent = e.singer || '';
    card.hidden = false;
    card.classList.remove('out');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(function () {
      card.classList.add('out');
      hideTimer = setTimeout(function () { card.hidden = true; }, 700);
    }, 5000);
  }

  Slop.on('state', function (s) {
    var cur = Slop.current(s);
    var next = Slop.queued(s)[0];
    var id = cur && cur.status === 'playing' ? cur.id : null;
    if (lastId !== undefined && id && id !== lastId) showCard(cur);
    if (!id) { card.hidden = true; clearTimeout(hideTimer); }
    lastId = id;
    burst.querySelector('b').textContent = next ? next.singer : '';
    burst.hidden = !(cur && next && cur.type === 'swap');
  });

  Slop.on('info', function (info) {
    var ev = info.event || {};
    var vol = document.querySelector('.look-vol');
    if (vol) vol.textContent = 'Various Artists Vol. ' + (ev.date || '');
  });
})();
