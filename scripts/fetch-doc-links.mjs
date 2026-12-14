import { chromium } from 'playwright';

const url = process.argv[2] || 'https://feishu.feishu.cn/docx/Ddacd0miwoNAHax8WGVctD0znOg';
const browser = await chromium.launch();
const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 1400, height: 900 } });
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(7000);

const result = await page.evaluate(() => {
  const data = window.DATA?.clientVars?.data;
  if (!data) return { error: 'no DATA.clientVars.data', keys: Object.keys(window.DATA || {}) };
  const bm = data.block_map;
  if (!bm) return { error: 'no block_map', keys: Object.keys(data).slice(0, 40) };
  const first = Object.values(bm)[0];
  const hits = [];
  for (const [id, block] of Object.entries(bm)) {
    const raw = JSON.stringify(block);
    if (/交流群|寻求帮助|反馈|开发者中心|上传插件|服务地址|二维码|工单|技术支持/.test(raw)) {
      hits.push({ id, raw: raw.slice(0, 4000) });
    }
  }
  return { blockCount: Object.keys(bm).length, firstKeys: Object.keys(first || {}), hits, topKeys: Object.keys(data) };
});

console.log(JSON.stringify(result, null, 2).slice(0, 50000));
await browser.close();
