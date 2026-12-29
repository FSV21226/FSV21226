// Render the existing vector brand as the required Android TV launcher banner.
const fs = require('node:fs');
const path = require('node:path');
const puppeteer = require('puppeteer');
(async () => {
  const browser = await puppeteer.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 320, height: 180, deviceScaleFactor: 1 });
    const logo = fs.readFileSync(path.join(__dirname, '../assets/logo-firstseries.svg'), 'utf8');
    await page.setContent(`<style>body{margin:0;background:#0b1016;height:180px;display:flex;align-items:center;justify-content:center}svg{width:284px;height:auto}</style>${logo}`);
    const output = path.join(__dirname, '../../android/tv/src/main/res/drawable-xhdpi/tv_banner.png');
    fs.mkdirSync(path.dirname(output), { recursive: true });
    await page.screenshot({ path: output });
    console.log(output);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
