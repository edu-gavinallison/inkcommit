# Inkcommit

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
- **A real git repository.** Every synced commit is also written to `data/git` as page pictures and text, so you can use `git log` on your handwriting.
- **Yours.** Notes save on your device first, work offline, and sync to your own computer. No account.
- **Images.** Add photos and screenshots, then write and highlight on top of them.

Also: pressure-sensitive pen, highlighter and eraser, shapes that straighten when you hold, charts, matrices, neural networks, your own templates, handwriting search and PDF sharing.

![History: new ink in green, erased ink in red](docs/history.png)

| Write                                                    | Sort                                                            |
| -------------------------------------------------------- | --------------------------------------------------------------- |
| ![A page with a chart and highlighter](docs/writing.png) | ![Claude's suggested title, subject and tags](docs/sorting.png) |

The notes in the video and pictures are made up.

## Start

You need [Node.js](https://nodejs.org) 24 or newer, and git. There is nothing to install or build.

```bash
git clone https://github.com/edu-gavinallison/inkcommit.git
cd inkcommit
npm start
```

Open http://localhost:4340.

### On a tablet

The server listens on your own computer only, and it has **no login**. Anyone who can open it can read and change your notes, so never put it on the open internet. A private network such as [Tailscale](https://tailscale.com) works well, and gives you the HTTPS address that offline use needs:

```bash
tailscale serve --bg --https=8443 http://127.0.0.1:4340
```

Open that address in Safari on your iPad, then Share, Add to Home Screen. To use another private address, add its host name to `hosts` in `data/settings.json`.

## Sorting and privacy

Sorting is **off** until you turn it on. When it is on, pictures of the pages you commit are sent to Anthropic through the [Claude Code](https://claude.com/claude-code) command on your computer, using your own login and plan. Claude gets no tools and only sends back suggestions. Without it you pick the subject yourself, and everything else works except handwriting search and written commit messages.

## Where things are

| Path                 | What                                                             |
| -------------------- | ---------------------------------------------------------------- |
| `data/notes`         | Every note, its page pictures and some earlier copies            |
| `data/commits`       | Commits. Each holds only the ink that is new                     |
| `data/images`        | Images you add, each kept once                                   |
| `data/git`           | The git repository, one folder per project or subject            |
| `data/settings.json` | `ai`, `model`, `git`, `subjects`, `hosts`. Restart after editing |

`data` is ignored by git. Back it up. Deleted notes are removed after 30 days, but stay in the history of `data/git`.

If a note changes on two devices at once, both versions are kept. If you commit several times while offline, `data/git` gets one commit with all the messages; the app itself keeps every version.

## Tests

```bash
npm test
```

## License

MIT
