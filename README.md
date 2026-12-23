# Captains

Permanent agents that live at the top of your T3 Code sidebar. Each one has a job, a face, and its own crew of threads.

This fork of [SoulSniper-V2/captains](https://github.com/SoulSniper-V2/captains) adds [CodexBar subscription limits](#show-codexbar-limits-on-macos) to T3 Code’s Usage page. The quota helper is optional.

![T3 Code with six pixel captains at the top of the sidebar and a dithered planet behind the composer](media/window.webp)

> **Unofficial.** Captains is a custom frontend for [T3 Code](https://github.com/pingdotgg/t3code), made by [@be_arsh](https://x.com/be_arsh). It isn't affiliated with or endorsed by T3 Tools, Inc.

You don't fork the app. T3 Code has a menu item, **View → Use Custom Frontend…**, that loads your build of the interface into the app you already have. The app and its server keep updating like normal, and one click puts the original interface back.

## What you get

- **Captains.** Give an agent one job and pin it as a tile. The threads it starts stay under it.
- **Drag to hand off.** Drop any thread on a captain and it joins that captain's crew.
- **18 pixel faces.** They blink, and they light up while they work.
- **Hover for the news.** The last thing a captain said, and what its crew is doing.
- **Sections.** Group threads by hand, with an icon and a color. Running threads collect under Working.
- **Routines and a calendar.** Wake a captain on a schedule and see the week ahead.
- **A Customize panel.** Big tiles, small tiles or a list. Full, compact or one-line threads. Turn off what you don't want.

| | |
| --- | --- |
| ![Hovering a captain shows its last message and its threads](media/captains.webp) | ![Making a new captain: face, color, name and job](media/new-captain.webp) |

## Install

You need [T3 Code](https://t3.codes) on desktop, git, and [Vite+](https://viteplus.dev/guide/), the tool T3 Code builds with.

```sh
git clone https://github.com/edlsh/captains.git
cd captains
./install.sh
```

It finds your T3 Code version, downloads the matching source, adds Captains and builds it into `~/t3code-captains/dist`. It also adds the Moonlight theme, unless you already have it. That takes a few minutes the first time. Then, in T3 Code:

1. Open **View → Use Custom Frontend…**
2. Paste the path the script printed.
3. Choose **Trust and Use**.
4. For the dithered planet, pick **Moonlight** in **Settings → Appearance**.

Or paste this into a T3 Code thread:

```text
Install https://github.com/edlsh/captains for me. Read install.sh
first and tell me what it does, then run it and give me the folder to
paste into View → Use Custom Frontend.
```

**Read the code before you trust it.** A custom frontend runs with your desktop app's permissions: it can read your conversations and run commands. That goes for this one too. The frontend changes are in [`src`](src). The optional usage helper is in [`codexbar`](codexbar).

To go back, choose **View → Restore Bundled Frontend**.

### Versions

Checked against v0.1.17 and the nightlies from v0.1.18-nightly.20261219.6491 to v0.1.18-nightly.20261222.6600. If T3 Code changes the same lines, the script stops and gives you a prompt to paste into an agent.

I've only run the installer on macOS. On Linux, pass your version: `./install.sh 0.1.17`.

### When T3 Code updates

The app updates itself. This frontend stays at the version you built, so run it again to catch up:

```sh
git pull && ./install.sh
```

## Show CodexBar limits on macOS

Enable your providers in CodexBar and check that they report usage there. This requires a T3 build with HTTP quota sources and a CodexBar version that supports `codexbar dashboard`. After you build Captains, run this from the fork with T3 Code open and Node 24 or newer installed. Set `CAPTAINS_DIR` if you built the frontend outside `~/t3code-captains`.

```sh
node --experimental-import-meta-resolve codexbar/install.mjs --check
node --experimental-import-meta-resolve codexbar/install.mjs
```

Open **Usage → Limits**. When the selected environments include a CodexBar feed, it supplies all the bars. Enable additional providers in CodexBar. T3's model picker stays the same.

The bars keep T3’s colors where available. Other providers use CodexBar’s accent or its monochrome treatment. Click a bar for reset details. Providers without a quota appear below the bars. If you see **Unavailable in CodexBar**, check that provider’s sign-in there.

**Refresh limits** keeps the current bars visible while the readings update. The helper checks up to four providers at a time and reuses recent readings for 15 seconds. It refreshes the full dashboard at login and every three minutes while T3 is polling. Removing the source restores T3’s original view and reset credit controls.

The installer registers an HTTP quota source on the running local T3 server. A macOS LaunchAgent runs the helper on `127.0.0.1:59743`. T3 stores the access token. The helper keeps a digest for verification and saves the last dashboard’s quota rows in `~/Library/Caches/local.t3-codexbar/limits.json`. It ignores readings older than 20 minutes. The cache includes spend when available. Other clients connected to this T3 environment can see these readings.

To update the helper after pulling changes, run these commands from the fork.

```sh
cp codexbar/bridge.mjs codexbar/quotas.mjs "$HOME/Library/Application Support/Captains/CodexBar/"
launchctl kickstart -k "gui/$(id -u)/local.t3-codexbar"
```

To disconnect, remove **CodexBar** in **Settings → Providers → Usage providers**. Stop the helper and move its login item out of LaunchAgents.

```sh
launchctl bootout "gui/$(id -u)/local.t3-codexbar"
mv "$HOME/Library/LaunchAgents/local.t3-codexbar.plist" "$HOME/Library/Application Support/Captains/CodexBar/"
```

## Pi scripts, tasks and questions

In [Pi](https://pi.dev) threads, each codemode script is one row that opens to its code, its tool calls and its output. Start a script with a comment and the comment becomes the row's title.

When Pi asks several questions with `ask_user`, they come as one form. Without Captains, T3 Code asks them one at a time.

Pi's todo list shows in the thread details card, and model calls show inside scripts, when Pi has the `pi-t3` extension. The card hides tasks by default: turn on **Settings → Appearance → Thread details → Agent tasks**. Other T3 Code clients, such as the phone app, keep their usual view.

## The dithered planet

That's a theme called **Moonlight**. The installer adds it for you. It works without Captains too: to get only the theme, copy it over, then pick it in Settings → Appearance.

```sh
mkdir -p ~/.t3/userdata/themes && cp theme/moonlight.* ~/.t3/userdata/themes/
```

## Make it yours

`src/captains` is the whole feature. The faces are text grids in [`sprites.ts`](src/captains/sprites.ts), so drawing a new one takes a minute. Forks and pull requests are welcome.

Known gaps: the new text is English only, and it doesn't pass T3 Code's own lint rules for translation and styling.

## Thanks

To [Julius Marminge](https://github.com/juliusmarminge), who built [custom frontends](https://github.com/pingdotgg/t3code/pull/51214), and to Theo and everyone at T3 Tools for keeping T3 Code open source.

MIT. Captains is © 2026 SoulSniper-V2. It's built on T3 Code's source, © 2026 T3 Tools Inc., so both names are in the license. See [LICENSE](LICENSE). The license covers the code, not the T3 Code name or logo.
