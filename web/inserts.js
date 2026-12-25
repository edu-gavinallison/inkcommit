// The Insert menu: ready-made graphs and tables, and templates of your own.
import { drawStroke } from './ink.js';
import { INSERTS, build, asTemplate, fromTemplate, reach, typed, wrapped } from './objects.js';
import { ask, askText, button, div, esc, I, icon, menu, toast } from './ui.js';

const DEFAULT = { color: '#16213d', size: 3 },
  ONDARK = { '#16213d': '#f1f5ff', '#1f5fe0': '#8ab6ff', '#cf3350': '#ff93a6', '#17805a': '#58d6ae' };
const night = matchMedia('(prefers-color-scheme: dark)');

export function createInserts({ ink, extras }) {
  const templates = () => extras.all().filter((x) => x.kind === 'template' && !x.gone),
    saveOne = (t) => extras.put({ ...t, kind: 'template' });
  const KIND = {
    chart: 'Chart',
    numbers: 'Number line',
    matrix: 'Matrix',
    table: 'Table',
    network: 'Neural network',
    checklist: 'Checklist',
    line: 'Line',
    ellipse: 'Circle',
    rect: 'Box',
    poly: 'Triangle',
    text: 'Text',
  };
  function saveTemplate() {
    const o = ink().sel.item;
    ask('Save as template', o.name ?? KIND[o.kind], 'Save', (name) => {
      if (saveOne(asTemplate(o, name))) toast(`Saved. Find “${name}” under Insert.`);
    });
  }
  /** Typed text, in the pen's color. Long lines break before the edge of the page. */
  function type() {
    askText('Text', '', 'Place', (s) =>
      ink().insert((x, y) =>
        typed(wrapped(s, 30, 860), x, y, {
          align: 'left',
          color: ink().tool.tool === 'pen' ? ink().tool.color : DEFAULT.color,
        }),
      ),
    );
  }
  function inserts(from) {
    let shut;
    const picture = (o) => {
      const thick = o.size,
        b = reach({ ...o, size: 3 }),
        el = document.createElement('canvas'),
        c = el.getContext('2d'),
        w = b[2] - b[0],
        h = b[3] - b[1],
        s = Math.min(196 / w, 128 / h, 1.5);
      el.width = 200;
      el.height = 132;
      c.translate(100 - (b[0] + w / 2) * s, 66 - (b[1] + h / 2) * s);
      c.scale(s, s);
      drawStroke(c, {
        ...o,
        color: (night.matches && ONDARK[o.color]) || o.color,
        size: Math.max(3.2 / s, Math.min(thick, 20 / s)),
      });
      return `<img alt="" src="${el.toDataURL()}">`;
    };
    const tile = (o, name, make) =>
      button(`${picture(o)}<span>${esc(name)}</span>`, () => {
        shut();
        ink().insert(make);
      });
    const head = (text) =>
        Object.assign(document.createElement('p'), { className: 'dim', textContent: text }),
      mine = templates();
    const own = mine.map((t) =>
      div(
        'tile',
        tile(fromTemplate(t, 0, 0), t.name, (x, y) => fromTemplate(t, x, y)),
        button(
          icon(I.more),
          (e) =>
            menu(e.currentTarget, [
              [
                'Rename',
                () => {
                  shut();
                  ask('Rename template', t.name, 'Rename', (v) => {
                    saveOne({ ...t, name: v });
                  });
                },
              ],
              [
                'Delete',
                () => {
                  shut();
                  saveOne({ ...t, gone: true });
                  toast(`Deleted “${t.name}”`, () => saveOne(t));
                },
                { class: 'bad' },
              ],
            ]),
          { class: 'dots', 'aria-label': `Options for ${t.name}` },
        ),
      ),
    );
    shut = menu(
      from,
      [
        head(
          mine.length
            ? 'My templates'
            : 'To make your own template, press and hold something on the page to pick it, then tap the bookmark.',
        ),
        ...own,
        ...(mine.length ? [head('Start fresh')] : []),
        button(`${picture(typed('Text', 0, 0, { size: 60 }))}<span>Text</span>`, () => {
          shut();
          type();
        }),
        ...Object.keys(INSERTS).map((name) =>
          tile(build(name, 0, 0, DEFAULT), name, (x, y) => build(name, x, y, DEFAULT)),
        ),
      ],
      'grid',
    );
  }
  return { inserts, saveTemplate };
}
