// How thick the pen, highlighter and eraser are, and the sizes a note opens with.
// Point size in page units, from a hair to a fat marker. The slider is finer at the small end.
export const RANGE = { pen: [0.4, 80], marker: [6, 160], eraser: [4, 200] };
/** What every tool starts at in a new note. */
export const START = 8;
export const COMMON = {
  pen: [2, 3, 5, 8, 12, 20],
  marker: [8, 16, 24, 32, 48, 80],
  eraser: [8, 16, 24, 40, 80, 120],
};
const stepAt = (v) => (v < 2 ? 0.2 : v < 8 ? 0.5 : v < 40 ? 1 : 2),
  keepIn = (tool, v) => Math.max(RANGE[tool][0], Math.min(RANGE[tool][1], +v.toFixed(1)));
/** The nearest size that − and + also stop at. */
export const even = (tool, v) => keepIn(tool, Math.round(v / stepAt(v)) * stepAt(v));
/** The next size up (1) or down (-1). */
export function nextSize(tool, v, sign) {
  const s = stepAt(sign > 0 ? v : v - 0.01);
  return keepIn(tool, (sign > 0 ? Math.floor(v / s + 1.001) : Math.ceil(v / s - 1.001)) * s);
}
/** The sizes a note was last used with. Without any, the size of its newest ink, and otherwise the start size. */
export function sizesFor(note, kept = {}) {
  const ink = note.pages.flatMap((p) => p.strokes),
    of = (tool) => kept[tool] ?? ink.findLast((s) => s.tool === tool)?.size ?? START;
  return { pen: of('pen'), marker: of('marker'), eraser: of('eraser') };
}
