import { chromium } from 'playwright-core';
const b = await chromium.launch({ channel: 'msedge' });
const p = await b.newPage();
for (const s of [192, 512]) {
  await p.setViewportSize({ width: s, height: s });
  await p.setContent(`<html><body style="margin:0"><svg width="${s}" height="${s}" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
  <rect width="100" height="100" fill="#0b1720"/>
  <rect y="58" width="100" height="42" fill="#5ab843"/>
  <polygon points="38,58 62,58 80,100 20,100" fill="#a8794c"/>
  <line x1="44" y1="58" x2="34" y2="100" stroke="#dfe6ec" stroke-width="2"/><line x1="56" y1="58" x2="66" y2="100" stroke="#dfe6ec" stroke-width="2"/>
  <rect x="28" y="16" width="44" height="40" rx="7" fill="#0ddc62"/>
  <text x="50" y="47" font-family="Arial Black,Arial" font-weight="900" font-size="30" text-anchor="middle" fill="#04220f">$</text>
  </svg></body></html>`);
  await p.screenshot({ path: `public/icon-${s}.png` });
}
await b.close();
