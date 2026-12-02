// Regenerates the PWA icons in public/icons from the brand mark (alpha only), apricot on the dark canvas.
// Run from web/: node scripts/generate-pwa-icons.mjs (uses sharp, installed with Next).
import sharp from "sharp";

const MARK = "public/brand/nakama-mark.webp";
const CANVAS = "#18120f";
const APRICOT = "#f0a35f";
// "any": same proportions as app/icon.png (mark ~73% of the width).
// "maskable": the mark's bounding-box diagonal stays inside the 80% safe-zone circle (width 58% -> diagonal ~76%).
const ICONS = [
  { file: "icon-192.png", size: 192, markWidth: 0.73 },
  { file: "icon-512.png", size: 512, markWidth: 0.73 },
  { file: "icon-maskable-192.png", size: 192, markWidth: 0.58 },
  { file: "icon-maskable-512.png", size: 512, markWidth: 0.58 },
];

const alpha = await sharp(MARK).extractChannel(3).trim({ threshold: 16 }).png().toBuffer();

for (const { file, size, markWidth } of ICONS) {
  const width = Math.round(size * markWidth);
  const mask = await sharp(alpha).resize({ width }).extractChannel(0).raw().toBuffer({ resolveWithObject: true });
  const mark = await sharp({ create: { width: mask.info.width, height: mask.info.height, channels: 3, background: APRICOT } })
    .joinChannel(mask.data, { raw: { width: mask.info.width, height: mask.info.height, channels: 1 } })
    .png().toBuffer();
  await sharp({ create: { width: size, height: size, channels: 3, background: CANVAS } })
    .composite([{ input: mark, left: Math.round((size - mask.info.width) / 2), top: Math.round((size - mask.info.height) / 2) }])
    .png({ compressionLevel: 9 }).toFile(`public/icons/${file}`);
  console.log(file, size, mask.info.width, mask.info.height);
}
