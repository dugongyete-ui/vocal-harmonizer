/* Generate PWA icons for Mashvox (dark rounded square + purple waveform M) */
const sharp = require("sharp");
const fs = require("fs");
const path = require("path");

const dir = path.join(__dirname, "..", "public", "icons");
fs.mkdirSync(dir, { recursive: true });

const svg = (maskable) => {
  return Buffer.from(`<svg width="512" height="512" viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#1c1c26"/>
      <stop offset="1" stop-color="#12121a"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="${maskable ? 0 : 110}" fill="url(#g)"/>
  <rect x="96" y="96" width="320" height="320" rx="84" fill="none" stroke="#a66cff" stroke-opacity="0.25" stroke-width="10"/>
  <g fill="#a66cff">
    <rect x="126" y="226" width="34" height="120" rx="17"/>
    <rect x="188" y="146" width="34" height="200" rx="17"/>
    <rect x="250" y="106" width="34" height="240" rx="17" fill="#c9b4ff"/>
    <rect x="312" y="166" width="34" height="180" rx="17"/>
    <rect x="374" y="216" width="34" height="80" rx="17"/>
  </g>
</svg>`);
};

(async () => {
  for (const [name, size, maskable] of [
    ["icon-192.png", 192, false],
    ["icon-512.png", 512, false],
    ["maskable-192.png", 192, true],
    ["maskable-512.png", 512, true],
    ["apple-touch-icon.png", 180, false],
    ["favicon-32.png", 32, false],
  ]) {
    await sharp(svg(maskable))
      .resize(size, size)
      .png()
      .toFile(path.join(dir, name));
    console.log("wrote", name);
  }
})();
