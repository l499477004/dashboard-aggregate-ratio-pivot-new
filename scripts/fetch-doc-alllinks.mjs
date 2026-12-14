import { chromium } from 'playwright';
const url = process.argv[2] || 'https://feishu.feishu.cn/docx/Ddacd0miwoNAHax8WGVctD0znOg';
const browser = await chromium.launch();
const page = await browser.newPage({ ignoreHTTPSErrors: true });
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(7000);
const links = await page.evaluate(() => {
  const bm = window.DATA?.clientVars?.data?.block_map || {};
  const out = [];
  for (const block of Object.values(bm)) {
    const apool = block.data?.text?.apool;
    if (!apool) continue;
    for (const [k, attrib] of Object.entries(apool.numToAttrib)) {
      if (attrib[0] === 'link' || attrib[0] === 'inline-component') {
        out.push({
          text: block.data.text.initialAttributedTexts?.text?.['0']?.slice(0, 100),
          type: attrib[0],
          value: decodeURIComponent(String(attrib[1])).slice(0, 500),
        });
      }
    }
  }
  return out;
});
console.log(JSON.stringify(links, null, 2));
await browser.close();
