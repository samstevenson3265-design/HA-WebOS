/*
 * Building blocks: entity tiles, room cards, buttons, sliders, toasts, charts.
 * Each live component has update() so state changes patch the page in place
 * (re-rendering would lose the remote's focus and be slow on a TV).
 */
(function (root) {
  'use strict';

  var HA = root.HA = root.HA || {};
  var U = HA.util;
  var I = HA.icons;
  var M = HA.model;
  var hass = HA.hass;
  var settings = HA.settings;
  var el = U.el;

  var C = HA.ui = {};

  // ---------------------------------------------------------------- toast

  C.toast = function (text, kind) {
    var box = document.getElementById('toasts');
    if (!box || !text) return;
    var t = el('div', { cls: 'toast ' + (kind || '') }, [el('span', { text: text })]);
    box.appendChild(t);
    while (box.children.length > 3) box.removeChild(box.firstChild);
    setTimeout(function () { t.classList.add('show'); }, 10);
    setTimeout(function () {
      t.classList.remove('show');
      setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 300);
    }, kind === 'error' ? 4200 : 2600);
  };

  // ---------------------------------------------------------------- images

  // HA camera/media URLs include a short-lived token; this builds a fresh one.
  C.entityImage = function (id, bust) {
    var s = hass.states[id];
    var pic = s && s.attributes.entity_picture;
    if (!pic) return '';
    var url = U.absUrl(hass.haUrl(), pic);
    if (bust) url += (url.indexOf('?') >= 0 ? '&' : '?') + '_t=' + Math.floor(Date.now() / 1000);
    return url;
  };

  // Loads an image off-screen, then swaps it in (no flashing on refresh).
  C.loadInto = function (target, url, asBackground) {
    if (!url) {
      if (asBackground) target.style.backgroundImage = '';
      else target.removeAttribute('src');
      return;
    }
    var img = new Image();
    img.onload = function () {
      if (asBackground) target.style.backgroundImage = 'url("' + url.replace(/"/g, '%22') + '")';
      else target.src = url;
      target.classList.add('loaded');
    };
    img.onerror = function () { target.classList.add('img-error'); };
    img.src = url;
  };

  // ---------------------------------------------------------------- tile

  var pendingIds = {};

  /* Marks a tile as "waiting for Home Assistant" until its state changes. */
  C.markPending = function (id) {
    pendingIds[id] = Date.now();
    var tiles = document.querySelectorAll('.tile[data-id="' + id.replace(/"/g, '') + '"]');
    for (var i = 0; i < tiles.length; i++) tiles[i].classList.add('pending');
    setTimeout(function () {
      if (pendingIds[id] && Date.now() - pendingIds[id] >= 3900) C.clearPending(id);
    }, 4000);
  };

  C.clearPending = function (id) {
    delete pendingIds[id];
    var tiles = document.querySelectorAll('.tile.pending[data-id="' + id.replace(/"/g, '') + '"]');
    for (var i = 0; i < tiles.length; i++) tiles[i].classList.remove('pending');
  };

  /*
   * opts.stripArea  drop the room name from the front of the entity name
   * opts.wide       camera-style 16:9 tile
   * opts.name       name to show instead of the entity's (from a dashboard card)
   * opts.icon       "mdi:..." icon to show instead
   * opts.key        navigation key (default "tile:<entity_id>")
   * opts.onOk / opts.onHold   replace the default OK / hold-OK actions
   */
  function Tile(id, opts) {
    var self = this;
    this.id = id;
    this.opts = opts || {};
    this.iconName = null;
    this.imageUrl = null;
    var root = el('div', { cls: 'tile focusable' + (this.opts.wide ? ' wide' : ''), data: { id: id, navkey: this.opts.key || 'tile:' + id } });
    root.innerHTML =
      '<div class="t-media"></div>' +
      '<div class="t-top"><div class="t-icon"></div><div class="t-value"></div></div>' +
      '<div class="t-bottom"><div class="t-name"></div><div class="t-state"></div></div>' +
      '<div class="t-bar"><i></i></div>' +
      '<div class="t-fav">' + I.svg('starFill') + '</div>';
    this.el = root;
    this.media = root.querySelector('.t-media');
    this.icon = root.querySelector('.t-icon');
    this.value = root.querySelector('.t-value');
    this.name = root.querySelector('.t-name');
    this.state = root.querySelector('.t-state');
    this.bar = root.querySelector('.t-bar i');
    root._nav = {
      ok: function () { if (self.opts.onOk) self.opts.onOk(); else HA.actions.primary(id); },
      longPress: function () { if (self.opts.onHold) self.opts.onHold(); else HA.actions.details(id); }
    };
    root._tile = this;
    this.update();
  }

  /* Change the name (e.g. once a dashboard template has been worked out). */
  Tile.prototype.setName = function (name) {
    this.opts.name = name;
    this.update();
  };

  Tile.prototype.update = function () {
    var id = this.id;
    var s = hass.states[id];
    var d = M.display(id);
    var colour = M.activeColour(id);
    var domain = M.domain(id);

    U.setText(this.name, this.opts.name || M.name(id, this.opts.stripArea));
    U.setText(this.value, d.value);
    U.setText(this.state, d.text);
    U.toggleClass(this.value, 'long', d.value.length > 7);

    var icon = (this.opts.icon && I.fromMdi(this.opts.icon)) || M.icon(id);
    if (icon !== this.iconName) {
      this.icon.innerHTML = I.svg(icon);
      this.iconName = icon;
    }

    U.toggleClass(this.el, 'on', !!colour);
    U.toggleClass(this.el, 'unavailable', M.unavailable(s));
    U.toggleClass(this.el, 'fav', settings.isFav(id));
    this.el.style.setProperty('--accent', colour || '');

    var pct = domain === 'light' ? M.brightnessPct(s) : domain === 'cover' && s && s.state !== 'closed' ? s.attributes.current_position : null;
    if (U.isNum(pct)) {
      this.bar.parentNode.style.display = '';
      this.bar.style.width = pct + '%';
    } else {
      this.bar.parentNode.style.display = 'none';
    }

    if (domain === 'camera') {
      this.el.classList.add('has-media');
      if (!this.imageUrl) this.refreshImage();
    } else if (domain === 'media_player') {
      var art = s && (s.state === 'playing' || s.state === 'paused') ? C.entityImage(id, false) : '';
      if (art !== this.imageUrl) {
        this.imageUrl = art;
        U.toggleClass(this.el, 'has-media', !!art);
        C.loadInto(this.media, art, true);
      }
    }

    if (pendingIds[id]) C.clearPending(id);
  };

  // Cameras: a fresh snapshot (views call this every few seconds).
  Tile.prototype.refreshImage = function () {
    if (M.domain(this.id) !== 'camera') return;
    var s = hass.states[this.id];
    if (!s || M.unavailable(s)) return;
    this.imageUrl = C.entityImage(this.id, true);
    C.loadInto(this.media, this.imageUrl, true);
  };

  C.Tile = Tile;

  // ---------------------------------------------------------------- action tile

  /*
   * A tile for a dashboard button that isn't tied to one device
   * (runs a script, sets a temperature, opens another view...).
   * opts: name, text, icon ("mdi:..."), key, onOk, onHold
   */
  function ActionTile(opts) {
    this.opts = opts;
    var root = el('div', { cls: 'tile action-tile focusable', data: { navkey: opts.key || '' } });
    root.innerHTML =
      '<div class="t-top"><div class="t-icon"></div><div class="t-value"></div></div>' +
      '<div class="t-bottom"><div class="t-name"></div><div class="t-state"></div></div>';
    this.el = root;
    this.nameEl = root.querySelector('.t-name');
    this.stateEl = root.querySelector('.t-state');
    root.querySelector('.t-icon').innerHTML = I.svg((opts.icon && I.fromMdi(opts.icon)) || 'button');
    root._nav = {
      ok: function () { if (opts.onOk) opts.onOk(); },
      longPress: opts.onHold ? function () { opts.onHold(); } : null
    };
    if (!opts.onHold) delete root._nav.longPress;
    this.setName(opts.name || '');
    this.setText(opts.text || '');
  }

  ActionTile.prototype.setName = function (t) { U.setText(this.nameEl, t); };
  ActionTile.prototype.setText = function (t) { U.setText(this.stateEl, t); };
  ActionTile.prototype.update = function () {};

  C.ActionTile = ActionTile;

  // ---------------------------------------------------------------- chip

  /*
   * A small pill (dashboard badges and chips): icon, optional name, state.
   * id may be null for a chip that only runs an action.
   * opts: name, icon, key, text (fixed text when there's no entity), onOk, onHold
   */
  function Chip(id, opts) {
    var self = this;
    this.id = id;
    this.opts = opts || {};
    this.iconName = null;
    var root = el('div', { cls: 'chip focusable', data: { navkey: this.opts.key || 'chip:' + id } });
    root.innerHTML = '<span class="c-icon"></span><span class="c-text"></span>';
    this.el = root;
    this.iconEl = root.querySelector('.c-icon');
    this.textEl = root.querySelector('.c-text');
    root._nav = {
      ok: function () {
        if (self.opts.onOk) self.opts.onOk();
        else if (id) HA.actions.primary(id);
      },
      longPress: function () {
        if (self.opts.onHold) self.opts.onHold();
        else if (id) HA.actions.details(id);
      }
    };
    root._tile = this;
    this.update();
  }

  Chip.prototype.setText = function (t) { this.opts.text = t; this.update(); };

  Chip.prototype.update = function () {
    var id = this.id;
    var text = this.opts.text || '';
    var icon = (this.opts.icon && I.fromMdi(this.opts.icon)) || (id ? M.icon(id) : 'dot');
    var colour = id ? M.activeColour(id) : null;
    if (id && hass.states[id]) {
      var d = M.display(id);
      var st = d.value || d.text;
      if (M.domain(id) === 'person' || M.domain(id) === 'device_tracker') st = this.opts.name ? st : M.name(id) + ' · ' + st;
      text = (this.opts.name ? this.opts.name + ' · ' : '') + st;
    }
    if (icon !== this.iconName) {
      this.iconEl.innerHTML = I.svg(icon);
      this.iconName = icon;
    }
    U.setText(this.textEl, text);
    U.toggleClass(this.el, 'on', !!colour);
    this.el.style.setProperty('--accent', colour || '');
  };

  C.Chip = Chip;

  // ---------------------------------------------------------------- text card

  /* A dashboard markdown card, shown as plain text. Focusable so the page can scroll to it. */
  C.textCard = function (title, key) {
    var card = el('div', { cls: 'text-card focusable', data: { navkey: key || '' } });
    if (title) card.appendChild(el('h3', { text: title }));
    var body = el('div', { cls: 'text-body' });
    card.appendChild(body);
    card._nav = {};
    card.setText = function (t) { U.setText(body, C.plainText(t)); };
    return card;
  };

  // Markdown/HTML from a card -> readable plain text.
  C.plainText = function (md) {
    return String(md || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<ha-icon[^>]*>(<\/ha-icon>)?/gi, '')
      .replace(/<[^>]+>/g, '')
      .replace(/^#{1,6}\s*/gm, '')
      .replace(/\*\*|__/g, '')
      .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1$2')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/^\s*[-*]\s+/gm, '• ')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  };

  // ---------------------------------------------------------------- room card

  function RoomCard(area) {
    var self = this;
    this.area = area;
    var root = el('div', { cls: 'room focusable', data: { navkey: 'room:' + (area.area_id || '_none') } });
    root.innerHTML =
      '<div class="r-icon">' + I.svg(area.area_id ? I.forArea(area) : 'list') + '</div>' +
      '<div class="r-temp"></div>' +
      '<div class="r-name"></div>' +
      '<div class="r-sum"></div>';
    this.el = root;
    this.temp = root.querySelector('.r-temp');
    this.sum = root.querySelector('.r-sum');
    U.setText(root.querySelector('.r-name'), area.name);
    root._nav = { ok: function () { HA.app.go('room', { area: self.area.area_id || '' }); } };
    this.update();
  }

  RoomCard.prototype.update = function () {
    var s = M.areaSummary(this.area.area_id || '');
    var bits = [];
    if (s.lights) bits.push(s.lightsOn ? s.lightsOn + (s.lightsOn === 1 ? ' light on' : ' lights on') : 'Lights off');
    if (s.playing) bits.push('Playing');
    if (s.heating) bits.push('Heating');
    if (!bits.length) bits.push(s.count + (s.count === 1 ? ' device' : ' devices'));
    U.setText(this.sum, bits.join(' · '));
    U.setText(this.temp, s.temp !== null ? M.fmtTemp(s.temp) : '');
    U.toggleClass(this.el, 'lit', s.lightsOn > 0);
    U.toggleClass(this.el, 'heating', s.heating);
  };

  C.RoomCard = RoomCard;

  // ---------------------------------------------------------------- controls

  /* A pill button. opts: label, icon, ok, cls, active, key */
  C.button = function (opts) {
    var b = el('div', { cls: 'btn focusable' + (opts.cls ? ' ' + opts.cls : '') + (opts.active ? ' active' : '') });
    if (opts.key) b.setAttribute('data-navkey', opts.key);
    var hasLabel = opts.label !== undefined && opts.label !== null;
    b.innerHTML = (opts.icon ? I.svg(opts.icon) : '') + (hasLabel ? '<span>' + U.escape(opts.label) + '</span>' : '');
    b._nav = { ok: function () { if (opts.ok) opts.ok(b); } };
    b.setLabel = function (text) {
      var span = b.querySelector('span');
      if (span) U.setText(span, text);
    };
    b.setActive = function (on) { U.toggleClass(b, 'active', !!on); };
    return b;
  };

  /* A row of buttons, one per option; the current one is highlighted. */
  C.options = function (opts) {
    // opts: options [{value, label, icon}], value, onSelect(value), key
    var wrap = el('div', { cls: 'options' + (opts.cls ? ' ' + opts.cls : '') });
    var buttons = opts.options.map(function (o) {
      var b = C.button({
        label: o.label,
        icon: o.icon,
        key: (opts.key || 'opt') + ':' + o.value,
        ok: function () {
          setValue(o.value);
          opts.onSelect(o.value);
        }
      });
      b._value = o.value;
      wrap.appendChild(b);
      return b;
    });
    function setValue(v) {
      buttons.forEach(function (b) { b.setActive(b._value === v); });
    }
    setValue(opts.value);
    wrap.setValue = setValue;
    return wrap;
  };

  /*
   * A slider driven by left/right. opts:
   *   label, min, max, step, value, format(v), colour, big
   *   onChange(v)   every change (local preview)
   *   onCommit(v)   after the remote goes quiet (debounced), sends to HA
   *   commitDelay   ms (default 350)
   */
  C.slider = function (opts) {
    var min = opts.min;
    var max = opts.max;
    var step = opts.step || 1;
    var value = U.isNum(opts.value) ? opts.value : min;
    var touched = 0;
    var format = opts.format || function (v) { return String(v); };

    var root = el('div', { cls: 'slider focusable' + (opts.big ? ' big' : '') });
    if (opts.key) root.setAttribute('data-navkey', opts.key);
    root.innerHTML =
      '<div class="s-head"><span class="s-label"></span><span class="s-value"></span></div>' +
      '<div class="s-row"><span class="s-arrow">' + I.svg('left') + '</span>' +
      '<div class="s-track"><div class="s-fill"></div><div class="s-knob"></div></div>' +
      '<span class="s-arrow">' + I.svg('right') + '</span></div>';
    U.setText(root.querySelector('.s-label'), opts.label || '');
    var valueEl = root.querySelector('.s-value');
    var fill = root.querySelector('.s-fill');
    var knob = root.querySelector('.s-knob');
    var track = root.querySelector('.s-track');
    if (opts.colour) root.style.setProperty('--accent', opts.colour);

    function render() {
      var pct = max > min ? (value - min) / (max - min) * 100 : 0;
      fill.style.width = pct + '%';
      knob.style.left = pct + '%';
      U.setText(valueEl, format(value));
    }

    var commit = U.debounce(function () {
      if (opts.onCommit) opts.onCommit(value);
    }, opts.commitDelay || 350);

    function setLocal(v) {
      v = U.clamp(U.snap(v, step, min), min, max);
      if (v === value) return;
      value = v;
      touched = Date.now();
      render();
      if (opts.onChange) opts.onChange(value);
      commit();
    }

    function nudge(dir) {
      // Hold the key to speed up.
      var r = HA.nav.repeat;
      var mult = r > 12 ? 5 : r > 5 ? 2 : 1;
      var bigStep = Math.max(step, U.snap((max - min) / 50, step, 0));
      setLocal(value + dir * (r > 5 ? bigStep * mult : step));
      return true;
    }

    root._nav = {
      left: function () { return nudge(-1); },
      right: function () { return nudge(1); },
      ok: function () { if (opts.onOk) opts.onOk(value); else commit.flush(); },
      click: function (e) {
        var r = track.getBoundingClientRect();
        if (e.clientX >= r.left - 20 && e.clientX <= r.right + 20) {
          setLocal(min + U.clamp((e.clientX - r.left) / r.width, 0, 1) * (max - min));
        } else {
          nudge(e.clientX < r.left ? -1 : 1);
        }
        return true;
      }
    };

    /* New value from Home Assistant: ignored briefly after the user moved it. */
    root.setValue = function (v) {
      if (!U.isNum(v)) return;
      if (Date.now() - touched < 2500) return;
      value = U.clamp(v, min, max);
      render();
    };
    root.setRange = function (lo, hi) {
      if (U.isNum(lo)) min = lo;
      if (U.isNum(hi)) max = hi;
      render();
    };
    root.setColour = function (c) { root.style.setProperty('--accent', c || ''); };
    root.getValue = function () { return value; };
    render();
    return root;
  };

  /* Settings row: label on the left, value on the right; OK runs action. */
  C.row = function (opts) {
    var r = el('div', { cls: 'row focusable' + (opts.cls ? ' ' + opts.cls : ''), data: opts.key ? { navkey: opts.key } : {} });
    r.innerHTML = (opts.icon ? '<span class="row-icon">' + I.svg(opts.icon) + '</span>' : '') +
      '<span class="row-label"></span><span class="row-value"></span>';
    U.setText(r.querySelector('.row-label'), opts.label);
    var valueEl = r.querySelector('.row-value');
    r.setValue = function (v) { U.setText(valueEl, v); };
    r.setValue(opts.value || '');
    r._nav = { ok: function () { if (opts.ok) opts.ok(r); } };
    return r;
  };

  C.section = function (title, content, actions) {
    var s = el('section', { cls: 'section' });
    if (title || actions) {
      var head = el('div', { cls: 'section-head' }, [el('h2', { text: title || '' })]);
      if (actions && actions.length) head.appendChild(el('div', { cls: 'section-actions' }, actions));
      s.appendChild(head);
    }
    s.appendChild(content);
    return s;
  };

  C.empty = function (icon, title, text) {
    return el('div', { cls: 'empty' }, [
      el('div', { cls: 'empty-icon', html: I.svg(icon) }),
      el('h3', { text: title }),
      text ? el('p', { text: text }) : null
    ]);
  };

  // ---------------------------------------------------------------- charts

  /* Line chart of numeric history: points [{t, v}] -> SVG string. */
  C.lineChart = function (points, opts) {
    opts = opts || {};
    var w = opts.width || 700;
    var h = opts.height || 220;
    var pad = 8;
    var nums = points.map(function (p) { return { t: p.t, v: U.toNum(p.v) }; }).filter(function (p) { return p.v !== null; });
    if (nums.length < 2) return null;
    var t0 = opts.start || nums[0].t;
    var t1 = opts.end || Date.now();
    var lo = Math.min.apply(null, nums.map(function (p) { return p.v; }));
    var hi = Math.max.apply(null, nums.map(function (p) { return p.v; }));
    if (hi - lo < 1e-9) { hi += 1; lo -= 1; }
    var range = hi - lo;
    lo -= range * 0.08;
    hi += range * 0.08;
    function x(t) { return pad + (w - 2 * pad) * U.clamp((t - t0) / (t1 - t0), 0, 1); }
    function y(v) { return pad + (h - 2 * pad) * (1 - (v - lo) / (hi - lo)); }
    // Step line: sensors hold their value until the next change.
    var d = 'M' + x(nums[0].t).toFixed(1) + ',' + y(nums[0].v).toFixed(1);
    for (var i = 1; i < nums.length; i++) {
      d += 'H' + x(nums[i].t).toFixed(1) + 'V' + y(nums[i].v).toFixed(1);
    }
    d += 'H' + x(t1).toFixed(1);
    var area = d + 'V' + (h - pad) + 'H' + x(nums[0].t).toFixed(1) + 'Z';
    return '<svg class="chart" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' +
      '<path class="chart-area" d="' + area + '"/>' +
      '<path class="chart-line" d="' + d + '" vector-effect="non-scaling-stroke"/></svg>';
  };

  /* On/off timeline (binary sensors): points [{t, v}] -> SVG string. */
  C.timeline = function (points, opts) {
    opts = opts || {};
    var w = opts.width || 700;
    var h = 56;
    if (!points.length) return null;
    var t0 = opts.start;
    var t1 = opts.end || Date.now();
    function x(t) { return (w * U.clamp((t - t0) / (t1 - t0), 0, 1)).toFixed(1); }
    var out = '';
    for (var i = 0; i < points.length; i++) {
      var p = points[i];
      var end = i + 1 < points.length ? points[i + 1].t : t1;
      var cls = p.v === 'on' ? 'tl-on' : p.v === 'unavailable' || p.v === 'unknown' ? 'tl-na' : 'tl-off';
      var x0 = Number(x(Math.max(p.t, t0)));
      var x1 = Number(x(end));
      if (x1 - x0 < 0.3) continue;
      out += '<rect class="' + cls + '" x="' + x0 + '" y="0" width="' + (x1 - x0).toFixed(1) + '" height="' + h + '"/>';
    }
    return '<svg class="timeline" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' + out + '</svg>';
  };
})(window);
