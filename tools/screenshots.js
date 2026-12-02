// Takes the README screenshots (docs/*.png) against the fake Home Assistant.
// Usage: node tools/screenshots.js   (needs Chrome; set CHROME_PATH if not /usr/bin/google-chrome)
'use strict';

const path = require('path');
const { chromium } = require('playwright-core');
const mockHa = require('../tests/mock-ha.js');

const PORT = 18126;
const APP = 'file://' + path.join(__dirname, '..', 'app', 'index.html');
const OUT = path.join(__dirname, '..', 'docs');
const wait = ms => new Promise(r => setTimeout(r, ms));

async function main(mock) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });

  async function open(settings, luna) {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const page = await ctx.newPage();
    await page.addInitScript(o => {
      if (o.settings) localStorage.setItem('hawebos.settings.v1', JSON.stringify(o.settings));
      if (o.luna) {
        window.PalmServiceBridge = function () {
          var self = this;
          this.call = function (uri) {
            if (/pairing$/.test(uri)) {
              setTimeout(function () {
                self.onservicecallback(JSON.stringify({ returnValue: true, type: 'info', url: 'http://192.168.0.50:8911/?k=K7QM2X', shortUrl: 'http://192.168.0.50:8911/', key: 'K7QM2X' }));
              }, 10);
            }
          };
          this.cancel = function () {};
        };
      }
    }, { settings, luna });
    await page.goto(APP);
    return page;
  }

  const clearToasts = page => page.evaluate(() => { document.getElementById('toasts').innerHTML = ''; });
  const snap = async (page, name) => { await clearToasts(page); await wait(350); await page.screenshot({ path: path.join(OUT, name + '.png') }); };

  let page = await open(null, true);
  await page.waitForFunction(() => document.querySelector('.su-qr svg'));
  await snap(page, 'setup');
  await page.context().close();

  page = await open({ haUrl: 'http://127.0.0.1:' + PORT, token: mockHa.LLAT, favourites: ['climate.thermostat', 'light.living_room_lamp', 'input_boolean.away_mode', 'scene.movie_night', 'camera.front_door'] });
  await page.waitForFunction(() => /Good/.test(document.getElementById('page-title').textContent));
  await page.waitForFunction(() => document.querySelector('.tile.has-media .t-media.loaded'));
  await snap(page, 'home');

  await page.evaluate(() => { HA.app.go('room', { area: 'living_room' }, { focusContent: true }); HA.nav.focusKey('tile:light.living_room_lamp'); });
  await snap(page, 'room');

  await page.evaluate(() => HA.detail.open('light.living_room_lamp'));
  await page.evaluate(() => HA.nav.focusKey('d:bright'));
  await snap(page, 'light');
  await page.evaluate(() => HA.detail.close());

  await page.evaluate(() => { HA.app.go('category', { cat: 'climate' }, { focusContent: true }); HA.detail.open('climate.thermostat'); });
  await snap(page, 'climate');
  await page.evaluate(() => HA.detail.close());

  await page.evaluate(() => { HA.app.go('category', { cat: 'media' }, { focusContent: true }); HA.detail.open('media_player.living_room_tv'); });
  await page.waitForFunction(() => document.querySelector('.art.loaded'));
  await snap(page, 'media');
  await page.evaluate(() => HA.detail.close());

  await page.evaluate(() => HA.app.go('rooms', {}, { focusContent: true }));
  await snap(page, 'rooms');

  await page.evaluate(() => HA.app.go('dashboard', {}, { focusContent: true }));
  await page.waitForFunction(() => document.getElementById('page-title').textContent === 'Our Home' && document.querySelector('.view-tabs'));
  await page.waitForFunction(() => document.querySelector('.tile.has-media .t-media.loaded'));
  await snap(page, 'dashboard');

  await browser.close();
}

const mock = mockHa.start(PORT, () => {
  main(mock).then(() => mock.close()).then(() => { console.log('docs/*.png updated'); process.exit(0); },
    e => { console.error(e); process.exit(1); });
});
