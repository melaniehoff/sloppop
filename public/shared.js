(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Shared = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  function chunkLyrics(text, perChunk) {
    var n = Math.max(1, Math.min(4, Number(perChunk) || 2));
    var stanzas = String(text || '').replace(/\r/g, '').split(/\n[ \t]*\n/);
    var out = [];
    stanzas.forEach(function (st) {
      var lines = st.split('\n').map(function (l) { return l.trim(); }).filter(function (l) {
        return l && !/^\[[^\]]*\]$/.test(l);
      });
      for (var i = 0; i < lines.length; i += n) out.push(lines.slice(i, i + n));
    });
    return out;
  }

  function parseYouTube(input) {
    var s = String(input || '').trim();
    if (!s) return null;
    if (/^[\w-]{11}$/.test(s)) return { videoId: s, listId: null };
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    var u;
    try { u = new URL(s); } catch (e) { return null; }
    var host = u.hostname.replace(/^(www|m|music)\./, '');
    var videoId = null;
    if (host === 'youtu.be') videoId = u.pathname.split('/')[1] || null;
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      videoId = u.searchParams.get('v');
      var m = u.pathname.match(/^\/(shorts|embed|live|v)\/([\w-]{11})/);
      if (m) videoId = m[2];
    } else return null;
    if (videoId && !/^[\w-]{11}$/.test(videoId)) videoId = null;
    var listId = u.searchParams.get('list');
    if (listId && (!/^[\w-]+$/.test(listId) || /^(RD|WL|LL)/.test(listId))) listId = null;
    if (!videoId && !listId) return null;
    return { videoId: videoId, listId: listId };
  }

  return { chunkLyrics: chunkLyrics, parseYouTube: parseYouTube };
});
