# Captains

Permanent agents that live at the top of your T3 Code sidebar. Each one has a job, a face, and its own crew of threads.

This fork of [SoulSniper-V2/captains](https://github.com/SoulSniper-V2/captains) adds [Pi tool views](#pi-scripts-tasks-and-questions), [Droid Workstreams rows and details](#droid-workstreams-rows) and optional [CodexBar subscription limits](#show-codexbar-limits-on-macos).

![T3 Code with six pixel captains at the top of the sidebar and a dithered planet behind the composer](media/window.webp)

> **Unofficial.** Captains is a custom frontend for [T3 Code](https://github.com/pingdotgg/t3code), made by [@be_arsh](https://x.com/be_arsh). It isn't affiliated with or endorsed by T3 Tools, Inc.

You don't fork the app. T3 Code has a menu item, **View → Use Custom Frontend…**, that loads your build of the interface into the app you already have. The app and its server keep updating like normal, and one click puts the original interface back.

## What you get

- **Captains.** Give an agent one job and pin it as a tile. The threads it starts stay under it.
- **A chief of staff.** Captains can give each other work and send back the result. Ask the chief for something, and it goes to whichever captain owns that job.
- **Ready-made captains.** Start from a chief of staff, bug fixer, reviewer or changelog writer, and change what you like.
- **Drag to hand off.** Drop any thread on a captain and it joins that captain's crew.
- **18 pixel faces.** They blink, and they light up while they work.
- **Hover for the news.** What a captain is doing right now, the last thing it said, and what its crew is up to.
- **Sections.** Group threads by hand, with an icon and a color. Running threads collect under Working, at the bottom of the sidebar.
- **Routines and a calendar.** Wake a captain on a schedule and see the week ahead.
- **A Customize panel.** Big tiles, small tiles or a list. Full, compact or one-line threads. Turn off what you don't want.

| | |
| --- | --- |
| ![Hovering a captain shows its last message and its threads](media/captains.webp) | ![Making a chief of staff: ready-made captains, face, color, name, job and routine](media/new-captain.webp) |

## Install

You need [T3 Code](https://t3.codes) on desktop. Paste this into any T3 Code thread, and your agent does the rest:

```text
Install Captains for me: https://github.com/edlsh/captains

Read install.sh first and tell me in a few lines what it does. Then run
it. It finds my T3 Code version by itself and takes a few minutes. When
it's done, give me the path it printed and the clicks that are left.
```

Or run it yourself:

```sh
curl -fsSL https://raw.githubusercontent.com/edlsh/captains/main/install.sh | bash
```

Then, in T3 Code:

1. Open **View → Use Custom Frontend…**
2. Paste the path the installer printed (normally `~/t3code-captains/dist`).
3. Choose **Trust and Use**.
4. For the dithered planet, pick **Moonlight** in **Settings → Appearance**.

It downloads the source of the T3 Code version you have, adds Captains and builds it into `~/t3code-captains`. If you don't have [Vite+](https://viteplus.dev/guide/), the tool T3 Code builds with, it keeps a private copy in `~/.captains` and leaves your shell alone. It also adds the Moonlight theme, unless you already have it.

**Read the code before you trust it.** A custom frontend runs with your desktop app's permissions: it can read your conversations and run commands. That goes for this one too. The frontend changes are in [`src`](src). The optional usage helper is in [`codexbar`](codexbar).

To go back, choose **View → Restore Bundled Frontend**.

### Versions

The sidebar supports v0.1.17 and newer. If a nightly changes the sidebar, the installer can fall back to an earlier build. Older versions may lack Pi or CodexBar support. On builds with HTTP quota sources, installation stops if either integration patch no longer fits.

I've only run the installer on macOS. On Linux, add your version: `curl -fsSL https://raw.githubusercontent.com/edlsh/captains/main/install.sh | bash -s -- 0.1.17`

### When T3 Code updates

The app updates itself. This frontend stays at the version you built, so run the installer again to catch up.

To remove this frontend, choose **View → Restore Bundled Frontend**, then remove `~/t3code-captains` and `~/.captains/edlsh`. If you installed the optional CodexBar helper, disconnect it as described below.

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

Each `browse` call says what it did, such as `Opened localhost:3000` or `Clicked "Save changes"`, inside scripts too. These labels leave out typed values, page scripts and everything in an address after the host. Opening a row still shows the full call.

When Pi asks several questions with `ask_user`, they come as one form. Without Captains, T3 Code asks them one at a time.

Pi's todo list shows in the thread details card, and model calls show inside scripts, when Pi has the `pi-t3` extension. The card hides tasks by default: turn on **Settings → Appearance → Thread details → Agent tasks**. With a recent `pi-t3` extension, expand `codemode` on your phone for a status strip and call timings, or a plain text summary on clients without image support. Captains shows the interactive nested calls instead.

## Droid Workstreams rows

In [Droid Workstreams](https://github.com/edlsh/t3-droid-workstreams) threads, a worker's tool calls look like Claude's and Codex's. Edits open as diffs, commands show their output and exit code, reads show the file, and searches list their matches. A script is one row that opens to its code, its calls and its output. Older threads get this too.

This needs T3 Code 0.1.18. Without Captains, T3 Code shows the same calls as plain text rows. Workers' thinking isn't shown either way, because T3 Code's server doesn't pass it on. Shared guest pages and threads on a linked computer keep the plain rows.

## Droid Workstreams details

In threads run by the [Droid Workstreams bridge](https://github.com/edlsh/t3-droid-workstreams), the thread details card shows the whole workstream:

- **Agents.** Each agent's current name, model and state. One that waits for you comes first, and **Answer** or **Review** takes you to its question or approval.
- **Stop.** The square stops one agent by sending `/stop` to the thread. T3 Code sends commands only between turns, so mid-turn it waits until the orchestrator is done.
- **Documents.** The workstream's shared files, with the ones an agent asked you to review on top.
- **Compact.** Next to **Context**, this summarizes the orchestrator's conversation to free up context. Mid-turn it also waits until the orchestrator is done, and the card says so.
- **Tasks, context and credits.** These follow **Agent tasks** and **Context window** in **Settings → Appearance → Thread details**, which are off by default. Without **Context window** there is no **Compact** button either, but you can still send `/compact`.

The timeline, the agents panel, the line above the composer and an open agent's heading show an agent's new name after a rename. If you rename the agent's thread in T3 Code yourself, your name stays.

When you pick **Plan** under **Autonomy**, the composer shows **Plan** next to the model. Without a default model in T3 Code's settings, new threads start with your last pick, so the label also tells you when a new thread starts in Plan.

Approvals name the agent that asks, and the provider gets the Droid icon. Names, models, waiting agents and documents come from a small status file the bridge writes on the machine it runs on. With an older bridge, the card shows what T3 Code knows by itself.

## Native glass look

On T3 Code 0.1.18, this frontend starts in a look of its own, called **Native glass**: panels of tinted glass over a soft landscape, in dark and light. It follows your Mac's appearance until you choose dark or light in **Settings → Appearance**.

You can pick any other theme there. This frontend remembers its own choice, so the theme you picked for T3 Code's bundled interface is still there when you go back to it. If you used Moonlight with an earlier build, pick it once more.

The sidebar is laid out differently too, in every theme:

- **Needs you.** An amber tray on top collects approvals, questions and failed threads, and says what each one waits for. A failed thread stays there until you settle it or it runs again. The tray is gone when nothing needs you.
- **Working stays at the bottom left.** It doesn't move when the list above scrolls, and your captains stand on it.
- **One line per thread:** title, project and time. A title that doesn't fit slides sideways when you point at it. Rest on a row for its branch, agent, model and machine.
- **Search** opens from the icon at the top. **+** at the bottom makes a captain or a section and opens **Customize sidebar**, where you can go back to full or compact rows.

The panels don't blur anything while you scroll. They show a picture that was blurred beforehand, which costs less to draw. With **Reduce transparency** on, they are solid.

Other versions of T3 Code keep its own look until this one is adapted to them.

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
