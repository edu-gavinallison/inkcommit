// The app in a real Chrome, with a real server: writing, undo, commits, filing, two tabs and a phone-size window.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { startApp } from '../../server/app.ts';

let chrome;
before(async () => {
  chrome = await chromium.launch({ channel: 'chrome' });
});
after(() => chrome?.close());

/** A server with its own data, and one browser that starts empty. */
async function open(t, { settings = {}, size = { width: 1100, height: 900 }, answer, seed } = {}) {
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'inkcommit-'));
  await fs.writeFile(
    path.join(data, 'settings.json'),
    JSON.stringify({ ai: false, git: false, subjects: ['Learning', 'Ideas'], ...settings }),
  );
  const run = () => async () => answer?.() ?? '{}';
  let app = await startApp({ port: 0, data, run });
  const { port } = app,
    context = await chrome.newContext({ viewport: size, hasTouch: true }),
    errors = [];
  if (seed) await context.addInitScript(seed);
  t.after(async () => {
    await context.close();
    await app?.stop();
    await fs.rm(data, { recursive: true, force: true });
    assert.deepEqual(errors, [], 'no errors on the page');
  });
  const tab = async () => {
    const p = await context.newPage();
    p.setDefaultTimeout(8000);
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(`http://localhost:${port}`);
    await p.locator('#title', { hasText: 'All notes' }).waitFor();
    return p;
  };
  return {
    data,
    tab,
    p: await tab(),
    url: `http://localhost:${port}`,
    stop: async () => {
      await app.stop();
      app = null;
    },
    start: async () => (app = await startApp({ port, data, run })),
  };
}
const until = async (f, what = 'never happened') => {
  for (let i = 0; i < 120; i++) {
    if (await f()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(what);
};
const line = async (p, y, x = 400) => {
  await p.mouse.move(x, y);
  await p.mouse.down();
  await p.mouse.move(x + 90, y + 14, { steps: 4 });
  await p.mouse.up();
};
/** Strokes on each page of each note, as saved on the device. */
const strokes = (p) =>
  p.evaluate(async () => {
    const db = await new Promise((ok) => {
      const r = indexedDB.open('inkcommit');
      r.onsuccess = () => ok(r.result);
    });
    const list = await new Promise((ok) => {
      const r = db.transaction('notes').objectStore('notes').getAll();
      r.onsuccess = () => ok(r.result);
    });
    db.close();
    return JSON.stringify(list.map((n) => n.note.pages.map((x) => x.strokes.length)).sort());
  });
const has = (p, want) => until(async () => (await strokes(p)) === want, `never became ${want}`);
const write = async (p) => {
  await p.click('#new');
  await p.locator('#bar .go').waitFor();
};
const back = (p) => p.click('.back-to');
const place = (p, name) => p.locator('#places button', { hasText: name }).first().click();
const reopen = async (p) => {
  await place(p, 'All notes');
  await p.locator('#main .paper').first().click();
  await p.locator('#bar .go').waitFor();
};
const commit = async (p, { title, message } = {}) => {
  await p.click('#bar .go');
  if (title) await p.fill('#commit [name=title]', title);
  if (message) await p.fill('#commit [name=message]', message);
  await p.click('#commit .go');
};
const options = async (p, name, item) => {
  await p.click(`[aria-label="Options for ${name}"]`);
  await p.locator('.menu button', { hasText: item }).click();
};
const toast = (p) => p.locator('#toast').innerText();
const answer = async (p, text) => {
  await p.fill('.ask input', text);
  await p.click('.ask .go');
};
/** A committed note, filed under Learning. */
const filed = async (p, title) => {
  await write(p);
  await line(p, 300);
  await commit(p, { title });
  await p.locator('.form .chip', { hasText: 'Learning' }).click();
  await p.locator('.form .go').click();
};

describe('the app', { concurrency: 4 }, () => {
  test('ink is saved while writing, and undo, redo and the keys work', async (t) => {
    const { p } = await open(t);
    await write(p);
    await line(p, 300);
    await line(p, 340);
    await has(p, '[[2]]');
    await p.keyboard.press('ControlOrMeta+z');
    await has(p, '[[1]]');
    await p.keyboard.press('ControlOrMeta+Shift+z');
    await has(p, '[[2]]');
    await p.reload();
    await p.locator('#main .paper').first().waitFor();
    assert.equal(await strokes(p), '[[2]]');
  });
  test('a page can be added and removed, and undo takes back just that', async (t) => {
    const { p } = await open(t);
    await write(p);
    await line(p, 300);
    await line(p, 340);
    await p.click('[aria-label="Add page"]');
    await has(p, '[[2,0]]');
    await p.click('[aria-label="Undo"]');
    await has(p, '[[2]]');
    await p.click('[aria-label="Redo"]');
    await has(p, '[[2,0]]');
    await line(p, 500);
    await has(p, '[[2,1]]');
    await p.click('[aria-label="Paper and more"]');
    await p.locator('.menu button', { hasText: 'Remove page 2' }).click();
    await has(p, '[[2]]');
    await p.click('[aria-label="Undo"]');
    await has(p, '[[2,1]]');
    await p.click('[aria-label="Undo"]');
    await has(p, '[[2,0]]');
  });
  test('one click on a counter counts once, also when its buttons are rebuilt', async (t) => {
    const { p } = await open(t);
    await write(p);
    await p.click('[aria-label="Insert"]');
    await p.locator('.menu button', { hasText: 'Neural network' }).click();
    const layers = p.locator('#quick .step', { hasText: 'Layers' }).locator('b');
    assert.equal(await layers.innerText(), '3');
    await p.click('[aria-label="More: Layers"]');
    await p.waitForTimeout(900); // longer than it takes to start repeating
    assert.equal(await layers.innerText(), '4');
  });
  test('a tap beside a picked object leaves no mark, even when it slides a little; a stroke stays', async (t) => {
    const { p } = await open(t);
    await write(p);
    await p.click('[aria-label="Insert"]');
    await p.locator('.menu button', { hasText: 'Table' }).click();
    const box = await p.locator('#quick').boundingBox(),
      middle = [box.x + box.width / 2, box.y + box.height + 70];
    for (const [dx, want] of [
      [0, '[[1]]'],
      [2, '[[1]]'],
      [60, '[[2]]'],
    ]) {
      if (dx) await p.touchscreen.tap(...middle); // pick it again
      await p.locator('#quick').waitFor();
      await p.mouse.move(950, 860);
      await p.mouse.down();
      await p.mouse.move(950 + dx, 860, { steps: 2 });
      await p.mouse.up();
      await p.locator('#quick').waitFor({ state: 'hidden' });
      await p.waitForTimeout(350); // saving, and a hand resting right after the pencil is ignored
      assert.equal(await strokes(p), want, `moved ${dx}`);
    }
  });
  test('new ink in To sort counts as not committed, and can be committed from there', async (t) => {
    const { p } = await open(t);
    await write(p);
    await line(p, 300);
    await commit(p, { title: 'Bridge' });
    await place(p, 'Not committed');
    assert.match(await p.locator('#main').innerText(), /Everything is committed/);
    await reopen(p);
    await line(p, 400);
    await back(p);
    await place(p, 'Not committed');
    await options(p, 'Bridge', 'Commit changes');
    await answer(p, 'Add a pillar');
    await until(async () => (await toast(p)) === 'Committed');
    assert.match(await p.locator('#main').innerText(), /Everything is committed/);
  });
  test('a copy of a committed note is committed too, and nothing new is never called a commit', async (t) => {
    const { p } = await open(t);
    await filed(p, 'Bridge');
    await place(p, 'All notes');
    await options(p, 'Bridge', 'Duplicate');
    await p.locator('[aria-label="Options for Bridge copy"]').waitFor();
    assert.doesNotMatch(await p.locator('#main').innerText(), /Not committed/);
    await reopen(p);
    await line(p, 400);
    await p.click('[aria-label="Undo"]');
    await commit(p, { message: 'My message' });
    await until(async () => /^Nothing has changed/.test(await toast(p)));
  });
  test('an older version can be restored, and its Undo ends when you write on', async (t) => {
    const { p } = await open(t);
    await write(p);
    await line(p, 300);
    await commit(p, { title: 'Bridge' });
    await reopen(p);
    await line(p, 340);
    await line(p, 380);
    await commit(p, { message: 'More' });
    const restore = async () => {
      await place(p, 'All notes');
      await options(p, 'Bridge', 'History');
      await p.locator('#history .commit', { hasText: 'First version' }).click();
      await p.locator('#history button', { hasText: 'Restore this version' }).click();
      await has(p, '[[1]]');
    };
    await restore();
    await p.locator('#toast button').click();
    await has(p, '[[3]]');
    await restore();
    await p.locator('#main .paper').first().click();
    assert.equal(await p.locator('#toast').isVisible(), false);
    await line(p, 440);
    await has(p, '[[2]]');
  });
  test('two tabs without the computer: a saved change shows in the other, and two changes are both kept', async (t) => {
    const { p: a, tab, stop, start, url } = await open(t);
    await write(a);
    await line(a, 300);
    await back(a);
    await until(async () => (await (await fetch(url + '/api/notes')).json()).notes[0]?.rev);
    const b = await tab();
    await stop();
    await b.bringToFront();
    await b.locator('#main .paper').first().click(); // open in both
    await b.locator('#bar .go').waitFor();
    await a.bringToFront();
    await reopen(a);
    await line(a, 340);
    await line(a, 380);
    await back(a);
    await has(a, '[[3]]');
    await a.close();
    await b.bringToFront();
    await line(b, 420);
    await back(b);
    await has(b, '[[2],[3]]');
    assert.match(await b.locator('#main').innerText(), /other version/);
    const theirs = b.locator('#main .card', { hasNotText: 'other version' }).locator('.paper');
    await theirs.click();
    await b.locator('#bar .go').waitFor();
    await line(b, 460);
    await back(b);
    await has(b, '[[2],[4]]'); // and it stays at two
    await start();
    await b.reload();
    await until(async () => (await (await fetch(url + '/api/notes')).json()).notes.length === 2);
  });
  test('two tabs closed right after writing: the ink of both is kept', async (t) => {
    const { p: a, tab, stop } = await open(t);
    await write(a);
    await line(a, 300);
    await back(a);
    await has(a, '[[1]]');
    const b = await tab();
    await stop();
    await b.bringToFront();
    await b.locator('#main .paper').first().click();
    await b.locator('#bar .go').waitFor();
    await a.bringToFront();
    await reopen(a);
    await line(a, 340);
    await line(a, 380);
    await back(a);
    await has(a, '[[3]]');
    await a.close();
    await b.bringToFront();
    await line(b, 420);
    await b.reload();
    await has(b, '[[2],[3]]');
    await b.reload();
    await b.locator('#main .paper').first().waitFor();
    assert.equal(await strokes(b), '[[2],[3]]'); // and it stays at two
  });
  test('a tab with an older copy of a note keeps both when it changes it', async (t) => {
    const { p: a, tab, stop } = await open(t);
    const b = await tab();
    await stop();
    const put = (p, title, change) =>
      p.evaluate(
        async ([title, change]) => {
          const { save } = await import('/store.js'),
            stamp = (n) => `0000000${n}-0000-4000-8000-000000000000`;
          window.mine ??= {
            id: stamp(9),
            state: 'draft',
            when: 1,
            note: {
              paper: 'lined',
              pages: [{ strokes: [{ tool: 'pen', color: '#000', size: 3, pts: [1, 2, 0.5, 30, 40, 0.5] }] }],
            },
          };
          Object.assign(window.mine, { title, stamp: stamp(change) });
          await save(window.mine);
        },
        [title, change],
      );
    await b.evaluate(() => (BroadcastChannel.prototype.postMessage = () => {})); // its news comes too late
    await put(b, 'new', 2);
    await put(a, 'old', 1);
    await put(a, 'changed', 3);
    const titles = await a.evaluate(async () =>
      (await (await import('/store.js')).all()).map((n) => n.title),
    );
    assert.deepEqual(titles.sort(), ['changed (other version)', 'new']);
  });
  test('a change saved in one tab is what the other goes on with', async (t) => {
    const { p: a, tab } = await open(t);
    const b = await tab();
    await a.bringToFront();
    await write(a);
    await line(a, 300);
    await back(a);
    await b.bringToFront();
    await b.locator('#main .paper').first().click();
    await line(b, 340);
    await back(b);
    await has(b, '[[2]]');
  });
  test('a broken copy of the settings on the device does not stop the app', async (t) => {
    const seed = () => localStorage.setItem('setup', '{"ai":false,"subjects":"Learning"}');
    const { p } = await open(t, { seed });
    await p.locator('#places button', { hasText: 'Learning' }).waitFor();
  });
  test('renaming, joining and removing can be undone, also for deleted notes', async (t) => {
    const { p } = await open(t);
    await filed(p, 'Bridge');
    await place(p, 'Learning');
    const sub = async (item) => {
      await p.click('#place');
      await p.locator('.menu button', { hasText: item }).click();
    };
    await sub('Rename');
    await answer(p, 'ideas');
    assert.match(await toast(p), /^Joined with Ideas/);
    assert.match(await p.locator('#main').innerText(), /Bridge/);
    await p.locator('#toast button').click();
    await p.locator('#title', { hasText: 'Learning' }).waitFor();
    assert.match(await p.locator('#main').innerText(), /Bridge/);
    await options(p, 'Bridge', 'Delete');
    await sub('Remove');
    await p.locator('#toast button').click();
    await place(p, 'Recently deleted');
    await options(p, 'Bridge', 'Put back');
    await place(p, 'Learning');
    assert.match(await p.locator('#main').innerText(), /Bridge/);
  });
  test('names are shown as text, never as part of the page', async (t) => {
    const { p } = await open(t);
    const bad = '<img src=x onerror="window.hit=1">';
    await filed(p, bad);
    await p.click('[aria-label="New project"]');
    await answer(p, bad);
    await place(p, 'All notes');
    assert.ok((await p.locator('#main').innerText()).includes(bad));
    assert.equal(await p.evaluate(() => window.hit), undefined);
  });
  test('Claude not being signed in is said in the app', async (t) => {
    const { p } = await open(t, {
      settings: { ai: true },
      answer: () => {
        throw new Error('Not logged in · Please run /login');
      },
    });
    t.mock.method(console, 'error', () => {});
    await write(p);
    await line(p, 300);
    await commit(p);
    await p.locator('.say', { hasText: 'isn’t signed in' }).waitFor();
  });
  test('a long title never covers the buttons beside it', async (t) => {
    const { p } = await open(t, { size: { width: 820, height: 1180 } });
    await write(p);
    await line(p, 300);
    await commit(p, { title: 'A long title about regression, matrices and everything around them' });
    await p.locator('.form').waitFor();
    await p.click('#show');
    await reopen(p);
    const [name, zoom] = await Promise.all(['#bar .name', '#zoom'].map((s) => p.locator(s).boundingBox()));
    assert.ok(name.x + name.width <= zoom.x);
  });
  test('a phone-size window: nothing is cut off', async (t) => {
    const { p } = await open(t, {
      size: { width: 390, height: 844 },
      settings: { subjects: ['Machine learning and statistics', 'Ideas'] },
    });
    const right = (s) => p.evaluate((x) => document.querySelector(x).getBoundingClientRect().right, s);
    await p.click('#show');
    await place(p, 'Machine learning');
    assert.ok((await right('#new')) <= 390);
    await write(p);
    await line(p, 300, 150);
    await p.locator('[aria-label="Insert"]').click();
    const tiles = await p
      .locator('.menu.grid button')
      .evaluateAll((l) => l.map((x) => x.getBoundingClientRect().right));
    assert.ok(tiles.length > 10 && tiles.every((x) => x <= 390));
    await p.mouse.click(5, 5);
    await commit(p, { title: 'Bridge' });
    await p.locator('.sort').waitFor();
    const at = () => p.evaluate(() => document.querySelector('.sort').scrollTop);
    await p.evaluate(() => document.querySelector('.sort').scrollTo(0, 5000));
    const was = await at();
    assert.ok(was > 100);
    await p.locator('.form .chip', { hasText: 'Ideas' }).click();
    assert.ok(Math.abs((await at()) - was) < 80, 'a tap on a subject does not jump to the top');
  });
});
