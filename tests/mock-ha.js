// A fake Home Assistant for testing off the TV: WebSocket API, login flow,
// camera and artwork images. Data is a made-up house.
// Usage: node tests/mock-ha.js [port]   (default 18123)
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');
const crypto = require('crypto');
const WebSocket = require('ws');

const FIX = path.join(__dirname, 'fixtures');
const LLAT = 'test-long-lived-token-0123456789abcdef';

function now() { return Date.now() / 1000; }

function makeData() {
  const areas = [
    { area_id: 'living_room', name: 'Living Room', icon: null, floor_id: 'ground' },
    { area_id: 'kitchen', name: 'Kitchen', icon: null, floor_id: 'ground' },
    { area_id: 'hallway', name: 'Hallway', icon: null, floor_id: 'ground' },
    { area_id: 'bedroom', name: 'Bedroom', icon: null, floor_id: 'first' },
    { area_id: 'kids_room', name: "Kids' Room", icon: 'mdi:teddy-bear', floor_id: 'first' },
    { area_id: 'garden', name: 'Garden', icon: null, floor_id: null }
  ];
  const floors = [
    { floor_id: 'ground', name: 'Ground floor', level: 0, icon: null },
    { floor_id: 'first', name: 'First floor', level: 1, icon: null }
  ];
  const devices = [
    { id: 'dev_tv', area_id: 'living_room', name: 'TV', name_by_user: null, disabled_by: null },
    { id: 'dev_trv_lr', area_id: 'living_room', name: 'Radiator', name_by_user: null, disabled_by: null },
    { id: 'dev_phone', area_id: null, name: 'Phone', name_by_user: null, disabled_by: null }
  ];
  const t = now() - 600;
  const S = {};
  function add(id, state, attrs, area, extra) {
    S[id] = { s: state, a: attrs || {}, lc: t, lu: t, area: area || null, reg: extra || {} };
  }
  add('light.living_room_ceiling', 'on', { friendly_name: 'Living Room Ceiling', brightness: 204, color_mode: 'color_temp',
    color_temp_kelvin: 3000, min_color_temp_kelvin: 2200, max_color_temp_kelvin: 6500, supported_color_modes: ['color_temp'], supported_features: 40 }, 'living_room');
  add('light.living_room_lamp', 'on', { friendly_name: 'Living Room Lamp', brightness: 128, color_mode: 'hs', hs_color: [25, 80],
    rgb_color: [255, 140, 51], supported_color_modes: ['hs', 'color_temp'], min_color_temp_kelvin: 2200, max_color_temp_kelvin: 6500,
    effect_list: ['None', 'Colorloop', 'Candle'], effect: 'None', supported_features: 44 }, 'living_room');
  add('light.tv_backlight', 'off', { friendly_name: 'TV Backlight', supported_color_modes: ['hs'], supported_features: 0 }, 'living_room');
  add('light.kitchen_spots', 'off', { friendly_name: 'Kitchen Spots', supported_color_modes: ['brightness'], supported_features: 32 }, 'kitchen');
  add('light.kitchen_under_cabinet', 'on', { friendly_name: 'Kitchen Under Cabinet', brightness: 255, supported_color_modes: ['onoff'], color_mode: 'onoff' }, 'kitchen');
  add('light.hallway', 'off', { friendly_name: 'Hallway Light', supported_color_modes: ['brightness'] }, 'hallway');
  add('light.bedroom_lamp', 'on', { friendly_name: 'Bedroom Lamp', brightness: 77, supported_color_modes: ['brightness'], color_mode: 'brightness' }, 'bedroom');
  add('light.kids_nightlight', 'off', { friendly_name: 'Night Light', supported_color_modes: ['hs'] }, 'kids_room');
  add('switch.coffee_machine', 'off', { friendly_name: 'Coffee Machine', device_class: 'outlet' }, 'kitchen');
  add('switch.living_room_plug', 'on', { friendly_name: 'Living Room Plug', device_class: 'outlet' }, 'living_room');
  add('input_boolean.heating_schedule', 'on', { friendly_name: 'Heating schedule', icon: 'mdi:calendar-clock' });
  add('input_boolean.away_mode', 'off', { friendly_name: 'Away mode', icon: 'mdi:home-export-outline' });
  add('fan.bedroom_fan', 'off', { friendly_name: 'Bedroom Fan', percentage: 0, percentage_step: 25, oscillating: false, supported_features: 3 }, 'bedroom');
  add('climate.thermostat', 'heat', { friendly_name: 'Thermostat', hvac_modes: ['off', 'heat'], hvac_action: 'heating',
    current_temperature: 20.5, temperature: 21, min_temp: 7, max_temp: 30, target_temp_step: 0.5,
    preset_modes: ['none', 'eco', 'boost'], preset_mode: 'none', supported_features: 401 }, 'hallway');
  add('climate.living_room_radiator', 'heat_cool', { friendly_name: 'Living Room Radiator', hvac_modes: ['off', 'heat_cool'],
    current_temperature: 19.8, temperature: 21, min_temp: 5, max_temp: 30, target_temp_step: 0.5, supported_features: 385 }, null, { device_id: 'dev_trv_lr' });
  add('climate.bedroom_radiator', 'off', { friendly_name: 'Bedroom Radiator', hvac_modes: ['off', 'heat_cool'],
    current_temperature: 18.2, temperature: null, min_temp: 5, max_temp: 30, supported_features: 385 }, 'bedroom');
  add('media_player.living_room_tv', 'playing', { friendly_name: 'Living Room TV', device_class: 'tv', volume_level: 0.25,
    is_volume_muted: false, media_title: 'Planet Earth', app_name: 'Jellyfin', source: 'Jellyfin',
    source_list: ['HDMI 1', 'HDMI 2', 'Jellyfin', 'YouTube', 'Live TV'], supported_features: 23997,
    entity_picture: '/api/media_player_proxy/media_player.living_room_tv?token=abc&cache=1' }, null, { device_id: 'dev_tv' });
  add('media_player.kitchen_speaker', 'paused', { friendly_name: 'Kitchen Speaker', device_class: 'speaker', volume_level: 0.4,
    media_title: 'Clair de Lune', media_artist: 'Debussy', supported_features: 152461,
    entity_picture: '/api/media_player_proxy/media_player.kitchen_speaker?token=def&cache=2' }, 'kitchen');
  add('camera.front_door', 'idle', { friendly_name: 'Front Door', entity_picture: '/api/camera_proxy/camera.front_door?token=cam1', access_token: 'cam1' }, 'hallway');
  add('camera.garden', 'idle', { friendly_name: 'Garden Camera', entity_picture: '/api/camera_proxy/camera.garden?token=cam2', access_token: 'cam2' }, 'garden');
  add('cover.living_room_blinds', 'open', { friendly_name: 'Living Room Blinds', current_position: 60, device_class: 'blind', supported_features: 15 }, 'living_room');
  add('lock.front_door', 'locked', { friendly_name: 'Front Door Lock', supported_features: 0 }, 'hallway');
  add('alarm_control_panel.home', 'disarmed', { friendly_name: 'House Alarm', code_format: 'number', code_arm_required: false, supported_features: 3 });
  add('scene.movie_night', 'unknown', { friendly_name: 'Movie Night', icon: 'mdi:movie-open' }, 'living_room');
  add('scene.good_night', 'unknown', { friendly_name: 'Good Night' });
  add('script.warm_up_house', 'off', { friendly_name: 'Warm up the house' });
  add('automation.heating_brain', 'on', { friendly_name: 'Heating brain', last_triggered: new Date(Date.now() - 3600e3).toISOString() });
  add('sensor.living_room_temperature', '20.6', { friendly_name: 'Living Room Temperature', unit_of_measurement: '°C', device_class: 'temperature' }, 'living_room');
  add('sensor.living_room_humidity', '48', { friendly_name: 'Living Room Humidity', unit_of_measurement: '%', device_class: 'humidity' }, 'living_room');
  add('sensor.kitchen_temperature', '21.43', { friendly_name: 'Kitchen Temperature', unit_of_measurement: '°C', device_class: 'temperature' }, 'kitchen', { dp: 1 });
  add('sensor.bedroom_temperature', '18.2', { friendly_name: 'Bedroom Temperature', unit_of_measurement: '°C', device_class: 'temperature' }, 'bedroom');
  add('sensor.house_power', '1234', { friendly_name: 'House Power', unit_of_measurement: 'W', device_class: 'power' });
  add('sensor.solar_power', '356', { friendly_name: 'Solar Power', unit_of_measurement: 'W', device_class: 'power', icon: 'mdi:solar-power' }, 'garden');
  add('sensor.energy_today', '5.432', { friendly_name: 'Energy Today', unit_of_measurement: 'kWh', device_class: 'energy' });
  add('sensor.phone_battery', '81', { friendly_name: 'Phone Battery', unit_of_measurement: '%', device_class: 'battery' }, null, { device_id: 'dev_phone', ec: 1 });
  add('sensor.last_boot', new Date(Date.now() - 86400e3 * 3).toISOString(), { friendly_name: 'Last boot', device_class: 'timestamp' }, null, { ec: 1 });
  add('binary_sensor.front_door', 'off', { friendly_name: 'Front Door', device_class: 'door' }, 'hallway');
  add('binary_sensor.hallway_motion', 'on', { friendly_name: 'Hallway Motion', device_class: 'motion' }, 'hallway');
  add('binary_sensor.kitchen_leak', 'off', { friendly_name: 'Kitchen Leak', device_class: 'moisture' }, 'kitchen');
  add('weather.forecast_home', 'partlycloudy', { friendly_name: 'Forecast Home', temperature: 7.5, humidity: 81, wind_speed: 14.4,
    wind_speed_unit: 'km/h', pressure: 1012, pressure_unit: 'hPa', supported_features: 3 });
  add('person.alex', 'home', { friendly_name: 'Alex' });
  add('person.sam', 'not_home', { friendly_name: 'Sam' });
  add('vacuum.robot', 'docked', { friendly_name: 'Robot Vacuum', battery_level: 100, supported_features: 12316 }, 'kitchen');
  add('input_number.night_temperature', '17', { friendly_name: 'Night temperature', min: 10, max: 25, step: 0.5, unit_of_measurement: '°C', mode: 'slider' });
  add('input_select.house_mode', 'Normal', { friendly_name: 'House mode', options: ['Normal', 'Party', 'Holiday', 'Sleep'] });
  add('sun.sun', 'below_horizon', { friendly_name: 'Sun' });
  add('update.home_assistant_core_update', 'off', { friendly_name: 'Home Assistant Core Update' });
  add('switch.hidden_thing', 'off', { friendly_name: 'Hidden Thing' }, null, { hb: true });
  return { areas, floors, devices, S };
}

