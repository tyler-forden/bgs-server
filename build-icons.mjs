// Board Game Sandbox — rasterise the app icons.
//
// The icon source art is SVG (web/icon.svg, web/icon-maskable.svg —
// the sandbox die); the installable app needs PNGs. Run from the
// app/ directory after changing the source art:
//
//   node build-icons.mjs
//
// Writes web/icons/icon-192.png, web/icons/icon-512.png and
// web/icons/icon-maskable-512.png (committed, like the generated
// setups). The web-assets build inlines them as base64 — PNGs are
// binary and cannot ride the manifest as UTF-8 text.

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const appDir = fileURLToPath(new URL('.', import.meta.url));
const webDir = join(appDir, 'web');
const outDir = join(webDir, 'icons');
mkdirSync(outDir, { recursive: true });

const jobs = [
  ['icon.svg', 'icon-192.png', 192],
  ['icon.svg', 'icon-512.png', 512],
  ['icon-maskable.svg', 'icon-maskable-512.png', 512],
];
for (const [src, out, size] of jobs) {
  await sharp(join(webDir, src), { density: 300 })
    .resize(size, size)
    .png()
    .toFile(join(outDir, out));
  console.log(`wrote web/icons/${out} (${size}x${size})`);
}
