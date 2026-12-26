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
- **Filed with one tap.** After a commit, Claude can suggest a title, subject, project and tags, write the message for your newest commit, and suggest a new home when a note has changed. Nothing is filed, moved or renamed until you accept. Until then, a note without a title shows Claude's suggestion.
- **A real git repository.** Every commit you sync also becomes a commit in `data/git`, with page pictures and text, so you can use `git log` on your handwriting.
- **Yours.** Notes save on your device first, work offline, and sync to your own computer. No account.
- **Ask Claude to finish a drawing.** Draw the first few shapes, circle them with the lasso and say what you want: “make 10 of these, numbered 0 to 9”. You see the result on the page first and choose Keep, Keep and change, or Cancel. Keep and change puts it in your note and asks what should be different. What it draws are normal shapes, arrows and text that you can edit.
- **Images.** Add photos and screenshots, then write and highlight on top of them.

Also: a pressure-sensitive pen, highlighter, eraser, a lasso to move, copy, group, repeat or delete several things at once, typed text, arrows, shapes that straighten when you hold, charts, matrices, neural networks, your own templates and PDF sharing. With sorting on, you can search your handwriting.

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

Open http://localhost:4340. If another program uses that port, pick a different one: `PORT=4341 npm start`. Only one Inkcommit can use a data folder at a time.

Write with a pencil that your tablet supports, or with a mouse. The − and + in the bar change the size of the pen, highlighter or eraser, and the number between them opens a slider. Each note opens with the sizes you last used in it on that device, and a new note starts at 8. Fingers don't write: they move and zoom the page, and move or resize an object you picked. To pick one, tap it with a finger, or press and hold on its line. To pick several things, ink included, draw around them with the lasso. Group keeps them together: after that a tap picks all of them, until you choose Ungroup.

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
- Sorting never sends ink you haven't committed.
- Claude gets no tools and only sends back suggestions.
- When you turn sorting off or delete a note, nothing more of it is sent.

**Ask Claude** is separate. It works whether sorting is on or off, and only when you tap Send:

- It sends a picture of the things you circled, a list of them (kind, place, size, color and any typed text) and your request to Anthropic, through the same Claude Code command. This happens before a commit. When you ask for a change to a drawing, your earlier requests go along, and Claude's last answer if it didn't draw anything.
- Other writing on the page, the note's title and your other notes are not sent.
- Claude gets no tools. It answers with a list of steps from a fixed set, such as "repeat this 10 times". The app checks every step, does the layout itself, and refuses the whole answer if anything in it is off.
- Nothing is in your note until you tap Keep, and one Undo takes all of it back. Claude can add things, move what you circled, and adjust shapes and typed text. It can't redraw or resize your pen strokes, and it can't delete anything you drew. Right after Keep and change it can delete what it drew itself. When it lines up a shape that you wrote in, the writing moves along with it.
- Inkcommit doesn't store the request or the answer.

Without sorting you pick the subject yourself. Everything else works except tags, handwriting search and written commit messages. Repeat, the lasso, text and arrows never use Claude.

## How it works

- **Strokes are data.** A page is a list of strokes, each with points and pressure. Every stroke gets a fingerprint of its content. A commit lists the fingerprints on each page and stores only the strokes that earlier commits don't have. Two versions are compared the same way: a stroke with the same fingerprint hasn't changed.
- **The device comes first.** Each change is saved in the browser's IndexedDB, then sent to your computer. Every save has its own id, so a lost answer is recognised and nothing is saved twice.
- **Conflicts keep both.** If a note changes on two devices at once, you get both versions side by side.
- **Git is a copy.** The app keeps its own history. `data/git` is written from it, and nothing is read back or pushed anywhere.

## Where things are

| Path                 | What                                                                              |
| -------------------- | --------------------------------------------------------------------------------- |
| `data/notes`         | Every note, its page pictures and some earlier copies                             |
| `data/commits`       | Commits. Each holds only the ink that is new                                      |
| `data/commit-pages`  | Page pictures of each newest commit, and of commits that aren't in `data/git` yet |
| `data/images`        | Images you add. Copies of a note share them                                       |
| `data/extras.json`   | Your subjects, projects and templates                                             |
| `data/git`           | The git repository, one folder per project or subject                             |
| `data/settings.json` | Settings, listed below                                                            |

