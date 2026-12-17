// Renders each random build in the sim and screenshots it to $OUT/<i>-full.png (default /tmp/bench/shots).
const { chromium } = require('playwright');
const fs = require('fs');
const builds = JSON.parse(fs.readFileSync('/tmp/bench/builds.json', 'utf8'));
const vw = Number(process.argv[2] ?? 1400), vh = Number(process.argv[3] ?? 900), dpr = Number(process.argv[4] ?? 1);
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: dpr });
  await p.goto('http://127.0.0.1:5179/'); await p.waitForTimeout(2500);
  for (let i = 0; i < builds.length; i++) {
    await p.getByRole('button', { name: 'Import', exact: true }).first().click();
    await p.getByLabel('Paste a build code').fill(builds[i].code);
    await p.waitForTimeout(150);
    await p.locator('.dialog').getByRole('button', { name: 'Import', exact: true }).click();
    await p.waitForTimeout(400);
    // close any follow-up dialog
    for (let k = 0; k < 3 && (await p.locator('.dialog-backdrop').count()); k++) { await p.keyboard.press('Escape'); await p.waitForTimeout(150); }
    await p.mouse.move(2, 2);
    await p.screenshot({ path: `${process.env.OUT ?? '/tmp/bench/shots'}/${i}-full.png` });
  }
  await b.close();
})();
