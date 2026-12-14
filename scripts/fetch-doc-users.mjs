import { chromium } from 'playwright';
const url = process.argv[2];
const browser = await chromium.launch();
const page = await browser.newPage({ ignoreHTTPSErrors: true });
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(8000);
const out = await page.evaluate(() => {
  const data = window.DATA?.clientVars?.data;
  const um = data?.user_map || {};
  const hits = [];
  const bm = data?.block_map || {};
  for (const b of Object.values(bm)) {
    const pool = b.data?.text?.apool?.numToAttrib || {};
    for (const attrib of Object.values(pool)) {
      if (attrib[0] === 'user') {
        const uid = JSON.parse(attrib[1]).uid;
        hits.push({ uid, name: um[uid]?.name, enName: um[uid]?.en_name });
      }
    }
  }
  return hits;
});
console.log(JSON.stringify(out, null, 2));
await browser.close();
