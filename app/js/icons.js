/*
 * Line icons (24x24, drawn for this app) and the rules for picking one per entity.
 * Home Assistant's own "mdi:" icon names are mapped onto this set by keyword,
 * because the Material Design icon font isn't bundled.
 */
(function (root) {
  'use strict';

  var HA = root.HA = root.HA || {};

  var P = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9v11h14V9"/><path d="M10 20v-6h4v6"/>',
    rooms: '<rect x="3" y="3" width="7.5" height="7.5" rx="1.8"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.8"/>' +
      '<rect x="3" y="13.5" width="7.5" height="7.5" rx="1.8"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.8"/>',
    bulb: '<path d="M9 18h6"/><path d="M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.4 1.1 2.2v.5h5V16c0-.8.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/>',
    flame: '<path d="M12 3c.8 3.2 5 5 5 10.2A5 5 0 0 1 7 13.2c0-2.6 1.4-4 2.5-5.2.3 2.1 1.4 3.2 2.5 3.2C12 8.4 11 6 12 3z"/>',
    snow: '<path d="M12 2.5v19M3.8 7.2l16.4 9.6M3.8 16.8l16.4-9.6"/><path d="M9.5 4.5 12 6.5l2.5-2M9.5 19.5l2.5-2 2.5 2"/>',
    thermometer: '<path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z"/><path d="M12 10v6.5"/>',
    tv: '<rect x="2.5" y="4.5" width="19" height="13" rx="2"/><path d="M8 21h8M12 17.5V21"/>',
    speaker: '<rect x="6" y="2.5" width="12" height="19" rx="2.2"/><circle cx="12" cy="14.5" r="3.5"/><circle cx="12" cy="7" r="1.1"/>',
    play: '<path class="fill" d="M8 5.2v13.6L19 12z"/>',
    pause: '<path d="M8.5 5.5v13M15.5 5.5v13" stroke-width="3"/>',
    prev: '<path class="fill" d="M17.5 5.5 9 12l8.5 6.5z"/><path d="M6 5.5v13" stroke-width="2.4"/>',
    next: '<path class="fill" d="M6.5 5.5 15 12l-8.5 6.5z"/><path d="M18 5.5v13" stroke-width="2.4"/>',
    stop: '<rect class="fill" x="6.5" y="6.5" width="11" height="11" rx="1.5"/>',
    volume: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6"/><path d="M18.5 6.5a7.5 7.5 0 0 1 0 11"/>',
    mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
    power: '<path d="M12 3v8.5"/><path d="M6.3 6.8a8 8 0 1 0 11.4 0"/>',
    camera: '<path d="M3 8.5A1.5 1.5 0 0 1 4.5 7H7l1.5-2.5h7L17 7h2.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/><circle cx="12" cy="12.8" r="3.5"/>',
    toggle: '<rect x="2.5" y="7" width="19" height="10" rx="5"/><circle cx="16.5" cy="12" r="2.5"/>',
    plug: '<path d="M9 3v5M15 3v5"/><path d="M6 8h12v3a6 6 0 0 1-12 0z"/><path d="M12 17v4"/>',
    fan: '<circle cx="12" cy="12" r="1.6"/><path d="M12 10.4C10.8 7 11.6 3 14.6 3.4c2.8.4 1.8 4.6-1.4 7.2"/>' +
      '<path d="M13.4 12.8c3.4 1 6.6 3.8 4.8 6.2-1.7 2.2-4.9-.5-5.9-4.4"/><path d="M10.5 12.7c-2.6 2.5-6.6 3.4-7.5.6-.8-2.6 3-4.3 6.7-3.1"/>',
    cover: '<path d="M3.5 3.5h17"/><path d="M5 3.5V15h14V3.5"/><path d="M5 7.5h14M5 11.2h14"/><path d="M12 15v3"/><circle cx="12" cy="19.5" r="1.5"/>',
    garage: '<path d="M3 10 12 4l9 6v10H3z"/><path d="M7 20v-7h10v7M7 16.5h10"/>',
    door: '<path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17"/><path d="M4 21h16"/><circle cx="14.6" cy="12" r=".9"/>',
    window: '<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M12 3v18M4 12h16"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10.5" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
    unlock: '<rect x="5" y="10.5" width="14" height="10.5" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 7.7-1.6"/>',
    shield: '<path d="M12 3 4.5 6v5.5c0 4.5 3.2 8 7.5 9.5 4.3-1.5 7.5-5 7.5-9.5V6z"/>',
    scene: '<path d="M11 3l1.8 4.8 4.7 1.7-4.7 1.8L11 16l-1.8-4.7-4.7-1.8 4.7-1.7z"/><path d="M18 14.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
    script: '<path d="M4.5 6h11M4.5 12h7M4.5 18h5.5"/><path class="fill" d="M15 13v7.5l6-3.75z"/>',
    button: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3.5"/>',
    automation: '<circle cx="12" cy="12" r="8.5"/><path d="M12.8 6.5 9 12.8h3.2l-.8 4.7 3.8-6.3H12z"/>',
    gauge: '<path d="M4.5 17.5a8.5 8.5 0 1 1 15 0"/><path d="M12 13.5l3.5-4"/><circle cx="12" cy="14" r="1.3"/>',
    droplet: '<path d="M12 3.5 6.8 10a6.5 6.5 0 1 0 10.4 0z"/>',
    bolt: '<path d="M13 2.5 4.5 13.5H12l-1 8 8.5-11H12z"/>',
    solar: '<path d="M4 20 6.5 10h11L20 20z"/><path d="M5.2 15h13.6M10 10l-1 10M14 10l1 10"/><path d="M12 2.5v3M7 4l1.5 2M17 4l-1.5 2"/>',
    battery: '<rect x="2.5" y="7" width="16.5" height="10" rx="2"/><path d="M21.5 10.5v3"/><path d="M6 10.5v3M9.5 10.5v3"/>',
    motion: '<path d="M2.5 12h4l2.5-6.5 5 13 2.5-6.5h5"/>',
    alert: '<path d="M10.3 4.1 2.5 18a2 2 0 0 0 1.7 3h15.6a2 2 0 0 0 1.7-3L13.7 4.1a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4.5"/><circle cx="12" cy="17.3" r=".6" class="fill"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
    cloud: '<path d="M7 18.5a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.4 1.6 3.8 3.8 0 0 1-.3 7.4z"/>',
    partly: '<path d="M8.5 3.5v1.2M3.5 8.5h1.2M5 5l.9.9M12 5l-.9.9"/><path d="M5.6 11.2A3.5 3.5 0 1 1 11.7 8"/>' +
      '<path d="M9 20.5a3.8 3.8 0 0 1-.4-7.6 5 5 0 0 1 9.6 1.4 3.1 3.1 0 0 1-.4 6.2z"/>',
    rain: '<path d="M7 15a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.4 1.6 3.7 3.7 0 0 1-.3 7.4z"/><path d="M8.5 18l-1 2.5M12.5 18l-1 2.5M16.5 18l-1 2.5"/>',
    snowy: '<path d="M7 15a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.4 1.6 3.7 3.7 0 0 1-.3 7.4z"/><circle class="fill" cx="8" cy="19" r=".9"/><circle class="fill" cx="12" cy="20.5" r=".9"/><circle class="fill" cx="16" cy="19" r=".9"/>',
    storm: '<path d="M7 15a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.4 1.6 3.7 3.7 0 0 1-.3 7.4"/><path d="M12.5 13 10 17.5h3l-1.5 4"/>',
    fog: '<path d="M4 9h16M3 13h18M5 17h14"/>',
    wind: '<path d="M3 9h11a2.5 2.5 0 1 0-2.5-2.5"/><path d="M3 13h15a2.5 2.5 0 1 1-2.5 2.5"/><path d="M3 17h7"/>',
    person: '<circle cx="12" cy="7.5" r="3.5"/><path d="M5 20.5a7 7 0 0 1 14 0"/>',
    vacuum: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3"/><path d="M8.5 6.2h7"/>',
    bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    list: '<path d="M8.5 6h11M8.5 12h11M8.5 18h11"/><circle cx="4.5" cy="6" r="1.1" class="fill"/><circle cx="4.5" cy="12" r="1.1" class="fill"/><circle cx="4.5" cy="18" r="1.1" class="fill"/>',
    sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5l5 5"/>',
    star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"/>',
    starFill: '<path class="fill" d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"/>',
    close: '<path d="M6 6l12 12M18 6 6 18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    check: '<path d="M4.5 12.5l5 5 10-11"/>',
    up: '<path d="M6 15l6-6 6 6"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    left: '<path d="M15 6l-6 6 6 6"/>',
    right: '<path d="M9 6l6 6-6 6"/>',
    offline: '<path d="M3 3l18 18"/><path d="M8.5 16.5a5 5 0 0 1 7 0"/><path d="M5 12.8a10 10 0 0 1 4.2-2.4M19 12.8a10 10 0 0 0-3-2"/><path d="M2 9a14 14 0 0 1 5-3M22 9a14 14 0 0 0-9.5-3.9"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><circle class="fill" cx="12" cy="7.8" r=".9"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.5 4.5L20 16"/><path d="M20 20v-4h-4"/>',
    exit: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 16l-4-4 4-4"/><path d="M6 12h10"/>',
    phone: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.2"/><path d="M10.5 18.5h3"/>',
    remote: '<rect x="7" y="2.5" width="10" height="19" rx="3"/><circle cx="12" cy="8" r="2"/><path d="M10 13h.01M14 13h.01M10 16.5h.01M14 16.5h.01" stroke-width="2.4"/>',
    sofa: '<path d="M4.5 11V8a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v3"/><path d="M3 11.5a1.5 1.5 0 0 1 3 0V13h12v-1.5a1.5 1.5 0 0 1 3 0V17H3z"/><path d="M5 17v2M19 17v2"/>',
    bed: '<path d="M3 18.5V6M3 13.5h18v5M21 13.5V11a3 3 0 0 0-3-3h-7v5.5"/><circle cx="7" cy="10.5" r="1.6"/>',
    kitchen: '<path d="M4 10h16v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z"/><path d="M2 10h2M20 10h2M9.5 7c0-1.2 1-1.2 1-2.5M13.5 7c0-1.2 1-1.2 1-2.5"/>',
    bath: '<path d="M3 12h18v2a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5z"/><path d="M6 12V5.5a2 2 0 0 1 3.7-1.1"/><path d="M7 19l-1 2M17 19l1 2"/>',
    tree: '<path d="M12 21v-6"/><path d="M12 15a5 5 0 0 0 4.5-7.2A4.5 4.5 0 0 0 12 3a4.5 4.5 0 0 0-4.5 4.8A5 5 0 0 0 12 15z"/>',
    stairs: '<path d="M3 20h5v-5h5v-5h5V5h3"/>',
    desk: '<rect x="3" y="4" width="18" height="11" rx="1.5"/><path d="M9 19h6M12 15v4"/>',
    dot: '<circle cx="12" cy="12" r="6"/>'
  };

  function svg(name, cls) {
    var body = P[name] || P.dot;
    return '<svg class="icon' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" aria-hidden="true">' + body + '</svg>';
  }

  // Keyword (found inside an "mdi:" icon name) -> icon here. First match wins.
  var MDI_RULES = [
    ['robot-vacuum', 'vacuum'], ['vacuum', 'vacuum'],
    ['solar', 'solar'], ['garage', 'garage'],
    ['lightbulb', 'bulb'], ['lamp', 'bulb'], ['ceiling-light', 'bulb'], ['light-', 'bulb'], ['led-strip', 'bulb'], ['spotlight', 'bulb'], ['chandelier', 'bulb'], ['string-lights', 'bulb'],
    ['thermostat', 'flame'], ['radiator', 'flame'], ['fire', 'flame'], ['heat', 'flame'], ['snowflake', 'snow'], ['air-conditioner', 'snow'],
    ['thermometer', 'thermometer'], ['fan', 'fan'],
    ['television', 'tv'], ['monitor', 'desk'], ['desk', 'desk'], ['laptop', 'desk'],
    ['speaker', 'speaker'], ['music', 'speaker'], ['cast', 'tv'],
    ['power-plug', 'plug'], ['power-socket', 'plug'], ['outlet', 'plug'],
    ['toggle', 'toggle'],
    ['blinds', 'cover'], ['curtain', 'cover'], ['roller-shade', 'cover'], ['window-shutter', 'cover'], ['shade', 'cover'],
    ['door', 'door'], ['gate', 'door'], ['window', 'window'],
    ['timer', 'clock'], ['clock', 'clock'], ['calendar', 'clock'],
    ['lock-open', 'unlock'], ['lock', 'lock'],
    ['shield', 'shield'], ['security', 'shield'], ['alarm-light', 'bell'],
    ['motion', 'motion'], ['walk', 'motion'], ['run', 'motion'],
    ['water', 'droplet'], ['humidity', 'droplet'], ['drop', 'droplet'], ['shower', 'bath'], ['bath', 'bath'], ['toilet', 'bath'],
    ['flash', 'bolt'], ['lightning', 'bolt'], ['meter-electric', 'bolt'], ['power', 'power'], ['transmission-tower', 'bolt'],
    ['battery', 'battery'], ['cctv', 'camera'], ['webcam', 'camera'], ['camera', 'camera'], ['video', 'camera'],
    ['weather-night', 'moon'], ['weather-sunny', 'sun'], ['weather-partly', 'partly'], ['weather-cloudy', 'cloud'],
    ['weather-pouring', 'rain'], ['weather-rainy', 'rain'], ['weather-snowy', 'snowy'], ['weather-lightning', 'storm'],
    ['weather-fog', 'fog'], ['weather-windy', 'wind'], ['weather', 'partly'],
    ['account', 'person'], ['human', 'person'], ['person', 'person'],
    ['bell', 'bell'], ['alarm', 'bell'], ['siren', 'bell'],
    ['sofa', 'sofa'], ['couch', 'sofa'], ['bed', 'bed'], ['baby', 'bed'], ['teddy', 'bed'],
    ['stove', 'kitchen'], ['chef', 'kitchen'], ['pot', 'kitchen'], ['fridge', 'kitchen'], ['silverware', 'kitchen'], ['coffee', 'kitchen'], ['kettle', 'kitchen'],
    ['tree', 'tree'], ['flower', 'tree'], ['sprout', 'tree'], ['leaf', 'tree'], ['grass', 'tree'], ['pine', 'tree'], ['flower', 'tree'],
    ['stairs', 'stairs'], ['home', 'home'], ['house', 'home'],
    ['palette', 'scene'], ['creation', 'scene'], ['movie', 'scene'], ['script', 'script'],
    ['gesture-tap', 'button'], ['button', 'button'], ['gauge', 'gauge'], ['robot', 'automation']
  ];

  function fromMdi(icon) {
    if (!icon || typeof icon !== 'string') return null;
    var name = icon.replace(/^mdi:/, '');
    for (var i = 0; i < MDI_RULES.length; i++) {
      if (name.indexOf(MDI_RULES[i][0]) >= 0) return MDI_RULES[i][1];
    }
    return null;
  }

  var WEATHER = {
    'clear-night': 'moon', cloudy: 'cloud', exceptional: 'alert', fog: 'fog', hail: 'snowy',
    lightning: 'storm', 'lightning-rainy': 'storm', partlycloudy: 'partly', pouring: 'rain',
    rainy: 'rain', snowy: 'snowy', 'snowy-rainy': 'snowy', sunny: 'sun', windy: 'wind', 'windy-variant': 'wind'
  };

  function weather(condition) { return WEATHER[condition] || 'partly'; }

  // Picks an icon name for a state object (registry icon first, then device class / domain).
  function forEntity(s, registryIcon) {
    var a = s.attributes || {};
    var domain = s.entity_id.split('.')[0];
    var dc = a.device_class;
    var custom = fromMdi(registryIcon || a.icon);
    if (custom && domain !== 'weather' && domain !== 'lock') return custom;

    switch (domain) {
      case 'light': return 'bulb';
      case 'switch': return dc === 'outlet' ? 'plug' : 'toggle';
      case 'input_boolean': return 'toggle';
      case 'fan': return 'fan';
      case 'climate': return a.hvac_action === 'cooling' || s.state === 'cool' ? 'snow' : 'flame';
      case 'water_heater': return 'flame';
      case 'humidifier': return 'droplet';
      case 'media_player': return dc === 'speaker' || dc === 'receiver' ? 'speaker' : 'tv';
      case 'remote': return 'remote';
      case 'camera': return 'camera';
      case 'cover':
        if (dc === 'garage') return 'garage';
        if (dc === 'door' || dc === 'gate') return 'door';
        if (dc === 'window') return 'window';
        return 'cover';
      case 'valve': return 'droplet';
      case 'lock': return s.state === 'unlocked' || s.state === 'open' ? 'unlock' : 'lock';
      case 'alarm_control_panel': return 'shield';
      case 'scene': return 'scene';
      case 'script': return 'script';
      case 'button': case 'input_button': return 'button';
      case 'automation': return 'automation';
      case 'weather': return weather(s.state);
      case 'person': case 'device_tracker': return 'person';
      case 'vacuum': case 'lawn_mower': return 'vacuum';
      case 'siren': return 'bell';
      case 'timer': return 'clock';
      case 'input_number': case 'number': return 'sliders';
      case 'input_select': case 'select': return 'list';
      case 'sun': return s.state === 'below_horizon' ? 'moon' : 'sun';
      case 'update': return 'info';
      case 'sensor':
        if (dc === 'temperature') return 'thermometer';
        if (dc === 'humidity' || dc === 'moisture' || dc === 'water' || dc === 'precipitation') return 'droplet';
        if (dc === 'power' || dc === 'energy' || dc === 'voltage' || dc === 'current' || dc === 'apparent_power') return 'bolt';
        if (dc === 'battery') return 'battery';
        if (dc === 'illuminance') return 'sun';
        if (dc === 'timestamp' || dc === 'duration') return 'clock';
        if (dc === 'wind_speed') return 'wind';
        return 'gauge';
      case 'binary_sensor':
        if (dc === 'door' || dc === 'garage_door' || dc === 'opening') return 'door';
        if (dc === 'window') return 'window';
        if (dc === 'motion' || dc === 'occupancy' || dc === 'presence' || dc === 'moving') return 'motion';
        if (dc === 'moisture') return 'droplet';
        if (dc === 'smoke' || dc === 'gas' || dc === 'safety' || dc === 'problem' || dc === 'carbon_monoxide' || dc === 'tamper') return 'alert';
        if (dc === 'battery' || dc === 'battery_charging') return 'battery';
        if (dc === 'lock') return s.state === 'on' ? 'unlock' : 'lock';
        if (dc === 'power' || dc === 'plug') return 'plug';
        if (dc === 'light') return 'sun';
        if (dc === 'connectivity') return 'info';
        return 'dot';
      default: return 'dot';
    }
  }

  // Icon for an area: its own icon if set, otherwise a guess from the name.
  function forArea(area) {
    var custom = fromMdi(area.icon);
    if (custom) return custom;
    var n = (area.name || '').toLowerCase();
    var guesses = [
      [/living|lounge|sitting|family/, 'sofa'], [/bed|nursery|kid|child|guest/, 'bed'],
      [/kitchen|dining/, 'kitchen'], [/bath|shower|toilet|wc|ensuite|en-suite/, 'bath'],
      [/garden|yard|patio|outside|outdoor|balcony/, 'tree'], [/hall|landing|stair|entrance|porch/, 'stairs'],
      [/office|study|desk/, 'desk'], [/garage|drive/, 'garage']
    ];
    for (var i = 0; i < guesses.length; i++) if (guesses[i][0].test(n)) return guesses[i][1];
    return 'home';
  }

  HA.icons = { svg: svg, forEntity: forEntity, forArea: forArea, weather: weather, fromMdi: fromMdi, names: P };
})(window);
