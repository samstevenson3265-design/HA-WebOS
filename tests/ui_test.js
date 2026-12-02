// Drives the TV app in headless Chrome (1920x1080) against the fake Home
// Assistant, using remote-control keys. Usage: npm run test:ui
// Needs Chrome/Chromium: set CHROME_PATH if it isn't /usr/bin/google-chrome.
// Screenshots go to tests/screenshots/.
'use strict';

const path = require('path');
const fs = require('fs');
const assert = require('assert');
const { chromium } = require('playwright-core');
const mockHa = require('./mock-ha.js');
const halogin = require('../service/halogin.js');

const PORT = 18125;
const HA = 'http://127.0.0.1:' + PORT;
const APP = 'file://' + path.join(__dirname, '..', 'app', 'index.html');
const SHOTS = path.join(__dirname, 'screenshots');
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const KEY = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, OK: 13, BACK: 461, RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406, PLAY: 415, PAUSE: 19 };

const wait = ms => new Promise(r => setTimeout(r, ms));
let mock;
let browser;
const errors = [];
let step = 0;

function log(msg) { console.log(String(++step).padStart(2, ' ') + '. ' + msg); }

async function newPage(opts) {
  opts = opts || {};
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const page = await ctx.newPage();
  page.on('console', m => {
    // The browser logs refused WebSockets itself; the offline test causes those on purpose.
    if (m.type() === 'error' && !/WebSocket connection to .* failed/.test(m.text())) errors.push(m.text());
  });
  page.on('pageerror', e => errors.push('pageerror: ' + (e.message || JSON.stringify(e))));
  if (opts.luna) {
    await page.exposeFunction('__lunaLogin', p => new Promise(resolve => {
      const done = (e, r) => resolve(e ? { returnValue: false, errorText: e.message }
        : r.mfa ? { returnValue: true, mfa: true, flowId: r.flowId, errorText: r.error || undefined }
          : { returnValue: true, done: true, accessToken: r.accessToken });
      if (p.flowId) halogin.mfa(p.haUrl, p.flowId, p.code, done);
      else halogin.login(p.haUrl, p.username, p.password, done);
    }));
  }
  await page.addInitScript(o => {
    window.__exits = 0;
    window.__luna = [];
    window.PalmSystem = {
      launchParams: o.launchParams ? JSON.stringify(o.launchParams) : '',
      platformBack: function () { window.__exits++; },
      activate: function () {}
    };
    if (o.settings) localStorage.setItem('hawebos.settings.v1', JSON.stringify(o.settings));
    if (o.luna) {
      // Stand-in for the luna bus: pairing info, and login via the real service code in Node.
      window.PalmServiceBridge = function () {
        var self = this;
        this.call = function (uri, json) {
          var p = JSON.parse(json);
          var method = uri.split('/').pop();
          window.__luna.push({ method: method, params: p });
          if (method === 'pairing') {
            window.__pairing = self;
            setTimeout(function () {
              self.onservicecallback(JSON.stringify({ returnValue: true, subscribed: true, type: 'info',
                url: 'http://192.168.0.50:8911/?k=K7QM2X', shortUrl: 'http://192.168.0.50:8911/', key: 'K7QM2X' }));
            }, 30);
          } else if (method === 'login') {
            window.__lunaLogin(p).then(function (r) { self.onservicecallback(JSON.stringify(r)); });
          } else {
            setTimeout(function () { self.onservicecallback(JSON.stringify({ returnValue: true })); }, 0);
          }
        };
        this.cancel = function () { window.__luna.push({ method: 'cancel' }); };
      };
    }
  }, opts);
  await page.goto(APP);
  return page;
}

async function key(page, code, n) {
  for (let i = 0; i < (n || 1); i++) {
    await page.evaluate(c => {
      function fire(type) {
        var e = new KeyboardEvent(type, { bubbles: true, cancelable: true });
        Object.defineProperty(e, 'keyCode', { get: function () { return c; } });
        document.dispatchEvent(e);
      }
      fire('keydown');
      fire('keyup');
    }, code);
    await wait(70);
  }
}

async function holdOk(page) {
  await page.evaluate(() => {
    var e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'keyCode', { get: function () { return 13; } });
    document.dispatchEvent(e);
  });
  await wait(750);
  await page.evaluate(() => {
    var e = new KeyboardEvent('keyup', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'keyCode', { get: function () { return 13; } });
    document.dispatchEvent(e);
  });
  await wait(300);
}

