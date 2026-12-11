# Slop Pop

Karaoke and lyric-swap web app for Ime Soul's night at Hex House, Dec 10 2026, 8pm. How it works is in README.md.

## Running it

- `node server.js` serves port 4848. Another session may already be running it: check with `lsof -i :4848` before starting a second copy.
- Pages: /screen.html (projector), /host.html, /request.html (guests), /sing.html (lyric remote), /design/index.html (look options).
- Directory URLs 404. Use the full file name, e.g. /design/index.html.

## Decisions so far

- The first song needs **Start now** on the host page. After that, songs advance on their own. Don't add auto-start.
- The projector is clickable, with remote buttons that appear when the pointer moves.
- Site text should be plain and short. Melanie picked lines to keep: "…so the original singer stays out of your way", "You're up!", "take me off the list", "Nobody yet.", "come find the mic", and the host helper lines.
- **Visual direction: option 7, "Mix: 2 + 3"**, on /design/index.html. It is option 2's chrome lyrics, singer name, "up next" starburst, "Various Artists Vol. Dec 10" line and phone layout, over option 3's slow slideshow of board photos. A chrome title card opens each song. Each guest's phone background is a tile that changes every time that guest sings, in this order: quilt, leopard, satin, wave, mattress, sun rug, beads, plaid, blanket, clips, then repeat (she dropped wax, cornroll, braids, bayo). It is built into the real pages through public/look.css and public/look.js, loaded last on screen.html, request.html and sing.html (not host). Images are in public/look/. The projector background crossfades through every board image (public/look/slides/, listed in look/slides.json, shuffled, 7s each); rebuild that folder from inspo-pixelated when images change. The covers rotate with the tiles: Dancehall to the Core, Deffa Heffa, Woye, Strategic Hair Styles (no Bayo, no braids-grid, cornroll or Yua). The phone counts songs from localStorage slop-mine entries that reach status done, and stores the count in slop-sung.

## Blocked videos

- lib/local-video.js downloads a YouTube video with yt-dlp (720p mp4) into cache/ when YouTube won't let it embed. It checks on add (YouTube API key, plus oEmbed 401/403) and again if the projector reports an error.
- A song whose download isn't done is skipped over and goes back in line one spot; it plays as soon as the file is ready. The projector plays cache files in a video element it adds inside #yt-frame. The host queue shows downloading / downloaded / download failed.
- Single videos only, not playlists. Needs yt-dlp and ffmpeg (both in /opt/homebrew/bin).
- Tested end to end 2026-12-10: blocked karaoke (3 min) downloads in about 8 seconds; the fake-failure path waits, downloads and comes back after a 5 second countdown. 41 of 50 "karaoke version" search results block embedding, so this path is the common one.
- A YouTube error for a song whose file is already downloaded is ignored, because it can only come from a projector tab still running old code. Reload any open projector after a server restart.

## Images

- Board originals are in inspo/ (from pinterest.com/sazonpackets/dancehall, 62 pins). They're source only and never get served.
- Every person's face must be pixelated with a blocky mosaic over the whole figure and a ragged edge. tools/pixelate.py writes inspo-pixelated/. It uses Vision masks in inspo-masks/ plus manual BOXES and SKIP lists, so check every new image by eye.
- tools/crops.py builds public/design/img/ (crops and mirrored 2×2 tiles) from inspo-pixelated only.

## Public address and phone features (2026-12-10)

