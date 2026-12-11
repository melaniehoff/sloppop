# Slop Pop Karaoke

A queue, projector screen and lyric-swap remote for Slop Pop, presented by Ime Soul at Hex House.

<p>
<img src="docs/phone-up-next.png" alt="Slop Pop phone page saying You're up next, under a pixelated Dancehall To The Core album cover" width="300">
<img src="docs/phone-queue.png" alt="Slop Pop add-a-song page on a phone showing 3 songs before yours, what's playing now, and a Watch on my phone button" width="300">
</p>

One small Node server holds the queue on the laptop. Everyone else uses a browser on the same Wi-Fi. There's nothing to install: Node 18 or newer is enough.

## Start it

Double-click `start.command`. It:

1. starts the server (leave that Terminal window open)
2. opens the projector in its own Chrome window, with sound allowed, so a reload never needs a click
3. opens the host page in your normal browser

Drag the projector window onto the projector display and press **F** for full screen.

Or by hand: `npm start` and open http://localhost:4848/screen

The first time, macOS may ask whether Node can accept incoming connections. Say **Allow**, or phones won't reach it.

## The four pages

| page | who | address |
|---|---|---|
| projector | the laptop's second screen | `/screen` |
| add a song | everyone, by QR code | `/` |
| lyric remote | whoever is singing a swap, or a helper | `/sing` |
| host | you or Ime | `/host` |

The Terminal window prints the real Wi-Fi addresses. The QR codes on the projector and the host page always point at the current address.

## How a turn works

- **Karaoke:** a guest pastes a YouTube karaoke link. The video plays as-is in the middle of the screen, with their name below it. A playlist link becomes one turn that plays through.
- **Lyric swap:** a guest pastes an instrumental link and the other song's lyrics (or taps Find lyrics, or picks a saved pairing). The video sits small on the left and the lyrics fill the rest, two lines at a time, with the next two dimmer underneath.
- **Moving the lyrics** never touches the music. Next and Back are on `/sing`, on the host page, and on the projector keyboard (arrow keys, Page Up/Down, Enter). A presentation clicker works too, because clickers send Page Up/Down.
- **When a turn ends**, the screen shows who's next with a countdown, then starts them. Turn that off under Flow on the host page to start each turn by hand.

## Host page

- **Pause, Skip, Restart, Intermission, Waiting screen** for whatever's on.
- **Next video** skips ahead inside a playlist.
- **Make next** moves a request to the front. While a playlist is on, it reads **After this video**: the swap plays when the current video ends, then the playlist picks up at the next video.
- **Edit** fixes names, links and lyric line breaks. Swaps get **Save as pairing**, which adds them to the guests' saved-pairings menu.
- **Played** keeps everything that's finished. Broken links land there with the reason and a **Queue again** button after you fix the link.
- Skip, Restart, Play now and Remove ask for a second tap.

## Lyrics

- A blank line starts a new section. Each section is cut into chunks of two lines (1 to 4, set per song).
- Lines in [square brackets] like `[Chorus]` are skipped.
- Fix line breaks live from `/sing` or the host page's Edit. The projector updates right away.
- Find lyrics searches LRCLIB, a free lyrics database, through the laptop, so guests' phones never contact it directly.

## Local audio

Drop mp3, m4a, wav, ogg or flac files into the `music` folder. They show up in the request form under "or a track on the laptop." Local tracks get the full-screen lyrics layout, since there's no video to show.

## Make it yours

Everything visual is in `public/theme.css`:

- colors at the top (`--magenta`, `--violet`, `--glow-white` …)
- fonts: MXWim Garamond for lyrics and titles, monor for names and labels
- `--waiting-image`: put a graphic in `public/graphics/` and set, for example, `--waiting-image: url("graphics/poster.png");` to put it behind the waiting screen. `--waiting-image-opacity` dims it.

Event wording (title, presenter, venue, date) is in `event.json`. Restart the server after changing it.

To require a PIN for host controls: `HOST_PIN=1234 npm start`. The host page asks for it once per device.

## If something goes wrong

- **A video won't play:** the screen says so and moves on. Some uploads block playing outside YouTube, so pick another upload of the same song. The request form often warns before it's even played.
- **A phone loses Wi-Fi:** nothing is lost. The page says "reconnecting" and catches up when it's back.
- **The projector window closes or reloads:** open `/screen` again (or rerun `start.command`). It resumes the same song at about the same spot.
- **The laptop restarts:** the queue, lyrics and pairings are saved in `data/state.json` and come back when the server starts.
- **No sound after a reload in a normal browser:** click the screen once. Browsers block sound until someone clicks. The `start.command` window doesn't have this problem.
- **Start the night fresh:** stop the server, delete `data/state.json`, start again.

## Event setup guide (Dec 10)

**Before people arrive**

1. Laptop and phones on the same Wi-Fi. Turn off the laptop's sleep and screen saver.
2. Plug in the projector. In System Settings → Displays, make it an extended display, not a mirror.
3. Double-click `start.command`. Drag the projector window over and press F.
4. Sound: laptop audio out to the PA. Play one song from the host page and set levels.
5. Scan the QR code with your own phone and add a test request. Remove it from the host page.
6. Open `/host` on your phone (the host page shows the address) so you can run the night from the floor.
7. Hand the lyric remote (`/sing`) to someone who's into it, or tell swap singers to scan the small QR code shown before their turn.

**During**

- Auto-advance runs the night. Step in from your phone to pause, skip or reorder.
- For a swap during a playlist, tap **After this video** on the swap.
- Set phones' auto-lock to a few minutes so the lyric remote stays awake.

**After**

- Saved pairings stay for next time. Clear the played list from the host page.
