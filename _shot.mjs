import { chromium } from 'playwright';
const b = await chromium.launch();
for (const [name, w, h] of [['desk', 1400, 900], ['mob', 390, 800]]) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  await p.goto('http://localhost:2234/login', { waitUntil: 'networkidle' });
  await p.waitForTimeout(500);
  await p.screenshot({ fullPage: true, path: `C:/Users/mamun/AppData/Local/Temp/claude/a51414ea2d66d1d0/2f6c5db9-b90c-43dd-ab2e-75777e2cf91b/scratchpad/login-${name}.png` });
  const box = await p.evaluate(() => { const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.width), Math.round(b.top)]; }; return { card: r('.auth-card'), pb: r('.powered-by'), row: r('.pb-row'), pane: r('.auth-pane') }; });
  console.log(name, JSON.stringify(box));
}
await b.close();