- Public address: https://sloppop.hexhouse.studio, through an SSH reverse tunnel (tools/tunnel.sh, started by start.command) and nginx on a server. Server, tunnel and nginx details are in CLAUDE.local.md, which git ignores.
- nginx adds `X-Slop-Public: 1`. Public requests need HOST_PIN for host actions and can't reach /screen, /api/report or /music/. LAN and localhost need no PIN. HOST_PIN and PUBLIC_URL live in .env.
- nginx keeps a copy of /cache videos (slice 2m, 1 GB, 12h) so phones don't all pull them through the laptop's upload.
- Song search: /api/yt-search runs `yt-dlp --flat-playlist -J ytsearch8:` (no API quota, 15-minute cache). Results show under the Find on YouTube buttons like the lyric results; "Open YouTube instead" stays as a fallback.
- QR codes during songs: karaoke bar has the add-a-song QR with an "add a song / watch on your phone" caption; swap screen has add-a-song and lyric-remote QRs stacked bottom right (.song-qrs in screen.css, look.css untouched).
- Chrome allows 6 connections per site. Pages other than /screen drop their live connection after 15s hidden and reconnect when shown (client.js), so extra tabs don't starve the projector.
- Only one projector window at a time. A second /screen tab reports its own YouTube errors and bumps songs into the download path (seen 2026-12-10 while testing).
- Downloads prefer H.264 + AAC (`-S vcodec:h264,res:720,acodec:m4a`), because iPhone Safari can't play the AV1/VP9 files YouTube prefers. After replacing files in cache/, clear the server's nginx copy too (command in CLAUDE.local.md).
- On a guest's own turn (id in their slop-mine) the phone video starts by itself; "Hide the video" turns it off for that song. Other songs keep the "Watch on my phone" button.
- Projector QR codes are white on black (dark=%23fff&light=%23000); Apple Vision decodes them.
- selfPause action: the phone that queued the current song (owner match) can pause/resume it. Button on the guest page "mine" card and on the lyric remote.
- Guest form: manual YouTube link and lyrics textarea are folded in <details data-manual>. The lyrics one opens itself when lyrics search finds nothing.
- Lyric control: chunk and lyrics actions need the queuing phone's owner, or `host: true` (projector + host page, PIN rules apply). Other phones see the remote read-only.
- Cover rotation (look.js COVERS, advances each time that guest finishes a song): dancehall-cd, deffa-cd, woye-poster + cover-NN.jpg made from inspo-pixelated 18 38 29 04 22 15 76 56 48 72, plus quilt covers 14 57 60 61 (square center crops) spread through the list. No braids or hairstyle posters (braids-grid, cornroll, yua, strategic removed at Melanie's request).
- Watch on my phone: public/watch.js. Plays the current karaoke video muted (YouTube embed or /cache file), synced every 4s to /api/now (position + positionAt + server clock).

## hexhouse.studio address (live 2026-12-10 evening)

- https://sloppop.hexhouse.studio is the public address (Cloudflare A record, DNS only). PUBLIC_URL in .env points at it.
- nginx's acme module only issued the new cert after a second `systemctl reload nginx` (first try logged "Certificate not found").
- Changing networks can leave a stale tunnel listener on the server; public pages hang until it is killed (details in CLAUDE.local.md).

## Overnight test pass (2026-12-10)

- 64-check API suite + browser checks ran against an isolated copy on port 4949 (script kept at the scratchpad, not in repo). All pass after fixes.
- Fixed: a Range header past the end of a file crashed the server (ERR_OUT_OF_RANGE in sendFile), reachable from the public URL. Now 416, suffix ranges work.
- Fixed: chunk with a non-number index set the lyric position to NaN.
- Added process-level uncaughtException/unhandledRejection logging so one bad request can't take the server down.
- Fixed: long names overflowed the intermission screen; .next-name now shrinks and clamps to two lines.
- start.command now runs `caffeinate -di -w <node pid>`: on battery this Mac sleeps after 1 minute.
- Checked OK: HTML in names is escaped everywhere, owner ids never leave the server, path traversal blocked, restart keeps the queue and pages reconnect.

## Open

- Bug: refreshing the projector mid-song once broke the video ("The video link is broken."). Still not reproduced. A reload in a normal Chrome tab needs "click to start" (no autoplay flag) and then the song position froze; the real projector window has the autoplay flag. YouTube error 2 is that exact message; screen.js now retries once on error 2 (as it already did for 5) before reporting. Likely fixed, not proven.

## Rules

No comments in frontend code. Use the antislop-ui skill before CSS. No m-dashes in site text. Two sessions may be working here at once, so re-read a file right before editing it.

## Lyric remote modes (2026-12-11)

The lyric remote (sing page) has two modes, switched by the "Next button" / "Scroll" pair at the top, singer's phone only. Default is Next button (the original big Back/Next pad and Jump to list). Scroll mode shows the lyrics as a snap-scrolling list; the verse centered when scrolling stops is sent with the chunk action. The choice is saved per phone in localStorage `slop-remote-mode`. Front-end only, no server change.

## Code comments (2026-12-11)

Exception to the no-comments rule: Melanie asked for one-line section header comments in Slop Pop (server, JS and CSS files). Keep them, add one when a new top-level section appears, and add no other comments.
