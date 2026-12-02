/*
 * What things mean: names, rooms, on/off, state text, colours, quick actions,
 * and which page each entity belongs on.
 */
(function (root) {
  'use strict';

  var HA = root.HA = root.HA || {};
  var U = HA.util;
  var hass = HA.hass;
  var settings = HA.settings;

  var M = HA.model = {};

  // ---------------------------------------------------------------- pages

  M.CATEGORIES = [
    { id: 'lights', name: 'Lights', icon: 'bulb', domains: ['light'] },
    { id: 'climate', name: 'Climate', icon: 'flame', domains: ['climate', 'water_heater', 'humidifier'] },
    { id: 'media', name: 'Media', icon: 'tv', domains: ['media_player'] },
    { id: 'cameras', name: 'Cameras', icon: 'camera', domains: ['camera'] },
    { id: 'switches', name: 'Switches', icon: 'toggle',
      domains: ['switch', 'input_boolean', 'fan', 'siren', 'vacuum', 'lawn_mower', 'input_number', 'number', 'input_select', 'select'] },
    { id: 'security', name: 'Security', icon: 'lock', domains: ['lock', 'alarm_control_panel', 'cover', 'valve'] },
    { id: 'scenes', name: 'Scenes', icon: 'scene', domains: ['scene', 'script', 'automation', 'button', 'input_button'] },
    { id: 'sensors', name: 'Sensors', icon: 'gauge', domains: ['sensor', 'binary_sensor', 'weather', 'person', 'timer', 'sun'] }
  ];

  var CATEGORY_OF = {};
  M.CATEGORIES.forEach(function (c) { c.domains.forEach(function (d) { CATEGORY_OF[d] = c.id; }); });

  // Order used when grouping a room's entities.
  var SECTION_ORDER = ['lights', 'climate', 'media', 'cameras', 'switches', 'security', 'scenes', 'sensors', 'other'];

  // Shown only with "Show hidden & diagnostic entities" on.
  var NOISY_DOMAINS = {
    zone: 1, persistent_notification: 1, update: 1, event: 1, tts: 1, stt: 1, wake_word: 1, conversation: 1,
    assist_satellite: 1, ai_task: 1, tag: 1, image: 1, notify: 1, todo: 1, calendar: 1, device_tracker: 1,
    input_text: 1, text: 1, date: 1, time: 1, datetime: 1, input_datetime: 1, schedule: 1, image_processing: 1,
    geo_location: 1, remote: 1, counter: 1, group: 1, event_entity: 1, sun: 0
  };

  M.domain = function (id) { return id.split('.')[0]; };

  M.categoryOf = function (id) { return CATEGORY_OF[M.domain(id)] || 'other'; };

  M.sectionName = function (catId) {
    if (catId === 'other') return 'Other';
    for (var i = 0; i < M.CATEGORIES.length; i++) if (M.CATEGORIES[i].id === catId) return M.CATEGORIES[i].name;
    return catId;
  };

  M.sortSections = function (a, b) { return SECTION_ORDER.indexOf(a) - SECTION_ORDER.indexOf(b); };

  M.isVisible = function (id) {
    if (!hass.states[id]) return false;
    if (settings.get('showHidden')) return true;
    if (NOISY_DOMAINS[M.domain(id)]) return false;
    var e = hass.entities[id];
    if (e && (e.hidden || e.category)) return false;
    return true;
  };

  M.visibleIds = function () {
    return Object.keys(hass.states).filter(M.isVisible);
  };

  // ---------------------------------------------------------------- areas

  M.areaId = function (id) {
    var e = hass.entities[id];
    if (!e) return null;
    if (e.area_id && hass.areas[e.area_id]) return e.area_id;
    var dev = e.device_id && hass.devices[e.device_id];
    if (dev && dev.area_id && hass.areas[dev.area_id]) return dev.area_id;
    return null;
  };

  M.areaName = function (areaId) {
    var a = areaId && hass.areas[areaId];
    return a ? a.name : '';
  };

  // Areas sorted by floor (top floor last, like the HA frontend) then name.
  M.sortedAreas = function () {
    var areas = Object.keys(hass.areas).map(function (k) { return hass.areas[k]; });
    areas.sort(function (a, b) {
      var fa = a.floor_id && hass.floors[a.floor_id];
      var fb = b.floor_id && hass.floors[b.floor_id];
      var la = fa && U.isNum(fa.level) ? fa.level : fa ? 0 : 999;
      var lb = fb && U.isNum(fb.level) ? fb.level : fb ? 0 : 999;
      if (la !== lb) return la - lb;
      return U.byName(a.name, b.name);
    });
    return areas;
  };

  // ---------------------------------------------------------------- names

  M.name = function (id, stripArea) {
    var s = hass.states[id];
    var reg = hass.entities[id];
    var n = (s && s.attributes.friendly_name) || (reg && reg.name) || id.split('.')[1].replace(/_/g, ' ');
    n = String(n);
    if (stripArea) {
      var area = M.areaName(M.areaId(id));
      if (area && n.length > area.length + 1 && n.toLowerCase().indexOf(area.toLowerCase() + ' ') === 0) {
        n = n.slice(area.length + 1);
        n = n.charAt(0).toUpperCase() + n.slice(1);
      }
    }
    return n;
  };

  M.sortByName = function (ids, stripArea) {
    return ids.slice().sort(function (a, b) { return U.byName(M.name(a, stripArea), M.name(b, stripArea)); });
  };

  M.icon = function (id) {
    var s = hass.states[id];
    if (!s) return 'dot';
    var reg = hass.entities[id];
    return HA.icons.forEntity(s, reg && reg.icon);
  };

  // ---------------------------------------------------------------- state

  M.unavailable = function (s) { return !s || s.state === 'unavailable'; };

  M.features = function (s) { return (s && s.attributes.supported_features) || 0; };

  M.has = function (s, bit) { return (M.features(s) & bit) === bit; };

  M.isOn = function (s) {
    if (!s) return false;
    var st = s.state;
    switch (M.domain(s.entity_id)) {
      case 'climate': case 'water_heater': return st !== 'off' && st !== 'unavailable' && st !== 'unknown';
      case 'media_player': return st === 'playing' || st === 'on' || st === 'paused' || st === 'idle' || st === 'buffering';
      case 'cover': case 'valve': return st === 'open' || st === 'opening' || st === 'closing';
      case 'lock': return st === 'unlocked' || st === 'open' || st === 'unlocking' || st === 'opening' || st === 'jammed';
      case 'alarm_control_panel': return st !== 'disarmed' && st !== 'unavailable';
      case 'vacuum': case 'lawn_mower': return st === 'cleaning' || st === 'mowing' || st === 'returning';
      case 'person': case 'device_tracker': return st === 'home';
      case 'timer': return st === 'active';
      case 'script': return st === 'on';
      default: return st === 'on';
    }
  };

  // Lights 0-100, or null.
  M.brightnessPct = function (s) {
    var b = s && s.attributes.brightness;
    return U.isNum(b) && s.state === 'on' ? Math.max(1, Math.round(b / 2.55)) : null;
  };

  M.lightModes = function (s) {
    var modes = (s && s.attributes.supported_color_modes) || [];
    var set = {};
    modes.forEach(function (m) { set[m] = true; });
    return {
      brightness: modes.some(function (m) { return m !== 'onoff'; }),
      colorTemp: !!set.color_temp,
      color: !!(set.hs || set.rgb || set.rgbw || set.rgbww || set.xy)
    };
  };

  function unit(s) { return (s.attributes && s.attributes.unit_of_measurement) || ''; }

  function joinUnit(value, u, compact) {
    if (!u) return value;
    if (u === '%' || u.charAt(0) === '°') return value + (compact ? '' : (u === '%' ? '' : ' ')) + u;
    return value + ' ' + u;
  }

  M.tempUnit = function () {
    var us = hass.config && hass.config.unit_system;
    return (us && us.temperature) || '°C';
  };

  M.fmtTemp = function (v) {
    var n = U.toNum(v);
    return n === null ? '' : U.fmtNum(n, Math.abs(n % 1) > 0.001 ? 1 : 0) + '°';
  };

  M.precision = function (id) {
    var e = hass.entities[id];
    return e && U.isNum(e.precision) ? e.precision : null;
  };

  // A sensor-ish value with its unit ("21.5 °C"), or null when not numeric.
  M.numericValue = function (s, compact) {
    var n = U.toNum(s.state);
    if (n === null) return null;
    return joinUnit(U.fmtNum(n, M.precision(s.entity_id)), unit(s), compact);
  };

  var BINARY_TEXT = {
    battery: ['Low', 'Normal'], battery_charging: ['Charging', 'Not charging'], carbon_monoxide: ['Detected', 'Clear'],
    cold: ['Cold', 'Normal'], connectivity: ['Connected', 'Disconnected'], door: ['Open', 'Closed'],
    garage_door: ['Open', 'Closed'], gas: ['Detected', 'Clear'], heat: ['Hot', 'Normal'], light: ['Light', 'No light'],
    lock: ['Unlocked', 'Locked'], moisture: ['Wet', 'Dry'], motion: ['Detected', 'Clear'], moving: ['Moving', 'Still'],
    occupancy: ['Detected', 'Clear'], opening: ['Open', 'Closed'], plug: ['Plugged in', 'Unplugged'],
    power: ['Power', 'No power'], presence: ['Home', 'Away'], problem: ['Problem', 'OK'], running: ['Running', 'Not running'],
    safety: ['Unsafe', 'Safe'], smoke: ['Detected', 'Clear'], sound: ['Sound', 'Quiet'], tamper: ['Tampered', 'Clear'],
    update: ['Update available', 'Up to date'], vibration: ['Vibration', 'Still'], window: ['Open', 'Closed']
  };

  var HVAC_MODE = { off: 'Off', heat: 'Heat', cool: 'Cool', heat_cool: 'Heat/Cool', auto: 'Auto', dry: 'Dry', fan_only: 'Fan only' };
  var HVAC_ACTION = { heating: 'Heating', cooling: 'Cooling', idle: 'Idle', off: 'Off', drying: 'Drying', fan: 'Fan',
    preheating: 'Preheating', defrosting: 'Defrosting' };

  M.hvacModeName = function (m) { return HVAC_MODE[m] || U.humanise(m); };

  var ALARM = { disarmed: 'Disarmed', armed_home: 'Armed home', armed_away: 'Armed away', armed_night: 'Armed night',
    armed_vacation: 'Armed vacation', armed_custom_bypass: 'Armed custom', pending: 'Pending', arming: 'Arming',
    disarming: 'Disarming', triggered: 'Triggered' };

  function humanState(st) {
    if (st === undefined || st === null) return '';
    return /^[a-z0-9_]+$/.test(st) ? U.humanise(st) : String(st);
  }

  M.climateTarget = function (s) {
    var a = s.attributes;
    if (U.isNum(a.temperature)) return M.fmtTemp(a.temperature);
    if (U.isNum(a.target_temp_low) && U.isNum(a.target_temp_high)) {
      return M.fmtTemp(a.target_temp_low).replace('°', '') + '–' + M.fmtTemp(a.target_temp_high);
    }
    return '';
  };

  /*
   * What a tile shows: {value: big text top-right or '', text: state line}
   */
  M.display = function (id) {
    var s = hass.states[id];
    if (!s) return { value: '', text: 'Not found' };
    var a = s.attributes;
    var st = s.state;
    var domain = M.domain(id);
    if (st === 'unavailable') return { value: '', text: 'Unavailable' };

    switch (domain) {
      case 'light': {
        var pct = M.brightnessPct(s);
        return { value: pct !== null ? pct + '%' : '', text: st === 'on' ? 'On' : st === 'off' ? 'Off' : humanState(st) };
      }
      case 'fan':
        return { value: st === 'on' && U.isNum(a.percentage) ? a.percentage + '%' : '', text: humanState(st) };
      case 'climate': {
        var action = a.hvac_action && HVAC_ACTION[a.hvac_action];
        var label = st === 'off' ? 'Off' : action || M.hvacModeName(st);
        var target = st === 'off' ? '' : M.climateTarget(s);
        return { value: M.fmtTemp(a.current_temperature), text: label + (target ? ' · ' + target : '') };
      }
      case 'water_heater':
        return { value: M.fmtTemp(a.current_temperature), text: humanState(st) + (U.isNum(a.temperature) ? ' · ' + M.fmtTemp(a.temperature) : '') };
      case 'humidifier':
        return { value: U.isNum(a.humidity) && st === 'on' ? a.humidity + '%' : '', text: humanState(st) };
      case 'media_player': {
        if (st === 'playing' || st === 'paused') {
          var what = a.media_title || a.app_name || a.source || '';
          if (a.media_artist && a.media_title) what = a.media_title + ' · ' + a.media_artist;
          return { value: '', text: (st === 'paused' ? 'Paused' : 'Playing') + (what ? ' · ' + what : '') };
        }
        return { value: '', text: humanState(st) + (st === 'on' && a.source ? ' · ' + a.source : '') };
      }
      case 'cover': {
        var pos = a.current_position;
        return { value: U.isNum(pos) && st !== 'closed' ? pos + '%' : '', text: humanState(st) };
      }
      case 'lock': return { value: '', text: humanState(st) };
      case 'alarm_control_panel': return { value: '', text: ALARM[st] || humanState(st) };
      case 'scene': return { value: '', text: 'Scene' };
      case 'script': return { value: '', text: st === 'on' ? 'Running' : 'Script' };
      case 'button': case 'input_button': return { value: '', text: 'Press' };
      case 'automation':
        return { value: '', text: (st === 'on' ? 'On' : 'Off') + (a.last_triggered ? ' · ran ' + U.relTime(Date.parse(a.last_triggered)) : '') };
      case 'weather':
        return { value: M.fmtTemp(a.temperature), text: humanState(st).replace(/^Partlycloudy$/, 'Partly cloudy').replace(/^Clear-night$/, 'Clear') };
      case 'binary_sensor': {
        var pair = BINARY_TEXT[a.device_class];
        if (pair && (st === 'on' || st === 'off')) return { value: '', text: st === 'on' ? pair[0] : pair[1] };
        return { value: '', text: humanState(st) };
      }
      case 'person': case 'device_tracker':
        return { value: '', text: st === 'home' ? 'Home' : st === 'not_home' ? 'Away' : humanState(st) };
      case 'input_number': case 'number': case 'sensor': case 'counter': {
        if (a.device_class === 'timestamp' && st && st !== 'unknown') {
          var t = Date.parse(st);
          return { value: '', text: isNaN(t) ? st : U.relTime(t) };
        }
        var num = M.numericValue(s, true);
        if (num !== null) return { value: num, text: U.relTime(s.last_changed) };
        if (st === 'unknown') return { value: '', text: '—' };
        return { value: '', text: humanState(st) };
      }
      case 'input_select': case 'select': return { value: '', text: String(st) };
      case 'timer': return { value: '', text: humanState(st) };
      case 'sun': return { value: '', text: st === 'above_horizon' ? 'Up' : 'Down' };
      default:
        if (st === 'on') return { value: '', text: 'On' };
        if (st === 'off') return { value: '', text: 'Off' };
        return { value: '', text: humanState(st) };
    }
  };

  // Colour for a tile that is "on", or null.
  M.activeColour = function (id) {
    var s = hass.states[id];
    if (!s || M.unavailable(s)) return null;
    var a = s.attributes;
    var domain = M.domain(id);
    switch (domain) {
      case 'light':
        if (s.state !== 'on') return null;
        if (a.rgb_color && a.color_mode !== 'color_temp') return U.rgbCss(a.rgb_color);
        if (U.isNum(a.color_temp_kelvin)) return U.rgbCss(U.kelvinToRgb(a.color_temp_kelvin));
        return '#ffb43c';
      case 'climate':
        if (a.hvac_action === 'heating' || a.hvac_action === 'preheating') return '#ff7a3c';
        if (a.hvac_action === 'cooling') return '#3cb4ff';
        if (!a.hvac_action && (s.state === 'heat' || s.state === 'heat_cool' || s.state === 'auto')) return '#ff9a5c';
        if (!a.hvac_action && s.state === 'cool') return '#3cb4ff';
        return null;
      case 'media_player': return s.state === 'playing' ? '#46b4ff' : null;
      case 'lock': return M.isOn(s) ? '#ff5a5f' : null;
      case 'alarm_control_panel':
        if (s.state === 'triggered') return '#ff5a5f';
        return M.isOn(s) ? '#3ccf8e' : null;
      case 'cover': case 'valve': return M.isOn(s) ? '#9d8cff' : null;
      case 'binary_sensor': {
        if (s.state !== 'on') return null;
        var bad = { smoke: 1, gas: 1, carbon_monoxide: 1, moisture: 1, problem: 1, safety: 1, tamper: 1, heat: 1 };
        if (bad[a.device_class]) return '#ff5a5f';
        if (a.device_class === 'connectivity' || a.device_class === 'plug' || a.device_class === 'power' || a.device_class === 'running') return '#3ccf8e';
        return '#ffc24b';
      }
      case 'person': case 'device_tracker': return s.state === 'home' ? '#3ccf8e' : null;
      case 'sensor': case 'weather': case 'scene': case 'button': case 'input_button': case 'input_number':
      case 'number': case 'input_select': case 'select': case 'sun': case 'camera':
        return null;
      default:
        return M.isOn(s) ? '#46b4ff' : null;
    }
  };

  // ---------------------------------------------------------------- actions

  var TOGGLE_DOMAINS = { light: 1, switch: 1, input_boolean: 1, fan: 1, siren: 1, automation: 1, humidifier: 1 };

  // True when OK on a tile does something straight away (vs opening details).
  M.hasQuickAction = function (id) {
    var s = hass.states[id];
    if (!s) return false;
    var d = M.domain(id);
    if (TOGGLE_DOMAINS[d]) return true;
    if (d === 'scene' || d === 'script' || d === 'button' || d === 'input_button') return true;
    if (d === 'cover' || d === 'valve') return M.has(s, 1) && M.has(s, 2);
    if (d === 'media_player') return s.state === 'playing' || s.state === 'paused';
    return false;
  };

  /* Runs the quick action. Returns a promise, or null if this entity has none. */
  M.quickAction = function (id) {
    var s = hass.states[id];
    if (!s || !M.hasQuickAction(id)) return null;
    var d = M.domain(id);
    if (TOGGLE_DOMAINS[d]) return hass.callService(d, 'toggle', {}, id);
    switch (d) {
      case 'scene': return hass.callService('scene', 'turn_on', {}, id);
      case 'script': return hass.callService('script', s.state === 'on' ? 'turn_off' : 'turn_on', {}, id);
      case 'button': return hass.callService('button', 'press', {}, id);
      case 'input_button': return hass.callService('input_button', 'press', {}, id);
      case 'cover': return hass.callService('cover', 'toggle', {}, id);
      case 'valve': return hass.callService('valve', 'toggle', {}, id);
      case 'media_player': return hass.callService('media_player', 'media_play_pause', {}, id);
      default: return null;
    }
  };

  // What the toast says after a quick action ("Hall light on").
  M.quickActionLabel = function (id) {
    var d = M.domain(id);
    var s = hass.states[id];
    var name = M.name(id);
    if (d === 'scene') return name + ' activated';
    if (d === 'script') return s && s.state === 'on' ? name + ' stopped' : name + ' started';
    if (d === 'button' || d === 'input_button') return name + ' pressed';
    return null;
  };

  // ---------------------------------------------------------------- grouping

  /* Groups ids by category: [{id, name, ids}] in display order. */
  M.groupByCategory = function (ids) {
    var groups = {};
    ids.forEach(function (id) {
      var c = M.categoryOf(id);
      (groups[c] = groups[c] || []).push(id);
    });
    return Object.keys(groups).sort(M.sortSections).map(function (c) {
      return { id: c, name: M.sectionName(c), ids: M.sortByName(groups[c], true) };
    });
  };

  /* Groups ids by area (sorted areas first, then "Not in a room"). */
  M.groupByArea = function (ids) {
    var groups = {};
    ids.forEach(function (id) {
      var a = M.areaId(id) || '';
      (groups[a] = groups[a] || []).push(id);
    });
    var out = [];
    M.sortedAreas().forEach(function (area) {
      if (groups[area.area_id]) out.push({ id: area.area_id, name: area.name, ids: M.sortByName(groups[area.area_id], true) });
    });
    if (groups['']) out.push({ id: '', name: out.length ? 'Not in a room' : '', ids: M.sortByName(groups[''], false) });
    return out;
  };

  M.idsInCategory = function (catId) {
    return M.visibleIds().filter(function (id) { return M.categoryOf(id) === catId; });
  };

  M.idsInArea = function (areaId) {
    return M.visibleIds().filter(function (id) { return (M.areaId(id) || '') === (areaId || ''); });
  };

  // Short summary for a room card: lights on, temperature, humidity.
  M.areaSummary = function (areaId) {
    var ids = M.idsInArea(areaId);
    var lightsOn = 0;
    var lights = 0;
    var temp = null;
    var humidity = null;
    var climateTarget = null;
    var active = false;
    var playing = false;
    ids.forEach(function (id) {
      var s = hass.states[id];
      var d = M.domain(id);
      var dc = s.attributes.device_class;
      if (d === 'light') { lights++; if (s.state === 'on') lightsOn++; }
      if (d === 'sensor' && dc === 'temperature' && temp === null && U.toNum(s.state) !== null) temp = U.toNum(s.state);
      if (d === 'sensor' && dc === 'humidity' && humidity === null && U.toNum(s.state) !== null) humidity = U.toNum(s.state);
      if (d === 'climate') {
        if (temp === null && U.isNum(s.attributes.current_temperature)) temp = s.attributes.current_temperature;
        if (s.attributes.hvac_action === 'heating') active = true;
        if (climateTarget === null && s.state !== 'off') climateTarget = M.climateTarget(s);
      }
      if (d === 'media_player' && s.state === 'playing') playing = true;
    });
    return {
      count: ids.length, lights: lights, lightsOn: lightsOn, temp: temp, humidity: humidity,
      heating: active, playing: playing, target: climateTarget
    };
  };
})(window);