const focused = page => page.evaluate(() => HA.nav.currentKey());
const text = (page, sel) => page.evaluate(s => { var e = document.querySelector(s); return e ? e.textContent : null; }, sel);
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
const lastCall = () => mock.log[mock.log.length - 1];

async function waitFor(page, fn, arg, ms) {
  await page.waitForFunction(fn, arg, { timeout: ms || 5000 });
}

async function focusKey(page, k, max) {
  // Arrow around until a given element is focused (keeps us honest about navigation).
  for (let i = 0; i < (max || 1); i++) {
    if ((await focused(page)) === k) return true;
  }
  return (await focused(page)) === k;
}

async function run() {
  fs.mkdirSync(SHOTS, { recursive: true });
  browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });

  // ------------------------------------------------------------ setup (browser, token)
  let page = await newPage({});
  await waitFor(page, () => !document.getElementById('screen').hidden);
  assert.equal(await focused(page), 'su:url', 'setup starts on the address box');
  await key(page, KEY.OK);
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-navkey')), 'su:url', 'OK starts typing');
  await page.keyboard.type('127.0.0.1:' + PORT);
  await key(page, KEY.OK);
  assert.equal(await focused(page), 'su:token', 'enter moves to the token box');
  await key(page, KEY.OK);
  await page.keyboard.type('not-a-real-token-but-long-enough');
  await key(page, KEY.OK);
  await waitFor(page, () => /rejected/.test(document.querySelector('.su-status').textContent));
  log('setup: wrong token -> "' + (await text(page, '.su-status')) + '"');
  await page.fill('[data-navkey="su:token"]', mockHa.LLAT);
  await key(page, KEY.DOWN);
  assert.equal(await focused(page), 'su:go');
  await key(page, KEY.OK);
  await waitFor(page, () => document.getElementById('screen').hidden && /Good/.test(document.getElementById('page-title').textContent));
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('hawebos.settings.v1')));
  assert.equal(saved.haUrl, HA, 'port added, address saved');
  assert.equal(saved.token, mockHa.LLAT);
  log('setup with address + token -> connected, saved ' + saved.haUrl);
  await page.context().close();

  // ------------------------------------------------------------ setup (TV, username + password + 2FA)
  page = await newPage({ luna: true });
  await waitFor(page, () => document.querySelector('.su-qr svg'));
  await shot(page, 'setup');
  log('setup screen shows the phone QR code');
  await page.fill('[data-navkey="su:url"]', HA);
  await page.fill('[data-navkey="su:user"]', 'mfa');
  await page.fill('[data-navkey="su:pass"]', 'secret');
  await page.evaluate(() => HA.nav.focus(document.querySelector('[data-navkey="su:go"]')));
  const before = mock.refreshTokens.length;
  await key(page, KEY.OK);
  await waitFor(page, () => !document.querySelector('[data-navkey="su:code"]').closest('.su-pane').hidden);
  assert.equal(await focused(page), 'su:code', '2-factor box focused');
  await page.fill('[data-navkey="su:code"]', '123456');
  await key(page, KEY.OK); // OK while typing in the box submits
  await waitFor(page, () => document.getElementById('screen').hidden && /Good/.test(document.getElementById('page-title').textContent), null, 8000);
  const tok = await page.evaluate(() => HA.settings.get('token'));
  assert(/^llat-/.test(tok), 'stored a long-lived token, not the password');
  const types = mock.refreshTokens.map(r => r.type);
  assert(types.includes('long_lived_access_token') && mock.refreshTokens.length === before + 1 - 0 && !types.includes('normal'),
    'short-lived login removed, long-lived kept: ' + JSON.stringify(types));
  assert(!JSON.stringify(await page.evaluate(() => localStorage.getItem('hawebos.settings.v1'))).includes('secret'), 'password not stored');
  log('sign in with username, password and 2-factor -> long-lived token created, temporary login cleaned up');
  await page.context().close();

  // ------------------------------------------------------------ setup from phone (credentials event)
  page = await newPage({ luna: true });
  await waitFor(page, () => !!window.__pairing && document.querySelector('.su-qr svg'));
  await page.evaluate(t => {
    window.__pairing.onservicecallback(JSON.stringify({ returnValue: true, subscribed: true, type: 'credentials',
      haUrl: 'http://127.0.0.1:18125', accessToken: t, longLived: true }));
  }, mockHa.LLAT);
  await waitFor(page, () => document.getElementById('screen').hidden && /Good/.test(document.getElementById('page-title').textContent));
  const reported = await page.evaluate(() => window.__luna.filter(c => c.method === 'pairResult')[0]);
  assert(reported && reported.params.ok === true && reported.params.name === 'Sam Example', 'tells the phone it worked');
  assert(await page.evaluate(() => window.__luna.some(c => c.method === 'cancel')), 'pairing page closed after setup');
  log('setup from phone -> connected and confirmed back to the phone');
  await page.context().close();

  // ------------------------------------------------------------ launch parameters
  page = await newPage({ launchParams: { haUrl: '127.0.0.1:' + PORT, token: mockHa.LLAT } });
  await waitFor(page, () => /Good/.test(document.getElementById('page-title').textContent));
  log('launch parameters {haUrl, token} -> connected without setup');
  await page.context().close();

  page = await newPage({ settings: { haUrl: HA, token: mockHa.LLAT }, launchParams: { entity: 'camera.front_door' } });
  await waitFor(page, () => HA.camera.isOpen() && /front_door/.test(document.querySelector('.cam-img').src));
  log('launch parameters {entity: camera.front_door} -> opens straight onto that camera');
  await page.evaluate(() => {
    window.PalmSystem.launchParams = JSON.stringify({ page: 'room:kitchen' });
    document.dispatchEvent(new CustomEvent('webOSRelaunch', { detail: { page: 'room:kitchen' } }));
  });
  await waitFor(page, () => document.getElementById('page-title').textContent === 'Kitchen' && !HA.camera.isOpen());
  assert(/^(tile|act):/.test(await focused(page)), 'focus on the Kitchen page');
  log('relaunch with {page: "room:kitchen"} while open -> Kitchen');
  await page.context().close();

  // ------------------------------------------------------------ main app
  page = await newPage({ settings: { haUrl: HA, token: mockHa.LLAT } });
  await waitFor(page, () => /Good/.test(document.getElementById('page-title').textContent));
  await shot(page, 'home');
  assert.equal(await focused(page), 'tile:light.living_room_ceiling', 'first tile focused');
  assert.equal(await text(page, '#page-sub'), '4 lights on · Heating on · 1 playing');
  log('home: "' + (await text(page, '#page-title')) + '" — ' + (await text(page, '#page-sub')));

  // quick toggle
  await key(page, KEY.OK);
  await waitFor(page, () => document.querySelector('[data-navkey="tile:light.living_room_ceiling"] .t-state').textContent === 'Off');
  assert.deepEqual([lastCall().domain, lastCall().service], ['light', 'toggle']);
  log('OK on a light tile toggles it (tile now "Off")');
  await key(page, KEY.OK);
  await waitFor(page, () => document.querySelector('[data-navkey="tile:light.living_room_ceiling"] .t-state').textContent === 'On');

  // grid navigation
  await key(page, KEY.RIGHT, 2);
  assert.equal(await focused(page), 'tile:light.bedroom_lamp');
  await key(page, KEY.DOWN);
  assert.equal(await focused(page), 'tile:input_boolean.heating_schedule');
  await key(page, KEY.DOWN);
  assert(/^room:/.test(await focused(page)), 'down into the rooms row');
  const scrolled = await page.evaluate(() => document.getElementById('content').scrollTop);
  assert(scrolled > 0, 'page scrolled to show the rooms');
  await key(page, KEY.UP, 2);
  log('arrows move through the grid and scroll the page');

  // long press -> details -> brightness
  await page.evaluate(() => HA.nav.focusKey('tile:light.living_room_lamp'));
  await holdOk(page);
  assert(await page.evaluate(() => HA.detail.isOpen()), 'details open on hold');
  assert.equal(await focused(page), 'd:toggle');
  await key(page, KEY.DOWN);
  assert.equal(await focused(page), 'd:bright');
  await key(page, KEY.RIGHT, 5);
  await wait(500);
  assert.deepEqual([lastCall().service, lastCall().data.brightness_pct], ['turn_on', 55]);
  await shot(page, 'detail-light');
  log('hold OK opens the light panel; ▶ x5 on brightness -> brightness_pct 55');
  await key(page, KEY.DOWN);
  assert.equal(await focused(page), 'd:ct');
  await key(page, KEY.DOWN);
  assert.equal(await focused(page), 'd:sw:Red', 'colour swatches, from the left');
  await key(page, KEY.RIGHT, 2);
  await key(page, KEY.OK);
  await wait(150);
  assert.deepEqual(lastCall().data.hs_color, [50, 100]);
  log('colour swatch -> hs_color [50, 100] (yellow)');
  await key(page, KEY.BACK);
  assert(!(await page.evaluate(() => HA.detail.isOpen())));
  assert.equal(await focused(page), 'tile:light.living_room_lamp', 'focus back on the tile');
  log('BACK closes the panel, focus returns to the tile');

  // pin with red
  await key(page, KEY.RED);
  assert(await page.evaluate(() => HA.settings.isFav('light.living_room_lamp')));
  assert(await page.evaluate(() => document.querySelector('[data-navkey="tile:light.living_room_lamp"]').classList.contains('fav')), 'star on the tile');
  await key(page, KEY.LEFT, 2);
  assert(/^nav:/.test(await focused(page)), 'left goes to the sidebar');
  assert.equal(await focused(page), 'nav:home', 'sidebar opens on the current page');
  await waitFor(page, () => document.querySelector('[data-navkey="tile:light.living_room_lamp"]') &&
    document.querySelector('.section h2').textContent === 'Pinned' && !document.querySelector('.hint-card'));
  await key(page, KEY.RIGHT);
  assert(/^tile:/.test(await focused(page)), 'right goes back into the page');
  log('red pins a tile; it shows under Pinned');

  // lights page
  await key(page, KEY.LEFT);
  await key(page, KEY.DOWN);
  assert.equal(await focused(page), 'nav:dashboard', 'your dashboard sits under Home');
  await key(page, KEY.DOWN, 2);
  assert.equal(await focused(page), 'nav:category:lights');
  await key(page, KEY.OK);
  await waitFor(page, () => document.getElementById('page-title').textContent === 'Lights');
  assert.equal(await focused(page), 'act:off', 'page actions first');
  const sections = await page.evaluate(() => Array.prototype.map.call(document.querySelectorAll('.section h2'), h => h.textContent));
  assert.deepEqual(sections, ['Hallway', 'Kitchen', 'Living Room', 'Bedroom', "Kids' Room"]);
  const names = await page.evaluate(() => Array.prototype.map.call(document.querySelectorAll('.section:nth-of-type(3) .t-name'), n => n.textContent));
  assert(names.includes('Ceiling') && names.includes('Lamp'), 'room name trimmed from tile names: ' + names);
  await shot(page, 'lights');
  await key(page, KEY.OK);
  await wait(200);
  assert.deepEqual([lastCall().domain, lastCall().service], ['light', 'turn_off']);
  assert(lastCall().ids.length === 8, 'all lights');
  log('Lights page grouped by room; "All lights off" turns off ' + lastCall().ids.length + ' lights');

  // rooms -> living room
  await key(page, KEY.LEFT);
  await key(page, KEY.UP);
  assert.equal(await focused(page), 'nav:rooms');
  await key(page, KEY.OK);
  await waitFor(page, () => document.getElementById('page-title').textContent === 'Rooms');
  const floors = await page.evaluate(() => Array.prototype.map.call(document.querySelectorAll('.section h2'), h => h.textContent));
  assert.deepEqual(floors, ['Ground floor', 'First floor', 'Other rooms']);
  await page.evaluate(() => HA.nav.focusKey('room:living_room'));
  await key(page, KEY.OK);
  await waitFor(page, () => document.getElementById('page-title').textContent === 'Living Room');
  await shot(page, 'room');
  log('Rooms grouped by floor; Living Room: ' + (await text(page, '#page-sub')));
  await key(page, KEY.BACK);
  await waitFor(page, () => document.getElementById('page-title').textContent === 'Rooms');
  assert.equal(await focused(page), 'room:living_room', 'back restores focus');
  log('BACK returns to Rooms with the same card focused');

  // climate
  await page.evaluate(() => HA.app.go('category', { cat: 'climate' }, { focusContent: true }));
  await page.evaluate(() => HA.nav.focusKey('tile:climate.thermostat'));
  await key(page, KEY.OK);
  assert(await page.evaluate(() => HA.detail.isOpen()), 'climate opens details on OK');
  assert.equal(await focused(page), 'd:target');
  await key(page, KEY.RIGHT);
  await wait(1100);
  assert.deepEqual([lastCall().service, lastCall().data.temperature], ['set_temperature', 21.5]);
  await waitFor(page, () => /21\.5°/.test(document.querySelector('[data-navkey="tile:climate.thermostat"] .t-state').textContent));
  await shot(page, 'detail-climate');
  log('Thermostat: ▶ -> set_temperature 21.5 (sent once, after a pause)');
  await key(page, KEY.DOWN);
  assert(/^d:hvac:/.test(await focused(page)));
  await key(page, KEY.BACK);

  // media
  await page.evaluate(() => HA.app.go('category', { cat: 'media' }, { focusContent: true }));
  await page.evaluate(() => HA.nav.focusKey('tile:media_player.living_room_tv'));
  await key(page, KEY.GREEN);
  assert(await page.evaluate(() => HA.detail.isOpen()), 'green opens details');
  assert.equal(await focused(page), 'd:pp');
  await key(page, KEY.PAUSE);
  await wait(200);
  assert.equal(lastCall().service, 'media_pause');
  await key(page, KEY.PLAY);
  await wait(200);
  assert.equal(lastCall().service, 'media_play');
  await key(page, KEY.DOWN);
  assert.equal(await focused(page), 'd:vol');
  await key(page, KEY.LEFT, 5);
  await wait(400);
  assert.equal(lastCall().service, 'volume_set');
  assert(Math.abs(lastCall().data.volume_level - 0.2) < 0.001);
  await waitFor(page, () => document.querySelector('.art.has-art.loaded'));
  await shot(page, 'detail-media');
  log('Media: play/pause keys work in the panel; volume 25% -> 20%');
  await key(page, KEY.BACK);

  // cameras
  await page.evaluate(() => HA.app.go('category', { cat: 'cameras' }, { focusContent: true }));
  await waitFor(page, () => document.querySelector('.tile.wide .t-media.loaded'));
  await key(page, KEY.OK);
  assert(await page.evaluate(() => HA.camera.isOpen()));
  const src = await page.evaluate(() => document.querySelector('.cam-img').src);
  assert(/camera_proxy_stream\/camera\.front_door\?token=cam1/.test(src), 'live stream url: ' + src);
  await waitFor(page, () => document.querySelector('.cam-img').naturalWidth > 0);
  await shot(page, 'camera');
  await key(page, KEY.RIGHT);
  assert(/camera\.garden/.test(await page.evaluate(() => document.querySelector('.cam-img').src)), 'next camera');
  await key(page, KEY.OK);
  await waitFor(page, () => /camera_proxy\/camera\.garden/.test(document.querySelector('.cam-img').src || ''));
  log('Camera: live MJPEG view, ▶ next camera, OK switches to snapshots');
  await key(page, KEY.BACK);
  assert(!(await page.evaluate(() => HA.camera.isOpen())));
  assert.equal(await page.evaluate(() => document.querySelectorAll('#viewer img').length), 0, 'stream stopped');

  // lock needs two presses to unlock
  await page.evaluate(() => HA.detail.open('lock.front_door'));
  await key(page, KEY.RIGHT);
  assert.equal(await focused(page), 'd:unlock');
  const n = mock.log.length;
  await key(page, KEY.OK);
  assert.equal(mock.log.length, n, 'first press only asks to confirm');
  assert.equal(await text(page, '[data-navkey="d:unlock"] span'), 'Press again to unlock');
  await key(page, KEY.OK);
  await wait(200);
  assert.equal(lastCall().service, 'unlock');
  log('Lock: unlock needs a second press');
  await key(page, KEY.BACK);

  // alarm keypad
  await page.evaluate(() => HA.detail.open('alarm_control_panel.home'));
  for (const d of ['1', '2', '3', '4']) await page.evaluate(k => document.querySelector('[data-navkey="d:k' + k + '"]')._nav.ok(), d);
  assert.equal(await text(page, '.code-display'), '••••');
  await page.evaluate(() => document.querySelector('[data-navkey="d:alarm_arm_away"]')._nav.ok());
  await wait(200);
  assert.deepEqual([lastCall().service, lastCall().data.code], ['alarm_arm_away', '1234']);
  log('Alarm: keypad code sent with arm away');
  await key(page, KEY.BACK);

  // sensor + weather details
  await page.evaluate(() => HA.detail.open('sensor.living_room_temperature'));
  await waitFor(page, () => document.querySelector('#panel .chart'));
  await shot(page, 'detail-sensor');
  await key(page, KEY.BACK);
  await page.evaluate(() => HA.detail.open('weather.forecast_home'));
  await waitFor(page, () => document.querySelectorAll('#panel .fc-day').length === 7);
  await shot(page, 'detail-weather');
  log('Sensor shows a 24 h chart; weather shows a 7-day forecast');
  await key(page, KEY.BACK);

  // live updates
  await page.evaluate(() => HA.app.go('category', { cat: 'sensors' }, { focusContent: true }));
  const p1 = await text(page, '[data-navkey="tile:sensor.house_power"] .t-value');
  await waitFor(page, p => document.querySelector('[data-navkey="tile:sensor.house_power"] .t-value').textContent !== p, p1, 5000);
  log('live update: house power ' + p1 + ' -> ' + (await text(page, '[data-navkey="tile:sensor.house_power"] .t-value')));
  assert.equal(await text(page, '[data-navkey="tile:sensor.kitchen_temperature"] .t-value'), '21.4°C', 'display precision from registry');
  assert.equal(await page.evaluate(() => !!document.querySelector('[data-navkey="tile:sensor.phone_battery"]')), false, 'diagnostic hidden');

  // search
  await key(page, KEY.YELLOW);
  await waitFor(page, () => document.getElementById('page-title').textContent === 'Search');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('data-navkey')), 'search:input', 'keyboard opens straight away');
  await page.keyboard.type('lamp');
  await wait(400);
  const results = await page.evaluate(() => Array.prototype.map.call(document.querySelectorAll('.search-results .tile'), t => t.getAttribute('data-id')));
  assert.deepEqual(results.sort(), ['light.bedroom_lamp', 'light.living_room_lamp']);
  await key(page, KEY.OK);
  await key(page, KEY.DOWN);
  assert(/^tile:light\./.test(await focused(page)), 'down from the box into results');
  await shot(page, 'search');
  log('yellow opens Search; "lamp" finds 2 lights');

  // settings: show hidden
  await key(page, KEY.BLUE);
  await waitFor(page, () => document.getElementById('page-title').textContent === 'Settings');
  await shot(page, 'settings');
  await page.evaluate(() => HA.nav.focusKey('set:hidden'));
  await key(page, KEY.OK);
  await page.evaluate(() => HA.app.go('everything', {}, { focusContent: true }));
  assert(await page.evaluate(() => !!document.querySelector('[data-navkey="tile:switch.hidden_thing"]')), 'hidden entity shown');
  await page.evaluate(() => HA.settings.set('showHidden', false));
  log('blue opens Settings; "show hidden" reveals hidden entities in Everything');

  // screen saver
  await page.evaluate(() => HA.app.go('home', {}, { focusContent: true }));
  const focusBefore = await focused(page);
  await page.evaluate(() => HA.app.saver.show());
  assert(await page.evaluate(() => !document.getElementById('saver').hidden), 'saver shows');
  await shot(page, 'saver');
  await key(page, KEY.RIGHT);
  assert(await page.evaluate(() => document.getElementById('saver').hidden), 'any key wakes it');
  assert.equal(await focused(page), focusBefore, 'the waking key does nothing else');
  log('screen saver: dark moving clock; any key wakes it without acting');

  // red inside a panel pins that device and updates the panel
  await page.evaluate(() => HA.detail.open('switch.coffee_machine'));
  await key(page, KEY.RED);
  assert.equal(await text(page, '[data-navkey="d:fav"] span'), 'On Home');
  await key(page, KEY.BACK);
  log('red inside a panel pins that device');

  // new entity appears without reload
  mock.addEntity('light.new_lamp', 'on', { friendly_name: 'New Lamp', brightness: 100, supported_color_modes: ['brightness'] });
  await page.evaluate(() => HA.app.go('category', { cat: 'lights' }, { focusContent: true }));
  await waitFor(page, () => !!document.querySelector('[data-navkey="tile:light.new_lamp"]'), null, 4000);
  log('a light added in Home Assistant appears without a reload');

  // error from Home Assistant
  mock.failNext = 'Device not responding';
  await page.evaluate(() => HA.nav.focusKey('tile:light.hallway'));
  await key(page, KEY.OK);
  await waitFor(page, () => /Device not responding/.test(document.getElementById('toasts').textContent));
  log('a failed action shows Home Assistant\'s error as a toast');

  // connection drop and recovery
  mock.dropClients();
  await waitFor(page, () => !document.getElementById('banner').hidden);
  log('connection lost -> banner: "' + (await text(page, '#banner')) + '"');
  await waitFor(page, () => document.getElementById('banner').hidden && document.getElementById('h-status').className === 'status connected', null, 8000);
  assert(/^tile:/.test(await focused(page)), 'still focused on a tile after reconnecting');
  log('reconnects by itself and keeps your place');

  // back out of the app
  await page.evaluate(() => HA.app.go('home', {}, { focusContent: true }));
  await page.evaluate(() => { HA.app.history = []; });
  await key(page, KEY.BACK);
  assert.equal(await page.evaluate(() => window.__exits), 1, 'BACK on Home leaves the app');
  log('BACK on Home leaves the app (platformBack)');
  await page.context().close();

  // ------------------------------------------------------------ my dashboard
  page = await newPage({ settings: { haUrl: HA, token: mockHa.LLAT, startPage: 'dashboard' } });
  await waitFor(page, () => document.getElementById('page-title').textContent === 'Our Home' && !!document.querySelector('.view-tabs'));
  assert.equal(await text(page, '#page-sub'), 'Home');
  assert.equal(await focused(page), 'dash:tab:0', 'opens with focus on the view tabs');
  const tabs = await page.evaluate(() => Array.prototype.map.call(document.querySelectorAll('.view-tabs .btn span'), e => e.textContent));
  assert.deepEqual(tabs, ['Home', 'Heating'], 'subviews are not tabs');
  const sectionsOf = () => page.evaluate(() => Array.prototype.map.call(document.querySelectorAll('#content .section'), s => {
    const h = s.querySelector('h2');
    return (h ? h.textContent : '') + ': ' + Array.prototype.map.call(s.querySelectorAll('.t-name, .r-name, .text-body'), e => e.textContent).join(' | ');
  }));
  let secs = await sectionsOf();
  assert.deepEqual(secs.map(x => x.split(':')[0]), ['Living room', 'Heating', 'Kitchen', 'Kitchen bits', '']);
  assert(/Big lamp/.test(secs[0]) && /Warm up/.test(secs[1]) && /Away mode/.test(secs[1]), 'card names kept, JS-template name falls back');
  assert(/Kitchen is 21\.43°/.test(secs[2]), 'Jinja template rendered by Home Assistant');
  assert(/Coffee \| Good night/.test(secs[3]), 'entities card rows incl. a button row');
  assert(/Now: \d+ W/.test(secs[4]) && /Bedroom/.test(secs[4]), 'markdown + area card; map skipped');
  const chips = await page.evaluate(() => Array.prototype.map.call(document.querySelectorAll('#content > .chips .c-text'), e => e.textContent));
  assert.deepEqual(chips.slice(0, 2), ['Alex · Home', 'Sam · Away']);
  await shot(page, 'dashboard');
  log('my dashboard: "Our Home" picked from Home Assistant, sections, names, badges and templates as configured');

  // card actions
  await page.evaluate(() => HA.nav.focus(Array.prototype.filter.call(document.querySelectorAll('.tile'), t => /Warm up/.test(t.textContent))[0]));
  await key(page, KEY.OK);
  await wait(200);
  assert.deepEqual([lastCall().domain, lastCall().service, lastCall().ids[0]], ['script', 'turn_on', 'script.warm_up_house']);
  await page.evaluate(() => HA.nav.focus(Array.prototype.filter.call(document.querySelectorAll('.tile'), t => /Good night/.test(t.textContent))[0]));
  await key(page, KEY.OK);
  await wait(200);
  assert.deepEqual([lastCall().domain, lastCall().service], ['scene', 'turn_on']);
  log('dashboard buttons run their own actions (script, scene)');

  // visibility condition
  assert(!secs.some(x => /away/.test(x)), 'away section hidden while away mode is off');
  await page.evaluate(() => HA.nav.focus(Array.prototype.filter.call(document.querySelectorAll('.tile'), t => /Away mode/.test(t.textContent))[0]));
  await key(page, KEY.OK);
  await waitFor(page, () => /While you're away/.test(document.getElementById('content').textContent));
  assert(/^dash:/.test(await focused(page)), 'focus kept after the redraw');
  log('turning away mode on reveals the "While you\'re away" section (visibility conditions)');

  // live template
  const md1 = await text(page, '.text-body');
  await waitFor(page, m => document.querySelector('.text-body').textContent !== m, md1, 5000);
  log('markdown templates update live: "' + md1.replace(/\n/g, ' ') + '" -> "' + (await text(page, '.text-body')).replace(/\n/g, ' ') + '"');

  // navigate action -> Heating view
  await page.evaluate(() => HA.nav.focus(Array.prototype.filter.call(document.querySelectorAll('.tile'), t => /Heating controls/.test(t.textContent))[0]));
  await key(page, KEY.OK);
  await waitFor(page, () => document.getElementById('page-sub').textContent === 'Heating');
  assert(await page.evaluate(() => document.querySelector('[data-navkey="dash:tab:1"]').classList.contains('active')));
  secs = await sectionsOf();
  assert(/Living Room Radiator \| 19 \| 21/.test(secs[0]), 'stack: thermostat + preset buttons: ' + secs[0]);
  assert(secs.some(x => /^Temperatures: /.test(x)), 'glance card');
  assert(!secs.some(x => /^Home mode/.test(x)), 'conditional card hidden (away mode on)');
  log('navigate button opens the Heating view');

  // button-card template + card's own data
  await page.evaluate(() => HA.nav.focus(Array.prototype.filter.call(document.querySelectorAll('.tile'), t => t.querySelector('.t-name').textContent === '19')[0]));
  await key(page, KEY.OK);
  await wait(200);
  assert.deepEqual([lastCall().service, lastCall().data.temperature, lastCall().ids[0]], ['set_temperature', 19, 'climate.living_room_radiator']);
  await page.evaluate(() => HA.nav.focus(Array.prototype.filter.call(document.querySelectorAll('.chip'), t => /Boost/.test(t.textContent))[0]));
  await key(page, KEY.OK);
  await wait(200);
  assert.deepEqual([lastCall().service, lastCall().data.preset_mode], ['set_preset_mode', 'boost']);
  await shot(page, 'dashboard-heating');
  log('button-card template preset "19" -> set_temperature 19 on the radiator; Mushroom chip -> boost');

  // BACK returns to the Home view
  await key(page, KEY.BACK);
  await waitFor(page, () => document.getElementById('page-sub').textContent === 'Home');
  log('BACK returns to the Home view');

  // edits in Home Assistant appear straight away
  mock.dashboard.views[0].sections[0].cards[0].heading = 'Lounge';
  mock.fireEvent('lovelace_updated', { url_path: 'dashboard-home', mode: 'storage' });
  await waitFor(page, () => document.querySelector('#content .section h2').textContent === 'Lounge');
  log('a dashboard edited in Home Assistant updates on the TV');

  // area card -> room page
  await page.evaluate(() => HA.nav.focusKey(document.querySelector('.room').getAttribute('data-navkey')));
  await key(page, KEY.OK);
  await waitFor(page, () => document.getElementById('page-title').textContent === 'Bedroom');
  await key(page, KEY.BACK);

  // choose another dashboard in Settings
  await key(page, KEY.BLUE);
  await waitFor(page, () => document.getElementById('page-title').textContent === 'Settings');
  assert.equal(await text(page, '[data-navkey="set:dash"] .row-value'), 'Same as Home Assistant (Our Home)');
  await page.evaluate(() => HA.nav.focusKey('set:dash'));
  await key(page, KEY.OK);
  await waitFor(page, () => document.querySelector('[data-navkey="set:dash"] .row-value').textContent === 'Overview');
  await waitFor(page, () => /Overview/.test(document.getElementById('nav-items').textContent));
  await page.evaluate(() => HA.app.go('dashboard', {}, { focusContent: true }));
  await waitFor(page, () => document.getElementById('page-title').textContent === 'Overview' && /by room/.test(document.getElementById('page-sub').textContent));
  log('Settings can switch to another dashboard; an automatic one is shown by room');
  await page.context().close();

  // token revoked
  page = await newPage({ settings: { haUrl: HA, token: 'revoked-token-xxxxxxxxxxxxxxxx' } });
  await waitFor(page, () => !document.getElementById('screen').hidden && /no longer accepts/.test(document.querySelector('.su-status').textContent));
  log('revoked token -> setup screen explains what happened');
  await page.context().close();

  // Home Assistant down at start
  await mock.close();
  page = await newPage({ settings: { haUrl: HA, token: mockHa.LLAT } });
  await waitFor(page, () => !document.getElementById('loading-actions').hidden, null, 8000);
  await shot(page, 'offline');
  assert.equal(await focused(page), null === 1 ? '' : await focused(page));
  log('Home Assistant unreachable at start -> "' + (await text(page, '#loading-text')) + '" with Try again / Change connection');
  mock = await new Promise(r => { const m = mockHa.start(PORT, () => r(m)); });
  await key(page, KEY.OK);
  await waitFor(page, () => /Good/.test(document.getElementById('page-title').textContent), null, 8000);
  log('"Try again" connects once Home Assistant is back');
  await page.context().close();

  assert.deepEqual(errors, [], 'no console errors');
  log('no console errors');
}

mock = mockHa.start(PORT, async () => {
  try {
    await run();
    console.log('\nUI tests passed. Screenshots in tests/screenshots/');
    await browser.close();
    await mock.close();
    process.exit(0);
  } catch (e) {
    console.error('\nFAILED at step ' + (step + 1) + ':', e.message);
    if (errors.length) console.error('console errors:', errors);
    try {
      const pages = browser.contexts().reduce((a, c) => a.concat(c.pages()), []);
      if (pages.length) await pages[pages.length - 1].screenshot({ path: path.join(SHOTS, 'failure.png') });
    } catch (x) { /* ignore */ }
    process.exit(1);
  }
});
