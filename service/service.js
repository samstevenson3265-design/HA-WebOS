/*
 * webOS background service for the HA Home app. It only helps with setup;
 * once connected, the app talks to Home Assistant directly.
 *
 *   ping                          is the service there? {version}
 *   pairing     (subscribe)       starts the phone setup page; first reply
 *                                 {type:'info', url, key}, then
 *                                 {type:'credentials', haUrl, accessToken, longLived}
 *                                 when a phone sends details
 *   pairResult  {ok, message, name}  the app reports whether they worked
 *   login       {haUrl, username, password}  or  {haUrl, flowId, code}
 *                                 -> {accessToken} or {mfa: true, flowId}
 */
'use strict';

var pkg = require('./package.json');
var Service = require('webos-service');
var halogin = require('./halogin');
var pairingLib = require('./pairing');

var service = new Service(pkg.name);

// ---------- keep the service running while it's needed ----------

var holds = 0;
var keepAlive = null;
var creatingKeepAlive = false;

function syncKeepAlive() {
  try {
    if (holds > 0 && !keepAlive && !creatingKeepAlive) {
      creatingKeepAlive = true;
      service.activityManager.create('hawebos-keepalive', function (activity) {
        creatingKeepAlive = false;
        keepAlive = activity;
        syncKeepAlive();
      });
    } else if (holds <= 0 && keepAlive) {
      var a = keepAlive;
      keepAlive = null;
      service.activityManager.complete(a, function () {});
    }
  } catch (e) {
    console.error('keepAlive: ' + e.message);
  }
}

function hold() { holds++; syncKeepAlive(); }
function release() { holds = Math.max(0, holds - 1); syncKeepAlive(); }

// ---------- pairing ----------

var subscribers = {};

function subscriberCount() { return Object.keys(subscribers).length; }

function broadcast(payload) {
  payload.returnValue = true;
  payload.subscribed = true;
  Object.keys(subscribers).forEach(function (token) {
    try { subscribers[token].respond(payload); } catch (e) { delete subscribers[token]; }
  });
}

var pairing = new pairingLib.Pairing({
  onCredentials: function (c) {
    if (!subscriberCount()) return false;
    broadcast({ type: 'credentials', haUrl: c.haUrl, accessToken: c.accessToken, longLived: !!c.longLived });
    return true;
  }
});

service.register('ping', function (message) {
  message.respond({ returnValue: true, version: pkg.version });
});

var pairingMethod = service.register('pairing');

pairingMethod.on('request', function (message) {
  var payload = message.payload || {};
  if (!message.isSubscription) {
    message.respond({ returnValue: false, errorText: 'Subscribe to this method' });
    return;
  }
  if (!subscriberCount()) hold();
  subscribers[message.uniqueToken] = message;
  if (payload.haUrl) pairing.suggestedUrl = pairingLib.cleanUrl(payload.haUrl);
  pairing.start(function () {
    var info = pairing.info();
    message.respond({
      returnValue: true,
      subscribed: true,
      type: 'info',
      url: info.url,
      shortUrl: info.shortUrl,
      key: info.key,
      address: info.address,
      port: info.port,
      error: info.error
    });
  });
});

pairingMethod.on('cancel', function (message) {
  if (!subscribers[message.uniqueToken]) return;
  delete subscribers[message.uniqueToken];
  if (!subscriberCount()) {
    pairing.stop();
    release();
  }
});

service.register('pairResult', function (message) {
  var p = message.payload || {};
  pairing.setResult(!!p.ok, p.message ? String(p.message) : '', p.name ? String(p.name) : '');
  message.respond({ returnValue: true });
});

// ---------- sign in from the TV ----------

service.register('login', function (message) {
  var p = message.payload || {};
  var haUrl = pairingLib.cleanUrl(p.haUrl);
  hold();
  var reply = function (err, r) {
    release();
    if (err) {
      message.respond({ returnValue: false, errorText: err.message });
      return;
    }
    if (r.mfa) {
      message.respond({ returnValue: true, mfa: true, flowId: r.flowId, errorText: r.error || undefined });
      return;
    }
    message.respond({ returnValue: true, done: true, haUrl: haUrl, accessToken: r.accessToken });
  };
  if (p.flowId) halogin.mfa(haUrl, p.flowId, p.code, reply);
  else halogin.login(haUrl, p.username, p.password, reply);
});
