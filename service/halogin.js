/*
 * Signs in to Home Assistant with a username and password, the same way the
 * official apps do (login flow -> auth code -> access token).
 *
 * This runs in the service rather than the TV app because the TV's web engine
 * blocks these HTTP calls (CORS); WebSockets from the app are fine.
 *
 * Plain Node (ES5), no webOS bits, so it can be tested on any computer.
 *
 *   login(haUrl, username, password, cb)  cb(err, result)
 *   mfa(haUrl, flowId, code, cb)          cb(err, result)
 *
 * result is either {done: true, accessToken, refreshToken, expiresIn}
 *               or {mfa: true, flowId, error}  (needs a 2-factor code)
 */
'use strict';

var http = require('http');
var https = require('https');
var urlLib = require('url');
var querystring = require('querystring');

// Any URL works as a client id; HA accepts a redirect on the same host without fetching it.
var CLIENT_ID = 'https://github.com/samstevenson3265-design/HA-WebOS';
var REDIRECT_URI = CLIENT_ID + '/auth-callback';
var TIMEOUT = 15000;

var FLOW_ERRORS = {
  invalid_auth: 'Wrong username or password',
  invalid_code: 'That code didn\'t work. Try the newest one',
  login_expired: 'Sign-in took too long. Try again',
  too_many_retry: 'Too many wrong codes. Start again',
  invalid_login: 'Wrong username or password',
  not_allowed: 'This user isn\'t allowed to sign in from the TV',
  user_not_active: 'This Home Assistant user is turned off'
};

function errorFor(code) {
  if (FLOW_ERRORS[code]) return FLOW_ERRORS[code];
  var s = String(code || 'Sign-in failed').replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function netError(e) {
  var code = e && e.code;
  var msg;
  if (code === 'ECONNREFUSED') msg = 'Nothing answered at that address. Check the port (usually 8123)';
  else if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') msg = 'The TV couldn\'t find that address. Try the IP address instead of a name';
  else if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH' || code === 'ETIMEDOUT') msg = 'The TV couldn\'t reach that address';
  else if (code === 'ECONNRESET') msg = 'Home Assistant closed the connection. Check http:// vs https://';
  else if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|TLS|SSL/i.test(String(code || '') + ' ' + String(e && e.message))) {
    msg = 'The TV doesn\'t trust that HTTPS certificate. Try the local http:// address instead';
  } else msg = (e && e.message) || 'Couldn\'t reach Home Assistant';
  var err = new Error(msg);
  err.code = code || 'network';
  return err;
}

function httpError(res) {
  var detail = (res.json && (res.json.message || res.json.error_description || res.json.error)) || '';
  var msg;
  if (res.status === 403) msg = 'Home Assistant refused. It may have banned this TV after failed sign-ins (see ip_bans.yaml)';
  else if (res.status === 404) msg = 'That doesn\'t look like Home Assistant. Check the address and port';
  else if (res.status === 400 && detail) msg = 'Home Assistant said: ' + detail;
  else msg = 'Home Assistant answered ' + res.status + (detail ? ': ' + detail : '');
  var err = new Error(msg);
  err.code = 'http_' + res.status;
  return err;
}

function request(method, target, body, type, cb) {
  var u = urlLib.parse(target);
  var mod = u.protocol === 'https:' ? https : http;
  var data = null;
  var headers = { Accept: 'application/json' };
  if (body !== undefined && body !== null) {
    data = type === 'form' ? querystring.stringify(body) : JSON.stringify(body);
    headers['Content-Type'] = type === 'form' ? 'application/x-www-form-urlencoded' : 'application/json';
    headers['Content-Length'] = Buffer.byteLength(data);
  }
  var finished = false;
  function finish(err, res) {
    if (finished) return;
    finished = true;
    cb(err, res);
  }
  var req;
  try {
    req = mod.request({
      method: method,
      hostname: u.hostname,
      port: u.port || (u.protocol === 'https:' ? 443 : 80),
      path: u.path,
      headers: headers
    }, function (res) {
      var chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        var text = Buffer.concat(chunks).toString('utf8');
        var json = null;
        try { json = JSON.parse(text); } catch (e) { json = null; }
        finish(null, { status: res.statusCode, json: json, text: text });
      });
      res.on('error', function (e) { finish(netError(e)); });
    });
  } catch (e) {
    finish(netError(e));
    return;
  }
  req.on('error', function (e) { finish(netError(e)); });
  req.setTimeout(TIMEOUT, function () {
    try { req.abort(); } catch (e) { /* ignore */ }
    var err = new Error('Home Assistant didn\'t answer in time');
    err.code = 'ETIMEDOUT';
    finish(err);
  });
  if (data !== null) req.write(data);
  req.end();
}

