// Pictures placed on a page. A note only holds where an image is and which one; the picture itself is kept once, on its own, and
// never changes. Drawing can't wait, so a picture that isn't loaded yet is a grey box until it is.
const have = new Map(),
  loading = new Map(),
  heard = new Set();
let source = async () => null;
export const from = (f) => {
  source = f;
};
/** Called whenever a picture has come in. Returns a way to stop. */
export const onPicture = (f) => {
  heard.add(f);
  return () => heard.delete(f);
};
const used = (pages) => [
  ...new Set(pages.flatMap((p) => p.strokes.filter((s) => s.kind === 'image').map((s) => s.pic))),
];
function load(id) {
  if (!loading.has(id))
    loading.set(
      id,
      (async () => {
        const b = await source(id);
        if (!b) return false;
        const img = new Image();
        img.src = URL.createObjectURL(new Blob([b.data], { type: b.type }));
        await img.decode();
        have.set(id, img);
        return true;
      })()
        .catch(() => false)
        .then((ok) => {
          loading.delete(id);
          if (ok) for (const f of heard) f();
          return ok;
        }),
    );
  return loading.get(id);
}
/** True when every picture on these pages can be drawn. No waiting when there are none. */
export const drawable = (pages) => used(pages).every((id) => have.has(id));
export const ready = async (pages) =>
  (await Promise.all(used(pages).map((id) => have.has(id) || load(id)))).every(Boolean);
export function drawImage(c, o) {
  const img = have.get(o.pic);
  if (!img) load(o.pic);
  c.save();
  c.translate(o.x + o.w / 2, o.y + o.h / 2);
  c.rotate(o.rot || 0);
  if (img) c.drawImage(img, -o.w / 2, -o.h / 2, o.w, o.h);
  else {
    c.fillStyle = '#e6e8ec';
    c.fillRect(-o.w / 2, -o.h / 2, o.w, o.h);
  }
  if (o.color) {
    c.strokeStyle = o.color;
    c.lineWidth = 8;
    c.strokeRect(-o.w / 2, -o.h / 2, o.w, o.h);
  } // history marks what came and went
  c.restore();
}
const BIG = 2000;
/** Any picture the browser can open, made small enough to sync. See-through ones stay see-through. */
export async function prepare(file) {
  const url = URL.createObjectURL(file),
    img = new Image();
  try {
    img.src = url;
    await img.decode();
    if (!img.naturalWidth) throw new Error('No size');
    const k = Math.min(1, BIG / Math.max(img.naturalWidth, img.naturalHeight)),
      el = document.createElement('canvas'),
      c = el.getContext('2d');
    const small = (w, h) => {
      el.width = Math.max(1, Math.round(w));
      el.height = Math.max(1, Math.round(h));
      c.drawImage(img, 0, 0, el.width, el.height);
    };
    small(64, 64);
    const d = c.getImageData(0, 0, 64, 64).data;
    let clear = false;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 250) clear = true;
    small(img.naturalWidth * k, img.naturalHeight * k);
    const type = clear ? 'image/png' : 'image/jpeg',
      w = el.width,
      h = el.height;
    const blob = await new Promise((ok, no) =>
      el.toBlob((b) => (b ? ok(b) : no(new Error('No picture'))), type, 0.86),
    );
    el.width = 0;
    return { id: crypto.randomUUID(), type, data: await blob.arrayBuffer(), at: Date.now(), w, h };
  } finally {
    URL.revokeObjectURL(url);
  }
}
export function place(p, x, y) {
  const k = Math.min(620 / p.w, 620 / p.h, 1),
    w = Math.round(p.w * k),
    h = Math.round(p.h * k);
  return {
    tool: 'obj',
    id: crypto.randomUUID(),
    kind: 'image',
    pic: p.id,
    name: 'Image',
    size: 3,
    o: {},
    x: x - w / 2,
    y: y - h / 2,
    w,
    h,
    rot: 0,
  };
}