| Setting    | What it does                                                                |
| ---------- | --------------------------------------------------------------------------- |
| `ai`       | `true` turns sorting on, `false` turns it off, `null` asks in the app       |
| `model`    | The Claude model that reads pages and finishes drawings, such as `"sonnet"` |
| `git`      | `false` stops the copy in `data/git`                                        |
| `subjects` | The subjects you start with                                                 |
| `hosts`    | Other addresses the server may answer to, such as `["notes.lan"]`           |

Restart Inkcommit after editing the file.

`data` also holds a few small files the server keeps for itself: `mirror.json` (what is in `data/git` already), `server.lock` (which server is using the folder) and, if you use the pencil check, `pencil-check.jsonl`.

`data` is ignored by git. Back it up. Deleted notes are removed after 30 days, but stay in the history of `data/git`.

Filing and renaming a note add a commit to `data/git` too. A duplicated note doesn't get its older commits written again. A commit whose page pictures never reached your computer, such as over a very slow connection, is named in the next one instead. If the server reports `index.lock`, a `git` command was cut off: remove `data/git/.git/index.lock` once no `git` is running there, and the copy catches up.

## Development

`npm start` and `npm test` need nothing installed. To check formatting, the server's types and the app in a browser as well, you need Google Chrome:

```bash
npm install
npm run check
```

Use a data folder of its own while you work on the code, so your notes stay out of it:

```bash
INKCOMMIT_DATA=/tmp/inkcommit-dev PORT=4341 npm start
```

`CLAUDE_BIN` sets another `claude` command, such as a script that gives a fixed answer. After you change a file in `web`, go back to the library and reload. The page starts once with the old version, then loads the new one by itself.

| File                               | What                                                                          |
| ---------------------------------- | ----------------------------------------------------------------------------- |
| `server/app.ts`                    | The addresses the app talks to                                                |
| `server/store.ts`                  | Notes, commits and images on disk                                             |
| `server/reader.ts`                 | Sending pages to Claude                                                       |
| `server/ask.ts`                    | Ask Claude: the instructions and the request                                  |
| `server/mirror.ts`                 | The copy in `data/git`                                                        |
| `web/app.js`                       | The library, sorting and the writing screen                                   |
| `web/ink.js`                       | Drawing, zoom, picking and undo                                               |
| `web/objects.js`, `web/shapes.js`  | Charts, tables and shapes, and recognising drawn ones                         |
| `web/group.js`                     | Things picked together: the lasso, moving and repeating                       |
| `web/ask.js`, `web/plan.js`        | The Ask Claude box, and checking and laying out the answer                    |
| `web/commits.js`, `web/history.js` | Commits, comparing versions, and the history screen                           |
| `web/sync.js`, `web/store.js`      | Sending changes to the computer, and saving on the device                     |
| `test`                             | Tests for the server, sync and drawing. `test/browser` runs the app in Chrome |

## How this was built

I came up with Inkcommit on a cruise in the Caribbean. I was planning to take online courses in linear algebra and machine learning on my own. I wanted handwritten notes that would sync easily to my desktop computer, and older versions I could get back if I needed to redo a lesson.

I planned it in a few hours over a few days, and the first version I was happy with took about a day. Most of the code was written with Claude Code, which is why Claude is listed as a co-author on the commits. I tested it on my own iPad with an Apple Pencil and sent back what didn't work.

The hardest decision was whether Claude should file my notes by itself. I added an approval step, because the point of the app is to keep me organized. If Claude did all the filing, I could end up with a lot of notes and no idea where they were.

Getting drawn lines to snap straight on the iPad was harder than expected. A hand trembles a little while it holds the Pencil still, and the app counted that as part of the line, so it no longer looked straight. Now the app ignores the trembling at the end and checks whether the stroke is straight overall.

Separate AI reviewers also went through the project several times. One review found that ink could be lost with two tabs open. That is fixed and has its own tests.

Inkcommit was built privately and published as one first commit. Changes since then are in the history.

## License

[MIT](LICENSE)