function base(haUrl) {
  var s = String(haUrl || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(s)) return null;
  return s;
}

// Swaps an auth code for tokens.
function exchange(root, code, cb) {
  request('POST', root + '/auth/token', { grant_type: 'authorization_code', code: code, client_id: CLIENT_ID }, 'form',
    function (err, res) {
      if (err) return cb(err);
      if (res.status !== 200 || !res.json || !res.json.access_token) return cb(httpError(res));
      cb(null, {
        done: true,
        accessToken: res.json.access_token,
        refreshToken: res.json.refresh_token || null,
        expiresIn: res.json.expires_in || null
      });
    });
}

// First option of a select field in a flow's data_schema.
function firstOption(schema, name) {
  var field = (schema || []).filter(function (f) { return f && f.name === name; })[0];
  if (!field || !field.options) return null;
  if (Array.isArray(field.options)) {
    var o = field.options[0];
    return Array.isArray(o) ? o[0] : o && o.value !== undefined ? o.value : o;
  }
  var keys = Object.keys(field.options);
  return keys.length ? keys[0] : null;
}

// Sends one step of the login flow and works out what happens next.
function step(root, flowId, data, cb) {
  data.client_id = CLIENT_ID;
  request('POST', root + '/auth/login_flow/' + encodeURIComponent(flowId), data, 'json', function (err, res) {
    if (err) return cb(err);
    var j = res.json;
    if (!j || (res.status !== 200 && !j.type)) return cb(httpError(res));
    var id = j.flow_id || flowId;
    if (j.type === 'create_entry') return exchange(root, j.result, cb);
    if (j.type === 'abort') return cb(new Error(errorFor(j.reason)));
    if (j.type === 'form') {
      var base = j.errors && j.errors.base;
      if (j.step_id === 'select_mfa_module') {
        var mod = firstOption(j.data_schema, 'multi_factor_auth_module');
        if (!mod) return cb(new Error('Home Assistant asked for a 2-factor method the TV can\'t pick'));
        return step(root, id, { multi_factor_auth_module: mod }, cb);
      }
      if (j.step_id === 'mfa') return cb(null, { mfa: true, flowId: id, error: base ? errorFor(base) : null });
      if (base) return cb(new Error(errorFor(base)));
      return cb(new Error('Home Assistant asked for something unexpected (' + j.step_id + ')'));
    }
    cb(httpError(res));
  });
}

function login(haUrl, username, password, cb) {
  var root = base(haUrl);
  if (!root) return cb(new Error('Enter the address starting with http:// or https://'));
  if (!username || !password) return cb(new Error('Enter your username and password'));

  request('GET', root + '/auth/providers', null, null, function (err, res) {
    if (err) return cb(err);
    var handler = ['homeassistant', null];
    if (res.status === 200 && res.json) {
      var list = Array.isArray(res.json) ? res.json : (res.json.providers || []);
      var pick = list.filter(function (p) { return p && p.type === 'homeassistant'; })[0];
      if (!pick) return cb(new Error('Username and password sign-in is turned off on this Home Assistant. Use an access token instead'));
      handler = [pick.type, pick.id || null];
    } else if (res.status === 404) {
      return cb(httpError(res));
    }
    request('POST', root + '/auth/login_flow', { client_id: CLIENT_ID, handler: handler, redirect_uri: REDIRECT_URI }, 'json',
      function (err2, res2) {
        if (err2) return cb(err2);
        if (res2.status !== 200 || !res2.json || !res2.json.flow_id) return cb(httpError(res2));
        step(root, res2.json.flow_id, { username: String(username), password: String(password) }, cb);
      });
  });
}

function mfa(haUrl, flowId, code, cb) {
  var root = base(haUrl);
  if (!root) return cb(new Error('Enter the address starting with http:// or https://'));
  if (!flowId) return cb(new Error('Sign-in expired. Start again'));
  step(root, flowId, { code: String(code || '').replace(/\s+/g, '') }, cb);
}

module.exports = { login: login, mfa: mfa, CLIENT_ID: CLIENT_ID, REDIRECT_URI: REDIRECT_URI };
