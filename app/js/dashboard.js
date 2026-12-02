/*
 * "My dashboard": reads one of your Home Assistant dashboards and redraws it
 * for the TV. Views become tabs, headings and titled cards become sections,
 * and every card's entities become tiles in the same order, with the card's
 * own names, icons and tap actions. Custom styling (card-mod, button-card
 * looks) isn't copied; the layout and controls are.
 *
 * Understood: sections and masonry views, badges, tile/button/entity-style
 * cards, entities/glance, stacks and grids, conditional cards and visibility,
 * headings, markdown (templates included), area cards, picture cards,
 * button-card (with templates), decluttering-card, Mushroom cards and chips,
 * and most custom cards that name an entity. Maps, calendars, iframes and
 * energy cards are left out.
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

  var DEFAULT = 'lovelace';
  var SKIP = {
    map: 1, iframe: 1, calendar: 1, 'todo-list': 1, 'shopping-list': 1, logbook: 1, 'media-browser': 1,
    'energy-distribution': 1, 'energy-usage-graph': 1, 'energy-solar-graph': 1, 'energy-gas-graph': 1,
    'energy-water-graph': 1, 'energy-sources-table': 1, 'energy-grid-neutrality-gauge': 1,
    'energy-solar-consumed-gauge': 1, 'energy-carbon-consumed-gauge': 1, 'energy-self-sufficiency-gauge': 1,
    'energy-devices-graph': 1, 'energy-devices-detail-graph': 1, 'energy-date-selection': 1, 'energy-compare': 1,
    'empty-state': 1, 'webpage': 1
  };

  var D = HA.dashboard = U.emitter({
    list: [],          // [{url_path, title, icon}]
    configs: {},       // url_path -> config (or {error})
    chosen: null,      // url_path shown under "My dashboard"
    unsub: null
  });

  // ================================================================ loading

  function dashKey(urlPath) { return urlPath && urlPath !== DEFAULT ? urlPath : DEFAULT; }

  D.title = function (urlPath) {
    urlPath = dashKey(urlPath || D.chosen);
    for (var i = 0; i < D.list.length; i++) if (D.list[i].url_path === urlPath) return D.list[i].title;
    var cfg = D.configs[urlPath];
    return (cfg && cfg.title) || 'Overview';
  };

  D.icon = function (urlPath) {
    urlPath = dashKey(urlPath || D.chosen);
    for (var i = 0; i < D.list.length; i++) {
      if (D.list[i].url_path === urlPath) return I.fromMdi(D.list[i].icon) || 'rooms';
    }
    return 'rooms';
  };

  // Home Assistant's own default dashboard for this user, if it says.
  function defaultPanel() {
    function read(type) {
      return hass.send({ type: type, key: 'core' }).then(function (r) {
        return r && r.value && r.value.default_panel ? r.value.default_panel : null;
      }, function () { return null; });
    }
    return read('frontend/get_user_data').then(function (p) {
      return p || read('frontend/get_system_data');
    });
  }

  D.fetch = function (urlPath) {
    var key = dashKey(urlPath);
    return hass.send({ type: 'lovelace/config', url_path: key === DEFAULT ? null : key, force: false }).then(function (cfg) {
      D.configs[key] = cfg || {};
      return D.configs[key];
    }, function (err) {
      // config_not_found = never edited, so Home Assistant builds it automatically.
      D.configs[key] = { error: (err && err.code) || 'error', message: (err && err.message) || '' };
      return D.configs[key];
    });
  };

  /* Works out which dashboard to show and loads it. Called after every (re)connect. */
  D.load = function () {
    var listP = hass.send({ type: 'lovelace/dashboards/list' }).then(function (l) {
      D.list = (l || []).filter(function (d) { return d.mode !== 'yaml' || d.url_path; }).map(function (d) {
        return { url_path: d.url_path, title: d.title || d.url_path, icon: d.icon || null };
      });
    }, function () { D.list = []; });

    return listP.then(function () {
      var pick = settings.get('dashboard');
      if (pick) return pick;
      return defaultPanel().then(function (p) {
        var known = D.list.some(function (d) { return d.url_path === p; });
        return known ? p : DEFAULT;
      });
    }).then(function (urlPath) {
      if (urlPath !== DEFAULT && !D.list.some(function (d) { return d.url_path === urlPath; })) urlPath = DEFAULT;
      D.chosen = urlPath;
      D.configs = {};
      return D.fetch(urlPath);
    }).then(function () {
      D.ready = true;
      subscribeUpdates();
      D.emit('loaded');
    });
  };

  D.ready = false;

  /* Short fingerprint of what a parsed view shows (to redraw only when it changes). */
  D.signature = function (parsed) {
    function sig(it) { return it.kind + ':' + (it.id || it.area || it.name || it.title || ''); }
    return JSON.stringify([parsed.chips.map(sig), parsed.blocks.map(function (b) { return [b.title, b.items.map(sig)]; })]);
  };

  // Edits saved in Home Assistant show up on the TV straight away.
  var reloadSoon = U.debounce(function (urlPath) {
    var key = dashKey(urlPath);
    if (!D.configs[key]) return;
    D.fetch(key).then(function () { D.emit('changed', key); });
  }, 600);

  function subscribeUpdates() {
    if (D.unsub) { try { D.unsub(); } catch (e) { /* ignore */ } D.unsub = null; }
    hass.subscribe({ type: 'subscribe_events', event_type: 'lovelace_updated' }, function (ev) {
      reloadSoon(ev && ev.data ? ev.data.url_path : null);
    }).then(function (fn) { D.unsub = fn; }, function () {});
  }

  /* The dashboards to choose from in Settings: [{value, label}]. */
  D.choices = function () {
    var out = [{ value: '', label: 'Same as Home Assistant' }, { value: DEFAULT, label: 'Overview' }];
    D.list.forEach(function (d) { out.push({ value: d.url_path, label: d.title }); });
    return out;
  };

  D.views = function (urlPath) {
    var cfg = D.configs[dashKey(urlPath || D.chosen)];
    if (!cfg || !cfg.views) return [];
    return cfg.views.map(function (v, i) { return { view: v, index: i }; }).filter(function (x) {
      return !x.view.subview && viewVisible(x.view);
    });
  };

  function viewVisible(v) {
    if (v.visible === false) return false;
    if (Array.isArray(v.visible) && hass.user) {
      return v.visible.some(function (x) { return x && x.user === hass.user.id; });
    }
    return true;
  }

  // ================================================================ conditions

  function asList(x) { return x === undefined || x === null ? [] : Array.isArray(x) ? x : [x]; }

  function stateOf(id) {
    var s = hass.states[id];
    return s ? s.state : undefined;
  }

  // One visibility/conditional-card condition. Records entities to watch.
  function condOk(c, ctx) {
    if (!c || typeof c !== 'object') return true;
    var type = c.condition || (c.entity ? 'state' : '');
    if (c.entity) ctx.watch[c.entity] = true;
    switch (type) {
      case 'state': {
        var st = stateOf(c.entity);
        if (c.state !== undefined) return asList(c.state).map(String).indexOf(String(st)) >= 0;
        if (c.state_not !== undefined) return asList(c.state_not).map(String).indexOf(String(st)) < 0;
        return st !== undefined;
      }
      case 'numeric_state': {
        var n = U.toNum(stateOf(c.entity));
        if (n === null) return false;
        if (U.isNum(c.above) && !(n > c.above)) return false;
        if (U.isNum(c.below) && !(n < c.below)) return false;
        return true;
      }
      case 'screen':
        try { return !c.media_query || root.matchMedia(c.media_query).matches; } catch (e) { return true; }
      case 'user':
        return !hass.user || asList(c.users).indexOf(hass.user.id) >= 0;
      case 'and': return asList(c.conditions).every(function (x) { return condOk(x, ctx); });
      case 'or': return asList(c.conditions).some(function (x) { return condOk(x, ctx); });
      case 'not': return !asList(c.conditions).every(function (x) { return condOk(x, ctx); });
      default: return true;
    }
  }

  function allOk(list, ctx) { return asList(list).every(function (c) { return condOk(c, ctx); }); }

  // ================================================================ templates

  function isObj(x) { return !!x && typeof x === 'object' && !Array.isArray(x); }

  function merge(base, over) {
    if (!isObj(base) || !isObj(over)) return over === undefined ? base : over;
    var out = {};
    Object.keys(base).forEach(function (k) { out[k] = base[k]; });
    Object.keys(over).forEach(function (k) { out[k] = isObj(base[k]) && isObj(over[k]) ? merge(base[k], over[k]) : over[k]; });
    return out;
  }

  // button-card "template:" (can chain), decluttering-card "template" + variables.
  function expand(card, cfg, depth) {
    depth = depth || 0;
    if (!isObj(card) || depth > 6) return card;
    var type = String(card.type || '');
    if (/decluttering-card$/.test(type) && cfg.decluttering_templates) {
      var dt = cfg.decluttering_templates[card.template];
      if (!dt || !dt.card) return null;
      var vars = {};
      asList(dt.default).forEach(function (v) { if (isObj(v)) Object.keys(v).forEach(function (k) { vars[k] = v[k]; }); });
      asList(card.variables).forEach(function (v) { if (isObj(v)) Object.keys(v).forEach(function (k) { vars[k] = v[k]; }); });
      var json = JSON.stringify(dt.card).replace(/"\[\[(\w+)\]\]"/g, function (m, k) {
        return vars[k] === undefined ? m : JSON.stringify(vars[k]);
      }).replace(/\[\[(\w+)\]\]/g, function (m, k) {
        return vars[k] === undefined ? m : JSON.stringify(String(vars[k])).slice(1, -1);
      });
      try { return expand(JSON.parse(json), cfg, depth + 1); } catch (e) { return null; }
    }
    if (card.template && cfg.button_card_templates && /button-card$/.test(type)) {
      var base = {};
      asList(card.template).forEach(function (name) {
        var t = cfg.button_card_templates[name];
        if (isObj(t)) base = merge(base, expand(merge({ type: type }, t), cfg, depth + 1));
      });
      var own = {};
      Object.keys(card).forEach(function (k) { if (k !== 'template') own[k] = card[k]; });
      return merge(base, own);
    }
    return card;
  }

  function isTemplate(s) { return typeof s === 'string' && /\{\{|\{%/.test(s); }
  function isJs(s) { return typeof s === 'string' && s.indexOf('[[[') >= 0; }

  // A plain string, or null for anything we can't show (button-card JS templates).
  function text(s) {
    if (typeof s === 'number') return String(s);
    if (typeof s !== 'string' || isJs(s)) return null;
    return s;
  }

  // ================================================================ parsing

  function entityOf(x) {
    var id = typeof x === 'string' ? x : x && x.entity;
    return typeof id === 'string' && /^[a-z_]+\.[\w-]+$/.test(id) && hass.states[id] ? id : null;
  }

  function newCtx(cfg) { return { cfg: cfg, blocks: [], cur: null, watch: {}, chips: [] }; }

  function startBlock(ctx, title) {
    ctx.cur = { title: title || '', items: [] };
    ctx.blocks.push(ctx.cur);
    return ctx.cur;
  }

  function add(ctx, item) {
    if (!item) return;
    if (!ctx.cur) startBlock(ctx, '');
    ctx.cur.items.push(item);
  }

  // A card with its own title gets its own section; the next untitled card starts a fresh one.
  function titled(ctx, title, fn) {
    var t = text(title);
    if (t) {
      startBlock(ctx, t);
      fn();
      ctx.cur = null;
    } else {
      fn();
    }
  }

  function itemFrom(cfg, entity, extra) {
    extra = extra || {};
    var id = entityOf(entity);
    var name = extra.name !== undefined ? extra.name : cfg.name;
    var icon = text(extra.icon !== undefined ? extra.icon : cfg.icon);
    var tap = extra.tap || cfg.tap_action;
    var hold = extra.hold || cfg.hold_action;
    if (id) {
      return { kind: 'entity', id: id, name: name, icon: icon, tap: tap, hold: hold, secondary: extra.secondary };
    }
    var label = text(name) || (isTemplate(name) ? name : null);
    if (tap && tap.action && tap.action !== 'none' && (label || icon)) {
      return { kind: 'action', name: label || '', icon: icon, tap: tap, hold: hold, secondary: extra.secondary, entity: cfg.entity };
    }
    return null;
  }

  function addRow(ctx, row) {
    if (typeof row === 'string') { add(ctx, itemFrom({}, row)); return; }
    if (!isObj(row)) return;
    var type = String(row.type || '').replace(/^custom:/, '');
    if (row.entity && !hass.states[row.entity] && !row.type) return;
    switch (type) {
      case 'divider': case 'weblink': case 'cast': return;
      case 'section':
        if (text(row.label)) startBlock(ctx, row.label);
        return;
      case 'conditional':
        if (allOk(row.conditions, ctx)) addRow(ctx, row.row);
        return;
      case 'buttons':
        asList(row.entities).forEach(function (e) { addRow(ctx, e); });
        return;
      case 'call-service': case 'perform-action':
        add(ctx, itemFrom(row, null, {
          name: row.name, tap: { action: 'perform-action', perform_action: row.perform_action || row.service, data: row.data || row.service_data, target: row.target }
        }));
        return;
      case 'button':
        if (!row.entity && !row.tap_action) return;
        add(ctx, itemFrom(row, row.entity));
        return;
      default:
        add(ctx, itemFrom(row, row.entity));
    }
  }

  function addChip(ctx, chip, list) {
    if (typeof chip === 'string') { if (entityOf(chip)) list.push({ kind: 'chip', id: chip }); return; }
    if (!isObj(chip) || !allOk(chip.visibility, ctx)) return;
    var type = String(chip.type || 'entity').replace(/^custom:/, '');
    if (type === 'conditional') {
      if (allOk(chip.conditions, ctx)) addChip(ctx, chip.chip, list);
      return;
    }
    if (type === 'entity-filter') {
      var filters = asList(chip.state_filter).map(function (f) { return isObj(f) ? String(f.value) : String(f); });
      asList(chip.entities).forEach(function (e) {
        var id = entityOf(e);
        if (!id) return;
        ctx.watch[id] = true;
        if (!filters.length || filters.indexOf(stateOf(id)) >= 0) list.push({ kind: 'chip', id: id, icon: text(e.icon) });
      });
      return;
    }
    if (type === 'back' || type === 'menu' || type === 'spacer' || type === 'quickbar') return;
    var id = entityOf(chip.entity);
    var name = chip.show_name === false ? null : text(chip.name);
    if (id) {
      list.push({ kind: 'chip', id: id, name: name, icon: text(chip.icon), tap: chip.tap_action, hold: chip.hold_action,
        content: isTemplate(chip.content) ? chip.content : null });
    } else if (chip.tap_action || chip.content) {
      list.push({ kind: 'chip', id: null, name: text(chip.content) || name || '', icon: text(chip.icon), tap: chip.tap_action,
        content: isTemplate(chip.content) ? chip.content : null });
    }
  }

  function addCard(ctx, card, depth) {
    card = expand(card, ctx.cfg, 0);
    if (!isObj(card) || depth > 10) return;
    if (!allOk(card.visibility, ctx)) return;
    var type = String(card.type || '').replace(/^custom:/, '');
    if (SKIP[type] || /^energy-/.test(type)) return;

    if (card.cards && (/stack|grid|layout-card|swipe-card|expander-card|vertical|horizontal/.test(type) || !card.entity)) {
      titled(ctx, card.title || card.heading, function () {
        asList(card.cards).forEach(function (c) { addCard(ctx, c, depth + 1); });
      });
      return;
    }

    switch (type) {
      case 'conditional':
        if (allOk(card.conditions, ctx)) addCard(ctx, card.card, depth + 1);
        return;
      case 'state-switch': {
        var key = stateOf(card.entity);
        if (card.entity) ctx.watch[card.entity] = true;
        var states = card.states || {};
        addCard(ctx, states[key] || states[card.default], depth + 1);
        return;
      }
      case 'config-template-card': case 'card-templater':
        addCard(ctx, card.card, depth + 1);
        return;
      case 'heading': {
        var h = text(card.heading) || text(card.title) || '';
        if (ctx.cur && !ctx.cur.items.length && !ctx.cur.title) ctx.cur.title = h;
        else startBlock(ctx, h);
        var chips = [];
        asList(card.badges).forEach(function (b) { addChip(ctx, b, chips); });
        chips.forEach(function (c) { add(ctx, c); });
        return;
      }
      case 'markdown':
        if (card.content) add(ctx, { kind: 'text', title: text(card.title) || '', content: String(card.content) });
        return;
      case 'area':
        if (card.area && hass.areas[card.area]) add(ctx, { kind: 'area', area: card.area, name: text(card.name) });
        return;
      case 'mushroom-chips-card': {
        var list = [];
        asList(card.chips).forEach(function (c) { addChip(ctx, c, list); });
        list.forEach(function (c) { add(ctx, c); });
        return;
      }
      case 'mushroom-template-card': case 'mushroom-title-card': {
        if (type === 'mushroom-title-card') {
          if (text(card.title)) startBlock(ctx, card.title);
          return;
        }
        add(ctx, itemFrom(card, card.entity, {
          name: card.primary !== undefined ? card.primary : card.name,
          secondary: card.secondary
        }));
        return;
      }
      case 'entities': case 'glance': case 'history-graph': case 'statistics-graph': case 'picture-glance':
      case 'entity-filter': {
        titled(ctx, card.title, function () {
          if (card.entity) add(ctx, itemFrom({}, card.entity));
          asList(card.entities).forEach(function (r) {
            if (type === 'glance' || type === 'picture-glance' || /graph/.test(type)) {
              if (typeof r === 'string') add(ctx, itemFrom({}, r));
              else if (isObj(r)) add(ctx, itemFrom(r, r.entity));
            } else {
              addRow(ctx, r);
            }
          });
        });
        return;
      }
      case 'picture-elements': {
        var seen = {};
        titled(ctx, card.title, function () {
          asList(card.elements).forEach(function (e) {
            if (!isObj(e)) return;
            if (e.type === 'conditional') {
              if (allOk(e.conditions, ctx)) asList(e.elements).forEach(function (x) { if (x && x.entity && !seen[x.entity]) { seen[x.entity] = 1; add(ctx, itemFrom(x, x.entity)); } });
              return;
            }
            if (e.entity && !seen[e.entity]) { seen[e.entity] = 1; add(ctx, itemFrom(e, e.entity)); }
            else if (!e.entity && e.tap_action && (e.title || e.icon)) add(ctx, itemFrom({ name: e.title, icon: e.icon, tap_action: e.tap_action }, null));
          });
        });
        return;
      }
      default:
        if (card.card) { addCard(ctx, card.card, depth + 1); return; }
        if (card.entity || card.tap_action) {
          var single = itemFrom(card, card.entity, { name: card.name !== undefined ? card.name : card.primary });
          if (single) {
            if (text(card.title) && !card.entity) single.name = single.name || card.title;
            add(ctx, single);
          }
          return;
        }
        if (card.entities) {
          titled(ctx, card.title, function () { asList(card.entities).forEach(function (r) { addRow(ctx, r); }); });
        }
    }
  }

  /* A view -> {chips: [...], blocks: [{title, items}], watch: {entity: true}} */
  D.parseView = function (view, cfg) {
    var ctx = newCtx(cfg);
    asList(view.badges).forEach(function (b) { addChip(ctx, b, ctx.chips); });
    if (view.type === 'sections' || view.sections) {
      asList(view.sections).forEach(function (sec) {
        if (!isObj(sec) || !allOk(sec.visibility, ctx)) return;
        startBlock(ctx, text(sec.title) || '');
        asList(sec.cards).forEach(function (c) { addCard(ctx, c, 0); });
        ctx.cur = null;
      });
    } else {
      var cards = asList(view.cards);
      if (view.panel || view.type === 'panel') cards = cards.slice(0, 1);
      cards.forEach(function (c) { addCard(ctx, c, 0); });
    }
    ctx.blocks = ctx.blocks.filter(function (b) { return b.items.length; });
    return ctx;
  };

  // Automatic dashboards (never edited): grouped by room, like Home Assistant does.
  D.autoView = function () {
    var ctx = newCtx({});
    M.groupByArea(M.visibleIds()).forEach(function (g) {
      startBlock(ctx, g.name);
      g.ids.forEach(function (id) { add(ctx, { kind: 'entity', id: id, stripArea: true }); });
    });
    return ctx;
  };

  // ================================================================ actions

  var confirmUntil = 0;

  function serviceCall(act, id) {
    var svc = act.perform_action || act.service;
    if (!svc || svc.indexOf('.') < 0) return;
    var parts = svc.split('.');
    var data = {};
    var raw = act.data || act.service_data || {};
    Object.keys(raw).forEach(function (k) { data[k] = raw[k]; });
    var target = act.target ? JSON.parse(JSON.stringify(act.target)) : null;
    // button-card shorthand: entity_id: entity -> the card's entity
    if (data.entity_id === 'entity') data.entity_id = id;
    if (target && target.entity_id === 'entity') target.entity_id = id;
    if (JSON.stringify(data).indexOf('[[[') >= 0 || JSON.stringify(target || {}).indexOf('[[[') >= 0) {
      C.toast('This button uses a script the TV can\'t run', 'error');
      return;
    }
    var msg = { type: 'call_service', domain: parts[0], service: parts.slice(1).join('.'), service_data: data };
    if (target) msg.target = target;
    var ids = asList((target && target.entity_id) || data.entity_id);
    ids.forEach(function (x) { if (typeof x === 'string') C.markPending(x); });
    hass.send(msg).then(null, function (err) {
      hass.emit('error', (err && err.message) || 'That didn\'t work');
    });
  }

  /*
   * Runs a card's tap/hold action. fallback() runs when the card doesn't set one
   * (OK then does the app's usual thing for that device).
   */
  D.run = function (act, id, fallback) {
    if (!isObj(act) || !act.action) { if (fallback) fallback(); return; }
    if (act.confirmation && Date.now() > confirmUntil) {
      confirmUntil = Date.now() + 4000;
      C.toast(isObj(act.confirmation) && act.confirmation.text ? act.confirmation.text + ' Press OK again.' : 'Press OK again to confirm');
      return;
    }
    confirmUntil = 0;
    switch (act.action) {
      case 'none': return;
      case 'toggle':
        if (!id) return;
        if (M.hasQuickAction(id)) HA.actions.primary(id);
        else { C.markPending(id); hass.callService('homeassistant', 'toggle', {}, id).then(null, function () {}); }
        return;
      case 'more-info':
        if (entityOf(act.entity) || id) HA.actions.details(entityOf(act.entity) || id);
        return;
      case 'call-service': case 'perform-action':
        serviceCall(act, id);
        return;
      case 'navigate':
        D.navigate(act.navigation_path);
        return;
      case 'url':
        C.toast('Web links can\'t open on the TV');
        return;
      default:
        if (fallback) fallback();
        else C.toast('That button doesn\'t work on the TV');
    }
  };

  /* "/dashboard-home/heating", "/lovelace/1", "heating" -> that view. */
  D.navigate = function (path) {
    if (!path || typeof path !== 'string') return;
    if (path.charAt(0) === '#') { C.toast('Pop-ups aren\'t available on the TV'); return; }
    var clean = path.split('?')[0].replace(/^\/+|\/+$/g, '');
    var parts = clean.split('/');
    var dash = dashKey(D.currentUrlPath());
    var viewKey;
    if (parts.length >= 2) {
      dash = parts[0] === DEFAULT ? DEFAULT : parts[0];
      viewKey = parts[1];
    } else if (parts.length === 1 && parts[0]) {
      var known = parts[0] === DEFAULT || D.list.some(function (d) { return d.url_path === parts[0]; });
      if (known) dash = parts[0]; else viewKey = parts[0];
    }
    if (dash !== DEFAULT && !D.list.some(function (d) { return d.url_path === dash; })) {
      C.toast('That page isn\'t a dashboard the TV can show');
      return;
    }
    var open = function () {
      var cfg = D.configs[dash];
      var idx = 0;
      if (cfg && cfg.views && viewKey !== undefined) {
        cfg.views.forEach(function (v, i) { if (String(v.path) === viewKey || String(i) === viewKey) idx = i; });
      }
      HA.app.go('dashboard', { url: dash, view: idx }, { focusContent: true });
    };
    if (D.configs[dash]) open(); else D.fetch(dash).then(open);
  };

  D.currentUrlPath = function () {
    var p = HA.app.page;
    return p && p.name === 'dashboard' && p.params.url ? p.params.url : D.chosen || DEFAULT;
  };

  // ================================================================ page

  function templateInto(page, template, set) {
    hass.subscribe({ type: 'render_template', template: template, strict: false, report_errors: false }, function (ev) {
      if (ev && ev.result !== undefined && ev.result !== null) set(String(ev.result));
    }).then(function (fn) {
      if (page.destroyed) fn(); else page.cleanups.push(fn);
    }, function () {});
  }

  function renderItem(page, item, key) {
    var name = item.name;
    var nameTpl = isTemplate(name) ? name : null;
    var plainName = nameTpl ? null : text(name);

    if (item.kind === 'entity') {
      var id = item.id;
      var t = new C.Tile(id, {
        key: key,
        name: plainName || null,
        icon: item.icon,
        stripArea: item.stripArea,
        onOk: item.tap ? function () { D.run(item.tap, id, function () { HA.actions.primary(id); }); } : null,
        onHold: item.hold ? function () { D.run(item.hold, id, function () { HA.actions.details(id); }); } : null
      });
      (page.tiles[id] = page.tiles[id] || []).push(t);
      if (nameTpl) templateInto(page, nameTpl, function (r) { t.setName(r); });
      return t.el;
    }

    if (item.kind === 'action') {
      var a = new C.ActionTile({
        key: key,
        name: plainName || '',
        icon: item.icon,
        text: text(item.secondary) || '',
        onOk: function () { D.run(item.tap, entityOf(item.entity), null); },
        onHold: item.hold ? function () { D.run(item.hold, entityOf(item.entity), null); } : null
      });
      if (nameTpl) templateInto(page, nameTpl, function (r) { a.setName(r); });
      if (isTemplate(item.secondary)) templateInto(page, item.secondary, function (r) { a.setText(r); });
      return a.el;
    }

    if (item.kind === 'chip') {
      var cid = item.id;
      var chip = new C.Chip(cid, {
        key: key,
        name: item.name,
        icon: item.icon,
        text: cid ? '' : item.name,
        onOk: function () { D.run(item.tap, cid, cid ? function () { HA.actions.primary(cid); } : null); },
        onHold: function () { D.run(item.hold, cid, cid ? function () { HA.actions.details(cid); } : null); }
      });
      if (cid) (page.tiles[cid] = page.tiles[cid] || []).push(chip);
      if (item.content) templateInto(page, item.content, function (r) { chip.setText(r); });
      return chip.el;
    }

    if (item.kind === 'area') {
      var area = hass.areas[item.area];
      var card = new C.RoomCard(item.name ? { area_id: area.area_id, name: item.name, icon: area.icon } : area);
      card.el.setAttribute('data-navkey', key);
      page.cards[item.area] = card;
      return card.el;
    }

    if (item.kind === 'text') {
      var tc = C.textCard(item.title, key);
      if (isTemplate(item.content)) {
        tc.setText('…');
        templateInto(page, item.content, function (r) { tc.setText(r); });
      } else {
        tc.setText(item.content);
      }
      return tc;
    }
    return null;
  }

  // Splits a section's items into runs that share a layout.
  function runs(items) {
    var out = [];
    items.forEach(function (it) {
      var kind = it.kind === 'entity' || it.kind === 'action' ? 'tiles' : it.kind === 'area' ? 'rooms' : it.kind === 'chip' ? 'chips' : 'text';
      var last = out[out.length - 1];
      if (last && last.kind === kind && kind !== 'text') last.items.push(it);
      else out.push({ kind: kind, items: [it] });
    });
    return out;
  }

  D.render = function (page, content, parsed) {
    if (parsed.chips.length) {
      var row = el('div', { cls: 'chips' });
      parsed.chips.forEach(function (c, i) { row.appendChild(renderItem(page, c, 'dash:badge:' + i)); });
      content.appendChild(row);
    }
    parsed.blocks.forEach(function (b, bi) {
      var wrap = el('div', { cls: 'dash-block' });
      var n = 0;
      runs(b.items).forEach(function (r) {
        var cls = r.kind === 'tiles' ? 'grid' : r.kind === 'rooms' ? 'grid grid-rooms' : r.kind === 'chips' ? 'chips' : 'text-run';
        var box = el('div', { cls: cls });
        r.items.forEach(function (it) {
          var node = renderItem(page, it, 'dash:' + bi + ':' + (n++));
          if (node) box.appendChild(node);
        });
        wrap.appendChild(box);
      });
      content.appendChild(C.section(b.title, wrap));
    });
  };
})(window);
