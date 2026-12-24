# Inkcommit

[![Tests](https://github.com/edu-gavinallison/inkcommit/actions/workflows/test.yml/badge.svg)](https://github.com/edu-gavinallison/inkcommit/actions/workflows/test.yml)

Handwritten notes that work like git. Write with a pencil, commit, and one tap files it.

[![Watch the 77-second demo](docs/demo.png)](https://inkcommit.gavinallison.com)

[Watch the 77-second demo](https://inkcommit.gavinallison.com)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/library-dark.png">
  <img src="docs/library.png" alt="All notes, with subjects and projects in the sidebar">
</picture>

- **Commit ink.** Commit a note as often as you like. Every version is kept, and you can go back to any of them.
- **See what changed.** New ink is green, erased ink is red. Press Play to watch a note grow.
- **Filed with one tap.** After a commit, Claude can suggest a title, subject, project and tags, write the commit message, and suggest a new home when a note has changed. Nothing is filed, moved or renamed until you accept.
- **A real git repository.** Every commit you sync also becomes a commit in `data/git`, with page pictures and text, so you can use `git log` on your handwriting.
- **Yours.** Notes save on your device first, work offline, and sync to your own computer. No account.
- **Images.** Add photos and screenshots, then write and highlight on top of them.

Also: pressure-sensitive pen, highlighter and eraser, shapes that straighten when you hold, charts, matrices, neural networks, your own templates, handwriting search and PDF sharing.

![History: new ink in green, erased ink in red](docs/history.png)

| Write                                                    | Sort                                                            |
| -------------------------------------------------------- | --------------------------------------------------------------- |
| ![A page with a chart and highlighter](docs/writing.png) | ![Claude's suggested title, subject and tags](docs/sorting.png) |

The video is an animated demo. The notes in it and in the pictures are made up.

## Start

You need [Node.js](https://nodejs.org) 24 or newer, and git. The app has no dependencies, so there is nothing else to install or build.

```bash
git clone https://github.com/edu-gavinallison/inkcommit.git
cd inkcommit
npm start
```

Open http://localhost:4340. If that port is taken, use another one: `PORT=4341 npm start`.

Write with a pencil that your tablet supports, or with a mouse. Fingers only move and zoom the page.

### On a tablet

The server listens on your own computer only, and it has **no login**. Anyone who can open it can read and change your notes, so never put it on the open internet.

A private network such as [Tailscale](https://tailscale.com) works well, and gives you the HTTPS address that offline use needs:

1. Install Tailscale on your computer and your tablet, and sign in to the same account on both.
2. Start Inkcommit on the computer, then run this there. The first time, Tailscale may ask you to turn on HTTPS.

   ```bash
   tailscale serve --bg --https=8443 http://127.0.0.1:4340
   ```

3. It prints an address like `https://your-computer.your-network.ts.net:8443`. Open it in Safari on the iPad.
4. Tap Share, then Add to Home Screen.

You can write while the computer is off or asleep. Notes sync when it is awake and Inkcommit is running. To stop sharing, run `tailscale serve --https=8443 off`.

To use another private address, add its host name to `hosts` in `data/settings.json`.

## Sorting and privacy

Sorting is **off** until you turn it on. When it is on:

- Pictures of the pages you commit are sent to Anthropic through the [Claude Code](https://claude.com/claude-code) command on your computer, using your own login and plan. This includes the newest commit of every note you made before turning it on.
- The note's title and description, the text Claude read in it earlier, and your subject and project names go along.
- Ink you haven't committed is never sent.
- Claude gets no tools and only sends back suggestions.

Without sorting you pick the subject yourself. Everything else works except handwriting search and written commit messages.

## How it works

- **Strokes are data.** A page is a list of strokes, each with points and pressure. Every stroke gets a fingerprint of its content. A commit lists the fingerprints on each page and stores only the strokes that earlier commits don't have, which also makes comparing two versions quick.
- **The device comes first.** Each change is saved in the browser's IndexedDB, then sent to your computer. Every save has its own id, so a lost answer is recognised and nothing is saved twice.
- **Conflicts keep both.** If a note changes on two devices at once, you get both versions side by side.
- **Git is a copy.** The app keeps its own history. `data/git` is written from it, and nothing is read back or pushed anywhere.

## Where things are

| Path                 | What                                                   |
| -------------------- | ------------------------------------------------------ |
| `data/notes`         | Every note, its page pictures and some earlier copies  |
| `data/commits`       | Commits. Each holds only the ink that is new           |
| `data/commit-pages`  | Page pictures of commits, until they are in `data/git` |
| `data/images`        | Images you add, each kept once                         |
| `data/git`           | The git repository, one folder per project or subject  |
| `data/settings.json` | Settings, listed below                                 |

| Setting    | What it does                                                          |
| ---------- | --------------------------------------------------------------------- |
| `ai`       | `true` turns sorting on, `false` turns it off, `null` asks in the app |
| `model`    | The Claude model that reads pages, such as `"sonnet"`                 |
| `git`      | `false` stops the copy in `data/git`                                  |
| `subjects` | The subjects you start with                                           |
| `hosts`    | Other addresses the server may answer to, such as `["notes.lan"]`     |

Restart Inkcommit after editing the file.

`data` is ignored by git. Back it up. Deleted notes are removed after 30 days, but stay in the history of `data/git`.

Filing and renaming a note add a commit to `data/git` too. A duplicated note doesn't get its older commits written again.

## Development

`npm start` and `npm test` need nothing installed. To check formatting and types as well:

```bash
npm install
npm run check
```

## How this was built

I came up with Inkcommit, decided how it should work, and tested it on my own iPad with an Apple Pencil. Most of the code was written with Claude Code, which is why Claude is listed as a co-author on the commits.

Inkcommit was built privately and published as one first commit. Changes since then are in the history.

## License

[MIT](LICENSE)
