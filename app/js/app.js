/*
 * HA Home: Home Assistant for LG webOS TVs.
 * Starts everything, draws the sidebar and header, and moves between pages.
 */
(function (root) {
  'use strict';

  var HA = root.HA = root.HA || {};
  var U = HA.util;
  var I = HA.icons;
  var M = HA.model;
  var C = HA.ui;
  var hass = HA.hass;
  var settings = HA.settings;
  var platform = HA.platform;
  var nav = HA.nav;
  var views = HA.views;
  var el = U.el;
  var K = nav.KEY;

  var app = HA.app = {
    page: null,       // {name, params, view}
    history: [],
    started: false
  };

  var $ = function (id) { return document.getElementById(id); };

  // ================================================================ actions

  HA.actions = {
    primary: function (id) {
      var s = hass.states[id];
      if (!s) return;
      if (M.unavailable(s)) { C.toast(M.name(id) + ' is unavailable'); return; }
      if (M.domain(id) === 'camera') { HA.camera.open(id); return; }
      if (M.hasQuickAction(id)) {
        if (!hass.connected()) { C.toast('Not connected to Home Assistant', 'error'); return; }
        C.markPending(id);
        var label = M.quickActionLabel(id);
        var p = M.quickAction(id);
        if (p) p.then(function () { if (label) C.toast(label); }, function () { C.clearPending(id); });
        return;
      }
      HA.detail.open(id);
    },
    details: function (id) {
      if (hass.states[id]) HA.detail.open(id);
    }
  };

  // ================================================================ shell

  var PAGES = [
    { name: 'home', label: 'Home', icon: 'home' },
    { name: 'rooms', label: 'Rooms', icon: 'rooms' }
  ];

  function navItem(label, icon, name, params) {
    var key = 'nav:' + name + (params && params.cat ? ':' + params.cat : '');
    var item = el('div', { cls: 'nav-item focusable', data: { navkey: key } });
    item.innerHTML = I.svg(icon) + '<span>' + U.escape(label) + '</span>';
    item._nav = {
      ok: function () { app.go(name, params || {}, { focusContent: true }); },
      right: function () {
        // Into the page that's showing (not the one under the cursor).
        var content = $('content');
        var last = content._navLast;
        if (last && U.inDocument(last) && U.isVisible(last)) nav.focus(last);
        else if (!nav.focusFirst(content)) return true;
        return true;
      }
    };
    item._page = { name: name, params: params || {} };
    return item;
  }

  app.rebuildNav = function () {
    var box = $('nav-items');
    var key = nav.currentKey();
    var hadFocus = nav.current && box.contains(nav.current);
    U.clear(box);
    PAGES.forEach(function (p) {
      box.appendChild(navItem(p.label, p.icon, p.name));
      if (p.name === 'home' && HA.dashboard.ready) {
        box.appendChild(navItem(HA.dashboard.title(), HA.dashboard.icon(), 'dashboard'));
      }
    });
    var visible = M.visibleIds();
    M.CATEGORIES.forEach(function (c) {
      var has = visible.some(function (id) { return M.categoryOf(id) === c.id; });
      if (has) box.appendChild(navItem(c.name, c.icon, 'category', { cat: c.id }));
    });
    box.appendChild(navItem('Everything', 'list', 'everything'));
    box.appendChild(el('div', { cls: 'nav-gap' }));
    box.appendChild(navItem('Search', 'search', 'search', { type: true }));
    box.appendChild(navItem('Settings', 'sliders', 'settings'));
    markActiveNav();
    if (hadFocus && !nav.focusKey(key, box)) nav.focusFirst(box);
  };

  function markActiveNav() {
    var items = document.querySelectorAll('#nav-items .nav-item');
    var cur = app.page;
    for (var i = 0; i < items.length; i++) {
      var it = items[i]._page;
      var active = !!cur && it.name === cur.name && (it.name !== 'category' || it.params.cat === cur.params.cat) &&
        (it.name !== 'dashboard' || !cur.params.url || cur.params.url === HA.dashboard.chosen);
      if (cur && cur.name === 'room' && it.name === 'rooms') active = true;
      U.toggleClass(items[i], 'active', active);
      U.toggleClass(items[i], 'nav-default', active);
    }
  }

  // ---------------------------------------------------------------- header

  app.setTitle = function (title, subtitle) {
    U.setText($('page-title'), title || '');
    app.setSubtitle(subtitle);
  };

  app.setSubtitle = function (subtitle) { U.setText($('page-sub'), subtitle || ''); };

  function weatherId() {
    var chosen = settings.get('weatherEntity');
    if (chosen && hass.states[chosen]) return chosen;
    var ids = Object.keys(hass.states).filter(function (id) { return M.domain(id) === 'weather'; }).sort();
    return ids[0] || null;
  }

  app.tickClock = function () {
    var now = new Date();
    U.setText($('clock-time'), U.clock(now, settings.get('clock24')));
    U.setText($('clock-date'), U.longDate(now));
    var w = weatherId();
    var box = $('h-weather');
    var s = w && hass.states[w];
    if (s && !M.unavailable(s)) {
      var key = s.state + '|' + s.attributes.temperature;
      if (box._key !== key) {
        box._key = key;
        box.innerHTML = I.svg(I.weather(s.state)) + '<span>' + U.escape(M.fmtTemp(s.attributes.temperature)) + '</span>';
      }
      box.hidden = false;
    } else {
      box.hidden = true;
    }
  };

  function showStatus(status, detail) {
    var dot = $('h-status');
    var banner = $('banner');
    dot.className = 'status ' + status;
    var text = '';
    if (status === 'connecting' && hass.everReady) text = 'Reconnecting to Home Assistant…';
    if (status === 'disconnected' && hass.everReady) {
      var secs = detail && detail.retryIn ? Math.round(detail.retryIn / 1000) : 0;
      text = 'Can\'t reach Home Assistant' + (secs ? ', trying again in ' + secs + 's' : '') + '…';
    }
    U.setText(banner, text);
    banner.hidden = !text;
    U.toggleClass(document.body, 'offline', !!text);
  }

  // ---------------------------------------------------------------- hints

  var HINTS = {
    main: [['OK', 'Select'], ['Hold OK', 'More'], ['red', 'Pin to Home'], ['yellow', 'Search'], ['blue', 'Settings'], ['BACK', 'Back']],
    detail: [['◀ ▶', 'Adjust'], ['OK', 'Select'], ['red', 'Pin to Home'], ['BACK', 'Close']],
    media: [['◀ ▶', 'Adjust'], ['OK', 'Select'], ['▶ ❚❚', 'Play / pause'], ['BACK', 'Close']],
    camera: [['◀ ▶', 'Next camera'], ['OK', 'Live / snapshots'], ['BACK', 'Close']],
    setup: [['OK', 'Type / select'], ['▲ ▼', 'Move'], ['BACK', 'Leave']]
  };

  app.setHints = function (which) {
    if (!which) which = HA.camera.isOpen() ? 'camera' : HA.detail.isOpen() ? 'detail' : HA.setup.isOpen() ? 'setup' : 'main';
    var box = $('hints');
    U.clear(box);
    HINTS[which].forEach(function (h) {
      var k = { red: 1, green: 1, yellow: 1, blue: 1 }[h[0]] ? el('span', { cls: 'key-dot ' + h[0] }) : el('b', { text: h[0] });
      box.appendChild(el('span', { cls: 'hint' }, [k, el('span', { text: h[1] })]));
    });
  };

  // ================================================================ pages

  function render(name, params) {
    var content = $('content');
    if (app.page && app.page.view) app.page.view.destroy();
    U.clear(content);
    content.scrollTop = 0;
    content._navLast = null;
    var fn = name === 'category' ? views.category : views[name] || views.home;
    var view = fn(content, params || {});
    app.page = { name: name, params: params || {}, view: view };
    app.setTitle(view.title, view.subtitle);
    markActiveNav();
    if (name !== 'search' && name !== 'settings') {
      settings.data.lastPage = { name: name, params: params || {} };
      settings.save();
    }
    return view;
  }

  /*
   * opts.focusContent  move focus into the page (from the sidebar)
   * opts.back          going back: restore focus to opts.focusKey
   */
  app.go = function (name, params, opts) {
    opts = opts || {};
    if (HA.camera.isOpen()) HA.camera.close();
    if (HA.detail.isOpen()) HA.detail.close(true);
    if (app.page && !opts.back && !opts.replace) {
      var same = app.page.name === name && JSON.stringify(app.page.params) === JSON.stringify(params || {});
      if (same) {
        if (opts.focusContent) nav.focusFirst($('content'));
        return;
      }
      app.history.push({ name: app.page.name, params: app.page.params, focusKey: nav.currentKey() });
      if (app.history.length > 20) app.history.shift();
    }
    var view = render(name, params);
    var content = $('content');
    if (opts.focusKey && nav.focusKey(opts.focusKey, content)) {
      // restored / kept on the same control
    } else if (opts.focusContent || !nav.current || !U.inDocument(nav.current)) {
      if (view.autoFocus) nav.focus(view.autoFocus);
      else if (!nav.focusFirst(content)) nav.focusFirst($('nav-items'));
    }
    if (view.typeNow && view.autoFocus) setTimeout(function () { view.autoFocus.focus(); }, 50);
    app.setHints();
  };

  app.back = function () {
    if (HA.setup.isOpen()) { HA.setup.back(); return; }
    if (HA.camera.isOpen()) { HA.camera.close(); return; }
    if (HA.detail.isOpen()) { HA.detail.close(); return; }
    if (!app.started) { platform.exit(); return; }
    // Focus in the sidebar: back to the page first.
    if (nav.current && $('sidebar').contains(nav.current) && app.page) {
      var last = $('content')._navLast;
      if (last && U.inDocument(last)) { nav.focus(last); return; }
    }
    var prev = app.history.pop();
    if (prev) { app.go(prev.name, prev.params, { back: true, focusKey: prev.focusKey }); return; }
    if (app.page && app.page.name !== 'home') { app.go('home', {}, { replace: true, focusContent: true }); return; }
    platform.exit();
  };

  // Re-draw the current page keeping focus (entities added/removed, settings changed).
  app.refresh = function () {
    if (!app.page) return;
    var key = nav.currentKey();
    var inContent = nav.current && $('content').contains(nav.current);
    var wasLoading = !!(app.page.view && app.page.view.loading);
    var scroll = $('content').scrollTop;
    render(app.page.name, app.page.params);
    $('content').scrollTop = scroll;
    if (wasLoading && !nav.scopes.length) inContent = true; // the page has just arrived: go into it
    if (inContent && !(key && nav.focusKey(key, $('content')))) nav.focusFirst($('content'));
    nav.ensure($('content'));
  };

  app.favouritesChanged = function (id) {
    var tiles = document.querySelectorAll('.tile[data-id="' + id.replace(/"/g, '') + '"]');
    for (var i = 0; i < tiles.length; i++) if (tiles[i]._tile) tiles[i]._tile.update();
    if (HA.detail.id === id && HA.detail.onFav) HA.detail.onFav();
    if (app.page && app.page.name === 'home') app.pendingRefresh = true;
  };

  // ================================================================ keys

  function focusedEntity() {
    var cur = nav.current;
    var tile = cur && cur.classList && cur.classList.contains('tile') ? cur : null;
    return tile ? tile.getAttribute('data-id') : HA.detail.id;
  }

  nav.keyHandler = function (key) {
    if (saver.on) { hideSaver(); return true; } // the key that wakes the screen does nothing else
    switch (key) {
      case K.BACK: case K.ESC:
        app.back();
        return true;
      case K.BACKSPACE:
        app.back();
        return true;
      case K.RED: {
        if (HA.setup.isOpen()) return true;
        var id = focusedEntity();
        if (!id) { C.toast('Pick a tile first, then press red to pin it'); return true; }
        var on = settings.toggleFav(id);
        C.toast(on ? M.name(id) + ' pinned to Home' : M.name(id) + ' removed from Home');
        app.favouritesChanged(id);
        return true;
      }
      case K.GREEN: {
        var gid = nav.current && nav.current.classList.contains('tile') ? nav.current.getAttribute('data-id') : null;
        if (gid) HA.detail.open(gid);
        return true;
      }
      case K.YELLOW:
        if (HA.setup.isOpen()) return true;
        if (HA.camera.isOpen()) HA.camera.close();
        app.go('search', { type: true }, { focusContent: true });
        return true;
      case K.BLUE:
        if (HA.setup.isOpen()) return true;
        if (HA.camera.isOpen()) HA.camera.close();
        app.go('settings', {}, { focusContent: true });
        return true;
      case K.PLAY: case K.PAUSE: case K.STOP: case K.FF: case K.RW: {
        if (HA.detail.mediaKey(key)) return true;
        var mid = focusedEntity();
        if (mid && M.domain(mid) === 'media_player' && (key === K.PLAY || key === K.PAUSE)) {
          hass.callService('media_player', key === K.PLAY ? 'media_play' : 'media_pause', {}, mid).then(null, function () {});
        }
        return true;
      }
      case K.CH_UP: case K.CH_DOWN: {
        for (var i = 0; i < 3; i++) nav.move(key === K.CH_UP ? 'up' : 'down');
        return true;
      }
      default:
        return false;
    }
  };

  // When leaving Home after pinning, the Pinned row is rebuilt next time.
  nav.on('focus', function (elFocused) {
    if (app.pendingRefresh && app.page && app.page.name === 'home' && $('sidebar').contains(elFocused)) {
      app.pendingRefresh = false;
      app.refresh();
    }
  });

  // ================================================================ screen saver
  // A dark screen with a drifting clock after a while without a key press,
  // so a dashboard left open doesn't burn into an OLED panel.

  var saver = { on: false, last: Date.now(), moveTimer: null };

  function activity() { saver.last = Date.now(); }

  function drawSaver() {
    var now = new Date();
    U.setText($('saver-time'), U.clock(now, settings.get('clock24')));
    U.setText($('saver-date'), U.longDate(now));
    var w = weatherId();
    var s = w && hass.states[w];
    $('saver-weather').innerHTML = s && !M.unavailable(s)
      ? I.svg(I.weather(s.state)) + '<span>' + U.escape(M.fmtTemp(s.attributes.temperature)) + '</span>' : '';
    var box = $('saver-box');
    var x = Math.round(Math.random() * (1920 - 760)) + 60;
    var y = Math.round(Math.random() * (1080 - 420)) + 60;
    box.style.transform = 'translate(' + x + 'px,' + y + 'px)';
  }

  function showSaver() {
    if (saver.on || HA.camera.isOpen() || HA.setup.isOpen() || document.hidden) return;
    saver.on = true;
    drawSaver();
    $('saver').hidden = false;
    saver.moveTimer = setInterval(drawSaver, 30000);
  }

  function hideSaver() {
    activity();
    if (!saver.on) return;
    saver.on = false;
    clearInterval(saver.moveTimer);
    $('saver').hidden = true;
  }

  app.saver = { show: showSaver, hide: hideSaver, isOn: function () { return saver.on; } };

  setInterval(function () {
    var mins = settings.get('saverMinutes');
    if (mins && !saver.on && Date.now() - saver.last > mins * 60000) showSaver();
  }, 15000);

  document.addEventListener('keydown', activity, true);
  document.addEventListener('mousemove', function () { if (saver.on) hideSaver(); else activity(); });

  // ================================================================ connection

  var knownIds = {};
  var rebuildSoon = U.debounce(function () {
    app.rebuildNav();
    app.refresh();
  }, 800);

  function snapshotIds() {
    knownIds = {};
    M.visibleIds().forEach(function (id) { knownIds[id] = true; });
  }

  hass.on('status', function (status, detail) {
    showStatus(status, detail);
    if (status === 'auth_invalid') {
      HA.loading.hide();
      HA.setup.open({ error: 'Home Assistant no longer accepts this TV\'s token. Connect again.' });
    }
    if (status === 'disconnected' && !hass.everReady) HA.loading.failed(detail);
  });

  hass.on('ready', function () {
    HA.loading.hide();
    snapshotIds();
    HA.dashboard.load().then(function () {
      app.rebuildNav();
      if (app.page && app.page.name === 'dashboard') app.refresh();
    }, function () {});
    if (!app.started) {
      app.started = true;
      app.rebuildNav();
      var start = settings.get('startPage');
      var last = settings.get('lastPage');
      if (start === 'dashboard') app.go('dashboard', {}, { focusContent: true });
      else if (start === 'rooms') app.go('rooms', {}, { focusContent: true });
      else if (start === 'last' && last && last.name) app.go(last.name, last.params || {}, { focusContent: true });
      else app.go('home', {}, { focusContent: true });
      if (app.pendingLaunch) {
        var pending = app.pendingLaunch;
        app.pendingLaunch = null;
        openFromParams(pending);
      }
    } else {
      // Reconnected: states may have changed a lot.
      app.rebuildNav();
      app.refresh();
    }
    app.tickClock();
  });

  hass.on('states', function (changed) {
    if (!app.started) return;
    var structural = false;
    Object.keys(changed).forEach(function (id) {
      var visible = M.isVisible(id);
      if (visible !== !!knownIds[id]) structural = true;
    });
    if (structural) { snapshotIds(); rebuildSoon(); }
    if (app.page && app.page.view) app.page.view.update(changed);
    var w = weatherId();
    if (w && changed[w]) app.tickClock();
  });

  hass.on('registry', function () {
    if (!app.started) return;
    snapshotIds();
    rebuildSoon();
  });

  hass.on('error', function (message) { C.toast(message, 'error'); });

  // A dashboard was edited in Home Assistant.
  HA.dashboard.on('changed', function (urlPath) {
    app.rebuildNav();
    if (app.page && app.page.name === 'dashboard' && (app.page.params.url || HA.dashboard.chosen) === urlPath) app.refresh();
  });

  // ================================================================ loading

  HA.loading = {
    show: function (haUrl) {
      var scr = $('loading');
      U.setText($('loading-url'), haUrl);
      U.setText($('loading-text'), 'Connecting to Home Assistant…');
      $('loading-actions').hidden = true;
      scr.hidden = false;
    },
    hide: function () {
      var scr = $('loading');
      if (scr.hidden) return;
      scr.hidden = true;
      nav.popScope(scr);
    },
    failed: function (detail) {
      var scr = $('loading');
      if (scr.hidden || !$('loading-actions').hidden) {
        if (!scr.hidden) U.setText($('loading-text'), 'Still can\'t reach Home Assistant. Trying again' + (detail && detail.retryIn ? ' in ' + Math.round(detail.retryIn / 1000) + 's' : '') + '…');
        return;
      }
      U.setText($('loading-text'), 'Can\'t reach Home Assistant. Trying again' + (detail && detail.retryIn ? ' in ' + Math.round(detail.retryIn / 1000) + 's' : '') + '…');
      $('loading-actions').hidden = false;
      nav.pushScope(scr);
    }
  };

  // ================================================================ start

  /* (Re)connect with the saved details. */
  app.start = function () {
    if (!settings.hasCredentials()) { HA.setup.open(); return; }
    app.started = false;
    app.history = [];
    if (app.page && app.page.view) app.page.view.destroy();
    app.page = null;
    U.clear($('content'));
    app.setTitle('', '');
    HA.loading.show(settings.get('haUrl'));
    hass.start(settings.get('haUrl'), settings.get('token'));
  };

  // Details passed in when the app is launched (from Home Assistant, SSH...).
  function applyLaunchParams(p) {
    if (!p) return false;
    var url = p.haUrl || p.url;
    var token = p.token || p.accessToken;
    if (url && token) {
      HA.setup.close();
      settings.set('haUrl', U.normaliseUrl(url));
      settings.set('token', String(token).trim());
      return true;
    }
    if (p.page || p.entity) {
      if (app.started) openFromParams(p);
      else app.pendingLaunch = p; // opened once Home Assistant is connected
    }
    return false;
  }

  // {page: 'rooms' | 'room:<area_id>' | 'category:<lights|climate|...>' | 'search' | 'settings', entity: '<entity_id>'}
  function openFromParams(p) {
    if (p.page) {
      var parts = String(p.page).split(':');
      if (parts[0] === 'dashboard' && parts[1]) HA.dashboard.navigate('/' + (HA.dashboard.chosen || 'lovelace') + '/' + parts[1]);
      else if (parts[0] === 'room') app.go('room', { area: parts[1] || '' }, { focusContent: true });
      else if (parts[0] === 'category') app.go('category', { cat: parts[1] }, { focusContent: true });
      else if (views[parts[0]] && parts[0] !== 'category') app.go(parts[0], {}, { focusContent: true });
    }
    if (p.entity && hass.states[p.entity]) HA.actions.details(p.entity);
  }

  function init() {
    settings.load();
    nav.init();
    app.setHints('main');

    $('loading-retry')._nav = { ok: function () { hass.reconnectNow(); C.toast('Trying again…'); } };
    $('loading-change')._nav = { ok: function () { HA.loading.hide(); hass.stop(); HA.setup.open({ fromSettings: false }); } };

    app.tickClock();
    setInterval(app.tickClock, 10000);

    document.addEventListener('webOSRelaunch', function (e) {
      platform.activate();
      var params = platform.parseParams(e && e.detail) ;
      if (!Object.keys(params).length) params = platform.launchParams();
      if (applyLaunchParams(params)) app.start();
    });

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) hass.reconnectNow();
    });

    var fresh = applyLaunchParams(platform.launchParams());
    if (fresh || settings.hasCredentials()) app.start();
    else HA.setup.open();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})(window);
