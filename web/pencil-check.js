// What the Pencil really sends: a small panel for finding out why writing feels slow or drops strokes.
import { $, button, esc, toast } from './ui.js';

export function createCheck(ink) {
  let checking;
  function results() {
    const s = ink().stats,
      d = [...s.delays].sort((a, b) => a - b),
      v = /Version\/([\d.]+)/.exec(navigator.userAgent)?.[1] ?? '';
    return {
      input: s.type || 'nothing yet',
      safari: v,
      fullScreen: !!navigator.standalone || matchMedia('(display-mode: standalone)').matches,
      extraPoints: 'getCoalescedEvents' in PointerEvent.prototype,
      predicted: 'getPredictedEvents' in PointerEvent.prototype,
      pointsPerSecond: s.penMs ? Math.round((s.points / s.penMs) * 1000) : 0,
      pressure: s.pMax ? [+s.pMin.toFixed(2), +s.pMax.toFixed(2)] : null,
      delayMs: d.length ? +d[d.length >> 1].toFixed(1) : 0,
      slowestMs: d.length ? +d[Math.floor(d.length * 0.95)].toFixed(1) : 0,
      repeats: s.repeats,
      strokes: s.strokes,
      cutOff: s.cancelled,
      shapes: s.shapes,
      palms: s.palms,
      screen: [innerWidth, innerHeight, devicePixelRatio],
      touch: navigator.maxTouchPoints,
    };
  }
  function check() {
    const el = $('#check');
    el.hidden = !el.hidden;
    clearInterval(checking);
    if (el.hidden) return;
    const show = () => {
      if (el.hidden) return clearInterval(checking);
      const r = results();
      el.querySelector('dl').innerHTML = [
        ['Writing with', r.input === 'pen' ? 'Pencil' : r.input],
        ['Points per second', r.pointsPerSecond || '–'],
        ['Pressure', r.pressure ? r.pressure.join(' to ') : '–'],
        ['Delay in the page', r.delayMs ? `${r.delayMs} ms` : '–'],
        ['Strokes', r.strokes],
        ['Shapes straightened', r.shapes],
        ['Strokes cut off', r.cutOff],
        ['Resting hand ignored', r.palms],
        ['Full screen', r.fullScreen ? 'Yes' : 'No'],
        ['Safari', r.safari || '–'],
      ]
        .map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`)
        .join('');
    };
    el.innerHTML = '<h2>Pencil check</h2><dl></dl>';
    el.append(
      button(
        'Send to your computer',
        async () => {
          try {
            const r = await fetch('/api/pencil-check', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(results()),
            });
            if (!r.ok) throw 0;
            toast('Sent to your computer');
          } catch {
            toast('Couldn’t reach your computer. Check that Inkcommit is running there.');
          }
        },
        { class: 'go' },
      ),
    );
    show();
    checking = setInterval(show, 500);
  }
  return check;
}
