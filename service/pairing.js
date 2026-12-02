/*
 * Phone setup page, served by the TV while the app's setup screen is open.
 *
 *   GET  /?k=KEY         the phone page (phone/index.html)
 *   GET  /api/info?k=    address the TV already knows, current status
 *   POST /api/setup      {k, haUrl, token}              use an access token
 *                        {k, haUrl, username, password} sign in
 *                        {k, haUrl, flowId, code}       2-factor code
 *   GET  /api/status?k=  waiting | checking | connected | failed
 *
 * Every request needs the one-time key shown in the TV's QR code, so nobody
 * else on the network can point the TV at a different server. The server
 * only runs while the setup screen is open.
 *
 * Plain Node (ES5), no webOS bits, so it can be tested on any computer.
 */
'use strict';

var http = require('http');
var fs = require('fs');
var os = require('os');
var path = require('path');
var crypto = require('crypto');
var urlLib = require('url');
var halogin = require('./halogin');

var DEFAULT_PORT = 8911;
var PAGE = path.join(__dirname, 'phone', 'index.html');
var KEY_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function tvAddress() {
  var ifs = os.networkInterfaces();
  var names = Object.keys(ifs).sort(function (a, b) {
    function rank(n) { return /^wlan/.test(n) ? 0 : /^eth/.test(n) ? 1 : 2; }
    return rank(a) - rank(b);
  });
  for (var i = 0; i < names.length; i++) {
    var list = ifs[names[i]] || [];
    for (var j = 0; j < list.length; j++) {
      var a = list[j];
      if ((a.family === 'IPv4' || a.family === 4) && !a.internal) return a.address;
    }
  }
  return null;
}

function makeKey() {
  var bytes = crypto.randomBytes(6);
  var s = '';
  for (var i = 0; i < 6; i++) s += KEY_CHARS.charAt(bytes[i] % KEY_CHARS.length);
  return s;
}

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

function readJson(req, cb) {
  var chunks = [];
  var size = 0;
  var failed = false;
  req.on('data', function (c) {
    size += c.length;
    if (size > 16384) {
      failed = true;
      req.destroy();
      cb(new Error('Too big'));
      return;
    }
    chunks.push(c);
  });
  req.on('end', function () {
    if (failed) return;
    var text = Buffer.concat(chunks).toString('utf8');
    if (!text) return cb(null, {});
    try { cb(null, JSON.parse(text)); } catch (e) { cb(new Error('Bad JSON')); }
  });
  req.on('error', function (e) { if (!failed) cb(e); });
}

function cleanUrl(u) {
  var s = String(u || '').trim();
  if (!s) return '';
  if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
  var m = /^(https?):\/\/([^\/:]+)(:\d+)?(\/.*)?$/i.exec(s);
  if (!m) return '';
  if (!m[3] && m[1].toLowerCase() === 'http') s = m[1] + '://' + m[2] + ':8123' + (m[4] || '');
  return s.replace(/\/+$/, '');
}

/*
 * opts.port            port to listen on (8911)
 * opts.onCredentials   function ({haUrl, accessToken, longLived}) -> false if no TV app is listening
 * opts.login           optional stand-in for halogin (tests)
 */
function Pairing(opts) {
  opts = opts || {};
  this.port = opts.port || DEFAULT_PORT;
  this.onCredentials = opts.onCredentials || function () { return false; };
  this.auth = opts.login || halogin;
  this.server = null;
  this.key = makeKey();
  this.error = null;
  this.suggestedUrl = '';
  this.status = { state: 'waiting', message: '' };
  this.badKeys = 0;
  this.lockedUntil = 0;
}

Pairing.prototype.start = function (cb) {
  var self = this;
  var done = function (err) { if (cb) { var c = cb; cb = null; c(err || null); } };
  if (this.server) return done();
  this.key = makeKey();
  this.status = { state: 'waiting', message: '' };
  var server = http.createServer(function (req, res) {
    try { self._handle(req, res); } catch (e) { sendJson(res, 500, { ok: false, error: 'Something went wrong on the TV' }); }
  });
  server.on('error', function (e) {
    self.error = e.code === 'EADDRINUSE' ? 'Port ' + self.port + ' is already in use on the TV' : e.message;
    self.server = null;
    done(e);
  });
  server.listen(this.port, '0.0.0.0', function () {
    self.server = server;
    self.error = null;
    done();
  });
};

