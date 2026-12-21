// Renders the PWA / Apple PNG icons from src/app/icon.svg. Run: node scripts/make-icons.mjs
import sharp from "sharp";
import fs from "node:fs";

const svg = fs.readFileSync("src/app/icon.svg");
fs.mkdirSync("public/icons", { recursive: true });

await sharp(svg, { density: 600 }).resize(192, 192).png().toFile("public/icons/icon-192x192.png");
await sharp(svg, { density: 600 }).resize(512, 512).png().toFile("public/icons/icon-512x512.png");
await sharp(svg, { density: 600 }).resize(180, 180).png().toFile("src/app/apple-icon.png");

// Maskable: artwork at 80% on a full-bleed background so launchers can crop to any shape.
const art = await sharp(svg, { density: 600 }).resize(410, 410).png().toBuffer();
await sharp({ create: { width: 512, height: 512, channels: 4, background: "#1e1b4b" } })
  .composite([{ input: art, gravity: "center" }])
  .png()
  .toFile("public/icons/icon-maskable-512x512.png");
console.log("icons written");
