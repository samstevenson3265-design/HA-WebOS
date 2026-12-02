/*
 * The pages: Home, Rooms, a room, a category (Lights, Climate...),
 * Everything, Search and Settings.
 *
 * Each page function fills the content area and returns a Page with
 * title/subtitle, update(changedIds) and destroy().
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
  var el = U.el;

  var VERSION = '1.1.0';

  // ================================================================ Page

  function Page() {
    this.tiles = {};
    this.cards = {};
    this.timers = [];
    this.cleanups = [];
    this.destroyed = false;
    this.title = '';
    this.subtitle = '';
    this.onUpdate = null;
  }

  Page.prototype.tile = function (id, opts) {
    var t = new C.Tile(id, opts);
    (this.tiles[id] = this.tiles[id] || []).push(t);
    return t.el;
  };

  Page.prototype.grid = function (ids, opts) {
    var self = this;
    opts = opts || {};
    var g = el('div', { cls: 'grid' + (opts.wide ? ' grid-wide' : '') });
    ids.forEach(function (id) { g.appendChild(self.tile(id, opts)); });
    return g;
  };

  Page.prototype.roomGrid = function (areas) {
    var self = this;
    var g = el('div', { cls: 'grid grid-rooms' });
    areas.forEach(function (a) {
      var card = new C.RoomCard(a);
      self.cards[a.area_id || ''] = card;
      g.appendChild(card.el);
    });
    return g;
  };

  // Splits a list of ids into tile sections (cameras get big 16:9 tiles).
  Page.prototype.sections = function (groups, stripArea) {
    var self = this;
    var frag = document.createDocumentFragment();
    groups.forEach(function (g) {
      var wide = g.ids.length && g.ids.every(function (id) { return M.domain(id) === 'camera'; });
      frag.appendChild(C.section(g.name, self.grid(g.ids, { stripArea: stripArea, wide: wide })));
    });
    return frag;
  };

  Page.prototype.update = function (changed) {
    var self = this;
    var areas = {};
    Object.keys(changed).forEach(function (id) {
      var list = self.tiles[id];
      if (list) list.forEach(function (t) { t.update(); });
      if (Object.keys(self.cards).length) areas[M.areaId(id) || ''] = true;
    });
    Object.keys(areas).forEach(function (a) { if (self.cards[a]) self.cards[a].update(); });
    if (this.onUpdate) this.onUpdate(changed);
  };

  Page.prototype.every = function (ms, fn) {
    this.timers.push(setInterval(fn, ms));
  };

  // Refresh camera snapshots on screen every 10 seconds.
  Page.prototype.watchCameras = function () {
    var self = this;
    var cams = Object.keys(this.tiles).filter(function (id) { return M.domain(id) === 'camera'; });
    if (!cams.length) return;
    this.every(10000, function () {
      if (HA.camera.isOpen() || document.hidden) return;
      cams.forEach(function (id) { self.tiles[id].forEach(function (t) { t.refreshImage(); }); });
    });
  };

  Page.prototype.destroy = function () {
    this.timers.forEach(function (t) { clearInterval(t); });
    this.timers = [];
    if (this.onUpdate && this.onUpdate.cancel) this.onUpdate.cancel();
    this.onUpdate = null;
    this.destroyed = true;
    this.cleanups.forEach(function (fn) { try { fn(); } catch (e) { /* ignore */ } });
    this.cleanups = [];
  };

  function lightsAction(ids, on) {
    var lights = ids.filter(function (id) { return M.domain(id) === 'light' && !M.unavailable(hass.states[id]); });
    return C.button({
      icon: on ? 'bulb' : 'power',
      label: on ? 'All lights on' : 'All lights off',
      key: on ? 'act:on' : 'act:off',
      ok: function () {
        if (!lights.length) return;
        lights.forEach(C.markPending);
        hass.callService('light', on ? 'turn_on' : 'turn_off', {}, lights).then(function () {
          C.toast(on ? 'Turning lights on' : 'Turning lights off');
        }, function () {});
      }
    });
  }

  function countOn(ids, domain) {
    var list = ids.filter(function (id) { return M.domain(id) === domain; });
    var on = list.filter(function (id) { return hass.states[id].state === 'on'; }).length;
    return { total: list.length, on: on };
  }

  // ================================================================ views

  var views = HA.views = {};

  // ---------------------------------------------------------------- home

  function activeForHome(id) {
    var s = hass.states[id];
    if (!s || M.unavailable(s)) return false;
    var d = M.domain(id);
    var dc = s.attributes.device_class;
    switch (d) {
      case 'light': case 'fan': case 'switch': case 'input_boolean': case 'siren': case 'humidifier':
        return s.state === 'on';
      case 'media_player': return s.state === 'playing' || s.state === 'paused';
      case 'cover': return s.state === 'open' || s.state === 'opening' || s.state === 'closing';
      case 'lock': return s.state === 'unlocked' || s.state === 'open' || s.state === 'jammed';
      case 'climate': return s.attributes.hvac_action === 'heating' || s.attributes.hvac_action === 'cooling';
      case 'vacuum': case 'lawn_mower': return s.state === 'cleaning' || s.state === 'mowing' || s.state === 'returning';
      case 'alarm_control_panel': return s.state === 'triggered' || s.state === 'pending';
      case 'binary_sensor':
        return s.state === 'on' && { smoke: 1, gas: 1, carbon_monoxide: 1, moisture: 1, problem: 1, safety: 1 }[dc] === 1;
      default: return false;
    }
  }

  function homeSummary() {
    var ids = M.visibleIds();
    var lights = countOn(ids, 'light');
    var bits = [];
    if (lights.total) bits.push(lights.on ? lights.on + (lights.on === 1 ? ' light on' : ' lights on') : 'All lights off');
    var heating = ids.filter(function (id) { return M.domain(id) === 'climate' && hass.states[id].attributes.hvac_action === 'heating'; }).length;
    if (heating) bits.push('Heating on');
    var playing = ids.filter(function (id) { return M.domain(id) === 'media_player' && hass.states[id].state === 'playing'; }).length;
    if (playing) bits.push(playing + ' playing');
    var unlocked = ids.filter(function (id) { return M.domain(id) === 'lock' && hass.states[id].state === 'unlocked'; }).length;
    if (unlocked) bits.push(unlocked + (unlocked === 1 ? ' door unlocked' : ' doors unlocked'));
    return bits.join(' · ');
  }

  views.home = function (content) {
    var p = new Page();
    var h = new Date().getHours();
    var first = hass.user && hass.user.name ? String(hass.user.name).split(' ')[0] : '';
    p.title = (h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening') + (first ? ', ' + first : '');
    p.subtitle = homeSummary();
    var summaryTick = U.debounce(function () { HA.app.setSubtitle(homeSummary()); }, 500);
    p.onUpdate = summaryTick;

    var favs = settings.get('favourites').filter(function (id) { return !!hass.states[id]; });
    if (favs.length) {
      content.appendChild(C.section('Pinned', p.grid(favs, {})));
    } else {
      content.appendChild(C.section('Pinned', el('div', { cls: 'hint-card' }, [
        el('span', { cls: 'key-dot red' }),
        el('span', { text: 'Press the red button on any tile to pin it here.' })
      ])));
    }

    var onNow = M.visibleIds().filter(function (id) { return activeForHome(id) && favs.indexOf(id) < 0; });
    onNow = M.groupByCategory(onNow).reduce(function (all, g) { return all.concat(g.ids); }, []).slice(0, 15);
    if (onNow.length) content.appendChild(C.section('On now', p.grid(onNow, {})));

    var areas = M.sortedAreas().filter(function (a) { return M.idsInArea(a.area_id).length > 0; });
    if (areas.length) content.appendChild(C.section('Rooms', p.roomGrid(areas)));

    if (!favs.length && !onNow.length && !areas.length) {
      content.appendChild(C.empty('home', 'Nothing here yet', 'Use the menu on the left to find your devices, then press the red button to pin them here.'));
    }
    p.watchCameras();
    return p;
  };

  // ---------------------------------------------------------------- rooms

  views.rooms = function (content) {
    var p = new Page();
    p.title = 'Rooms';
    var areas = M.sortedAreas().filter(function (a) { return M.idsInArea(a.area_id).length > 0; });
    var floors = {};
    var noFloor = [];
    areas.forEach(function (a) {
      if (a.floor_id && hass.floors[a.floor_id]) (floors[a.floor_id] = floors[a.floor_id] || []).push(a);
      else noFloor.push(a);
    });
    var unassigned = M.idsInArea('');
    if (unassigned.length) noFloor.push({ area_id: '', name: 'Not in a room', icon: null });
    var floorIds = Object.keys(floors).sort(function (x, y) {
      var a = hass.floors[x];
      var b = hass.floors[y];
      return ((U.isNum(a.level) ? a.level : 0) - (U.isNum(b.level) ? b.level : 0)) || U.byName(a.name, b.name);
    });
    floorIds.forEach(function (f) { content.appendChild(C.section(hass.floors[f].name, p.roomGrid(floors[f]))); });
    if (noFloor.length) content.appendChild(C.section(floorIds.length ? 'Other rooms' : '', p.roomGrid(noFloor)));
    if (!areas.length && !unassigned.length) {
      content.appendChild(C.empty('rooms', 'No rooms yet', 'Add areas in Home Assistant (Settings → Areas) and they show up here.'));
    }
    p.subtitle = areas.length + (areas.length === 1 ? ' room' : ' rooms');
    return p;
  };

  views.room = function (content, params) {
    var p = new Page();
    var areaId = params.area || '';
    var area = hass.areas[areaId];
    p.title = area ? area.name : 'Not in a room';
    var ids = M.idsInArea(areaId);

    function subtitle() {
      var s = M.areaSummary(areaId);
      var bits = [];
      if (s.temp !== null) bits.push(M.fmtTemp(s.temp));
      if (s.humidity !== null) bits.push(U.fmtNum(s.humidity, 0) + '% humidity');
      if (s.lights) bits.push(s.lightsOn ? s.lightsOn + ' of ' + s.lights + ' lights on' : 'Lights off');
      if (s.heating) bits.push('Heating');
      return bits.join(' · ');
    }
    p.subtitle = subtitle();
    p.onUpdate = U.debounce(function () { HA.app.setSubtitle(subtitle()); }, 400);

    if (!ids.length) {
      content.appendChild(C.empty('rooms', 'Nothing in this room', 'Assign devices to this area in Home Assistant.'));
      return p;
    }
    var lights = ids.filter(function (id) { return M.domain(id) === 'light'; });
    if (lights.length > 1) {
      content.appendChild(el('div', { cls: 'page-actions' }, [lightsAction(ids, false), lightsAction(ids, true)]));
    }
    content.appendChild(p.sections(M.groupByCategory(ids), !!areaId));
    p.watchCameras();
    return p;
  };

  // ---------------------------------------------------------------- categories

  views.category = function (content, params) {
    var p = new Page();
    var cat = null;
    M.CATEGORIES.forEach(function (c) { if (c.id === params.cat) cat = c; });
    if (!cat) return views.home(content);
    p.title = cat.name;
    var ids = M.idsInCategory(cat.id);

    function subtitle() {
      if (cat.id === 'lights') {
        var c = countOn(ids, 'light');
        return c.on + ' of ' + c.total + ' on';
      }
      if (cat.id === 'media') {
        var playing = ids.filter(function (id) { return hass.states[id] && hass.states[id].state === 'playing'; }).length;
        return playing ? playing + ' playing' : ids.length + ' players';
      }
      return ids.length + (ids.length === 1 ? ' item' : ' items');
    }
    p.subtitle = subtitle();
    p.onUpdate = U.debounce(function () { HA.app.setSubtitle(subtitle()); }, 400);

    if (!ids.length) {
      content.appendChild(C.empty(cat.icon, 'Nothing here', 'Home Assistant has no ' + cat.name.toLowerCase() + ' to show.'));
      return p;
    }
    if (cat.id === 'lights' && ids.length > 1) {
      content.appendChild(el('div', { cls: 'page-actions' }, [lightsAction(ids, false)]));
    }
    var groups = M.groupByArea(ids);
    content.appendChild(p.sections(groups, true));
    p.watchCameras();
    return p;
  };

  views.everything = function (content) {
    var p = new Page();
    p.title = 'Everything';
    var ids = M.visibleIds();
    p.subtitle = ids.length + ' entities' + (settings.get('showHidden') ? ' (including hidden)' : '');
    var byDomain = {};
    ids.forEach(function (id) { (byDomain[M.domain(id)] = byDomain[M.domain(id)] || []).push(id); });
    var domains = Object.keys(byDomain).sort();
    domains.forEach(function (d) {
      var wide = d === 'camera';
      content.appendChild(C.section(U.humanise(d), p.grid(M.sortByName(byDomain[d], false), { wide: wide })));
    });
    if (!domains.length) content.appendChild(C.empty('list', 'Nothing to show', ''));
    p.watchCameras();
    return p;
  };

  // ---------------------------------------------------------------- my dashboard

  function viewLabel(v, i) {
    if (v.title) return String(v.title);
    if (v.path) return U.humanise(String(v.path).replace(/-/g, ' '));
    return 'View ' + (i + 1);
  }

  views.dashboard = function (content, params) {
    var p = new Page();
    var D = HA.dashboard;
    var refreshLater = function () { if (HA.app.page && HA.app.page.view === p) HA.app.refresh(); };

    if (!params.url && !D.ready) {
      p.title = 'My dashboard';
      p.loading = true;
      content.appendChild(C.empty('rooms', 'Loading your dashboard…', ''));
      var off = D.on('loaded', function () { off(); refreshLater(); });
      p.cleanups.push(off);
      return p;
    }
    var urlPath = params.url || D.chosen || 'lovelace';
    var cfg = D.configs[urlPath];
    p.title = D.title(urlPath);
    if (!cfg) {
      p.loading = true;
      content.appendChild(C.empty('rooms', 'Loading your dashboard…', ''));
      D.fetch(urlPath).then(refreshLater);
      return p;
    }

    var parsed;
    var view = null;
    if (cfg.error || cfg.strategy || !cfg.views) {
      parsed = D.autoView();
      p.subtitle = cfg.error && cfg.error !== 'config_not_found'
        ? 'Couldn\'t read this dashboard (' + (cfg.message || cfg.error) + '), so here it is by room'
        : 'Home Assistant makes this one automatically, so here it is by room';
    } else {
      var shown = D.views(urlPath);
      var idx = U.isNum(params.view) && cfg.views[params.view] ? params.view : (shown[0] ? shown[0].index : 0);
      view = cfg.views[idx] || {};
      p.subtitle = viewLabel(view, idx);
      if (shown.length > 1) {
        var tabs = C.options({
          key: 'dash:tab', cls: 'view-tabs',
          options: shown.map(function (x) {
            return { value: x.index, label: viewLabel(x.view, x.index), icon: I.fromMdi(x.view.icon) || null };
          }),
          value: idx,
          onSelect: function (v) {
            if (v === idx) return;
            HA.app.go('dashboard', { url: urlPath, view: v }, { replace: true, focusKey: 'dash:tab:' + v });
          }
        });
        content.appendChild(tabs);
      }
      parsed = D.parseView(view, cfg);
    }

    D.render(p, content, parsed);
    if (!parsed.blocks.length && !parsed.chips.length) {
      content.appendChild(C.empty('rooms', 'Nothing to show here', 'This view only has cards the TV can\'t show (maps, calendars, web pages).'));
    }

    // Conditional cards: redraw when what they show would change.
    var watch = parsed.watch;
    if (view && Object.keys(watch).length) {
      var sig = D.signature(parsed);
      var check = U.debounce(function () {
        if (p.destroyed) return;
        if (D.signature(D.parseView(view, cfg)) !== sig) refreshLater();
      }, 300);
      p.cleanups.push(check.cancel);
      p.onUpdate = function (changed) {
        for (var id in changed) if (watch[id]) { check(); return; }
      };
    }
    p.watchCameras();
    return p;
  };

  // ---------------------------------------------------------------- search

  views.search = function (content, params) {
    var p = new Page();
    p.title = 'Search';
    p.subtitle = 'Find any device by name or room';
    var input = el('input', {
      cls: 'search-input focusable nav-default',
      attrs: { type: 'text', placeholder: 'Type a name, e.g. kitchen light', autocomplete: 'off', spellcheck: 'false' },
      data: { navkey: 'search:input' }
    });
    var results = el('div', { cls: 'search-results' });

    function run() {
      var q = input.value.trim().toLowerCase();
      p.tiles = {};
      U.clear(results);
      if (!q) {
        results.appendChild(el('p', { cls: 'muted', text: 'Press OK to type. Results appear as you go.' }));
        return;
      }
      var words = q.split(/\s+/);
      var matches = M.visibleIds().filter(function (id) {
        var hay = (M.name(id) + ' ' + id + ' ' + M.areaName(M.areaId(id))).toLowerCase();
        return words.every(function (w) { return hay.indexOf(w) >= 0; });
      });
      var shown = M.sortByName(matches, false).slice(0, 60);
      if (!shown.length) {
        results.appendChild(el('p', { cls: 'muted', text: 'No matches for "' + input.value.trim() + '".' }));
        return;
      }
      results.appendChild(C.section(matches.length > shown.length ? 'First 60 of ' + matches.length : shown.length + (shown.length === 1 ? ' match' : ' matches'), p.grid(shown, {})));
    }
    var debounced = U.debounce(run, 220);
    var bar = el('div', { cls: 'search-bar' }, [el('span', { cls: 'search-icon', html: I.svg('search') }), input]);
    input.addEventListener('input', function () {
      if (HA.app.page && HA.app.page.view === p) HA.app.page.params.q = input.value;
      debounced();
    });
    input._nav = {
      submit: function () { debounced.cancel(); run(); },
      focus: function () { bar.classList.add('has-focus'); },
      blur: function () { bar.classList.remove('has-focus'); }
    };
    content.appendChild(bar);
    content.appendChild(results);
    if (params && params.q) input.value = params.q;
    run();
    p.autoFocus = input;
    p.typeNow = !!(params && params.type);
    return p;
  };

  // ---------------------------------------------------------------- settings

  views.settings = function (content) {
    var p = new Page();
    p.title = 'Settings';
    p.subtitle = 'HA Home ' + VERSION;
    var list = el('div', { cls: 'rows' });

    var conn = C.row({
      icon: 'home', label: 'Home Assistant', key: 'set:conn',
      value: settings.get('haUrl') + (hass.haVersion ? ' · ' + hass.haVersion : ''),
      ok: function () { HA.setup.open({ fromSettings: true }); }
    });
    list.appendChild(conn);
    list.appendChild(C.row({
      icon: 'person', label: 'Signed in as', key: 'set:user',
      value: (hass.user && hass.user.name) || '—',
      ok: function () { HA.setup.open({ fromSettings: true }); }
    }));
    list.appendChild(el('p', { cls: 'row-note', text: 'Press OK on either row above to connect to a different Home Assistant or sign in again.' }));

    var hidden = C.row({
      icon: 'list', label: 'Show hidden & diagnostic entities', key: 'set:hidden',
      value: settings.get('showHidden') ? 'On' : 'Off',
      ok: function () {
        settings.set('showHidden', !settings.get('showHidden'));
        hidden.setValue(settings.get('showHidden') ? 'On' : 'Off');
        HA.app.rebuildNav();
      }
    });
    list.appendChild(hidden);

    var D = HA.dashboard;
    var dashLabel = function () {
      var v = settings.get('dashboard');
      var match = D.choices().filter(function (c) { return c.value === v; })[0];
      var label = match ? match.label : 'Same as Home Assistant';
      return v ? label : label + ' (' + D.title() + ')';
    };
    var dash = C.row({
      icon: 'rooms', label: 'My dashboard', key: 'set:dash', value: dashLabel(),
      ok: function () {
        var choices = D.choices().map(function (c) { return c.value; });
        var next = choices[(choices.indexOf(settings.get('dashboard')) + 1) % choices.length];
        settings.set('dashboard', next);
        dash.setValue('Loading…');
        D.load().then(function () {
          dash.setValue(dashLabel());
          HA.app.rebuildNav();
        });
      }
    });
    list.appendChild(dash);

    var starts = { home: 'Home', dashboard: 'My dashboard', rooms: 'Rooms', last: 'Last page used' };
    var start = C.row({
      icon: 'home', label: 'Open on', key: 'set:start', value: starts[settings.get('startPage')] || 'Home',
      ok: function () {
        var order = ['home', 'dashboard', 'rooms', 'last'];
        var next = order[(order.indexOf(settings.get('startPage')) + 1) % order.length];
        settings.set('startPage', next);
        start.setValue(starts[next]);
      }
    });
    list.appendChild(start);

    var clock = C.row({
      icon: 'clock', label: 'Clock', key: 'set:clock', value: settings.get('clock24') ? '24-hour' : '12-hour',
      ok: function () {
        settings.set('clock24', !settings.get('clock24'));
        clock.setValue(settings.get('clock24') ? '24-hour' : '12-hour');
        HA.app.tickClock();
      }
    });
    list.appendChild(clock);

    var camMode = C.row({
      icon: 'camera', label: 'Cameras open in', key: 'set:cam', value: settings.get('cameraMode') === 'snapshot' ? 'Snapshots' : 'Live view',
      ok: function () {
        var next = settings.get('cameraMode') === 'snapshot' ? 'stream' : 'snapshot';
        settings.set('cameraMode', next);
        camMode.setValue(next === 'snapshot' ? 'Snapshots' : 'Live view');
      }
    });
    list.appendChild(camMode);

    var saverNames = { 0: 'Off', 5: 'After 5 minutes', 10: 'After 10 minutes', 30: 'After 30 minutes' };
    var saver = C.row({
      icon: 'moon', label: 'Screen saver (protects OLED screens)', key: 'set:saver', value: saverNames[settings.get('saverMinutes')] || 'Off',
      ok: function () {
        var order = [10, 30, 0, 5];
        var next = order[(order.indexOf(settings.get('saverMinutes')) + 1) % order.length];
        settings.set('saverMinutes', next);
        saver.setValue(saverNames[next]);
      }
    });
    list.appendChild(saver);

    var weathers = Object.keys(hass.states).filter(function (id) { return M.domain(id) === 'weather'; }).sort();
    if (weathers.length > 1) {
      var w = C.row({
        icon: 'partly', label: 'Weather shown at the top', key: 'set:weather',
        value: settings.get('weatherEntity') ? M.name(settings.get('weatherEntity')) : 'Automatic',
        ok: function () {
          var opts = [''].concat(weathers);
          var next = opts[(opts.indexOf(settings.get('weatherEntity')) + 1) % opts.length];
          settings.set('weatherEntity', next);
          w.setValue(next ? M.name(next) : 'Automatic');
          HA.app.tickClock();
        }
      });
      list.appendChild(w);
    }

    var favCount = settings.get('favourites').length;
    var armed = 0;
    var clearFav = C.row({
      icon: 'star', label: 'Pinned items', key: 'set:fav', value: favCount ? favCount + ' pinned · OK to clear' : 'None',
      ok: function () {
        if (!settings.get('favourites').length) return;
        if (Date.now() - armed < 4000) {
          settings.set('favourites', []);
          clearFav.setValue('None');
          C.toast('Pinned items cleared');
          armed = 0;
        } else {
          armed = Date.now();
          clearFav.setValue('Press OK again to clear');
        }
      }
    });
    list.appendChild(clearFav);

    list.appendChild(C.row({
      icon: 'refresh', label: 'Reload from Home Assistant', key: 'set:reload', value: '',
      ok: function () { C.toast('Reloading…'); hass.start(settings.get('haUrl'), settings.get('token')); }
    }));
    list.appendChild(C.row({
      icon: 'exit', label: 'Close the app', key: 'set:exit', value: '',
      ok: function () { HA.platform.exit(); }
    }));

    content.appendChild(C.section('', list));
    content.appendChild(C.section('Remote', el('div', { cls: 'keys-help' }, [
      keyHelp('OK', 'Turn on/off, run a scene, or open'),
      keyHelp('Hold OK', 'All controls for that device'),
      keyHelp('red', 'Pin / unpin on Home'),
      keyHelp('green', 'All controls for that device'),
      keyHelp('yellow', 'Search'),
      keyHelp('blue', 'Settings'),
      keyHelp('BACK', 'Close, go back, then leave the app'),
      keyHelp('▶ ❚❚', 'Play / pause the open media player')
    ])));
    return p;
  };

  function keyHelp(key, text) {
    var k = { red: 1, green: 1, yellow: 1, blue: 1 }[key]
      ? el('span', { cls: 'key-dot ' + key })
      : el('b', { cls: 'key', text: key });
    return el('div', { cls: 'key-help' }, [k, el('span', { text: text })]);
  }

  views.VERSION = VERSION;
})(window);
