// Tegner appens mærke og skriver alle ikonfiler. Kør: node scripts/make-icons.mjs
// Mærket er en handel som teknisk tegning: feltet med 45 graders skravering er det, der kan tabes,
// den tykke streg er entry, og målepilen ved siden af er afstanden til stoppet.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";

const ROOT = join(import.meta.dirname, "..");
const BG = "#060606";
const INK = "#ffffff";

/**
 * Mærket i et felt på `px` × `px`. Alle streger ligger på hele pixels, så de små udgaver også er skarpe.
 * scale: hvor stor en del af feltet mærket fylder. line, thin: stregtykkelser. gap: afstand mellem skraveringens streger.
 */
function mark(px, { scale, bg = true, line, thin, gap }) {
  const size = Math.round(px * scale);
  const x0 = Math.round((px - size) / 2);
  const end = x0 + size;
  // Entry går hele vejen over; feltet og målepilen hænger under den
  const top = x0 + line;
  const h = end - top;
  // Pilens hoved har samme lige/ulige bredde som skaftet, så den er symmetrisk på hele pixels
  let head = Math.max(thin + 2, Math.round(size * 0.18));
  if ((head - thin) % 2) head += 1;
  const mid = end - head / 2;
  const right = end - head - Math.max(1, Math.round(size * 0.07));
  const tip = thin === 1 ? 2 : Math.round(head * 1.05);
  const from = top + Math.max(1, Math.round(line * 0.4));
  const box = (x, y, w, hh) => `<rect x="${x}" y="${y}" width="${w}" height="${hh}" fill="${INK}"/>`;
  const parts = [box(x0, x0, size, line), box(x0, top, thin, h), box(right - thin, top, thin, h), box(x0, end - thin, right - x0, thin)];
  if (thin === 1) {
    // 16 px: skravering og pilespidser sættes pixel for pixel
    for (let y = top; y < end - 1; y++) for (let x = x0 + 1; x < right - 1; x++) if ((x + y) % gap === 0) parts.push(box(x, y, 1, 1));
    parts.push(box(mid - 0.5, from, 1, end - from), box(mid - 1.5, from + 1, 3, 1), box(mid - 1.5, end - 2, 3, 1));
  } else {
    const lines = [];
    for (let x = x0 - h + gap / 2; x < right; x += gap) lines.push(`M${x},${end}L${x + h},${top}`);
    parts.push(
      `<clipPath id="b"><rect x="${x0}" y="${top}" width="${right - x0}" height="${h}"/></clipPath>`,
      `<path d="${lines.join("")}" stroke="${INK}" stroke-width="${thin}" clip-path="url(#b)"/>`,
      box(mid - thin / 2, from + tip - 1, thin, end - from - 2 * tip + 2),
      `<path d="M${mid},${from}l${head / 2},${tip}h${-head}ZM${mid},${end}l${head / 2},${-tip}h${-head}Z" fill="${INK}"/>`,
    );
  }
  const ground = bg ? `<rect width="${px}" height="${px}" fill="${BG}"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}">${ground}${parts.join("")}</svg>`;
}

const png = (svg) => sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();

/** favicon.ico: en lille liste foran PNG-billederne */
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let at = head.length;
  images.forEach(({ px, data }, i) => {
    const o = 6 + 16 * i;
    head.writeUInt8(px % 256, o);
    head.writeUInt8(px % 256, o + 1);
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(data.length, o + 8);
    head.writeUInt32LE(at, o + 12);
    at += data.length;
  });
  return Buffer.concat([head, ...images.map((x) => x.data)]);
}

const SMALL = {
  16: { scale: 0.875, line: 2, thin: 1, gap: 3 },
  32: { scale: 0.875, line: 4, thin: 2, gap: 7 },
  48: { scale: 0.84, line: 5, thin: 2, gap: 8 },
};
const big = (px, scale) => ({ scale, line: Math.round(px * scale * 0.1), thin: Math.round(px * scale * 0.036), gap: Math.round(px * scale * 0.155) });

const out = (file, data) => writeFileSync(join(ROOT, file), data);
out("public/icons/qs-dots-192.png", await png(mark(192, big(192, 0.68))));
out("public/icons/qs-dots-512.png", await png(mark(512, big(512, 0.68))));
// Android skærer masken til en cirkel på 80 %; mærket skal ligge inden for den
out("public/icons/qs-dots-mask.png", await png(mark(512, big(512, 0.52))));
// Badgen bruges som silhuet i statuslinjen: hvidt på gennemsigtigt
out("public/icons/qs-badge.png", await png(mark(96, { scale: 0.84, bg: false, line: 9, thin: 5, gap: 17 })));
out("src/app/apple-icon.png", await png(mark(180, big(180, 0.66))));
out("src/app/favicon.ico", ico(await Promise.all(Object.entries(SMALL).map(async ([px, o]) => ({ px: Number(px), data: await png(mark(Number(px), o)) })))));
