/* Generate ikon launcher Android + splash dari public/logo.svg (sharp).
   Jalankan: bun scripts/gen-android-icons.mjs */
import sharp from "sharp";
import { readFileSync, writeFileSync } from "fs";

const RES = "android/app/src/main/res";
const BG = "#16161c";
const logoSvg = readFileSync("public/logo.svg");

const DENS = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
const FG = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 };

const logoPng = async (size) =>
  sharp(logoSvg, { density: 512 }).resize(size, size).png().toBuffer();

async function legacyIcon(size, round) {
  const pad = Math.round(size * 0.17);
  const logoSize = size - pad * 2;
  const logo = await logoPng(logoSize);
  const shape = round
    ? `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="${BG}"/></svg>`
    : `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${size * 0.22}" fill="${BG}"/></svg>`;
  const bg = await sharp(Buffer.from(shape)).png().toBuffer();
  return sharp(bg).composite([{ input: logo, top: pad, left: pad }]).png().toBuffer();
}

async function foreground(size) {
  const logoSize = Math.round(size * 0.56);
  const logo = await logoPng(logoSize);
  const off = Math.round((size - logoSize) / 2);
  return sharp({
    create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([{ input: logo, top: off, left: off }])
    .png()
    .toBuffer();
}

async function splash(w, h) {
  const logoSize = Math.round(Math.min(w, h) * 0.26);
  const logo = await logoPng(logoSize);
  return sharp({
    create: { width: w, height: h, channels: 4, background: { r: 22, g: 22, b: 28, alpha: 255 } },
  })
    .composite([{ input: logo, top: Math.round((h - logoSize) / 2), left: Math.round((w - logoSize) / 2) }])
    .png()
    .toBuffer();
}

for (const [d, size] of Object.entries(DENS)) {
  const dir = `${RES}/mipmap-${d}`;
  writeFileSync(`${dir}/ic_launcher.png`, await legacyIcon(size, false));
  writeFileSync(`${dir}/ic_launcher_round.png`, await legacyIcon(size, true));
  writeFileSync(`${dir}/ic_launcher_foreground.png`, await foreground(FG[d]));
  console.log(`ikon ${d} ok`);
}

/* splash: pertahankan ukuran asli tiap folder */
import { readdirSync } from "fs";
for (const family of ["drawable-port", "drawable-land"]) {
  for (const d of ["mdpi", "hdpi", "xhdpi", "xxhdpi", "xxxhdpi"]) {
    const dir = `${RES}/${family}-${d}`;
    try {
      const files = readdirSync(dir).filter((f) => f.endsWith(".png"));
      for (const f of files) {
        const meta = await sharp(`${dir}/${f}`).metadata();
        writeFileSync(`${dir}/${f}`, await splash(meta.width, meta.height));
      }
      console.log(`splash ${family}-${d} ok`);
    } catch {
      /* folder tidak ada */
    }
  }
}

/* warna latar adaptive icon */
writeFileSync(
  `${RES}/values/ic_launcher_background.xml`,
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${BG}</color>\n</resources>\n`
);
console.log("selesai");
