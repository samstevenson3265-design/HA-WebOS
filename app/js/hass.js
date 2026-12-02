/*
 * Home Assistant connection: the WebSocket API only.
 * (WebSockets aren't blocked by CORS, so nothing has to change on the
 * Home Assistant side. Images load through <img> with HA's signed URLs.)
 *
 *   HA.Socket  one WebSocket connection: auth, commands, subscriptions, ping
 *   HA.hass    the live data the UI uses: states, areas, devices, entity
 *              registry, config; reconnects by itself
 *
 * hass events:
 *   status   (status, detail)  connecting | connected | disconnected | auth_invalid
 *   ready    ()                first full set of states after (re)connecting
 *   states   (changedIds)      object of entity_id -> true
 *   registry ()                areas / devices / entity registry reloaded
 */
(function (root) {
  'use strict';

  var HA = root.HA = root.HA || {};
  var U = HA.util;

  var CONNECT_TIMEOUT = 12000;
  var PING_EVERY = 30000;
  var PING_TIMEOUT = 10000;

  // ================================================================ Socket

  function Socket(haUrl, token) {
    U.emitter(this);
    this.haUrl = haUrl;
    this.token = token;
    this.ws = null;
    this.nextId = 1;
    this.pending = {};
    this.subs = {};
    this.haVersion = null;
    this.open = false;
    this.closed = false;
    this.pingTimer = null;
    this.pongTimer = null;
  }

  /* Resolves once authenticated. Rejects with {code: 'auth_invalid' | 'network' | 'timeout', message}. */
  Socket.prototype.connect = function () {
    var self = this;
    return new Promise(function (resolve, reject) {
      var settled = false;
      function fail(code, message) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        self.close();
        reject({ code: code, message: message });
      }
      var timer = setTimeout(function () {
        fail('timeout', 'Home Assistant didn\'t answer in time');
      }, CONNECT_TIMEOUT);

      var ws;
      try {
        ws = new root.WebSocket(U.wsUrl(self.haUrl));
      } catch (e) {
        fail('network', 'That address doesn\'t look right');
        return;
      }
      self.ws = ws;

      ws.onmessage = function (ev) {
        var data;
        try { data = JSON.parse(ev.data); } catch (e) { return; }
        var list = Array.isArray(data) ? data : [data];
        list.forEach(function (msg) {
          if (msg.type === 'auth_required') {
            self.haVersion = msg.ha_version || null;
            self._raw({ type: 'auth', access_token: self.token });
          } else if (msg.type === 'auth_ok') {
            self.haVersion = msg.ha_version || self.haVersion;
            self.open = true;
            settled = true;
            clearTimeout(timer);
            // Let HA batch messages into arrays (fewer, bigger frames).
            self.send({ type: 'supported_features', features: { coalesce_messages: 1 } }).then(null, function () {});
            self._startPing();
            resolve(self);
          } else if (msg.type === 'auth_invalid') {
            fail('auth_invalid', msg.message || 'Home Assistant rejected the token');
          } else {
            self._handle(msg);
          }
        });
      };

      ws.onerror = function () {
        // onclose follows with the details.
      };

      ws.onclose = function () {
        var wasOpen = self.open;
        self.open = false;
        self._stopPing();
        self._failPending('Connection lost');
        if (!settled) {
          fail('network', 'Couldn\'t reach Home Assistant');
        } else if (wasOpen && !self.closed) {
          self.closed = true;
          self.emit('close');
        }
      };
    });
  };

  Socket.prototype._raw = function (msg) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(msg));
  };

  Socket.prototype._handle = function (msg) {
    if (msg.type === 'result') {
      var p = this.pending[msg.id];
      if (!p) return;
      delete this.pending[msg.id];
      if (msg.success) p.resolve(msg.result);
      else p.reject(msg.error || { code: 'unknown_error', message: 'Request failed' });
    } else if (msg.type === 'event') {
      var cb = this.subs[msg.id];
      if (cb) cb(msg.event);
    } else if (msg.type === 'pong') {
      var pp = this.pending[msg.id];
      if (pp) { delete this.pending[msg.id]; pp.resolve(true); }
    }
  };

  Socket.prototype._failPending = function (message) {
    var pending = this.pending;
    this.pending = {};
    Object.keys(pending).forEach(function (id) {
      pending[id].reject({ code: 'connection_lost', message: message });
    });
  };

  /* Sends a command; resolves with its result. */
  Socket.prototype.send = function (msg) {
    var self = this;
    return new Promise(function (resolve, reject) {
      if (!self.ws || self.ws.readyState !== 1 || !self.open) {
        reject({ code: 'not_connected', message: 'Not connected to Home Assistant' });
        return;
      }
      var id = self.nextId++;
      var out = {};
      Object.keys(msg).forEach(function (k) { out[k] = msg[k]; });
      out.id = id;
      self.pending[id] = { resolve: resolve, reject: reject };
      self.ws.send(JSON.stringify(out));
    });
  };

  /* Starts a subscription; resolves with an unsubscribe function. */
  Socket.prototype.subscribe = function (msg, onEvent) {
    var self = this;
    var id = this.nextId; // send() takes this id
    this.subs[id] = onEvent;
    return this.send(msg).then(function () {
      return function unsubscribe() {
        delete self.subs[id];
        if (self.open) {
          self.send({ type: 'unsubscribe_events', subscription: id }).then(null, function () {});
        }
      };
    }, function (err) {
      delete self.subs[id];
      throw err;
    });
  };

  Socket.prototype.ping = function () {
    var self = this;
    var timeout = null;
    return new Promise(function (resolve, reject) {
      timeout = setTimeout(function () { reject({ code: 'timeout', message: 'No answer to ping' }); }, PING_TIMEOUT);
      self.send({ type: 'ping' }).then(function () { clearTimeout(timeout); resolve(); },
        function (e) { clearTimeout(timeout); reject(e); });
    });
  };

  Socket.prototype._startPing = function () {
    var self = this;
    this._stopPing();
    this.pingTimer = setInterval(function () {
      self.ping().then(null, function () {
        // Dead connection (TV slept, Wi-Fi dropped): close so we reconnect.
        if (self.ws) { try { self.ws.close(); } catch (e) { /* ignore */ } }
      });
    }, PING_EVERY);
  };

  Socket.prototype._stopPing = function () {
    clearInterval(this.pingTimer);
    this.pingTimer = null;
  };

  Socket.prototype.close = function () {
    this.closed = true;
    this.open = false;
    this._stopPing();
    if (this.ws) {
      var ws = this.ws;
      this.ws = null;
      ws.onclose = null;
      ws.onmessage = null;
      try { ws.close(); } catch (e) { /* ignore */ }
    }
    this._failPending('Connection closed');
  };

  HA.Socket = Socket;

  // ================================================================ hass

  var hass = U.emitter({
    socket: null,
    status: 'idle',
    states: {},
    areas: {},       // area_id -> {area_id, name, icon, floor_id, picture}
    floors: {},      // floor_id -> {floor_id, name, level, icon}
    devices: {},     // device_id -> {id, area_id, name}
    entities: {},    // entity_id -> {entity_id, area_id, device_id, hidden, category, name, icon, precision}
    config: {},
    user: null,
    haVersion: null,
    everReady: false
  });

  var creds = null;
  var running = false;
  var retryTimer = null;
  var retryDelay = 0;
  var unsubs = [];

  function setStatus(status, detail) {
    hass.status = status;
    hass.emit('status', status, detail || null);
  }

  // ---------------------------------------------------------------- states

  var pendingChanges = {};
  var flushQueued = false;
  var freshSnapshot = false;

  function queueChanges(ids) {
    ids.forEach(function (id) { pendingChanges[id] = true; });
    if (flushQueued) return;
    flushQueued = true;
    setTimeout(function () {
      flushQueued = false;
      var changed = pendingChanges;
      pendingChanges = {};
      if (Object.keys(changed).length) hass.emit('states', changed);
    }, 40);
  }

  function toMs(seconds) { return Math.round(seconds * 1000); }

  // Applies one compressed subscribe_entities event ("a" add, "c" change, "r" remove).
  function applyEntityEvent(ev) {
    var changed = [];
    var states = hass.states;
    var first = freshSnapshot;

    if (first) {
      // First message after (re)subscribing is the full set; drop anything stale.
      freshSnapshot = false;
      var next = {};
      Object.keys(ev.a || {}).forEach(function (id) { next[id] = true; });
      Object.keys(states).forEach(function (id) {
        if (!next[id]) { delete states[id]; changed.push(id); }
      });
    }

    if (ev.a) {
      Object.keys(ev.a).forEach(function (id) {
        var n = ev.a[id];
        var lc = U.isNum(n.lc) ? toMs(n.lc) : Date.now();
        states[id] = {
          entity_id: id,
          state: n.s,
          attributes: n.a || {},
          last_changed: lc,
          last_updated: U.isNum(n.lu) ? toMs(n.lu) : lc
        };
        changed.push(id);
      });
    }

    if (ev.r) {
      ev.r.forEach(function (id) {
        if (states[id]) { delete states[id]; changed.push(id); }
      });
    }

    if (ev.c) {
      Object.keys(ev.c).forEach(function (id) {
        var old = states[id];
        if (!old) return;
        var diff = ev.c[id];
        var add = diff['+'];
        var remove = diff['-'];
        var s = {
          entity_id: id,
          state: old.state,
          attributes: old.attributes,
          last_changed: old.last_changed,
          last_updated: old.last_updated
        };
        if ((add && add.a) || (remove && remove.a)) {
          var attrs = {};
          Object.keys(old.attributes).forEach(function (k) { attrs[k] = old.attributes[k]; });
          if (add && add.a) Object.keys(add.a).forEach(function (k) { attrs[k] = add.a[k]; });
          if (remove && remove.a) remove.a.forEach(function (k) { delete attrs[k]; });
          s.attributes = attrs;
        }
        if (add) {
          if (add.s !== undefined) s.state = add.s;
          if (U.isNum(add.lc)) { s.last_changed = s.last_updated = toMs(add.lc); }
          else if (U.isNum(add.lu)) s.last_updated = toMs(add.lu);
        }
        states[id] = s;
        changed.push(id);
      });
    }

    if (first) {
      hass.everReady = true;
      hass.emit('ready');
    }
    if (changed.length) queueChanges(changed);
  }

  // ---------------------------------------------------------------- registries

  function loadRegistries() {
    var sock = hass.socket;
    if (!sock) return Promise.resolve();

    var areas = sock.send({ type: 'config/area_registry/list' }).then(null, function () { return []; });
    var floors = sock.send({ type: 'config/floor_registry/list' }).then(null, function () { return []; });
    var devices = sock.send({ type: 'config/device_registry/list' }).then(null, function () { return []; });
    var entities = sock.send({ type: 'config/entity_registry/list_for_display' }).then(function (res) {
      return { compact: true, data: res };
    }, function () {
      // Older Home Assistant: the full list.
      return sock.send({ type: 'config/entity_registry/list' }).then(function (res) {
        return { compact: false, data: res };
      }, function () { return { compact: false, data: [] }; });
    });

    return Promise.all([areas, floors, devices, entities]).then(function (r) {
      var a = {};
      (r[0] || []).forEach(function (x) {
        a[x.area_id] = { area_id: x.area_id, name: x.name, icon: x.icon || null, floor_id: x.floor_id || null };
      });
      var f = {};
      (r[1] || []).forEach(function (x) {
        f[x.floor_id] = { floor_id: x.floor_id, name: x.name, level: U.isNum(x.level) ? x.level : null, icon: x.icon || null };
      });
      var d = {};
      (r[2] || []).forEach(function (x) {
        if (x.disabled_by) return;
        d[x.id] = { id: x.id, area_id: x.area_id || null, name: x.name_by_user || x.name || '' };
      });
      var e = {};
      var reg = r[3];
      if (reg.compact) {
        var cats = (reg.data && reg.data.entity_categories) || {};
        ((reg.data && reg.data.entities) || []).forEach(function (x) {
          e[x.ei] = {
            entity_id: x.ei,
            area_id: x.ai || null,
            device_id: x.di || null,
            hidden: !!x.hb,
            category: x.ec !== undefined && x.ec !== null ? cats[x.ec] || null : null,
            name: x.en || null,
            icon: x.ic || null,
            precision: U.isNum(x.dp) ? x.dp : null
          };
        });
      } else {
        (reg.data || []).forEach(function (x) {
          if (x.disabled_by) return;
          var sensorOpts = x.options && x.options.sensor;
          e[x.entity_id] = {
            entity_id: x.entity_id,
            area_id: x.area_id || null,
            device_id: x.device_id || null,
            hidden: !!x.hidden_by,
            category: x.entity_category || null,
            name: x.name || x.original_name || null,
            icon: x.icon || null,
            precision: sensorOpts && U.isNum(sensorOpts.display_precision) ? sensorOpts.display_precision : null
          };
        });
      }
      hass.areas = a;
      hass.floors = f;
      hass.devices = d;
      hass.entities = e;
      hass.emit('registry');
    });
  }

  var reloadRegistries = U.debounce(function () { loadRegistries().then(null, function () {}); }, 1500);

  // ---------------------------------------------------------------- lifecycle

  function clearSubs() {
    unsubs.forEach(function (fn) { try { fn(); } catch (e) { /* ignore */ } });
    unsubs = [];
  }

  function scheduleRetry() {
    if (!running) return;
    clearTimeout(retryTimer);
    retryDelay = retryDelay ? Math.min(retryDelay * 2, 30000) : 1000;
    setStatus('disconnected', { retryIn: retryDelay });
    retryTimer = setTimeout(openConnection, retryDelay);
  }

  function openConnection() {
    if (!running || !creds) return;
    clearTimeout(retryTimer);
    setStatus('connecting');
    var sock = new Socket(creds.haUrl, creds.token);
    sock.connect().then(function () {
      if (!running || creds.token !== sock.token) { sock.close(); return; }
      hass.socket = sock;
      hass.haVersion = sock.haVersion;
      retryDelay = 0;
      clearSubs();
      sock.on('close', function () {
        if (hass.socket === sock) {
          hass.socket = null;
          clearSubs();
          scheduleRetry();
        }
      });

      var basics = Promise.all([
        sock.send({ type: 'get_config' }).then(function (c) { hass.config = c || {}; }, function () {}),
        sock.send({ type: 'auth/current_user' }).then(function (u) { hass.user = u || null; }, function () {}),
        loadRegistries().then(null, function () {})
      ]);

      return basics.then(function () {
        freshSnapshot = true;
        setStatus('connected');
        var subs = [
          sock.subscribe({ type: 'subscribe_entities' }, applyEntityEvent),
          sock.subscribe({ type: 'subscribe_events', event_type: 'area_registry_updated' }, reloadRegistries),
          sock.subscribe({ type: 'subscribe_events', event_type: 'device_registry_updated' }, reloadRegistries),
          sock.subscribe({ type: 'subscribe_events', event_type: 'entity_registry_updated' }, reloadRegistries)
        ];
        return Promise.all(subs.map(function (p) { return p.then(null, function () { return null; }); }))
          .then(function (fns) { fns.forEach(function (fn) { if (fn) unsubs.push(fn); }); });
      });
    }, function (err) {
      if (!running) return;
      if (err.code === 'auth_invalid') {
        running = false;
        setStatus('auth_invalid', err);
        return;
      }
      scheduleRetry();
    });
  }

  /* Starts (or restarts) the live connection with these credentials. */
  hass.start = function (haUrl, token) {
    hass.stop();
    creds = { haUrl: haUrl, token: token };
    running = true;
    retryDelay = 0;
    hass.states = {};
    hass.everReady = false;
    openConnection();
  };

  hass.stop = function () {
    running = false;
    clearTimeout(retryTimer);
    clearSubs();
    if (hass.socket) { hass.socket.close(); hass.socket = null; }
    setStatus('idle');
  };

  /* Reconnect now (e.g. the TV woke up), skipping any backoff wait. */
  hass.reconnectNow = function () {
    if (!running) return;
    if (hass.socket && hass.socket.open) {
      hass.socket.ping().then(null, function () {
        if (hass.socket && hass.socket.ws) { try { hass.socket.ws.close(); } catch (e) { /* ignore */ } }
      });
      return;
    }
    retryDelay = 0;
    openConnection();
  };

  hass.connected = function () { return !!(hass.socket && hass.socket.open); };

  hass.haUrl = function () { return creds ? creds.haUrl : ''; };

  hass.send = function (msg) {
    if (!hass.socket) return Promise.reject({ code: 'not_connected', message: 'Not connected to Home Assistant' });
    return hass.socket.send(msg);
  };

  hass.subscribe = function (msg, cb) {
    if (!hass.socket) return Promise.reject({ code: 'not_connected', message: 'Not connected to Home Assistant' });
    return hass.socket.subscribe(msg, cb);
  };

  hass.callService = function (domain, service, data, entityId) {
    var msg = { type: 'call_service', domain: domain, service: service, service_data: data || {} };
    if (entityId) msg.target = { entity_id: entityId };
    return hass.send(msg).then(null, function (err) {
      hass.emit('error', (err && err.message) || 'That didn\'t work');
      throw err;
    });
  };

  // Sensor history for the last `hours`, as [{t: ms, v: state}] oldest first.
  hass.history = function (entityId, hours) {
    var start = new Date(Date.now() - hours * 3600 * 1000).toISOString();
    return hass.send({
      type: 'history/history_during_period',
      start_time: start,
      entity_ids: [entityId],
      minimal_response: true,
      no_attributes: true,
      significant_changes_only: false
    }).then(function (res) {
      var rows = (res && res[entityId]) || [];
      return rows.map(function (r) {
        var t = U.isNum(r.lu) ? r.lu : U.isNum(r.lc) ? r.lc : r.last_updated ? Date.parse(r.last_updated) / 1000 : null;
        return { t: t === null ? null : Math.round(t * 1000), v: r.s !== undefined ? r.s : r.state };
      }).filter(function (r) { return r.t !== null; });
    });
  };

  HA.hass = hass;
})(window);