Pairing.prototype.stop = function () {
  if (this.server) {
    try { this.server.close(); } catch (e) { /* ignore */ }
    this.server = null;
  }
};

Pairing.prototype.info = function () {
  var ip = tvAddress();
  var base = ip ? 'http://' + ip + ':' + this.port + '/' : null;
  return {
    running: !!this.server,
    address: ip,
    port: this.port,
    key: this.key,
    url: base ? base + '?k=' + this.key : null,
    shortUrl: base ? base : null,
    error: this.error
  };
};

// The TV app tells us whether the details worked.
Pairing.prototype.setResult = function (ok, message, name) {
  this.status = { state: ok ? 'connected' : 'failed', message: message || '', name: name || '' };
};

Pairing.prototype._checkKey = function (k) {
  var now = Date.now();
  if (now < this.lockedUntil) return 'locked';
  if (String(k || '').toUpperCase() === this.key) return 'ok';
  this.badKeys++;
  if (this.badKeys >= 10) {
    this.badKeys = 0;
    this.lockedUntil = now + 60000;
  }
  return 'bad';
};

Pairing.prototype._deliver = function (res, haUrl, accessToken, longLived) {
  this.status = { state: 'checking', message: 'Checking on the TV…' };
  var listening = this.onCredentials({ haUrl: haUrl, accessToken: accessToken, longLived: longLived });
  if (listening === false) {
    this.status = { state: 'failed', message: 'Open the app on the TV first' };
    return sendJson(res, 409, { ok: false, error: 'Open the app on the TV first' });
  }
  sendJson(res, 200, { ok: true, waiting: true });
};

Pairing.prototype._handle = function (req, res) {
  var self = this;
  var parsed = urlLib.parse(req.url || '/', true);
  var p = parsed.pathname;

  if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
    fs.readFile(PAGE, function (err, html) {
      if (err) { res.writeHead(500); res.end('Phone page missing'); return; }
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer'
      });
      res.end(html);
    });
    return;
  }

  if (req.method === 'GET' && (p === '/api/info' || p === '/api/status')) {
    var check = this._checkKey(parsed.query.k);
    if (check !== 'ok') return sendJson(res, 403, { ok: false, error: check === 'locked' ? 'Too many tries. Wait a minute' : 'This link has expired. Scan the code on the TV again' });
    if (p === '/api/info') return sendJson(res, 200, { ok: true, haUrl: this.suggestedUrl || '', status: this.status });
    return sendJson(res, 200, { ok: true, status: this.status });
  }

  if (req.method === 'POST' && p === '/api/setup') {
    readJson(req, function (err, body) {
      if (err) return sendJson(res, 400, { ok: false, error: 'Bad request' });
      var check = self._checkKey(body.k);
      if (check !== 'ok') return sendJson(res, 403, { ok: false, error: check === 'locked' ? 'Too many tries. Wait a minute' : 'This link has expired. Scan the code on the TV again' });
      var haUrl = cleanUrl(body.haUrl);
      if (!haUrl) return sendJson(res, 400, { ok: false, error: 'Enter your Home Assistant address' });
      self.suggestedUrl = haUrl;

      if (body.token) {
        var token = String(body.token).replace(/\s+/g, '');
        if (token.length < 20) return sendJson(res, 400, { ok: false, error: 'That token looks too short' });
        return self._deliver(res, haUrl, token, true);
      }

      var after = function (e, r) {
        if (e) {
          self.status = { state: 'failed', message: e.message };
          return sendJson(res, 200, { ok: false, error: e.message });
        }
        if (r.mfa) return sendJson(res, 200, { ok: true, mfa: true, flowId: r.flowId, error: r.error || null });
        self._deliver(res, haUrl, r.accessToken, false);
      };
      self.status = { state: 'signing_in', message: 'Signing in…' };
      if (body.flowId) self.auth.mfa(haUrl, body.flowId, body.code, after);
      else self.auth.login(haUrl, body.username, body.password, after);
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
};

module.exports = { Pairing: Pairing, tvAddress: tvAddress, cleanUrl: cleanUrl, DEFAULT_PORT: DEFAULT_PORT };
