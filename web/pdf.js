// A PDF with one JPEG per page, nothing more. Works the same on the device and on the computer.
function sizeOf(j) {
  // width and height from the JPEG's own header
  for (let i = 2; i < j.length;) {
    const m = j[i + 1],
      n = (j[i + 2] << 8) | j[i + 3];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m))
      return [(j[i + 7] << 8) | j[i + 8], (j[i + 5] << 8) | j[i + 6]];
    i += 2 + n;
  }
  throw new Error('Not a JPEG');
}
export function makePdf(jpgs) {
  const enc = new TextEncoder(),
    parts = [],
    at = [];
  let n = 0;
  const put = (d) => {
      const b = typeof d === 'string' ? enc.encode(d) : d;
      parts.push(b);
      n += b.length;
    },
    obj = (i, ...d) => {
      at[i] = n;
      put(`${i} 0 obj\n`);
      d.forEach(put);
      put('\nendobj\n');
    };
  put('%PDF-1.4\n');
  obj(1, '<</Type/Catalog/Pages 2 0 R>>');
  obj(2, `<</Type/Pages/Count ${jpgs.length}/Kids[${jpgs.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`);
  jpgs.forEach((j, i) => {
    const k = 3 + i * 3,
      [w, h] = sizeOf(j),
      H = +((612 * h) / w).toFixed(2),
      draw = `612 0 0 ${H} 0 0 cm /P Do`;
    obj(
      k,
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 ${H}]/Contents ${k + 1} 0 R/Resources<</XObject<</P ${k + 2} 0 R>>>>>>`,
    );
    obj(k + 1, `<</Length ${draw.length}>>stream\n${draw}\nendstream`);
    obj(
      k + 2,
      `<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${j.length}>>stream\n`,
      j,
      '\nendstream',
    );
  });
  const start = n;
  put(
    `xref\n0 ${at.length}\n0000000000 65535 f \n${at
      .slice(1)
      .map((o) => `${String(o).padStart(10, '0')} 00000 n \n`)
      .join('')}trailer<</Size ${at.length}/Root 1 0 R>>\nstartxref\n${start}\n%%EOF`,
  );
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
