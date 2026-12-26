// Lasso, repeat, typed text and Ask Claude in a real Chrome. Claude is a function here, so nothing is sent anywhere.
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

async function open(t, { size = { width: 1100, height: 900 }, answer, askLimit } = {}) {
  const data = await fs.mkdtemp(path.join(os.tmpdir(), 'inkcommit-')),
    asked = [];
  await fs.writeFile(
    path.join(data, 'settings.json'),
    JSON.stringify({ ai: false, git: false, subjects: ['Learning'] }),
  );
  const app = await startApp({
      port: 0,
      data,
      askLimit,
      run: () => async (prompt, pages, stop) => {
        asked.push({ prompt, pages });
        return answer(prompt, stop, asked.length);
      },
    }),
    context = await chrome.newContext({ viewport: size, hasTouch: true }),
    errors = [];
  let up = true;
  const stop = async () => {
    if (up) await app.stop();
    up = false;
  };
  t.after(async () => {
    await context.close();
    await stop();
    await fs.rm(data, { recursive: true, force: true });
    assert.deepEqual(errors, [], 'no errors on the page');
  });
  const p = await context.newPage();
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`http://localhost:${app.port}`);
  await p.locator('#title', { hasText: 'All notes' }).waitFor();
  await p.click('#new');
  await p.locator('#bar .go').waitFor();
  return { p, asked, stop };
}
const until = async (f, what = 'never happened') => {
  for (let i = 0; i < 120; i++) {
    if (await f()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.fail(what);
};
/** The strokes of the only note, page by page, as saved on the device. */
const saved = (p) =>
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
    return list[0]?.note.pages.map((x) => x.strokes) ?? [[]];
  });
const first = async (p) => (await saved(p))[0],
  has = (p, n) => until(async () => (await first(p)).length === n, `never became ${n} things`);
const ring = async (p, x, y, r, hold = true) => {
  await p.mouse.move(x + r, y);
  await p.mouse.down();
  for (let i = 1; i <= 40; i++)
    await p.mouse.move(x + r * Math.cos((i / 40) * 6.283), y + r * Math.sin((i / 40) * 6.283));
  if (hold) await p.waitForTimeout(620);
  await p.mouse.up();
};
const around = async (p, x0, y0, x1, y1) => {
  await p.click('[aria-label="Lasso"]');
  await p.mouse.move(x0, y0);
  await p.mouse.down();
  for (const q of [
    [x1, y0],
    [x1, y1],
    [x0, y1],
    [x0, y0 + 5],
  ])
    await p.mouse.move(...q, { steps: 5 });
  await p.mouse.up();
  await p.locator('#quick', { hasText: 'Ask Claude' }).waitFor();
};
const circles = (l) => l.filter((s) => s.kind === 'ellipse').sort((a, b) => a.x - b.x),
  gaps = (l) => l.slice(1).map((s, i) => s.x + s.w / 2 - l[i].x - l[i].w / 2);
const send = async (p, text) => {
  await p.locator('#quick button', { hasText: 'Ask Claude' }).click();
  await p.fill('#panel textarea', text);
  await p.locator('#panel .go', { hasText: 'Send' }).click();
};
const press = (p, name) => p.locator('#panel button', { hasText: name }).click();
const FIVE = JSON.stringify({
  say: 'Five circles, numbered.',
  steps: [
    { do: 'repeat', start: ['i1', 'i2'], count: 5, name: 'r' },
    { do: 'text', at: 'r', place: 'inside', texts: ['1', '2', '3', '4', '5'] },
  ],
});
const two = async (p) => {
  await ring(p, 200, 400, 40);
  await ring(p, 320, 404, 42);
  await has(p, 2);
  await around(p, 120, 320, 400, 480);
};

