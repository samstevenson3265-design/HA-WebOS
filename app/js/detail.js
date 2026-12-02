/*
 * The side panel with full controls for one entity, and the full-screen
 * camera viewer.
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
  var nav = HA.nav;
  var el = U.el;

  function call(domain, service, data, id) {
    return hass.callService(domain, service, data, id).then(null, function () {});
  }

  function info(label, value) {
    var r = el('div', { cls: 'info-row' }, [el('span', { text: label }), el('b', { text: value })]);
    r.set = function (v) { U.setText(r.querySelector('b'), v); };
    return r;
  }

  function group(title, children) {
    return el('div', { cls: 'ctl-group' }, [title ? el('h4', { text: title }) : null].concat(children));
  }

  function btnRow(buttons) {
    return el('div', { cls: 'btn-row' }, buttons);
  }

  // A confirm-twice button for risky actions (unlock, disarm).
  function confirmButton(opts) {
    var armed = 0;
    var b = C.button({
      label: opts.label, icon: opts.icon, key: opts.key, cls: opts.cls,
      ok: function () {
        if (Date.now() - armed < 4000) {
          armed = 0;
          b.setLabel(opts.label);
          b.classList.remove('warn');
          opts.ok();
          return;
        }
        armed = Date.now();
        b.setLabel(opts.confirm || 'Press again to confirm');
        b.classList.add('warn');
        setTimeout(function () {
          if (armed && Date.now() - armed >= 3900) {
            armed = 0;
            b.setLabel(opts.label);
            b.classList.remove('warn');
          }
        }, 4000);
      }
    });
    return b;
  }

  // ================================================================ builders
  // Each returns {nodes: [...], update(stateObj), destroy?()}

  var B = {};

  function toggleButton(id, domain) {
    var b = C.button({
      icon: 'power', label: '', key: 'd:toggle', cls: 'big-toggle nav-default',
      ok: function () { C.markPending(id); call(domain || M.domain(id), 'toggle', {}, id); }
    });
    b.update = function (s) {
      var on = M.isOn(s);
      b.setLabel(on ? 'Turn off' : 'Turn on');
      b.setActive(on);
    };
    return b;
  }

  B.light = function (id, s) {
    var nodes = [];
    var tog = toggleButton(id, 'light');
    nodes.push(btnRow([tog]));
    var modes = M.lightModes(s);
    var bright = null;
    var ct = null;
    if (modes.brightness) {
      bright = C.slider({
        label: 'Brightness', min: 1, max: 100, step: 1, key: 'd:bright',
        value: M.brightnessPct(s) || 0,
        format: function (v) { return v + '%'; },
        onCommit: function (v) { call('light', 'turn_on', { brightness_pct: v }, id); }
      });
      nodes.push(bright);
    }
    if (modes.colorTemp) {
      var lo = s.attributes.min_color_temp_kelvin || 2000;
      var hi = s.attributes.max_color_temp_kelvin || 6500;
      ct = C.slider({
        label: 'Warmth', min: lo, max: hi, step: 50, key: 'd:ct',
        value: s.attributes.color_temp_kelvin || Math.round((lo + hi) / 2),
        format: function (v) { return v + ' K'; },
        onCommit: function (v) { call('light', 'turn_on', { color_temp_kelvin: v }, id); }
      });
      ct.classList.add('ct');
      nodes.push(ct);
    }
    if (modes.color) {
      var swatches = [
        ['Red', 0, 100], ['Orange', 25, 100], ['Yellow', 50, 100], ['Green', 120, 100], ['Teal', 170, 100],
        ['Blue', 220, 100], ['Purple', 275, 100], ['Pink', 320, 80], ['White', 0, 0]
      ];
      var row = el('div', { cls: 'swatches' });
      swatches.forEach(function (sw) {
        var b = C.button({
          label: '', key: 'd:sw:' + sw[0], cls: 'swatch',
          ok: function () { call('light', 'turn_on', { hs_color: [sw[1], sw[2]] }, id); C.toast(M.name(id) + ': ' + sw[0]); }
        });
        b.style.background = U.rgbCss(U.hsToRgb(sw[1], sw[2]));
        b.setAttribute('title', sw[0]);
        row.appendChild(b);
      });
      nodes.push(group('Colour', [row]));
    }
    var effects = s.attributes.effect_list;
    var fx = null;
    if (effects && effects.length && effects.length <= 24) {
      fx = C.options({
        key: 'd:fx', cls: 'wrap',
        options: effects.map(function (e) { return { value: e, label: e }; }),
        value: s.attributes.effect,
        onSelect: function (v) { call('light', 'turn_on', { effect: v }, id); }
      });
      nodes.push(group('Effect', [fx]));
    }
    return {
      nodes: nodes,
      update: function (st) {
        tog.update(st);
        if (bright) bright.setValue(M.brightnessPct(st) || 0);
        if (ct && U.isNum(st.attributes.color_temp_kelvin)) ct.setValue(st.attributes.color_temp_kelvin);
        if (fx) fx.setValue(st.attributes.effect);
        var c = M.activeColour(id);
        if (bright) bright.setColour(c);
      }
    };
  };

  B.toggleOnly = function (id) {
    var tog = toggleButton(id);
    var nodes = [btnRow([tog])];
    var extra = null;
    if (M.domain(id) === 'automation') {
      extra = C.button({ icon: 'play', label: 'Run now', key: 'd:run', ok: function () { call('automation', 'trigger', {}, id); C.toast(M.name(id) + ' triggered'); } });
      nodes[0].appendChild(extra);
    }
    return { nodes: nodes, update: function (st) { tog.update(st); } };
  };

  B.fan = function (id, s) {
    var tog = toggleButton(id, 'fan');
    var nodes = [btnRow([tog])];
    var speed = null;
    var osc = null;
    var presets = null;
    if (M.has(s, 1)) {
      speed = C.slider({
        label: 'Speed', min: 0, max: 100, step: s.attributes.percentage_step || 10, key: 'd:speed',
        value: s.attributes.percentage || 0,
        format: function (v) { return v ? Math.round(v) + '%' : 'Off'; },
        onCommit: function (v) { call('fan', 'set_percentage', { percentage: Math.round(v) }, id); }
      });
      nodes.push(speed);
    }
    if (M.has(s, 2)) {
      osc = C.button({ label: 'Oscillate', key: 'd:osc', ok: function () { call('fan', 'oscillate', { oscillating: !hass.states[id].attributes.oscillating }, id); } });
      nodes[0].appendChild(osc);
    }
    if (M.has(s, 8) && s.attributes.preset_modes && s.attributes.preset_modes.length) {
      presets = C.options({
        key: 'd:preset', cls: 'wrap',
        options: s.attributes.preset_modes.map(function (p) { return { value: p, label: U.humanise(p) }; }),
        value: s.attributes.preset_mode,
        onSelect: function (v) { call('fan', 'set_preset_mode', { preset_mode: v }, id); }
      });
      nodes.push(group('Preset', [presets]));
    }
    return {
      nodes: nodes,
      update: function (st) {
        tog.update(st);
        if (speed) speed.setValue(st.attributes.percentage || 0);
        if (osc) osc.setActive(!!st.attributes.oscillating);
        if (presets) presets.setValue(st.attributes.preset_mode);
      }
    };
  };

  B.climate = function (id, s) {
    var a = s.attributes;
    var nodes = [];
    var step = a.target_temp_step || (M.tempUnit() === '°F' ? 1 : 0.5);
    var min = U.isNum(a.min_temp) ? a.min_temp : 7;
    var max = U.isNum(a.max_temp) ? a.max_temp : 35;
    var current = info('Now', M.fmtTemp(a.current_temperature) || '—');
    var action = info('Doing', '');
    nodes.push(el('div', { cls: 'info-grid' }, [current, action]));
    var single = null;
    var low = null;
    var high = null;
    var fmt = function (v) { return M.fmtTemp(v); };
    function send(data) { C.markPending(id); call('climate', 'set_temperature', data, id); }
    if (U.isNum(a.temperature) || (M.has(s, 1) && !U.isNum(a.target_temp_low))) {
      single = C.slider({
        label: 'Target', min: min, max: max, step: step, big: true, key: 'd:target', commitDelay: 900,
        value: U.isNum(a.temperature) ? a.temperature : min, format: fmt, colour: '#ff7a3c',
        onCommit: function (v) { send({ temperature: v }); }
      });
      single.classList.add('nav-default');
      nodes.push(single);
    } else if (U.isNum(a.target_temp_low) || M.has(s, 2)) {
      low = C.slider({
        label: 'Heat to', min: min, max: max, step: step, key: 'd:low', commitDelay: 900,
        value: U.isNum(a.target_temp_low) ? a.target_temp_low : min, format: fmt, colour: '#ff7a3c',
        onCommit: function (v) { send({ target_temp_low: v, target_temp_high: high.getValue() }); }
      });
      high = C.slider({
        label: 'Cool to', min: min, max: max, step: step, key: 'd:high', commitDelay: 900,
        value: U.isNum(a.target_temp_high) ? a.target_temp_high : max, format: fmt, colour: '#3cb4ff',
        onCommit: function (v) { send({ target_temp_low: low.getValue(), target_temp_high: v }); }
      });
      low.classList.add('nav-default');
      nodes.push(low, high);
    }
    var modes = null;
    if (a.hvac_modes && a.hvac_modes.length) {
      modes = C.options({
        key: 'd:hvac', cls: 'wrap',
        options: a.hvac_modes.map(function (m) { return { value: m, label: M.hvacModeName(m) }; }),
        value: s.state,
        onSelect: function (v) { C.markPending(id); call('climate', 'set_hvac_mode', { hvac_mode: v }, id); }
      });
      nodes.push(group('Mode', [modes]));
    }
    var presets = null;
    if (a.preset_modes && a.preset_modes.length) {
      presets = C.options({
        key: 'd:preset', cls: 'wrap',
        options: a.preset_modes.map(function (p) { return { value: p, label: U.humanise(p) }; }),
        value: a.preset_mode,
        onSelect: function (v) { call('climate', 'set_preset_mode', { preset_mode: v }, id); }
      });
      nodes.push(group('Preset', [presets]));
    }
    var fans = null;
    if (a.fan_modes && a.fan_modes.length) {
      fans = C.options({
        key: 'd:fanmode', cls: 'wrap',
        options: a.fan_modes.map(function (p) { return { value: p, label: U.humanise(p) }; }),
        value: a.fan_mode,
        onSelect: function (v) { call('climate', 'set_fan_mode', { fan_mode: v }, id); }
      });
      nodes.push(group('Fan', [fans]));
    }
    return {
      nodes: nodes,
      update: function (st) {
        var at = st.attributes;
        current.set(M.fmtTemp(at.current_temperature) || '—');
        action.set(at.hvac_action ? U.humanise(at.hvac_action) : M.hvacModeName(st.state));
        if (single) single.setValue(at.temperature);
        if (low) low.setValue(at.target_temp_low);
        if (high) high.setValue(at.target_temp_high);
        if (modes) modes.setValue(st.state);
        if (presets) presets.setValue(at.preset_mode);
        if (fans) fans.setValue(at.fan_mode);
      }
    };
  };

  B.water_heater = function (id, s) {
    var a = s.attributes;
    var nodes = [];
    var target = null;
    if (U.isNum(a.temperature)) {
      target = C.slider({
        label: 'Target', min: a.min_temp || 30, max: a.max_temp || 70, step: a.target_temp_step || 1, big: true, key: 'd:target',
        value: a.temperature, format: function (v) { return M.fmtTemp(v); }, colour: '#ff7a3c', commitDelay: 900,
        onCommit: function (v) { call('water_heater', 'set_temperature', { temperature: v }, id); }
      });
      nodes.push(target);
    }
    var ops = null;
    if (a.operation_list && a.operation_list.length) {
      ops = C.options({
        key: 'd:op', cls: 'wrap',
        options: a.operation_list.map(function (o) { return { value: o, label: U.humanise(o) }; }),
        value: a.operation_mode || s.state,
        onSelect: function (v) { call('water_heater', 'set_operation_mode', { operation_mode: v }, id); }
      });
      nodes.push(group('Mode', [ops]));
    }
    return {
      nodes: nodes,
      update: function (st) {
        if (target) target.setValue(st.attributes.temperature);
        if (ops) ops.setValue(st.attributes.operation_mode || st.state);
      }
    };
  };

  B.humidifier = function (id, s) {
    var a = s.attributes;
    var tog = toggleButton(id, 'humidifier');
    var nodes = [btnRow([tog])];
    var hum = C.slider({
      label: 'Target humidity', min: a.min_humidity || 0, max: a.max_humidity || 100, step: 1, key: 'd:hum',
      value: a.humidity || 50, format: function (v) { return v + '%'; },
      onCommit: function (v) { call('humidifier', 'set_humidity', { humidity: v }, id); }
    });
    nodes.push(hum);
    var modes = null;
    if (a.available_modes && a.available_modes.length) {
      modes = C.options({
        key: 'd:mode', cls: 'wrap',
        options: a.available_modes.map(function (m) { return { value: m, label: U.humanise(m) }; }),
        value: a.mode,
        onSelect: function (v) { call('humidifier', 'set_mode', { mode: v }, id); }
      });
      nodes.push(group('Mode', [modes]));
    }
    return {
      nodes: nodes,
      update: function (st) {
        tog.update(st);
        hum.setValue(st.attributes.humidity);
        if (modes) modes.setValue(st.attributes.mode);
      }
    };
  };

  B.media_player = function (id, s) {
    var nodes = [];
    var feats = M.features(s);
    var basic = !feats;
    function f(bit) { return basic || (feats & bit) === bit; }

    var art = el('div', { cls: 'art' });
    var title = el('div', { cls: 'np-title' });
    var sub = el('div', { cls: 'np-sub' });
    nodes.push(el('div', { cls: 'now-playing' }, [art, el('div', { cls: 'np-text' }, [title, sub])]));

    var transport = [];
    if (f(16)) transport.push(C.button({ icon: 'prev', key: 'd:prev', cls: 'round', ok: function () { call('media_player', 'media_previous_track', {}, id); } }));
    var pp = C.button({ icon: 'play', key: 'd:pp', cls: 'round primary nav-default', ok: function () { call('media_player', 'media_play_pause', {}, id); } });
    if (f(1) || f(16384)) transport.push(pp);
    if (f(32)) transport.push(C.button({ icon: 'next', key: 'd:next', cls: 'round', ok: function () { call('media_player', 'media_next_track', {}, id); } }));
    if (f(4096) && !basic) transport.push(C.button({ icon: 'stop', key: 'd:stop', cls: 'round', ok: function () { call('media_player', 'media_stop', {}, id); } }));
    var power = null;
    if (f(128) || f(256)) {
      power = C.button({ icon: 'power', key: 'd:power', cls: 'round', ok: function () {
        var on = hass.states[id].state !== 'off';
        call('media_player', on ? 'turn_off' : 'turn_on', {}, id);
      } });
      transport.push(power);
    }
    if (transport.length) nodes.push(btnRow(transport));

    var vol = null;
    var mute = null;
    if (f(4)) {
      vol = C.slider({
        label: 'Volume', min: 0, max: 100, step: 1, key: 'd:vol', commitDelay: 250,
        value: Math.round((s.attributes.volume_level || 0) * 100),
        format: function (v) { return v + '%'; },
        onCommit: function (v) { call('media_player', 'volume_set', { volume_level: v / 100 }, id); }
      });
      nodes.push(vol);
    }
    var volRow = [];
    if (!f(4) && f(1024)) {
      volRow.push(C.button({ icon: 'minus', label: 'Volume', key: 'd:vdown', ok: function () { call('media_player', 'volume_down', {}, id); } }));
      volRow.push(C.button({ icon: 'plus', label: 'Volume', key: 'd:vup', ok: function () { call('media_player', 'volume_up', {}, id); } }));
    }
    if (f(8)) {
      mute = C.button({ icon: 'mute', label: 'Mute', key: 'd:mute', ok: function () {
        call('media_player', 'volume_mute', { is_volume_muted: !hass.states[id].attributes.is_volume_muted }, id);
      } });
      volRow.push(mute);
    }
    if (volRow.length) nodes.push(btnRow(volRow));

    var sources = null;
    var list = s.attributes.source_list;
    if (f(2048) && list && list.length) {
      sources = C.options({
        key: 'd:src', cls: 'wrap',
        options: list.slice(0, 40).map(function (x) { return { value: x, label: x }; }),
        value: s.attributes.source,
        onSelect: function (v) { call('media_player', 'select_source', { source: v }, id); }
      });
      nodes.push(group('Source', [sources]));
    }
    var sound = null;
    var modes = s.attributes.sound_mode_list;
    if (f(65536) && modes && modes.length) {
      sound = C.options({
        key: 'd:sound', cls: 'wrap',
        options: modes.slice(0, 30).map(function (x) { return { value: x, label: U.humanise(x) }; }),
        value: s.attributes.sound_mode,
        onSelect: function (v) { call('media_player', 'select_sound_mode', { sound_mode: v }, id); }
      });
      nodes.push(group('Sound mode', [sound]));
    }

    var lastArt = null;
    return {
      nodes: nodes,
      update: function (st) {
        var a = st.attributes;
        var playing = st.state === 'playing';
        pp.innerHTML = I.svg(playing ? 'pause' : 'play');
        U.setText(title, a.media_title || a.app_name || (st.state === 'off' ? 'Off' : U.humanise(st.state)));
        var bits = [];
        if (a.media_artist) bits.push(a.media_artist);
        if (a.media_album_name) bits.push(a.media_album_name);
        if (!bits.length && a.app_name && a.media_title) bits.push(a.app_name);
        if (!bits.length && a.source) bits.push(a.source);
        U.setText(sub, bits.join(' · '));
        var url = (st.state === 'playing' || st.state === 'paused') ? C.entityImage(id, false) : '';
        if (url !== lastArt) {
          lastArt = url;
          U.toggleClass(art, 'has-art', !!url);
          art.innerHTML = url ? '' : I.svg(M.icon(id));
          C.loadInto(art, url, true);
        }
        if (vol) vol.setValue(Math.round((a.volume_level || 0) * 100));
        if (mute) mute.setActive(!!a.is_volume_muted);
        if (power) power.setActive(st.state !== 'off');
        if (sources) sources.setValue(a.source);
        if (sound) sound.setValue(a.sound_mode);
      },
      media: function (key) {
        var K = nav.KEY;
        if (key === K.PLAY) call('media_player', 'media_play', {}, id);
        else if (key === K.PAUSE) call('media_player', 'media_pause', {}, id);
        else if (key === K.STOP) call('media_player', 'media_stop', {}, id);
        else if (key === K.FF) call('media_player', 'media_next_track', {}, id);
        else if (key === K.RW) call('media_player', 'media_previous_track', {}, id);
        else return false;
        return true;
      }
    };
  };

  B.cover = function (id, s, domain) {
    domain = domain || 'cover';
    var feats = M.features(s);
    var basic = !feats;
    function f(bit) { return basic || (feats & bit) === bit; }
    var nodes = [];
    var row = [];
    var verb = domain === 'valve' ? '_valve' : '_cover';
    if (f(1)) row.push(C.button({ icon: 'up', label: 'Open', key: 'd:open', cls: 'nav-default', ok: function () { call(domain, 'open' + verb, {}, id); } }));
    if (f(8) && !basic) row.push(C.button({ icon: 'stop', label: 'Stop', key: 'd:stop', ok: function () { call(domain, 'stop' + verb, {}, id); } }));
    if (f(2)) row.push(C.button({ icon: 'down', label: 'Close', key: 'd:close', ok: function () { call(domain, 'close' + verb, {}, id); } }));
    nodes.push(btnRow(row));
    var pos = null;
    if (!basic && (feats & 4)) {
      pos = C.slider({
        label: 'Position', min: 0, max: 100, step: 1, key: 'd:pos', commitDelay: 600,
        value: s.attributes.current_position || 0,
        format: function (v) { return v === 0 ? 'Closed' : v === 100 ? 'Open' : v + '%'; },
        onCommit: function (v) {
          if (domain === 'valve') call('valve', 'set_valve_position', { position: v }, id);
          else call('cover', 'set_cover_position', { position: v }, id);
        }
      });
      nodes.push(pos);
    }
    var tilt = null;
    if (domain === 'cover' && !basic && (feats & 128)) {
      tilt = C.slider({
        label: 'Tilt', min: 0, max: 100, step: 1, key: 'd:tilt', commitDelay: 600,
        value: s.attributes.current_tilt_position || 0,
        format: function (v) { return v + '%'; },
        onCommit: function (v) { call('cover', 'set_cover_tilt_position', { tilt_position: v }, id); }
      });
      nodes.push(tilt);
    }
    return {
      nodes: nodes,
      update: function (st) {
        if (pos) pos.setValue(st.attributes.current_position);
        if (tilt) tilt.setValue(st.attributes.current_tilt_position);
      }
    };
  };

  B.valve = function (id, s) { return B.cover(id, s, 'valve'); };

  B.lock = function (id, s) {
    var nodes = [];
    var lockBtn = C.button({ icon: 'lock', label: 'Lock', key: 'd:lock', cls: 'nav-default', ok: function () { C.markPending(id); call('lock', 'lock', {}, id); } });
    var unlockBtn = confirmButton({
      icon: 'unlock', label: 'Unlock', confirm: 'Press again to unlock', key: 'd:unlock',
      ok: function () { C.markPending(id); call('lock', 'unlock', {}, id); }
    });
    var row = [lockBtn, unlockBtn];
    if (M.has(s, 1)) {
      row.push(confirmButton({ icon: 'door', label: 'Open', confirm: 'Press again to open', key: 'd:openlock', ok: function () { call('lock', 'open', {}, id); } }));
    }
    nodes.push(btnRow(row));
    return {
      nodes: nodes,
      update: function (st) {
        lockBtn.setActive(st.state === 'locked');
        unlockBtn.setActive(st.state === 'unlocked');
      }
    };
  };

  B.alarm_control_panel = function (id, s) {
    var a = s.attributes;
    var feats = M.features(s);
    var needsCode = !!a.code_format;
    var code = '';
    var nodes = [];
    var display = null;
    function showCode() { if (display) U.setText(display, code ? new Array(code.length + 1).join('•') : 'Enter code'); }
    function data() { return needsCode && code ? { code: code } : {}; }
    function run(service, label) {
      call('alarm_control_panel', service, data(), id);
      code = '';
      showCode();
      C.toast(label);
    }
    if (needsCode) {
      display = el('div', { cls: 'code-display' });
      var pad = el('div', { cls: 'keypad' });
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'].forEach(function (k) {
        pad.appendChild(C.button({
          label: k, key: 'd:k' + k, cls: 'key',
          ok: function () {
            if (k === 'C') code = '';
            else if (k === '⌫') code = code.slice(0, -1);
            else if (code.length < 12) code += k;
            showCode();
          }
        }));
      });
      nodes.push(display, pad);
      showCode();
    }
    var row = [];
    var arms = [[1, 'alarm_arm_home', 'Arm home'], [2, 'alarm_arm_away', 'Arm away'], [4, 'alarm_arm_night', 'Arm night'],
      [32, 'alarm_arm_vacation', 'Arm vacation']];
    arms.forEach(function (x) {
      if ((feats & x[0]) || (!feats && x[0] <= 2)) {
        row.push(C.button({ icon: 'shield', label: x[2], key: 'd:' + x[1], ok: function () { run(x[1], x[2]); } }));
      }
    });
    row.push(confirmButton({ icon: 'unlock', label: 'Disarm', confirm: 'Press again to disarm', key: 'd:disarm', ok: function () { run('alarm_disarm', 'Disarming'); } }));
    nodes.push(btnRow(row));
    return { nodes: nodes, update: function () {} };
  };

  B.activate = function (id, s) {
    var d = M.domain(id);
    var label = d === 'scene' ? 'Activate' : d === 'script' ? 'Run' : 'Press';
    var b = C.button({ icon: d === 'scene' ? 'scene' : 'play', label: label, key: 'd:run', cls: 'big-toggle nav-default', ok: function () {
      var label = M.quickActionLabel(id) || M.name(id);
      var p = M.quickAction(id);
      if (p) p.then(function () { C.toast(label); }, function () {});
    } });
    return {
      nodes: [btnRow([b])],
      update: function (st) { if (d === 'script') b.setLabel(st.state === 'on' ? 'Stop' : 'Run'); }
    };
  };

  B.vacuum = function (id, s, domain) {
    domain = domain || 'vacuum';
    var feats = M.features(s);
    var basic = !feats;
    function f(bit) { return basic || (feats & bit) === bit; }
    var row = [];
    if (domain === 'lawn_mower') {
      row.push(C.button({ icon: 'play', label: 'Start mowing', key: 'd:start', cls: 'nav-default', ok: function () { call(domain, 'start_mowing', {}, id); } }));
      row.push(C.button({ icon: 'pause', label: 'Pause', key: 'd:pause', ok: function () { call(domain, 'pause', {}, id); } }));
      row.push(C.button({ icon: 'home', label: 'Dock', key: 'd:dock', ok: function () { call(domain, 'dock', {}, id); } }));
    } else {
      if (f(8192)) row.push(C.button({ icon: 'play', label: 'Start', key: 'd:start', cls: 'nav-default', ok: function () { call('vacuum', 'start', {}, id); } }));
      if (f(4)) row.push(C.button({ icon: 'pause', label: 'Pause', key: 'd:pause', ok: function () { call('vacuum', 'pause', {}, id); } }));
      if (f(8) && !basic) row.push(C.button({ icon: 'stop', label: 'Stop', key: 'd:stop', ok: function () { call('vacuum', 'stop', {}, id); } }));
      if (f(16)) row.push(C.button({ icon: 'home', label: 'Go home', key: 'd:home', ok: function () { call('vacuum', 'return_to_base', {}, id); } }));
      if (f(512) && !basic) row.push(C.button({ icon: 'bell', label: 'Find it', key: 'd:locate', ok: function () { call('vacuum', 'locate', {}, id); } }));
    }
    var nodes = [btnRow(row)];
    var batt = null;
    if (U.isNum(s.attributes.battery_level)) {
      batt = info('Battery', s.attributes.battery_level + '%');
      nodes.push(batt);
    }
    return { nodes: nodes, update: function (st) { if (batt && U.isNum(st.attributes.battery_level)) batt.set(st.attributes.battery_level + '%'); } };
  };

  B.lawn_mower = function (id, s) { return B.vacuum(id, s, 'lawn_mower'); };

  B.number = function (id, s) {
    var a = s.attributes;
    var d = M.domain(id);
    var min = U.isNum(a.min) ? a.min : 0;
    var max = U.isNum(a.max) ? a.max : 100;
    var unit = a.unit_of_measurement || '';
    var sl = C.slider({
      label: 'Value', min: min, max: max, step: a.step || 1, key: 'd:num', big: true, commitDelay: 600,
      value: U.toNum(s.state) !== null ? U.toNum(s.state) : min,
      format: function (v) { return U.fmtNum(v) + (unit ? ' ' + unit : ''); },
      onCommit: function (v) { call(d, 'set_value', { value: v }, id); }
    });
    return { nodes: [sl], update: function (st) { sl.setValue(U.toNum(st.state)); } };
  };

  B.select = function (id, s) {
    var d = M.domain(id);
    var opts = C.options({
      key: 'd:select', cls: 'wrap list',
      options: (s.attributes.options || []).slice(0, 60).map(function (o) { return { value: o, label: o }; }),
      value: s.state,
      onSelect: function (v) { call(d, 'select_option', { option: v }, id); }
    });
    return { nodes: [group('Choose', [opts])], update: function (st) { opts.setValue(st.state); } };
  };

  B.timer = function (id) {
    var row = btnRow([
      C.button({ icon: 'play', label: 'Start', key: 'd:start', cls: 'nav-default', ok: function () { call('timer', 'start', {}, id); } }),
      C.button({ icon: 'pause', label: 'Pause', key: 'd:pause', ok: function () { call('timer', 'pause', {}, id); } }),
      C.button({ icon: 'close', label: 'Cancel', key: 'd:cancel', ok: function () { call('timer', 'cancel', {}, id); } })
    ]);
    var left = info('Remaining', '');
    return {
      nodes: [row, left],
      update: function (st) { left.set(st.attributes.remaining || st.attributes.duration || '—'); }
    };
  };

  B.sensor = function (id, s) {
    var numeric = U.toNum(s.state) !== null;
    var big = el('div', { cls: 'big-value' });
    var chart = el('div', { cls: 'chart-box' }, [el('div', { cls: 'muted', text: 'Loading the last 24 hours…' })]);
    var stats = el('div', { cls: 'info-grid' });
    var nodes = [big, group('Last 24 hours', [chart, stats])];
    var hours = 24;
    var start = Date.now() - hours * 3600000;
    var destroyed = false;
    hass.history(id, hours).then(function (pts) {
      if (destroyed) return;
      U.clear(chart);
      var svg = numeric ? C.lineChart(pts, { start: start }) : null;
      if (svg) {
        chart.innerHTML = svg;
        var vals = pts.map(function (p) { return U.toNum(p.v); }).filter(function (v) { return v !== null; });
        var unit = s.attributes.unit_of_measurement || '';
        var prec = M.precision(id);
        var fmt = function (v) { return U.fmtNum(v, prec) + (unit ? ' ' + unit : ''); };
        U.clear(stats);
        stats.appendChild(info('Low', fmt(Math.min.apply(null, vals))));
        stats.appendChild(info('High', fmt(Math.max.apply(null, vals))));
        stats.appendChild(info('Average', fmt(vals.reduce(function (x, y) { return x + y; }, 0) / vals.length)));
      } else if (M.domain(id) === 'binary_sensor' && pts.length) {
        chart.innerHTML = C.timeline(pts, { start: start }) || '';
        var onTime = 0;
        pts.forEach(function (p, i) {
          var end = i + 1 < pts.length ? pts[i + 1].t : Date.now();
          if (p.v === 'on') onTime += end - Math.max(p.t, start);
        });
        U.clear(stats);
        stats.appendChild(info(M.display(id).text === 'Open' || M.display(id).text === 'Closed' ? 'Open for' : 'On for',
          onTime >= 3600000 ? (onTime / 3600000).toFixed(1) + ' h' : Math.round(onTime / 60000) + ' min'));
        stats.appendChild(info('Changes', String(Math.max(0, pts.length - 1))));
      } else {
        chart.appendChild(el('div', { cls: 'muted', text: pts.length ? 'No graph for this one.' : 'No history recorded.' }));
      }
    }, function () {
      if (destroyed) return;
      U.clear(chart);
      chart.appendChild(el('div', { cls: 'muted', text: 'History isn\'t available (is the recorder turned on?).' }));
    });
    return {
      nodes: nodes,
      update: function (st) {
        var d = M.display(id);
        U.setText(big, d.value || d.text);
      },
      destroy: function () { destroyed = true; }
    };
  };

  B.binary_sensor = B.sensor;

  B.weather = function (id, s) {
    var now = el('div', { cls: 'weather-now' });
    var facts = el('div', { cls: 'info-grid' });
    var days = el('div', { cls: 'forecast' }, [el('div', { cls: 'muted', text: 'Loading forecast…' })]);
    var unsub = null;
    var destroyed = false;
    var types = ['daily', 'twice_daily', 'hourly'];

    function renderForecast(list, type) {
      U.clear(days);
      if (!list || !list.length) { days.appendChild(el('div', { cls: 'muted', text: 'No forecast available.' })); return; }
      list.slice(0, 7).forEach(function (f) {
        var t = new Date(f.datetime);
        var label = type === 'hourly' ? U.clock(t, settings.get('clock24')) : U.dayName(t, true) + (type === 'twice_daily' && f.is_daytime === false ? ' night' : '');
        days.appendChild(el('div', { cls: 'fc-day' }, [
          el('div', { cls: 'fc-name', text: label }),
          el('div', { cls: 'fc-icon', html: I.svg(I.weather(f.condition)) }),
          el('div', { cls: 'fc-hi', text: M.fmtTemp(f.temperature) }),
          el('div', { cls: 'fc-lo', text: U.isNum(f.templow) ? M.fmtTemp(f.templow) : '' }),
          el('div', { cls: 'fc-rain', text: U.isNum(f.precipitation_probability) ? f.precipitation_probability + '%' : '' })
        ]));
      });
    }

    function trySubscribe(i) {
      if (i >= types.length || destroyed) { renderForecast(null); return; }
      var type = types[i];
      var supported = s.attributes.supported_features;
      // Features: 1 daily, 2 hourly, 4 twice daily.
      var bit = type === 'daily' ? 1 : type === 'hourly' ? 2 : 4;
      if (U.isNum(supported) && supported && !(supported & bit)) { trySubscribe(i + 1); return; }
      hass.subscribe({ type: 'weather/subscribe_forecast', forecast_type: type, entity_id: id }, function (ev) {
        renderForecast(ev && ev.forecast, type);
      }).then(function (fn) {
        if (destroyed) fn(); else unsub = fn;
      }, function () { trySubscribe(i + 1); });
    }
    trySubscribe(0);

    return {
      nodes: [now, facts, group('Forecast', [days])],
      update: function (st) {
        var a = st.attributes;
        now.innerHTML = I.svg(I.weather(st.state)) + '<span>' + U.escape(M.fmtTemp(a.temperature)) + '</span>';
        U.clear(facts);
        if (U.isNum(a.humidity)) facts.appendChild(info('Humidity', a.humidity + '%'));
        if (U.isNum(a.wind_speed)) facts.appendChild(info('Wind', U.fmtNum(a.wind_speed) + ' ' + (a.wind_speed_unit || '')));
        if (U.isNum(a.pressure)) facts.appendChild(info('Pressure', U.fmtNum(a.pressure) + ' ' + (a.pressure_unit || '')));
        if (U.isNum(a.apparent_temperature)) facts.appendChild(info('Feels like', M.fmtTemp(a.apparent_temperature)));
      },
      destroy: function () { destroyed = true; if (unsub) unsub(); }
    };
  };

  B.generic = function (id, s) {
    var nodes = [];
    var tog = null;
    if (s.state === 'on' || s.state === 'off') {
      tog = C.button({ icon: 'power', label: 'Toggle', key: 'd:toggle', cls: 'nav-default', ok: function () { call('homeassistant', 'toggle', {}, id); } });
      nodes.push(btnRow([tog]));
    }
    return { nodes: nodes, update: function (st) { if (tog) tog.setActive(st.state === 'on'); } };
  };

  function builderFor(id) {
    var d = M.domain(id);
    if (d === 'switch' || d === 'input_boolean' || d === 'siren' || d === 'automation') return B.toggleOnly;
    if (d === 'scene' || d === 'script' || d === 'button' || d === 'input_button') return B.activate;
    if (d === 'input_number' || d === 'number') return B.number;
    if (d === 'input_select' || d === 'select') return B.select;
    if (d === 'person' || d === 'device_tracker' || d === 'sun') return B.generic;
    return B[d] || B.generic;
  }

  // ================================================================ panel

  var detail = HA.detail = { id: null };
  var current = null;   // {id, ctl, header elements}
  var removeListener = null;

  function panelEl() { return document.getElementById('panel'); }
  function scrimEl() { return document.getElementById('scrim'); }

  detail.isOpen = function () { return !!current; };

  detail.open = function (id) {
    var s = hass.states[id];
    if (!s) return;
    if (M.domain(id) === 'camera') { HA.camera.open(id); return; }
    if (current) detail.close(true);

    var panel = panelEl();
    U.clear(panel);
    var iconBox = el('div', { cls: 'p-icon' });
    var name = el('h2', { cls: 'p-name', text: M.name(id) });
    var area = M.areaName(M.areaId(id));
    var stateLine = el('div', { cls: 'p-state' });
    var changed = el('div', { cls: 'p-changed' });
    var head = el('div', { cls: 'p-head' }, [iconBox, el('div', { cls: 'p-titles' }, [
      area ? el('div', { cls: 'p-area', text: area }) : null, name, stateLine
    ])]);
    var body = el('div', { cls: 'p-body' });
    var ctl = builderFor(id)(id, s);
    ctl.nodes.forEach(function (n) { body.appendChild(n); });

    var favBtn = C.button({ icon: 'star', label: '', key: 'd:fav', ok: function () {
      var on = settings.toggleFav(id);
      C.toast(on ? 'Pinned to Home' : 'Removed from Home');
      refreshFav();
      HA.app.favouritesChanged(id);
    } });
    var moveUp = C.button({ icon: 'left', label: 'Earlier', key: 'd:favup', ok: function () { if (settings.moveFav(id, -1)) { C.toast('Moved earlier on Home'); HA.app.favouritesChanged(id); } } });
    var moveDown = C.button({ icon: 'right', label: 'Later', key: 'd:favdown', ok: function () { if (settings.moveFav(id, 1)) { C.toast('Moved later on Home'); HA.app.favouritesChanged(id); } } });
    var closeBtn = C.button({ icon: 'close', label: 'Close', key: 'd:close', ok: function () { detail.close(); } });
    function refreshFav() {
      var on = settings.isFav(id);
      favBtn.setLabel(on ? 'On Home' : 'Pin to Home');
      favBtn.setActive(on);
      moveUp.style.display = on ? '' : 'none';
      moveDown.style.display = on ? '' : 'none';
    }
    refreshFav();
    var foot = el('div', { cls: 'p-foot' }, [btnRow([favBtn, moveUp, moveDown, closeBtn]), changed]);

    panel.appendChild(head);
    panel.appendChild(body);
    panel.appendChild(foot);

    var iconName = null;
    function update() {
      var st = hass.states[id];
      if (!st) { detail.close(); return; }
      var disp = M.display(id);
      var colour = M.activeColour(id);
      var ic = M.icon(id);
      if (ic !== iconName) { iconBox.innerHTML = I.svg(ic); iconName = ic; }
      panel.style.setProperty('--accent', colour || '');
      U.toggleClass(panel, 'on', !!colour);
      U.setText(stateLine, disp.value && M.domain(id) !== 'climate' ? disp.value + ' · ' + disp.text : disp.text);
      U.setText(changed, 'Changed ' + U.relTime(st.last_changed));
      ctl.update(st);
    }
    update();

    current = { id: id, ctl: ctl };
    detail.id = id;
    detail.onFav = refreshFav;
    removeListener = hass.on('states', function (ids) { if (ids[id]) update(); });

    panel.classList.add('open');
    scrimEl().classList.add('show');
    var first = body.querySelector('.focusable.nav-default') || body.querySelector('.focusable') || closeBtn;
    nav.pushScope(panel, first);
    HA.app.setHints(M.domain(id) === 'media_player' ? 'media' : 'detail');
  };

  detail.close = function (replacing) {
    if (!current) return;
    if (current.ctl.destroy) current.ctl.destroy();
    if (removeListener) removeListener();
    removeListener = null;
    current = null;
    detail.id = null;
    detail.onFav = null;
    var panel = panelEl();
    panel.classList.remove('open');
    scrimEl().classList.remove('show');
    nav.popScope(panel);
    if (!replacing) HA.app.setHints();
  };

  detail.mediaKey = function (key) {
    return !!(current && current.ctl.media && current.ctl.media(key));
  };

  // ================================================================ cameras

  var camera = HA.camera = { id: null };
  var cam = null;

  function cameraIds() {
    return M.sortByName(M.visibleIds().filter(function (id) { return M.domain(id) === 'camera'; }), false);
  }

  camera.isOpen = function () { return !!cam; };

  camera.open = function (id) {
    if (detail.isOpen()) detail.close(true);
    if (cam) camera.close();
    var viewer = document.getElementById('viewer');
    U.clear(viewer);
    var img = el('img', { cls: 'cam-img', attrs: { alt: '' } });
    var title = el('div', { cls: 'cam-title' });
    var mode = el('div', { cls: 'cam-mode' });
    var hint = el('div', { cls: 'cam-hint', html: '<b>◀ ▶</b> other cameras &nbsp; <b>OK</b> live / snapshots &nbsp; <b>BACK</b> close' });
    var catcher = el('div', { cls: 'focusable cam-catcher' });
    viewer.appendChild(img);
    viewer.appendChild(el('div', { cls: 'cam-bar' }, [title, mode, hint]));
    viewer.appendChild(catcher);
    viewer.hidden = false;

    cam = { id: id, img: img, timer: null, mode: settings.get('cameraMode') === 'snapshot' ? 'snapshot' : 'stream', title: title, modeEl: mode };

    catcher._nav = {
      left: function () { step(-1); return true; },
      right: function () { step(1); return true; },
      up: function () { return true; },
      down: function () { return true; },
      ok: function () { show(cam.id, cam.mode === 'stream' ? 'snapshot' : 'stream'); },
      click: function () { camera.close(); return true; }
    };
    nav.pushScope(viewer, catcher);
    show(id, cam.mode);
    HA.app.setHints('camera');
  };

  function stopFeed() {
    if (!cam) return;
    clearInterval(cam.timer);
    cam.timer = null;
    cam.img.onerror = null;
    cam.img.removeAttribute('src'); // ends the MJPEG stream
  }

  function show(id, mode) {
    if (!cam) return;
    stopFeed();
    cam.id = id;
    cam.mode = mode;
    camera.id = id;
    U.setText(cam.title, M.name(id));
    U.setText(cam.modeEl, mode === 'stream' ? 'Live' : 'Snapshots');
    var s = hass.states[id];
    if (!s || M.unavailable(s) || !s.attributes.entity_picture) {
      U.setText(cam.modeEl, 'Unavailable');
      return;
    }
    if (mode === 'stream') {
      var url = U.absUrl(hass.haUrl(), s.attributes.entity_picture.replace('/api/camera_proxy/', '/api/camera_proxy_stream/'));
      cam.img.onerror = function () {
        // Some cameras can't stream MJPEG: fall back to snapshots.
        if (cam && cam.id === id && cam.mode === 'stream') show(id, 'snapshot');
      };
      cam.img.src = url;
    } else {
      var load = function () { if (cam && cam.id === id) C.loadInto(cam.img, C.entityImage(id, true), false); };
      load();
      cam.timer = setInterval(load, 1500);
    }
  }

  function step(delta) {
    var ids = cameraIds();
    if (ids.length < 2) return;
    var i = ids.indexOf(cam.id);
    var next = ids[(i + delta + ids.length) % ids.length];
    show(next, cam.mode);
  }

  camera.close = function () {
    if (!cam) return;
    stopFeed();
    cam = null;
    camera.id = null;
    var viewer = document.getElementById('viewer');
    viewer.hidden = true;
    nav.popScope(viewer);
    U.clear(viewer);
    HA.app.setHints();
  };
})(window);