// A family dashboard in the shapes people really use: sections view with
// headings and badges, button-card templates, Mushroom, stacks, conditions.
function makeDashboard() {
  return {
    title: 'Our Home',
    button_card_templates: {
      preset: {
        show_state: false,
        icon: 'mdi:thermometer',
        tap_action: { action: 'perform-action', perform_action: 'climate.set_temperature', target: { entity_id: 'climate.living_room_radiator' } },
        styles: { card: [{ 'border-radius': '20px' }] }
      }
    },
    views: [
      {
        title: 'Home', path: 'home', icon: 'mdi:home', type: 'sections', max_columns: 4,
        badges: [{ type: 'entity', entity: 'person.alex' }, { type: 'entity', entity: 'person.sam' }, 'sensor.house_power', { type: 'entity', entity: 'weather.forecast_home' }],
        sections: [
          { type: 'grid', cards: [
            { type: 'heading', heading: 'Living room' },
            { type: 'tile', entity: 'light.living_room_ceiling' },
            { type: 'tile', entity: 'light.living_room_lamp', name: 'Big lamp' },
            { type: 'tile', entity: 'media_player.living_room_tv' },
            { type: 'tile', entity: 'cover.living_room_blinds' }
          ] },
          { type: 'grid', cards: [
            { type: 'heading', heading: 'Heating' },
            { type: 'thermostat', entity: 'climate.thermostat' },
            { type: 'custom:button-card', entity: 'input_boolean.heating_schedule', name: 'Schedule', icon: 'mdi:calendar-clock', tap_action: { action: 'toggle' } },
            { type: 'custom:button-card', name: 'Warm up', icon: 'mdi:fire', tap_action: { action: 'perform-action', perform_action: 'script.turn_on', target: { entity_id: 'script.warm_up_house' } } },
            { type: 'custom:button-card', name: '[[[ return "JS name" ]]]', entity: 'input_boolean.away_mode', card_mod: { style: 'ha-card { color: red }' } }
          ] },
          { type: 'grid', cards: [
            { type: 'heading', heading: 'Kitchen' },
            { type: 'custom:mushroom-template-card', primary: 'Kitchen is {{ states("sensor.kitchen_temperature") }}°', secondary: 'Coffee: {{ states("switch.coffee_machine") }}', icon: 'mdi:thermometer', entity: 'sensor.kitchen_temperature' },
            { type: 'entities', title: 'Kitchen bits', entities: ['light.kitchen_spots', { entity: 'switch.coffee_machine', name: 'Coffee' }, { type: 'divider' },
              { type: 'button', name: 'Good night', icon: 'mdi:weather-night', tap_action: { action: 'perform-action', perform_action: 'scene.turn_on', target: { entity_id: 'scene.good_night' } } }] }
          ] },
          { type: 'grid', visibility: [{ condition: 'state', entity: 'input_boolean.away_mode', state: 'on' }], cards: [
            { type: 'heading', heading: 'While you\'re away' },
            { type: 'tile', entity: 'lock.front_door' }
          ] },
          { type: 'grid', cards: [
            { type: 'markdown', content: '## Power\n**Now:** {{ states("sensor.house_power") }} W' },
            { type: 'area', area: 'bedroom' },
            { type: 'picture-entity', entity: 'camera.front_door' },
            { type: 'map', entities: ['person.alex'] },
            { type: 'custom:button-card', name: 'Heating controls', icon: 'mdi:radiator', tap_action: { action: 'navigate', navigation_path: '/dashboard-home/heating' } }
          ] }
        ]
      },
      {
        title: 'Heating', path: 'heating', icon: 'mdi:radiator',
        cards: [
          { type: 'vertical-stack', cards: [
            { type: 'thermostat', entity: 'climate.living_room_radiator' },
            { type: 'horizontal-stack', cards: [
              { type: 'custom:button-card', template: 'preset', name: '19', tap_action: { data: { temperature: 19 } } },
              { type: 'custom:button-card', template: 'preset', name: '21', tap_action: { data: { temperature: 21 } } }
            ] }
          ] },
          { type: 'glance', title: 'Temperatures', entities: ['sensor.living_room_temperature', 'sensor.kitchen_temperature', 'sensor.bedroom_temperature'] },
          { type: 'conditional', conditions: [{ condition: 'state', entity: 'input_boolean.away_mode', state_not: 'on' }],
            card: { type: 'entities', title: 'Home mode', entities: ['input_boolean.away_mode'] } },
          { type: 'custom:mushroom-chips-card', chips: [{ type: 'entity', entity: 'sensor.solar_power' }, { type: 'template', icon: 'mdi:fire', content: 'Boost', tap_action: { action: 'perform-action', perform_action: 'climate.set_preset_mode', target: { entity_id: 'climate.thermostat' }, data: { preset_mode: 'boost' } } }] }
        ]
      },
      { title: 'Hidden', path: 'sub', subview: true, cards: [{ type: 'tile', entity: 'vacuum.robot' }] }
    ]
  };
}

