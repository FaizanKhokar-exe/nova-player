import process from 'node:process';
// Renders brand/svg/*.svg to PNGs (transparent background) with the Chromium that Playwright ships. Run from the repo root.
import { chromium } from 'playwright';
import fs from 'node:fs';
const jobs = JSON.parse(process.argv[2]); // [[svgFile, pngFile, size]]
const b = await chromium.launch();
for (const [svg, png, size] of jobs) {
  const w = Array.isArray(size) ? size[0] : size, h = Array.isArray(size) ? size[1] : size;
  const p = await b.newPage({ viewport: { width: w, height: h } });
  await p.setContent(`<body style="margin:0;background:transparent"><img style="width:${w}px;height:${h}px;object-fit:contain;display:block" src="data:image/svg+xml;base64,${fs.readFileSync(svg).toString('base64')}"></body>`);
  await p.screenshot({ path: png, omitBackground: true });
  await p.close();
}
await b.close();
