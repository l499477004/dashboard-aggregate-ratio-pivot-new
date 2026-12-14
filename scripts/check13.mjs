import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newContext({ viewport: { width: 1180, height: 700 }, deviceScaleFactor: 2, locale: 'zh-CN' })
  .then(c => c.newPage());
await page.goto('http://localhost:5174/?mock=config', { waitUntil: 'load' });
await page.waitForSelector('.pt tbody tr');
await page.waitForTimeout(800);
await page.addStyleTag({ content: '.devbar{display:none!important}' });

const layout = await page.evaluate(() => {
  const panel = document.querySelector('.panel');
  const foot = document.querySelector('.panel-foot');
  const btn = document.querySelector('.save-btn');
  const p = panel.getBoundingClientRect();
  const f = foot.getBoundingClientRect();
  const b = btn.getBoundingClientRect();
  return {
    panelWidth: Math.round(p.width),
    footHeight: Math.round(f.height),
    btnBottomGap: Math.round(f.bottom - b.bottom),
    btnTopGap: Math.round(b.top - f.top),
  };
});
console.log('配置面板：', JSON.stringify(layout));

/* 滚动表格，确认表头依旧压住数据 */
const scroll = page.locator('.pt-scroll');
await scroll.evaluate(node => { node.scrollTop = 600; });
await page.waitForTimeout(300);
const overlap = await page.evaluate(() => {
  const head = document.querySelector('.pt thead tr:last-child th');
  const box = head.getBoundingClientRect();
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  return { inHead: Boolean(hit && hit.closest('thead')), tag: hit?.tagName, cls: hit?.className };
});
console.log('表头命中：', JSON.stringify(overlap));
await page.screenshot({ path: '.shots/ui/after-market.png' });

await browser.close();
