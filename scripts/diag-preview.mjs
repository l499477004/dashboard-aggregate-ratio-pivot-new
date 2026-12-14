import { chromium } from 'playwright';
const browser = await chromium.launch();
const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1180, height: 700 } });
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push(e.message));
await page.goto('https://192.168.1.200:5173/?mock=view', { waitUntil: 'load', timeout: 20000 });
await page.waitForTimeout(3000);
const state = await page.evaluate(() => ({
  rows: document.querySelectorAll('.pt tbody tr').length,
  placeholder: document.querySelector('.placeholder')?.textContent?.trim() || null,
  panel: Boolean(document.querySelector('.panel')),
  hasHmr: Boolean(document.querySelector('vite-error-overlay')),
}));
console.log('预览产物：', JSON.stringify(state));
console.log('错误：', errors.length ? errors.join(' | ') : '无');
await browser.close();