describe('several things at once, and Claude', { concurrency: 4 }, () => {
  test('a lasso picks shapes and ink; moving, copying and deleting them is one undo each', async (t) => {
    const { p } = await open(t);
    await ring(p, 200, 400, 40);
    await ring(p, 200, 400, 12, false); // ink inside
    await ring(p, 700, 400, 40); // not picked
    await around(p, 120, 320, 300, 480);
    const was = await first(p);
    await p.mouse.move(200, 400);
    await p.mouse.down();
    await p.mouse.move(300, 450, { steps: 6 });
    await p.mouse.up();
    await until(async () => (await first(p))[0].x !== was[0].x);
    const now = await first(p),
      dx = now[0].x - was[0].x;
    assert.ok(dx > 90 && dx < 105);
    assert.ok(Math.abs(now[1].pts[0] - was[1].pts[0] - dx) < 0.11);
    assert.deepEqual(now[2], was[2]);
    await p.click('#bar [aria-label="Undo"]');
    await until(async () => JSON.stringify(await first(p)) === JSON.stringify(was));
    await p.click('#bar [aria-label="Redo"]');
    await until(async () => JSON.stringify(await first(p)) === JSON.stringify(now));
    await p.click('#quick [aria-label="Duplicate"]');
    await has(p, 5);
    await p.click('#bar [aria-label="Undo"]');
    await has(p, 3);
    await around(p, 220, 370, 400, 530);
    await p.keyboard.press('Delete');
    await has(p, 1);
    await p.click('#bar [aria-label="Undo"]');
    await until(async () => JSON.stringify(await first(p)) === JSON.stringify(now), 'the same order again');
  });
  test('repeat evenly works without the computer, and only Keep changes the note', async (t) => {
    const { p, stop } = await open(t);
    await ring(p, 120, 400, 36);
    await has(p, 1);
    await stop();
    await around(p, 50, 330, 200, 470);
    await p.locator('#quick button', { hasText: 'Repeat' }).click();
    for (let i = 0; i < 4; i++) await p.click('[aria-label="More: How many"]');
    await p.locator('#panel button', { hasText: 'Fill the page' }).click();
    await p.waitForTimeout(300);
    assert.equal((await first(p)).length, 1, 'still a preview');
    await press(p, 'Cancel');
    assert.equal((await first(p)).length, 1);
    await p.locator('#quick button', { hasText: 'Repeat' }).click();
    for (let i = 0; i < 4; i++) await p.click('[aria-label="More: How many"]');
    await p.locator('#panel button', { hasText: 'Fill the page' }).click();
    await press(p, /^Keep$/);
    await has(p, 7);
    const l = circles(await first(p)),
      g = gaps(l);
    assert.ok(g.every((x) => Math.abs(x - g[0]) < 1e-6));
    assert.ok(Math.abs(l.at(-1).x + l.at(-1).w - 1060) < 1e-6);
    await p.click('#bar [aria-label="Undo"]');
    await has(p, 1);
  });
  test('the eraser takes a number Claude typed, leaves the circle, and one undo brings it back', async (t) => {
    const { p } = await open(t, { answer: () => FIVE });
    await two(p);
    await send(p, 'make five, numbered');
    await press(p, /^Keep$/);
    await has(p, 10);
    const was = await first(p),
      [a, b] = circles(was).map((s) => s.x + s.w / 2),
      n = was.find((s) => s.kind === 'text' && s.o.s === '3'),
      x = 200 + ((n.x + n.w / 2 - a) * 120) / (b - a);
    await p.click('[aria-label="Eraser"]');
    await p.mouse.move(x, 402);
    await p.mouse.down();
    await p.mouse.move(x + 4, 402, { steps: 3 });
    await p.mouse.up();
    await has(p, 9);
    assert.deepEqual(
      await first(p),
      was.filter((s) => s.id !== n.id),
    );
    await p.click('#bar [aria-label="Undo"]');
    await until(async () => JSON.stringify(await first(p)) === JSON.stringify(was), 'the number is back');
  });
  test('typed text is placed, edited, resized, colored, and still there after a reload', async (t) => {
    const { p } = await open(t);
    await p.click('[aria-label="Insert"]');
    await p.locator('.menu.grid button', { hasText: /^Text$/ }).click();
    await p.fill('.ask textarea', 'Hello');
    await p.click('.ask .go');
    await has(p, 1);
    await p.locator('#quick button', { hasText: 'Edit text' }).click();
    await p.fill('.ask textarea', 'Hello <b>you</b>\nand me');
    await p.keyboard.press('Backspace'); // typing never deletes the object
    await p.click('.ask .go');
    await p.click('[aria-label="More: Text size"]');
    await p.click('#quick [aria-label="Red"]');
    await until(async () => (await first(p))[0].color === '#cf3350');
    const [s] = await first(p);
    assert.equal(s.o.s, 'Hello <b>you</b>\nand m');
    assert.ok(Math.abs(s.h - 32 * 2 * 1.25) < 1e-6);
    await p.reload();
    await p.locator('#main .paper').first().click();
    await p.locator('#bar .go').waitFor();
    assert.deepEqual((await first(p))[0], s);
  });
  test('a line becomes an arrow, and a shape gets a color inside', async (t) => {
    const { p } = await open(t);
    await p.mouse.move(300, 500);
    await p.mouse.down();
    await p.mouse.move(500, 500, { steps: 10 });
    await p.waitForTimeout(620);
    await p.mouse.up();
    await p.locator('#quick button', { hasText: /^Arrow$/ }).click();
    await until(async () => (await first(p))[0]?.o.ends === 'one');
    await ring(p, 200, 700, 40);
    await p.click('#quick [aria-label="Fill"]');
    await p.locator('.menu button', { hasText: 'Yellow' }).click();
    await until(async () => (await first(p))[1]?.fill === '#ffe033');
  });
  test('Claude finishes the drawing: a preview first, then one undo takes all of it back', async (t) => {
    const { p, asked } = await open(t, { answer: () => FIVE });
    await ring(p, 700, 700, 30, false); // ink elsewhere on the page
    await ring(p, 200, 400, 40);
    await ring(p, 320, 404, 42);
    await has(p, 3);
    await around(p, 120, 320, 400, 480);
    const was = JSON.stringify(await first(p));
    await send(p, 'make five, numbered');
    await p.locator('#panel', { hasText: 'Five circles, numbered.' }).waitFor();
    // Only what was circled was sent.
    assert.equal(asked.length, 1);
    assert.match(asked[0].prompt, /make five, numbered/);
    assert.equal((asked[0].prompt.match(/"kind"/g) ?? []).length, 2);
    await p.mouse.move(600, 600); // the pen waits for an answer
    await p.mouse.down();
    await p.mouse.move(700, 640, { steps: 4 });
    await p.mouse.up();
    await p.waitForTimeout(300);
    assert.equal(JSON.stringify(await first(p)), was, 'nothing is in the note yet');
    await press(p, /^Keep$/);
    await has(p, 11);
    const g = gaps(circles(await first(p)));
    assert.equal(g.length, 4);
    assert.ok(g.every((x) => Math.abs(x - g[0]) < 1e-6));
    await p.click('#bar [aria-label="Undo"]');
    await until(async () => JSON.stringify(await first(p)) === was, 'back to exactly what it was');
    await p.click('#bar [aria-label="Redo"]');
    await has(p, 11);
    // It is part of the note like anything else: commit, and look at it in history.
    await p.click('#bar .go');
    await p.fill('#commit [name=title]', 'Row');
    await p.click('#commit .go');
    await p.locator('.form').waitFor();
    await p.locator('#places button', { hasText: 'All notes' }).click();
    await p.click('[aria-label="Options for Row"]');
    await p.locator('.menu button', { hasText: 'History' }).click();
    await p.locator('#history .commit').first().waitFor();
  });
  test('an arrow straight down can be repeated ten times', async (t) => {
    const { p } = await open(t);
    await p.mouse.move(200, 400);
    await p.mouse.down();
    await p.mouse.move(200, 500, { steps: 10 });
    await p.waitForTimeout(620);
    await p.mouse.up();
    await p.locator('#quick button', { hasText: /^Arrow$/ }).click();
    await around(p, 140, 340, 260, 560);
    await p.locator('#quick button', { hasText: 'Repeat' }).click();
    for (let i = 0; i < 7; i++) await p.click('[aria-label="More: How many"]');
    await press(p, /^Keep$/);
    await has(p, 10);
    const x = (await first(p)).map((s) => s.a[0]);
    for (let i = 1; i < 10; i++) assert.ok(Math.abs(x[i] - x[i - 1] - (x[1] - x[0])) < 1e-6);
  });
  test('a group is picked with one tap and moves as one, until it is taken apart', async (t) => {
    const { p } = await open(t);
    await ring(p, 200, 400, 40);
    await ring(p, 200, 400, 12, false); // ink inside
    await ring(p, 420, 400, 40);
    await ring(p, 800, 400, 40); // not in the group
    await around(p, 120, 320, 500, 480);
    const loose = await first(p);
    await p.locator('#quick button', { hasText: /^Group$/ }).click();
    await until(async () => (await first(p)).filter((s) => s.g).length === 3);
    // It is still a group after a reload.
    await p.reload();
    await p.locator('#main .paper').first().click();
    await p.locator('#bar .go').waitFor();
    await p.waitForTimeout(400);
    const was = await first(p);
    await p.touchscreen.tap(420, 400);
    await p.locator('#quick button', { hasText: 'Ungroup' }).waitFor();
    await p.click('[aria-label="Lasso"]');
    await p.mouse.move(300, 400); // between the two circles
    await p.mouse.down();
    await p.mouse.move(300, 500, { steps: 6 });
    await p.mouse.up();
    await until(async () => (await first(p))[0].y !== was[0].y);
    const now = await first(p),
      dy = now[0].y - was[0].y;
    assert.ok(dy > 80);
    assert.ok(Math.abs(now[1].pts[1] - was[1].pts[1] - dy) < 0.11);
    assert.ok(Math.abs(now[2].y - was[2].y - dy) < 1e-6);
    assert.deepEqual(now[3], was[3]);
    // A loop around one of them takes all.
    await p.touchscreen.tap(800, 800);
    await p.locator('#quick').waitFor({ state: 'hidden' });
    await around(p, 340, 420, 500, 580);
    await p.locator('#quick button', { hasText: 'Ungroup' }).click();
    await until(async () => (await first(p)).every((s) => !('g' in s)));
    assert.equal((await first(p)).length, loose.length);
    await p.click('#bar [aria-label="Undo"]');
    await until(async () => JSON.stringify(await first(p)) === JSON.stringify(now));
    await p.locator('#quick button', { hasText: 'Ungroup' }).waitFor();
  });
  test('Keep and change: the drawing stays, and Claude changes that one', async (t) => {
    const { p, asked } = await open(t, {
      answer: (_p, _s, n) =>
        n === 1
          ? FIVE
          : n === 2
            ? '{"say":"Which one?","steps":[]}'
            : // the list is sorted from left to right: a circle and its number, five times
              JSON.stringify({ say: 'Now four.', steps: [{ do: 'remove', at: ['i9', 'i10'] }] }),
    });
    await two(p);
    const was = JSON.stringify(await first(p));
    await send(p, 'make five');
    await press(p, 'Keep and change');
    await has(p, 10);
    const kept = JSON.stringify(await first(p));
    await p.locator('#panel', { hasText: 'in your note now' }).waitFor();
    await press(p, 'Close'); // to change it by hand
    await p.locator('#quick button', { hasText: 'Group' }).waitFor();
    await p.click('#bar [aria-label="Undo"]');
    await until(async () => JSON.stringify(await first(p)) === was);

    await around(p, 120, 320, 400, 480);
    asked.length = 0; // Claude starts over
    await send(p, 'make five');
    await press(p, 'Keep and change');
    await has(p, 10);
    await p.fill('#panel textarea', 'one less');
    await press(p, 'Send');
    await press(p, 'Change it'); // it asked something back
    await p.fill('#panel textarea', 'the last');
    await press(p, 'Send');
    await p.locator('#panel', { hasText: 'Now four.' }).waitFor();
    assert.equal((asked[1].prompt.match(/"yours":true/g) ?? []).length, 8);
    assert.equal((asked[2].prompt.match(/"yours":true/g) ?? []).length, 8);
    assert.match(asked[2].prompt, /make five[^]*one less[^]*the last/);
    assert.equal((await first(p)).length, 10, 'only shown');
    await press(p, 'Cancel');
    assert.equal((await first(p)).length, 10, 'the first drawing is still there');
    await p.click('#bar [aria-label="Undo"]');
    await until(async () => JSON.stringify(await first(p)) === was);
    assert.equal(JSON.parse(kept).length, 10);
  });
  test('a change that is kept is one undo of its own', async (t) => {
    const { p } = await open(t, {
      answer: (_p, _s, n) =>
        n === 1 ? FIVE : '{"say":"Now four.","steps":[{"do":"remove","at":["i9","i10"]}]}',
    });
    await two(p);
    await send(p, 'make five');
    await press(p, 'Keep and change');
    await has(p, 10);
    const kept = JSON.stringify(await first(p));
    await p.fill('#panel textarea', 'one less');
    await press(p, 'Send');
    await p.locator('#panel', { hasText: 'Now four.' }).waitFor();
    await p.locator('#panel button', { hasText: /^Keep$/ }).click();
    await has(p, 8);
    await p.click('#bar [aria-label="Undo"]');
    await until(async () => JSON.stringify(await first(p)) === kept, 'the same order again');
  });
  test('Cancel and Undo leave the page as it was', async (t) => {
    const { p } = await open(t, { answer: () => FIVE });
    await two(p);
    const was = JSON.stringify(await first(p));
    await send(p, 'make five');
    await press(p, 'Cancel');
    await p.waitForTimeout(300);
    assert.equal(JSON.stringify(await first(p)), was);
    await send(p, 'again');
    await p.locator('#panel button', { hasText: /^Keep$/ }).waitFor();
    await p.click('#bar [aria-label="Undo"]');
    await p.locator('#panel').waitFor({ state: 'hidden' });
    assert.equal(JSON.stringify(await first(p)), was, 'Undo only took back the preview');
    await send(p, 'and again');
    await p.locator('#panel button', { hasText: /^Keep$/ }).waitFor();
    await p.click('.back-to');
    await p.locator('#main .paper').first().waitFor();
    assert.equal(JSON.stringify(await first(p)), was, 'leaving without Keep keeps nothing');
  });
  test('writing goes on while Claude works, and stays', async (t) => {
    let done;
    const { p } = await open(t, { answer: () => new Promise((ok) => (done = ok)) });
    await two(p);
    await send(p, 'make five');
    await until(() => done);
    await p.click('[aria-label="Pen"]');
    await ring(p, 600, 700, 50, false);
    await has(p, 3);
    done(FIVE);
    await press(p, /^Keep$/);
    await has(p, 11);
    assert.equal((await first(p)).filter((s) => s.tool === 'pen').length, 1);
  });
  test('when what was circled changes while Claude works, nothing is drawn', async (t) => {
    let done;
    const { p } = await open(t, { answer: () => new Promise((ok) => (done = ok)) });
    await two(p);
    await send(p, 'make five');
    await until(() => done);
    await p.click('#bar [aria-label="Undo"]'); // back to the circle as it was drawn by hand
    await p.click('#bar [aria-label="Undo"]');
    await has(p, 1);
    done(FIVE);
    await p.locator('#panel', { hasText: 'have changed since' }).waitFor();
    assert.equal((await first(p)).length, 1);
  });
  test('each failure is said, the request is kept, and the page is as it was', async (t) => {
    t.mock.method(console, 'error', () => {});
    const { p, stop } = await open(t, {
      askLimit: 400,
      answer: (_p, stopped, n) => {
        if (n === 1) throw new Error('Not logged in · Please run /login');
        if (n === 2) return 'no idea';
        if (n === 3) return '{"steps":[{"do":"repeat","start":["i7"],"count":4}]}';
        if (n === 4) return '{"steps":[{"do":"repeat","start":["i1","i2"],"count":60}]}';
        if (n === 5)
          return new Promise((_, no) => stopped.addEventListener('abort', () => no(new Error('x'))));
        return '{"say":"How many do you want?","steps":[]}';
      },
    });
    await two(p);
    const was = JSON.stringify(await first(p));
    await send(p, 'make more');
    for (const [i, text] of [
      'isn’t signed in',
      'couldn’t be used',
      'couldn’t be used',
      'don’t fit',
      'took too long',
      'How many do you want?',
    ].entries()) {
      await p.locator('#panel', { hasText: text }).waitFor();
      if (i < 5) await press(p, 'Try again');
    }
    await press(p, 'Change it');
    await stop();
    await p.fill('#panel textarea', 'ten');
    await press(p, 'Send');
    await p.locator('#panel', { hasText: 'can’t be reached' }).waitFor();
    await press(p, 'Edit');
    assert.equal(await p.locator('#panel textarea').inputValue(), 'ten');
    await p.keyboard.press('Escape');
    await p.locator('#panel').waitFor({ state: 'hidden' });
    assert.equal(JSON.stringify(await first(p)), was);
  });
  test('sizes are set exactly, and each note opens with its own', async (t) => {
    const { p } = await open(t),
      now = (name) => p.locator(`#bar [aria-label^="${name} size: "]`).textContent(),
      line = async (y) => {
        await p.mouse.move(200, y);
        await p.mouse.down();
        await p.mouse.move(400, y + 30, { steps: 5 });
        await p.mouse.up();
      };
    assert.equal(await now('Pen'), '8');
    await line(300);
    await has(p, 1);
    assert.equal((await first(p))[0].size, 8);
    await p.click('#bar [aria-label="Larger: Pen size"]');
    await p.click('#bar [aria-label="Larger: Pen size"]');
    await p.click('#bar [aria-label="Smaller: Pen size"]');
    assert.equal(await now('Pen'), '9');
    // Holding keeps going, and stops when let go.
    const plus = await p.locator('#bar [aria-label="Larger: Pen size"]').boundingBox();
    await p.mouse.move(plus.x + 15, plus.y + 20);
    await p.mouse.down();
    await until(async () => +(await now('Pen')) >= 12);
    await p.mouse.up();
    const held = await now('Pen');
    await p.waitForTimeout(300);
    assert.equal(await now('Pen'), held);
    // The number opens the slider and the common sizes.
    await p.click('[aria-label="Eraser"]');
    assert.equal(await now('Eraser'), '8');
    await p.click('#bar [aria-label^="Eraser size: "]');
    await p.click('.sizes [aria-label="Eraser size 40"]');
    assert.equal(await now('Eraser'), '40');
    const knob = await p.locator('.sizes .rail i').boundingBox(),
      [x, y] = [knob.x + knob.width / 2 + 6, knob.y + knob.height / 2];
    await p.mouse.move(x, y);
    await p.mouse.down();
    assert.equal(await now('Eraser'), '40', 'taking hold of the knob changes nothing');
    await p.mouse.move(x + 60, y, { steps: 4 });
    await p.mouse.up();
    const rubber = await now('Eraser');
    assert.ok(+rubber > 40);
    await p.keyboard.press('Escape');
    await p.click('[aria-label="Pen"]');
    await line(500);
    await has(p, 2);
    assert.equal((await first(p))[1].size, +held);
    // After the app is opened again the note has its sizes, and a new note starts at 8.
    await p.reload();
    await p.locator('#main .paper').first().click();
    await p.locator('#bar .go').waitFor();
    assert.equal(await now('Pen'), held);
    await p.click('[aria-label="Eraser"]');
    assert.equal(await now('Eraser'), rubber);
    await p.click('[aria-label="Back to notes"]');
    await p.click('#new');
    await p.locator('#bar .go').waitFor();
    assert.equal(await now('Eraser'), '8');
    await p.click('[aria-label="Pen"]');
    assert.equal(await now('Pen'), '8');
  });
  test('every tool fits in the bar on a tablet held upright', async (t) => {
    const { p } = await open(t, { size: { width: 820, height: 1180 } });
    for (const width of [820, 768, 744]) {
      await p.setViewportSize({ width, height: 1100 });
      for (const tool of ['Pen', 'Eraser', 'Highlighter', 'Lasso']) {
        await p.click(`[aria-label="${tool}"]`);
        const b = await p.locator('[aria-label="Add image"]').boundingBox();
        assert.ok(b.x + b.width <= width, `${tool} at ${width}: ends at ${b.x + b.width}`);
      }
    }
  });
  test('on a tablet and on a phone everything can be reached', async (t) => {
    for (const size of [
      { width: 820, height: 1180 },
      { width: 390, height: 844 },
    ]) {
      const { p } = await open(t, { size, answer: () => FIVE }),
        k = size.width / 1100;
      await ring(p, 200 * k, 400, 40 * k + 8);
      await has(p, 1);
      await p.locator('[aria-label="Lasso"]').scrollIntoViewIfNeeded();
      await around(p, 100 * k, 330, 330 * k, 480);
      await p.locator('#quick button', { hasText: 'Ask Claude' }).click();
      const b = await p.locator('#panel').boundingBox();
      assert.ok(b.x >= 0 && b.x + b.width <= size.width && b.y + b.height <= size.height);
      await press(p, 'Cancel');
      // A finger inside the frame moves the group, one outside lets go of it.
      await p.waitForTimeout(400);
      await p.touchscreen.tap(300 * k, 800);
      await p.locator('#quick').waitFor({ state: 'hidden' });
    }
  });
});
