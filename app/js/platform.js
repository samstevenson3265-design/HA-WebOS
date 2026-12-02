/*
 * webOS bits: settings storage, luna calls to the app's own service,
 * launch parameters and leaving the app. Everything degrades gracefully
 * in a desktop browser, which is how the tests run.
 */
(function (root) {
  'use strict';

  var HA = root.HA = root.HA || {};
  var U = HA.util;

  // ---------------------------------------------------------------- settings

  var STORE_KEY = 'hawebos.settings.v1';

  var DEFAULTS = {
    haUrl: '',
    token: '',
    showHidden: false,      // hidden + config/diagnostic entities
    clock24: true,
    startPage: 'home',      // home | dashboard | rooms | last
    dashboard: '',          // '' = Home Assistant's default dashboard, 'lovelace' = Overview, or a url_path
    lastPage: null,
    cameraMode: 'stream',   // stream | snapshot
    weatherEntity: '',      // '' = first weather entity found
    saverMinutes: 10,       // dim to a moving clock after this long without a key press (0 = off)
    favourites: []
  };

  var settings = U.emitter({ data: {} });

  settings.load = function () {
    var saved = {};
    try { saved = JSON.parse(root.localStorage.getItem(STORE_KEY) || '{}') || {}; } catch (e) { saved = {}; }
    var d = {};
    Object.keys(DEFAULTS).forEach(function (k) {
      d[k] = saved[k] !== undefined ? saved[k] : DEFAULTS[k];
    });
    if (!Array.isArray(d.favourites)) d.favourites = [];
    settings.data = d;
    return d;
  };

  settings.save = function () {
    try { root.localStorage.setItem(STORE_KEY, JSON.stringify(settings.data)); } catch (e) { /* storage full or blocked */ }
  };

  settings.get = function (k) { return settings.data[k]; };

  settings.set = function (k, v) {
    settings.data[k] = v;
    settings.save();
    settings.emit('change', k, v);
  };

  settings.hasCredentials = function () {
    return !!(settings.data.haUrl && settings.data.token);
  };

  settings.isFav = function (id) { return settings.data.favourites.indexOf(id) >= 0; };

  settings.toggleFav = function (id) {
    var list = settings.data.favourites.slice();
    var i = list.indexOf(id);
    if (i >= 0) list.splice(i, 1); else list.push(id);
    settings.set('favourites', list);
    return i < 0;
  };

  settings.moveFav = function (id, delta) {
    var list = settings.data.favourites.slice();
    var i = list.indexOf(id);
    var j = i + delta;
    if (i < 0 || j < 0 || j >= list.length) return false;
    list.splice(i, 1);
    list.splice(j, 0, id);
    settings.set('favourites', list);
    return true;
  };

  HA.settings = settings;

  // ---------------------------------------------------------------- luna

  var SERVICE = 'luna://com.sam.hawebos.service/';
  var bridges = []; // bridges must stay referenced until they answer

  function hasLuna() { return !!root.PalmServiceBridge; }

  /*
   * Calls a method on the app's own service. keep=true for subscriptions.
   * Returns a handle with cancel(), or null when there's no luna bus.
   */
  function luna(method, params, cb, keep) {
    if (!hasLuna()) {
      if (cb) setTimeout(function () { cb({ returnValue: false, errorText: 'Only available on the TV' }); }, 0);
      return null;
    }
    var bridge = new root.PalmServiceBridge();
    bridges.push(bridge);
    var done = false;
    bridge.onservicecallback = function (raw) {
      var res;
      try { res = JSON.parse(raw); } catch (e) { res = { returnValue: false, errorText: String(raw) }; }
      if (!keep && !done) {
        done = true;
        var i = bridges.indexOf(bridge);
        if (i >= 0) bridges.splice(i, 1);
      }
      if (cb) cb(res);
    };
    bridge.call(SERVICE + method, JSON.stringify(params || {}));
    return {
      cancel: function () {
        try { bridge.cancel(); } catch (e) { /* already gone */ }
        var i = bridges.indexOf(bridge);
        if (i >= 0) bridges.splice(i, 1);
      }
    };
  }

  // ---------------------------------------------------------------- system

  function system() { return root.webOSSystem || root.PalmSystem || null; }

  function parseParams(raw) {
    if (!raw) return {};
    if (typeof raw === 'object') return raw;
    try { return JSON.parse(raw) || {}; } catch (e) { return {}; }
  }

  function launchParams() {
    var sys = system();
    return parseParams(sys && sys.launchParams);
  }

  // Leave the app (back to whatever was on before).
  function exit() {
    var sys = system();
    if (sys && sys.platformBack) sys.platformBack();
    else root.close();
  }

  function activate() {
    var sys = system();
    if (sys && sys.activate) { try { sys.activate(); } catch (e) { /* ignore */ } }
  }

  HA.platform = {
    hasLuna: hasLuna,
    luna: luna,
    launchParams: launchParams,
    parseParams: parseParams,
    exit: exit,
    activate: activate,
    isTV: !!(root.PalmSystem || root.webOSSystem)
  };
})(window);
