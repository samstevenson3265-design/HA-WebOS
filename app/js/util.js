/*
 * Small helpers shared by the rest of the app.
 * Plain ES5 so it runs on every webOS version, old TVs included.
 */
(function (root) {
  'use strict';

  var HA = root.HA = root.HA || {};
  var U = HA.util = {};

  // ---------------------------------------------------------------- DOM

  /*
   * U.el('div', {cls: 'tile', text: 'Hi', data: {id: 'x'}, html: '<b>raw</b>'}, [children])
   */
  U.el = function (tag, opts, children) {
    var node = document.createElement(tag);
    opts = opts || {};
    if (opts.cls) node.className = opts.cls;
    if (opts.text !== undefined && opts.text !== null) node.textContent = String(opts.text);
    if (opts.html !== undefined) node.innerHTML = opts.html;
    if (opts.attrs) {
      Object.keys(opts.attrs).forEach(function (k) { node.setAttribute(k, opts.attrs[k]); });
    }
    if (opts.data) {
      Object.keys(opts.data).forEach(function (k) { node.setAttribute('data-' + k, opts.data[k]); });
    }
    if (opts.style) {
      Object.keys(opts.style).forEach(function (k) { node.style[k] = opts.style[k]; });
    }
    if (children) {
      children.forEach(function (c) {
        if (c === null || c === undefined || c === false) return;
        node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
      });
    }
    return node;
  };

  U.clear = function (node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
    return node;
  };

  U.setText = function (node, text) {
    text = text === undefined || text === null ? '' : String(text);
    if (node && node.textContent !== text) node.textContent = text;
  };

  U.toggleClass = function (node, cls, on) {
    if (!node) return;
    if (on) node.classList.add(cls); else node.classList.remove(cls);
  };

  U.inDocument = function (node) {
    return !!node && document.body.contains(node);
  };

  U.isVisible = function (node) {
    if (!node || !node.getClientRects().length) return false;
    var r = node.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };

  U.escape = function (s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };

  // ---------------------------------------------------------------- numbers

  U.clamp = function (v, lo, hi) { return Math.max(lo, Math.min(hi, v)); };

  U.isNum = function (v) { return typeof v === 'number' && isFinite(v); };

  U.toNum = function (v) {
    if (U.isNum(v)) return v;
    if (typeof v !== 'string' || v.trim() === '') return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  };

  // Rounds to `places` decimals and drops trailing zeros ("21.50" -> "21.5").
  U.fmtNum = function (v, places) {
    var n = U.toNum(v);
    if (n === null) return String(v);
    if (U.isNum(places)) return n.toFixed(places);
    var abs = Math.abs(n);
    var p = abs >= 1000 ? 0 : abs >= 100 ? 1 : 2;
    var s = n.toFixed(p);
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s === '-0' ? '0' : s;
  };

  // Snaps a value to a step without floating point noise (0.1 + 0.2 etc).
  U.snap = function (v, step, min) {
    min = min || 0;
    var places = (String(step).split('.')[1] || '').length;
    var snapped = Math.round((v - min) / step) * step + min;
    return Number(snapped.toFixed(places));
  };

  // ---------------------------------------------------------------- text

  // "heat_cool" -> "Heat cool", "not_home" -> "Not home"
  U.humanise = function (s) {
    if (s === undefined || s === null) return '';
    s = String(s).replace(/_/g, ' ');
    return s.charAt(0).toUpperCase() + s.slice(1);
  };

  U.pad2 = function (n) { return n < 10 ? '0' + n : String(n); };

  U.clock = function (date, use24) {
    var h = date.getHours();
    var m = U.pad2(date.getMinutes());
    if (use24) return U.pad2(h) + ':' + m;
    var suffix = h >= 12 ? 'pm' : 'am';
    h = h % 12 || 12;
    return h + ':' + m + suffix;
  };

  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
    'September', 'October', 'November', 'December'];

  U.dayName = function (date, short) {
    var d = DAYS[date.getDay()];
    return short ? d.slice(0, 3) : d;
  };

  U.longDate = function (date) {
    return DAYS[date.getDay()] + ' ' + date.getDate() + ' ' + MONTHS[date.getMonth()];
  };

  // "5 min ago", "in 3 h", "2 days ago"
  U.relTime = function (ms, now) {
    now = now || Date.now();
    var diff = ms - now;
    var future = diff > 0;
    var s = Math.abs(diff) / 1000;
    var text;
    if (s < 45) return future ? 'in a moment' : 'just now';
    if (s < 3600) text = Math.round(s / 60) + ' min';
    else if (s < 86400) text = Math.round(s / 3600) + ' h';
    else {
      var d = Math.round(s / 86400);
      text = d + (d === 1 ? ' day' : ' days');
    }
    return future ? 'in ' + text : text + ' ago';
  };

  // ---------------------------------------------------------------- timing

  U.debounce = function (fn, ms) {
    var t = null;
    var wrapped = function () {
      var args = arguments;
      var self = this;
      clearTimeout(t);
      t = setTimeout(function () { t = null; fn.apply(self, args); }, ms);
    };
    wrapped.cancel = function () { clearTimeout(t); t = null; };
    wrapped.flush = function () {
      if (t === null) return;
      clearTimeout(t);
      t = null;
      fn();
    };
    return wrapped;
  };

  // ---------------------------------------------------------------- colour

  U.rgbCss = function (rgb, alpha) {
    if (!rgb || rgb.length < 3) return null;
    if (alpha === undefined) return 'rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')';
    return 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + alpha + ')';
  };

  U.hsToRgb = function (h, s) {
    s = s / 100;
    var c = s;
    var x = c * (1 - Math.abs((h / 60) % 2 - 1));
    var m = 1 - c;
    var r = 0;
    var g = 0;
    var b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; } else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; } else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
  };

  // Rough colour of white light at a colour temperature, for tinting tiles.
  U.kelvinToRgb = function (k) {
    var t = k / 100;
    var r;
    var g;
    var b;
    if (t <= 66) {
      r = 255;
      g = 99.47 * Math.log(t) - 161.12;
      b = t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
    } else {
      r = 329.7 * Math.pow(t - 60, -0.1332);
      g = 288.12 * Math.pow(t - 60, -0.0755);
      b = 255;
    }
    return [r, g, b].map(function (v) { return Math.round(U.clamp(v, 0, 255)); });
  };

  // ---------------------------------------------------------------- events

  // Tiny event emitter mixed into objects: on/off/emit.
  U.emitter = function (obj) {
    var handlers = {};
    obj.on = function (name, fn) {
      (handlers[name] = handlers[name] || []).push(fn);
      return function () { obj.off(name, fn); };
    };
    obj.off = function (name, fn) {
      var list = handlers[name];
      if (!list) return;
      var i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    };
    obj.emit = function (name) {
      var args = Array.prototype.slice.call(arguments, 1);
      (handlers[name] || []).slice().forEach(function (fn) {
        try { fn.apply(null, args); } catch (e) { if (root.console) console.error(e); }
      });
    };
    return obj;
  };

  // ---------------------------------------------------------------- misc

  U.normaliseUrl = function (url) {
    url = String(url || '').trim();
    if (!url) return '';
    if (!/^https?:\/\//i.test(url)) url = 'http://' + url;
    // Bare host or IP with no port: assume Home Assistant's default port.
    var m = /^(https?):\/\/([^\/:]+)(:\d+)?(\/.*)?$/i.exec(url);
    if (m && !m[3] && m[1].toLowerCase() === 'http') url = m[1] + '://' + m[2] + ':8123' + (m[4] || '');
    return url.replace(/\/+$/, '');
  };

  U.wsUrl = function (haUrl) {
    return haUrl.replace(/^http/i, 'ws') + '/api/websocket';
  };

  // Turns a path from Home Assistant ("/api/camera_proxy/...") into a full URL.
  U.absUrl = function (haUrl, path) {
    if (!path) return '';
    if (/^(https?:|data:)/i.test(path)) return path;
    return haUrl + (path.charAt(0) === '/' ? '' : '/') + path;
  };

  U.uniq = function (list) {
    var seen = {};
    return list.filter(function (x) {
      if (seen[x]) return false;
      seen[x] = true;
      return true;
    });
  };

  U.byName = function (a, b) {
    return a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0;
  };
})(window);
