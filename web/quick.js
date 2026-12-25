// Quick settings for the shape, graph or image that is picked on the page.
import {
  CURVES,
  STEPS,
  isPerfect,
  isShape,
  letters,
  perfect,
  reach,
  retyped,
  withSides,
  wrapped,
} from './objects.js';
import { FILLS } from './plan.js';
import { PENS, slider, stepper } from './controls.js';
import { $, askText, button, div, esc, icon, menu } from './ui.js';

const BOOK = '<path d="M7 4h10v16l-5-4-5 4z"/>';
const LOCK = '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  OPEN = '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.500-2"/>',
  COPY =
    '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3"/>',
  BIN = '<path d="M5 7h14M10 7V4.500h4V7M7 7l1 13h8l1-13M10.500 11v5.500M13.500 11v5.500"/>',
  DASH = '<path d="M3 12h4M10 12h4M17 12h4"/>',
  FILL =
    '<circle cx="12" cy="12" r="8"/><path d="M6.500 17.500 17.500 6.500M4.500 13.500l9-9M10.500 19.500l9-9"/>';
const between = (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
  pretty = (v) => String(v).replace('-', '−');

export function createQuick({ ink, saveTemplate, several }) {
  let quickFor = '';
  function quick(sel, dragging = false) {
    const el = $('#quick');
    if (!sel || dragging) {
      el.hidden = true;
      if (!sel) quickFor = '';
      return;
    }
    if (sel.items) {
      quickFor = '';
      el.hidden = false;
      el.replaceChildren(several());
      return placeQuick();
    }
    const o = sel.item,
      now = () => ink().sel.item,
      val = (k) => now().o[k];
    // Counting up or down only changes the drawing. The bar is rebuilt when its buttons would differ.
    const key = JSON.stringify([
      o.id,
      o.color,
      o.locked,
      o.dash,
      o.fill,
      o.kind === 'poly' && isPerfect(o),
      isShape(o) && o.w === o.h,
      Object.entries(o.o)
        .filter(([, v]) => typeof v !== 'number' || o.kind === 'chart')
        .filter(([k]) => !['nx', 'ny', 'sx', 'sy'].includes(k))
        .map(([k, v]) => (Array.isArray(v) ? v.length : `${k}${v}`)),
    ]);
    el.hidden = false;
    if (key === quickFor) {
      el.querySelector('.size')?.refresh();
      return placeQuick();
    }
    quickFor = key;
    const b = (d, label, act, on) =>
      button(icon(d), act, {
        'aria-label': label,
        class: 'ic',
        ...(on === undefined ? {} : { 'aria-pressed': on }),
      });
    const flag = (label, k) =>
      button(label, () => ink().setting(k, !val(k)), { class: 'pick', 'aria-pressed': !!o.o[k] });
    const choose = (label, k, list) =>
      div(
        'seg',
        ...list.map(([v, name]) =>
          button(name, () => ink().setting(k, v), {
            'aria-pressed': o.o[k] === v,
            'aria-label': `${label}: ${name}`,
          }),
        ),
      );
    const count = (label, k, lo, hi) =>
      stepper(
        label,
        () => pretty(val(k)),
        (d) => {
          const v = between(val(k) + d, lo, hi);
          if (v !== val(k)) ink().setting(k, v);
        },
      );
    const pace = (label, k) =>
      stepper(
        label,
        () => pretty(val(k)),
        (d) => {
          const i = STEPS.indexOf(val(k)),
            v = STEPS[between((i < 0 ? 4 : i) + d, 0, STEPS.length - 1)];
          if (v !== val(k)) ink().setting(k, v);
        },
      );
    const more =
      {
        chart: () => [
          [
            count('Across', 'nx', 1, 20),
            pace('steps of', 'sx'),
            count('Up', 'ny', 1, 20),
            pace('steps of', 'sy'),
          ],
          [
            choose('Shows', 'q', [
              [1, 'Corner'],
              [2, 'Top half'],
              [4, 'All four'],
            ]),
            flag('Numbers', 'nums'),
            flag('Grid', 'grid'),
            button(
              `${esc(CURVES[o.o.curve][0].split(',')[0])}`,
              (e) =>
                menu(
                  e.currentTarget,
                  Object.entries(CURVES).map(([k, [name]]) => [esc(name), () => ink().setting('curve', k)]),
                ),
              { class: 'pick', 'aria-label': 'Curve', 'aria-pressed': o.o.curve !== 'none' },
            ),
          ],
        ],
        numbers: () => [
          [
            ['From', 'from'],
            ['To', 'to'],
          ]
            .map(([label, k]) =>
              stepper(
                label,
                () => pretty(val(k)),
                (d) => {
                  const { from, to, by } = now().o,
                    v = +(val(k) + d * by).toFixed(4),
                    n = (k === 'from' ? to - v : v - from) / by;
                  if (n >= 1 && n <= 40.001) ink().setting(k, v);
                },
              ),
            )
            .concat(pace('Count by', 'by'), flag('Numbers', 'nums')),
        ],
        matrix: () => [
          [count('Rows', 'rows', 1, 10), count('Columns', 'cols', 1, 10)],
          [
            choose('Brackets', 'br', [
              ['square', '[ ]'],
              ['round', '( )'],
              ['bars', '| |'],
            ]),
            choose('Inside', 'fill', [
              ['empty', 'Empty'],
              ['zeros', 'Zeros'],
              ['identity', 'Identity'],
            ]),
          ],
        ],
        table: () => [
          [count('Rows', 'rows', 1, 20), count('Columns', 'cols', 1, 12), flag('Heading line', 'head')],
        ],
        network: () => {
          const size = (i) =>
            stepper(
              '',
              () => val('layers')[i],
              (d) => {
                const L = [...val('layers')];
                L[i] = between(L[i] + d, 1, 16);
                if (L[i] !== val('layers')[i]) ink().setting('layers', L);
              },
            );
          return [
            [
              stepper(
                'Layers',
                () => val('layers').length,
                (d) => {
                  const L = [...val('layers')];
                  if (d > 0 && L.length < 6) L.splice(-1, 0, L.at(-2) ?? 3);
                  else if (d < 0 && L.length > 2) L.splice(-2, 1);
                  else return;
                  ink().setting('layers', L);
                },
              ),
              flag('Links', 'links'),
            ],
            [
              Object.assign(document.createElement('span'), {
                className: 'hint',
                textContent: 'Circles in each',
              }),
              ...o.o.layers.map((_, i) => size(i)),
            ],
          ];
        },
        text: () => [
          [
            stepper(
              'Text size',
              () => Math.round(letters(now())),
              (d) => {
                const n = between(Math.round(letters(now())) + d * 2, 8, 200);
                ink().swap(retyped(now(), now().o.s, n), 'letters');
              },
            ),
            button(
              'Edit text',
              () =>
                askText('Text', now().o.s, 'Done', (s) => {
                  if (ink().sel?.item.kind === 'text' && s !== now().o.s)
                    ink().swap(retyped(now(), wrapped(s, letters(now()), 860)));
                }),
              { class: 'pick' },
            ),
          ],
        ],
        checklist: () => [[count('Boxes', 'n', 1, 16)]],
        line: () => [
          [
            choose('Ends', 'ends', [
              ['none', 'Line'],
              ['one', 'Arrow'],
              ['both', 'Both ends'],
            ]),
            ...(o.o.ends === 'one'
              ? [
                  button(
                    'Flip',
                    () => {
                      const { a, b } = now();
                      ink().swap({ ...now(), a: b, b: a });
                    },
                    { class: 'pick' },
                  ),
                ]
              : []),
          ],
        ],
        poly: () => [
          [
            stepper(
              'Sides',
              () => now().v.length,
              (d) => {
                const n = between(now().v.length + d, 3, 10);
                if (n !== now().v.length) ink().swap(withSides(now(), n), 'sides');
              },
            ),
          ],
        ],
      }[o.kind]?.() ?? [];
    const common = [
      ...PENS.map(([name, c]) =>
        button(`<i style="background:${c}"></i>`, () => ink().edit({ color: c }), {
          class: 'ink',
          'aria-label': name,
          'aria-pressed': o.color === c,
        }),
      ),
    ];
    if (o.kind !== 'text')
      common.push(
        b(DASH, 'Dashed', () => ink().edit({ dash: !o.dash }), !!o.dash),
        slider(
          'Line size',
          o.mark ? 'marker' : 'pen',
          () => now().size,
          (v) => ink().edit({ size: v }),
          () => now().color,
          () => ink().scale,
        ),
      );
    if (isShape(o) && o.kind !== 'line')
      common.push(
        b(
          FILL,
          'Fill',
          (e) =>
            menu(
              e.currentTarget,
              [
                ['None', false],
                ['Light, in its own color', true, o.color],
                ...Object.entries(FILLS).map(([k, c]) => [k[0].toUpperCase() + k.slice(1), c, c]),
              ].map(([name, v, c]) => [
                `<i class="dab" style="background:${c ?? 'none'};opacity:${v === true ? 0.3 : 1}"></i>${name}`,
                () => ink().edit({ fill: v }),
                { class: 'with', 'aria-pressed': (o.fill || false) === v },
              ]),
            ),
          !!o.fill,
        ),
      );
    if (isShape(o) && o.kind !== 'line' && !isPerfect(o))
      common.push(
        button(
          { ellipse: 'Make a circle', rect: 'Make a square', poly: 'Equal sides' }[o.kind],
          () => ink().swap(perfect(now()), 'perfect'),
          { class: 'pick' },
        ),
      );
    const lock = b(
      o.locked ? LOCK : OPEN,
      o.locked ? 'Unlock' : 'Lock in place',
      () => ink().edit({ locked: !now().locked }),
      !!o.locked,
    );
    if (o.locked) {
      lock.append('Unlock');
      lock.classList.add('wide-ic');
      el.replaceChildren(
        div(
          'line',
          Object.assign(document.createElement('span'), {
            className: 'hint',
            textContent: 'Locked in place',
          }),
          lock,
        ),
      );
    } else if (o.kind === 'image')
      el.replaceChildren(
        div(
          'line',
          lock,
          b(COPY, 'Duplicate', () => ink().duplicate()),
          b(BIN, 'Delete', () => ink().removePicked()),
        ),
      );
    else
      el.replaceChildren(
        ...more.map((r) => div('line', ...r)),
        div(
          'line',
          ...common,
          Object.assign(document.createElement('span'), { className: 'gap' }),
          lock,
          b(BOOK, 'Save as template', saveTemplate),
          b(COPY, 'Duplicate', () => ink().duplicate()),
          b(BIN, 'Delete', () => ink().removePicked()),
        ),
      );
    placeQuick();
  }
  /** Above the object, where the writing hand isn't; otherwise below, otherwise at the edge of the page. */
  function placeQuick() {
    const el = $('#quick');
    const sel = ink()?.sel ?? ink()?.group;
    if (el.hidden || !sel) return;
    const b = sel.items ? sel.far : reach(sel.item),
      s = ink().scale,
      up = $('#sheet').offsetTop,
      top = (b[1] + sel.top - ink().sy) * s,
      bottom = (b[3] + sel.top - ink().sy) * s,
      mid = ((b[0] + b[2]) / 2 - ink().sx) * s,
      w = el.offsetWidth,
      h = el.offsetHeight,
      room = sel.items
        ? 12
        : sel.item.kind === 'text'
          ? 30
          : isShape(sel.item) || sel.item.kind === 'image'
            ? 62
            : 6;
    const y =
      top - room - h > 6
        ? top - room - h
        : bottom + 62 + h < ink().h - 6
          ? bottom + 62
          : top > ink().h - bottom
            ? 10
            : ink().h - h - 10;
    el.style.left = `${Math.round(Math.max(10, Math.min(ink().w - w - 10, mid - w / 2)))}px`;
    el.style.top = `${Math.round(up + y)}px`;
  }
  return { quick, placeQuick };
}