function renderTemplate(tpl, S) {
  return String(tpl).replace(/\{\{\s*states\(["']([\w.]+)["']\)\s*\}\}/g, (m, id) => (S[id] ? S[id].s : 'unknown'));
}

function start(port, cb) {
  const data = makeData();
  const S = data.S;
  const log = [];              // service calls received
  const tokens = {};           // issued short-lived access tokens -> refresh token id
  const refreshTokens = [];    // {id, type, client_name}
  const flows = {};
  const clients = new Set();
  const dashboard = makeDashboard();
  const state = { data, log, tokens, refreshTokens, clients, failNext: null, lastPayloads: [], dashboard };

  function compressed(id) {
    const e = S[id];
    return { s: e.s, a: e.a, lc: e.lc, lu: e.lu };
  }

  function broadcastChange(id, changed) {
    clients.forEach(c => {
      if (!c.entSub) return;
      const plus = {};
      if (changed.s !== undefined) plus.s = changed.s;
      if (changed.a) plus.a = changed.a;
      plus.lc = S[id].lc;
      const ev = { c: {} };
      ev.c[id] = { '+': plus };
      c.send({ id: c.entSub, type: 'event', event: ev });
    });
  }

  function fireEvent(eventType, eventData) {
    clients.forEach(c => {
      (c.eventSubs[eventType] || []).forEach(subId => {
        c.send({ id: subId, type: 'event', event: { event_type: eventType, data: eventData || {} } });
      });
    });
  }
  state.fireEvent = fireEvent;

  function pushTemplates() {
    clients.forEach(c => {
      Object.keys(c.templates).forEach(subId => {
        const r = renderTemplate(c.templates[subId], S);
        if (r !== c.templateLast[subId]) {
          c.templateLast[subId] = r;
          c.send({ id: Number(subId), type: 'event', event: { result: r, listeners: { all: false, entities: [], domains: [], time: false } } });
        }
      });
    });
  }

  function setState(id, s, attrs) {
    const e = S[id];
    if (!e) return;
    const changed = {};
    if (s !== undefined && s !== e.s) { e.s = s; changed.s = s; }
    if (attrs) {
      Object.assign(e.a, attrs);
      changed.a = attrs;
    }
    e.lc = e.lu = now();
    broadcastChange(id, changed);
    pushTemplates();
  }
  state.setState = setState;

  function addEntity(id, s, attrs) {
    S[id] = { s, a: attrs, lc: now(), lu: now(), area: null, reg: {} };
    clients.forEach(c => {
      if (!c.entSub) return;
      const a = {}; a[id] = compressed(id);
      c.send({ id: c.entSub, type: 'event', event: { a } });
    });
  }
  state.addEntity = addEntity;

  function handleService(msg) {
    const { domain, service } = msg;
    const sd = msg.service_data || {};
    let ids = (msg.target && msg.target.entity_id) || sd.entity_id || [];
    if (!Array.isArray(ids)) ids = [ids];
    log.push({ domain, service, data: sd, ids });
    ids.forEach(id => {
      const e = S[id];
      if (!e) return;
      const d = id.split('.')[0];
      const toggled = e.s === 'on' ? 'off' : 'on';
      if (service === 'toggle' && ['light', 'switch', 'input_boolean', 'fan', 'automation'].includes(d)) {
        const attrs = {};
        if (d === 'light') attrs.brightness = toggled === 'on' ? (e.a.brightness || 180) : null;
        setState(id, toggled, d === 'light' ? attrs : null);
      } else if (service === 'turn_on' && d === 'light') {
        const a = {};
        if (sd.brightness_pct !== undefined) a.brightness = Math.round(sd.brightness_pct * 2.55);
        else if (e.s !== 'on') a.brightness = e.a.brightness || 180;
        if (sd.color_temp_kelvin) { a.color_temp_kelvin = sd.color_temp_kelvin; a.color_mode = 'color_temp'; }
        if (sd.hs_color) { a.hs_color = sd.hs_color; a.color_mode = 'hs'; a.rgb_color = [255, 100, 100]; }
        if (sd.effect) a.effect = sd.effect;
        setState(id, 'on', a);
      } else if (service === 'turn_off') {
        setState(id, 'off', d === 'light' ? { brightness: null } : null);
      } else if (service === 'turn_on') {
        if (d === 'scene' || d === 'script') return;
        setState(id, 'on');
      } else if (d === 'climate' && service === 'set_temperature') {
        setState(id, undefined, { temperature: sd.temperature });
      } else if (d === 'climate' && service === 'set_hvac_mode') {
        setState(id, sd.hvac_mode, { hvac_action: sd.hvac_mode === 'off' ? 'off' : 'idle' });
      } else if (d === 'climate' && service === 'set_preset_mode') {
        setState(id, undefined, { preset_mode: sd.preset_mode });
      } else if (d === 'media_player') {
        if (service === 'media_play_pause') setState(id, e.s === 'playing' ? 'paused' : 'playing');
        if (service === 'media_play') setState(id, 'playing');
        if (service === 'media_pause') setState(id, 'paused');
        if (service === 'volume_set') setState(id, undefined, { volume_level: sd.volume_level });
        if (service === 'volume_mute') setState(id, undefined, { is_volume_muted: sd.is_volume_muted });
        if (service === 'select_source') setState(id, undefined, { source: sd.source });
        if (service === 'turn_off') setState(id, 'off');
      } else if (d === 'cover') {
        if (service === 'toggle') setState(id, e.s === 'open' ? 'closed' : 'open', { current_position: e.s === 'open' ? 0 : 100 });
        if (service === 'open_cover') setState(id, 'open', { current_position: 100 });
        if (service === 'close_cover') setState(id, 'closed', { current_position: 0 });
        if (service === 'set_cover_position') setState(id, sd.position ? 'open' : 'closed', { current_position: sd.position });
      } else if (d === 'lock') {
        if (service === 'lock') setState(id, 'locked');
        if (service === 'unlock') setState(id, 'unlocked');
      } else if (d === 'fan' && service === 'set_percentage') {
        setState(id, sd.percentage ? 'on' : 'off', { percentage: sd.percentage });
      } else if (d === 'input_number' && service === 'set_value') {
        setState(id, String(sd.value));
      } else if (d === 'input_select' && service === 'select_option') {
        setState(id, sd.option);
      } else if (d === 'alarm_control_panel') {
        if (service === 'alarm_arm_home') setState(id, 'armed_home');
        if (service === 'alarm_arm_away') setState(id, 'armed_away');
        if (service === 'alarm_disarm') setState(id, sd.code === '1234' ? 'disarmed' : e.s);
      }
    });
  }

  function historyFor(id) {
    const out = [];
    const t0 = now() - 24 * 3600;
    if (id.startsWith('binary_sensor.')) {
      for (let i = 0; i < 12; i++) out.push({ s: i % 2 ? 'on' : 'off', lu: t0 + i * 7200 });
    } else {
      for (let i = 0; i < 48; i++) out.push({ s: String((19 + Math.sin(i / 6) * 2).toFixed(1)), lu: t0 + i * 1800 });
    }
    return out;
  }

  function registryForDisplay() {
    return {
      entity_categories: { 0: 'config', 1: 'diagnostic' },
      entities: Object.keys(S).map(id => {
        const e = S[id];
        const r = { ei: id, pl: 'test' };
        if (e.area) r.ai = e.area;
        if (e.reg.device_id) r.di = e.reg.device_id;
        if (e.reg.ec !== undefined) r.ec = e.reg.ec;
        if (e.reg.hb) r.hb = true;
        if (e.reg.dp !== undefined) r.dp = e.reg.dp;
        return r;
      })
    };
  }

  // ---------------------------------------------------------------- HTTP

  function sendJson(res, code, obj) {
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(obj));
  }

  function body(req) {
    return new Promise(resolve => {
      let t = '';
      req.on('data', c => t += c);
      req.on('end', () => resolve(t));
    });
  }

  const CLIENT_ID = 'https://github.com/samstevenson3265-design/HA-WebOS';

  const server = http.createServer(async (req, res) => {
    const u = url.parse(req.url, true);
    const p = u.pathname;
    if (p.startsWith('/api/camera_proxy_stream/')) {
      res.writeHead(200, { 'Content-Type': 'multipart/x-mixed-replace; boundary=frame' });
      const id = p.split('/').pop();
      const file = fs.readFileSync(path.join(FIX, id === 'camera.garden' ? 'camera2.jpg' : 'camera1.jpg'));
      const write = () => {
        res.write('--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ' + file.length + '\r\n\r\n');
        res.write(file);
        res.write('\r\n');
      };
      write();
      const t = setInterval(write, 500);
      req.on('close', () => clearInterval(t));
      return;
    }
    if (p.startsWith('/api/camera_proxy/')) {
      const id = p.split('/').pop();
      res.writeHead(200, { 'Content-Type': 'image/jpeg' });
      res.end(fs.readFileSync(path.join(FIX, id === 'camera.garden' ? 'camera2.jpg' : 'camera1.jpg')));
      return;
    }
    if (p.startsWith('/api/media_player_proxy/')) {
      res.writeHead(200, { 'Content-Type': 'image/jpeg' });
      res.end(fs.readFileSync(path.join(FIX, 'art.jpg')));
      return;
    }
    if (p === '/auth/providers' && req.method === 'GET') {
      return sendJson(res, 200, { providers: [{ name: 'Home Assistant Local', id: null, type: 'homeassistant' }], preselect_remember_me: false });
    }
    if (p === '/auth/login_flow' && req.method === 'POST') {
      const b = JSON.parse(await body(req) || '{}');
      if (b.client_id !== CLIENT_ID || !String(b.redirect_uri).startsWith('https://github.com/')) return sendJson(res, 400, { message: 'Invalid client id or redirect url' });
      const flowId = crypto.randomBytes(8).toString('hex');
      flows[flowId] = { step: 'init' };
      return sendJson(res, 200, { type: 'form', flow_id: flowId, handler: b.handler, step_id: 'init',
        data_schema: [{ type: 'string', name: 'username', required: true }, { type: 'string', name: 'password', required: true }], errors: {} });
    }
    if (p.startsWith('/auth/login_flow/') && req.method === 'POST') {
      const flowId = p.split('/').pop();
      const f = flows[flowId];
      const b = JSON.parse(await body(req) || '{}');
      state.lastPayloads.push(b);
      if (!f) return sendJson(res, 404, { message: 'Invalid flow specified' });
      if (f.step === 'init') {
        const okUser = (b.username === 'sam' || b.username === 'mfa') && b.password === 'secret';
        if (!okUser) return sendJson(res, 200, { type: 'form', flow_id: flowId, step_id: 'init', errors: { base: 'invalid_auth' } });
        if (b.username === 'mfa') { f.step = 'mfa'; return sendJson(res, 200, { type: 'form', flow_id: flowId, step_id: 'mfa', errors: {} }); }
      } else if (f.step === 'mfa') {
        if (b.code !== '123456') return sendJson(res, 200, { type: 'form', flow_id: flowId, step_id: 'mfa', errors: { base: 'invalid_code' } });
      }
      const code = crypto.randomBytes(8).toString('hex');
      flows['code:' + code] = true;
      delete flows[flowId];
      return sendJson(res, 200, { type: 'create_entry', flow_id: flowId, result: code, version: 1 });
    }
    if (p === '/auth/token' && req.method === 'POST') {
      const b = require('querystring').parse(await body(req));
      if (b.grant_type !== 'authorization_code' || !flows['code:' + b.code] || b.client_id !== CLIENT_ID) return sendJson(res, 400, { error: 'invalid_request' });
      delete flows['code:' + b.code];
      const rtId = 'rt_' + crypto.randomBytes(4).toString('hex');
      refreshTokens.push({ id: rtId, type: 'normal', client_name: null, client_id: CLIENT_ID });
      const at = 'short-' + crypto.randomBytes(12).toString('hex');
      tokens[at] = rtId;
      return sendJson(res, 200, { access_token: at, token_type: 'Bearer', refresh_token: 'refresh-' + rtId, expires_in: 1800 });
    }
    res.writeHead(404);
    res.end('not found');
  });

  // ---------------------------------------------------------------- WebSocket

  const wss = new WebSocket.Server({ server, path: '/api/websocket' });
  wss.on('connection', ws => {
    const client = { ws, entSub: null, rt: null, coalesce: false, authed: false, eventSubs: {}, templates: {}, templateLast: {} };
    client.send = msg => { if (ws.readyState === 1) ws.send(JSON.stringify(client.coalesce ? [msg] : msg)); };
    ws.send(JSON.stringify({ type: 'auth_required', ha_version: '2026.11.3' }));
    ws.on('message', raw => {
      let msg;
      try { msg = JSON.parse(raw); } catch (e) { return; }
      if (!client.authed) {
        if (msg.type !== 'auth') return;
        const tok = msg.access_token;
        const llat = refreshTokens.find(r => r.token === tok);
        if (tok === LLAT || llat || tokens[tok]) {
          if (tokens[tok] && !refreshTokens.find(r => r.id === tokens[tok])) {
            ws.send(JSON.stringify({ type: 'auth_invalid', message: 'Invalid access token or password' }));
            ws.close();
            return;
          }
          client.authed = true;
          client.rt = tokens[tok] || (llat && llat.id) || 'rt_main';
          clients.add(client);
          ws.send(JSON.stringify({ type: 'auth_ok', ha_version: '2026.11.3' }));
        } else {
          ws.send(JSON.stringify({ type: 'auth_invalid', message: 'Invalid access token or password' }));
          ws.close();
        }
        return;
      }
      const ok = result => client.send({ id: msg.id, type: 'result', success: true, result });
      const fail = (code, message) => client.send({ id: msg.id, type: 'result', success: false, error: { code, message } });
      switch (msg.type) {
        case 'supported_features': client.coalesce = !!(msg.features && msg.features.coalesce_messages); return ok(null);
        case 'ping': return client.send({ id: msg.id, type: 'pong' });
        case 'get_config': return ok({ unit_system: { temperature: '°C', length: 'km' }, location_name: 'Test Home', version: '2026.11.3' });
        case 'auth/current_user': return ok({ id: 'u1', name: 'Sam Example', is_owner: true, is_admin: true });
        case 'config/area_registry/list': return ok(data.areas);
        case 'config/floor_registry/list': return ok(data.floors);
        case 'config/device_registry/list': return ok(data.devices);
        case 'config/entity_registry/list_for_display': return ok(registryForDisplay());
        case 'subscribe_events':
          (client.eventSubs[msg.event_type] = client.eventSubs[msg.event_type] || []).push(msg.id);
          return ok(null);
        case 'unsubscribe_events':
          Object.keys(client.eventSubs).forEach(k => { client.eventSubs[k] = client.eventSubs[k].filter(x => x !== msg.subscription); });
          delete client.templates[msg.subscription];
          return ok(null);
        case 'lovelace/dashboards/list':
          return ok([{ id: 'our_home', url_path: 'dashboard-home', title: 'Our Home', icon: 'mdi:home-heart', mode: 'storage', require_admin: false, show_in_sidebar: true }]);
        case 'lovelace/config':
          if (msg.url_path === 'dashboard-home') return ok(dashboard);
          return fail('config_not_found', 'No config found.');
        case 'frontend/get_user_data':
          return ok({ value: msg.key === 'core' ? { default_panel: 'dashboard-home' } : null });
        case 'render_template': {
          ok(null);
          client.templates[msg.id] = msg.template;
          const r = renderTemplate(msg.template, S);
          client.templateLast[msg.id] = r;
          client.send({ id: msg.id, type: 'event', event: { result: r, listeners: { all: false, entities: [], domains: [], time: false } } });
          return;
        }
        case 'subscribe_entities': {
          client.entSub = msg.id;
          ok(null);
          const a = {};
          Object.keys(S).forEach(id => { a[id] = compressed(id); });
          client.send({ id: msg.id, type: 'event', event: { a } });
          return;
        }
        case 'call_service':
          if (state.failNext) { const f = state.failNext; state.failNext = null; return fail('home_assistant_error', f); }
          handleService(msg);
          return ok({ context: { id: 'ctx' } });
        case 'history/history_during_period': {
          const out = {};
          (msg.entity_ids || []).forEach(id => { out[id] = historyFor(id); });
          return ok(out);
        }
        case 'weather/subscribe_forecast': {
          ok(null);
          const days = [];
          for (let i = 0; i < 7; i++) {
            days.push({ datetime: new Date(Date.now() + i * 86400e3).toISOString(), condition: ['sunny', 'rainy', 'cloudy', 'partlycloudy', 'snowy', 'windy', 'lightning'][i],
              temperature: 8 + i, templow: 2 + i, precipitation_probability: i * 10 });
          }
          client.send({ id: msg.id, type: 'event', event: { type: msg.forecast_type, forecast: days } });
          return;
        }
        case 'auth/long_lived_access_token': {
          if (refreshTokens.find(r => r.type === 'long_lived_access_token' && r.client_name === msg.client_name)) return fail('invalid_format', msg.client_name + ' already exists');
          const tok = 'llat-' + crypto.randomBytes(16).toString('hex');
          refreshTokens.push({ id: 'rt_' + crypto.randomBytes(4).toString('hex'), type: 'long_lived_access_token', client_name: msg.client_name, token: tok });
          return ok(tok);
        }
        case 'auth/refresh_tokens':
          return ok(refreshTokens.map(r => ({ id: r.id, type: r.type, client_name: r.client_name, is_current: r.id === client.rt })));
        case 'auth/delete_refresh_token': {
          const i = refreshTokens.findIndex(r => r.id === msg.refresh_token_id);
          if (i < 0) return fail('invalid_token_id', 'Received invalid token');
          refreshTokens.splice(i, 1);
          return ok({});
        }
        default:
          return fail('unknown_command', 'Unknown command.');
      }
    });
    ws.on('close', () => clients.delete(client));
  });

  // Live-looking changes: power wobbles every 2 s.
  const ticker = setInterval(() => {
    const v = 1100 + Math.round(Math.random() * 400);
    setState('sensor.house_power', String(v));
  }, 2000);

  server.listen(port, '127.0.0.1', () => cb && cb(state));
  state.close = () => new Promise(resolve => {
    clearInterval(ticker);
    clients.forEach(c => { try { c.ws.terminate(); } catch (e) { /* ignore */ } });
    wss.close();
    server.close(() => resolve());
  });
  state.dropClients = () => clients.forEach(c => { try { c.ws.terminate(); } catch (e) { /* ignore */ } });
  return state;
}

module.exports = { start, LLAT };

if (require.main === module) {
  const port = Number(process.argv[2]) || 18123;
  start(port, () => console.log('Mock Home Assistant on http://127.0.0.1:' + port + '  token: ' + LLAT));
}
