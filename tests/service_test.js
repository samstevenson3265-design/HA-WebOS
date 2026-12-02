// Runs the real service against the fake Home Assistant, with a stand-in
// for webos-service. Usage: npm run test:service
'use strict';

const path = require('path');
const http = require('http');
const assert = require('assert');
const mockHa = require('./mock-ha.js');

const HA_PORT = 18124;
const HA = 'http://127.0.0.1:' + HA_PORT;
const wait = ms => new Promise(r => setTimeout(r, ms));

function req(method, urlPath, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const r = http.request({ host: '127.0.0.1', port: 8911, path: urlPath, method,
      headers: data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {} }, res => {
      let text = '';
      res.on('data', c => text += c);
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(text); } catch (e) { json = null; }
        resolve({ status: res.statusCode, type: res.headers['content-type'], text, json });
      });
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

function call(svc, method, payload) {
  return new Promise(resolve => svc.call(method, payload, resolve));
}

async function run(mock) {
  const halogin = require('../service/halogin.js');
  const login = (u, p) => new Promise(res => halogin.login(HA, u, p, (e, r) => res({ e, r })));

  // ---- halogin directly
  let r = await login('sam', 'secret');
  assert(!r.e, r.e && r.e.message);
  assert(r.r.done && /^short-/.test(r.r.accessToken), 'got an access token');
  console.log('login ok -> access token');

  r = await login('sam', 'wrong');
  assert(r.e && /Wrong username or password/.test(r.e.message), 'bad password message');
  console.log('bad password ->', r.e.message);

  r = await login('mfa', 'secret');
  assert(!r.e && r.r.mfa && r.r.flowId, 'mfa step');
  const flowId = r.r.flowId;
  let m = await new Promise(res => halogin.mfa(HA, flowId, '000000', (e, x) => res({ e, x })));
  assert(!m.e && m.x.mfa && /code didn/.test(m.x.error), 'wrong code asks again');
  m = await new Promise(res => halogin.mfa(HA, flowId, '123 456', (e, x) => res({ e, x })));
  assert(!m.e && m.x.done, 'mfa done');
  console.log('2-factor ok');

  r = await new Promise(res => halogin.login('http://127.0.0.1:1', 'sam', 'secret', (e, x) => res({ e, x })));
  assert(r.e && /Nothing answered/.test(r.e.message), 'refused message');
  console.log('unreachable ->', r.e.message);

  // ---- the service over the luna stand-in
  require(path.join(__dirname, '../service/service.js'));
  const svc = global.__svc;
  const ping = await call(svc, 'ping', {});
  assert.equal(ping.returnValue, true);

  const viaLuna = await call(svc, 'login', { haUrl: HA, username: 'sam', password: 'secret' });
  assert(viaLuna.returnValue && viaLuna.accessToken, 'luna login');
  const viaLunaBad = await call(svc, 'login', { haUrl: HA, username: 'sam', password: 'nope' });
  assert.equal(viaLunaBad.returnValue, false);
  console.log('luna login ok, bad ->', viaLunaBad.errorText);

  // phone setup page
  const events = [];
  const sub = svc.call('pairing', { subscribe: true, haUrl: HA }, p => events.push(p));
  await wait(300);
  assert.equal(events[0].type, 'info');
  const key = events[0].key;
  assert(/^[A-Z2-9]{6}$/.test(key), 'key format');
  assert.equal(svc.alive, 1, 'keep-alive held while pairing');
  console.log('pairing info:', events[0].url);

  let res = await req('GET', '/?k=' + key);
  assert.equal(res.status, 200);
  assert(/Set up HA Home/.test(res.text));
  res = await req('GET', '/api/info?k=WRONG1');
  assert.equal(res.status, 403);
  res = await req('GET', '/api/info?k=' + key);
  assert.equal(res.json.haUrl, HA);

  res = await req('POST', '/api/setup', { k: key, haUrl: HA, token: 'abc' });
  assert.equal(res.status, 400, 'short token rejected');

  res = await req('POST', '/api/setup', { k: key, haUrl: '127.0.0.1:' + HA_PORT, token: mockHa.LLAT });
  assert.equal(res.json.ok, true);
  await wait(50);
  const cred = events.find(e => e.type === 'credentials');
  assert(cred && cred.accessToken === mockHa.LLAT && cred.longLived === true && cred.haUrl === HA, 'token forwarded to app');
  res = await req('GET', '/api/status?k=' + key);
  assert.equal(res.json.status.state, 'checking');
  await call(svc, 'pairResult', { ok: true, name: 'Sam Example' });
  res = await req('GET', '/api/status?k=' + key);
  assert.equal(res.json.status.state, 'connected');
  console.log('phone token flow ok');

  // phone sign-in with 2-factor
  events.length = 0;
  res = await req('POST', '/api/setup', { k: key, haUrl: HA, username: 'mfa', password: 'secret' });
  assert(res.json.mfa && res.json.flowId, 'phone gets mfa step');
  res = await req('POST', '/api/setup', { k: key, haUrl: HA, flowId: res.json.flowId, code: '123456' });
  assert.equal(res.json.ok, true);
  await wait(50);
  const cred2 = events.find(e => e.type === 'credentials');
  assert(cred2 && cred2.longLived === false && /^short-/.test(cred2.accessToken), 'short token forwarded');
  console.log('phone sign-in + 2-factor ok');

  // nobody else gets in
  for (let i = 0; i < 10; i++) await req('GET', '/api/info?k=BAD' + i);
  res = await req('GET', '/api/info?k=' + key);
  assert.equal(res.status, 403, 'locked after 10 wrong keys');
  console.log('wrong keys lock the page for a minute');

  sub.cancel();
  await wait(100);
  assert.equal(svc.alive, 0, 'keep-alive released');
  await req('GET', '/').then(() => assert.fail('server should be stopped'), () => {});
  console.log('pairing server stops when the app leaves');
}

const mock = mockHa.start(HA_PORT, async () => {
  try {
    await run(mock);
    console.log('\nservice tests passed');
    await mock.close();
    process.exit(0);
  } catch (e) {
    console.error(e);
    process.exit(1);
  }
});
