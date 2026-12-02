/*
 * Remote control navigation.
 *
 * Anything with class "focusable" can be reached with the arrow keys. The
 * nearest element in the pressed direction wins (nearest row/column first,
 * then the most aligned). Behaviour hangs off el._nav:
 *
 *   ok()          OK pressed (or clicked with the Magic Remote)
 *   longPress()   OK held (if set, ok() fires on release instead of press)
 *   left()/right()/up()/down()   return true to handle the key yourself
 *   click(event)  pointer click; return true to skip ok()
 *   focus()/blur()
 *
 * Containers with data-zone remember their last focused element, so going
 * left into the sidebar and back right returns to the same tile.
 * Overlays push a scope so focus can't leave them.
 */
(function (root) {
  'use strict';

  var HA = root.HA = root.HA || {};
  var U = HA.util;

  var KEY = {
    LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, OK: 13, BACK: 461, ESC: 27, BACKSPACE: 8,
    RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406,
    PLAY: 415, PAUSE: 19, STOP: 413, FF: 417, RW: 412, CH_UP: 33, CH_DOWN: 34
  };

  var LONG_PRESS_MS = 600;
  var BAND = 24;

  var nav = U.emitter({
    KEY: KEY,
    current: null,
    previous: null,
    scopes: [],
    keyHandler: null,
    repeat: 0
  });

  function call(el, name, arg) {
    var h = el && el._nav && el._nav[name];
    return h ? h(arg) : undefined;
  }

  function scope() {
    return nav.scopes.length ? nav.scopes[nav.scopes.length - 1].el : document.body;
  }

  function zoneOf(el) {
    return el && el.closest ? el.closest('[data-zone]') : null;
  }

  function candidates(container) {
    var list = container.querySelectorAll('.focusable');
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var el = list[i];
      if (el.classList.contains('disabled')) continue;
      if (U.isVisible(el)) out.push(el);
    }
    return out;
  }

  // ---------------------------------------------------------------- scroll

  function scrollIntoView(el) {
    var sc = el.closest ? el.closest('.scroller') : null;
    if (!sc) return;
    var r = el.getBoundingClientRect();
    var s = sc.getBoundingClientRect();
    var topInContent = r.top - s.top + sc.scrollTop;
    var target = sc.scrollTop;
    var topMargin = 110;   // room for a section heading above the row
    var bottomMargin = 70;
    if (topInContent < 260) target = 0;
    else if (r.top - topMargin < s.top) target = sc.scrollTop - (s.top - (r.top - topMargin));
    else if (r.bottom + bottomMargin > s.bottom) target = sc.scrollTop + (r.bottom + bottomMargin - s.bottom);
    target = Math.max(0, Math.round(target));
    if (Math.abs(target - sc.scrollTop) > 1) sc.scrollTop = target;
  }

  // ---------------------------------------------------------------- focus

  function setFocus(el, opts) {
    opts = opts || {};
    var prev = nav.current;
    if (prev === el) {
      if (el && opts.scroll !== false) scrollIntoView(el);
      return;
    }
    if (prev) {
      prev.classList.remove('focused');
      call(prev, 'blur');
    }
    nav.previous = prev;
    nav.current = el || null;
    if (!el) return;
    el.classList.add('focused');
    var z = zoneOf(el);
    if (z) z._navLast = el;
    if (opts.scroll !== false) scrollIntoView(el);
    call(el, 'focus');
    nav.emit('focus', el);
  }

  function preferred(container) {
    var def = container.querySelectorAll('.focusable.nav-default');
    for (var i = 0; i < def.length; i++) if (U.isVisible(def[i]) && !def[i].classList.contains('disabled')) return def[i];
    var all = candidates(container);
    return all[0] || null;
  }

  /* Focus the best element inside container (default: current scope). */
  nav.focusFirst = function (container) {
    container = container || scope();
    var el = preferred(container);
    setFocus(el);
    return el;
  };

  /* Focus an element; opts.scroll = false to leave scrolling alone. */
  nav.focus = function (el, opts) { setFocus(el, opts); };

  /* Focus by data-navkey within the current scope (after a re-render). */
  nav.focusKey = function (key, container) {
    if (!key) return false;
    container = container || scope();
    var list = container.querySelectorAll('[data-navkey]');
    for (var i = 0; i < list.length; i++) {
      if (list[i].getAttribute('data-navkey') === key && U.isVisible(list[i])) {
        setFocus(list[i]);
        return true;
      }
    }
    return false;
  };

  nav.currentKey = function () {
    return nav.current && nav.current.getAttribute ? nav.current.getAttribute('data-navkey') : null;
  };

  /* Make sure something sensible is focused (e.g. after the page re-rendered). */
  nav.ensure = function (fallbackContainer) {
    var cur = nav.current;
    if (cur && U.inDocument(cur) && U.isVisible(cur) && scope().contains(cur)) return;
    var key = cur && cur.getAttribute && cur.getAttribute('data-navkey');
    if (key && nav.focusKey(key)) return;
    nav.focusFirst(fallbackContainer && scope().contains(fallbackContainer) ? fallbackContainer : scope());
  };

  // ---------------------------------------------------------------- scopes

  nav.pushScope = function (el, focusEl) {
    nav.scopes.push({ el: el, restore: nav.current });
    if (focusEl) setFocus(focusEl); else nav.focusFirst(el);
  };

  nav.popScope = function (el) {
    for (var i = nav.scopes.length - 1; i >= 0; i--) {
      if (nav.scopes[i].el === el) {
        var restore = nav.scopes[i].restore;
        nav.scopes.splice(i, 1);
        if (nav.current && el.contains(nav.current)) setFocus(null);
        if (restore && U.inDocument(restore) && U.isVisible(restore) && scope().contains(restore)) setFocus(restore);
        else if (!(restore && restore.getAttribute && nav.focusKey(restore.getAttribute('data-navkey')))) nav.ensure();
        return;
      }
    }
  };

  nav.inScope = function (el) { return scope().contains(el); };

  // ---------------------------------------------------------------- moving

  function gap(a1, a2, b1, b2) {
    if (b2 > a1 && b1 < a2) return 0;
    return b1 >= a2 ? b1 - a2 : a1 - b2;
  }

  function pick(dir, a, list) {
    var acx = a.left + a.width / 2;
    var acy = a.top + a.height / 2;
    var found = [];
    list.forEach(function (el) {
      var b = el.getBoundingClientRect();
      var bcx = b.left + b.width / 2;
      var bcy = b.top + b.height / 2;
      var primary;
      var secondary;
      var off;
      if (dir === 'left') {
        if (!(bcx < acx - 1 && b.right < a.right - a.width / 2)) return;
        primary = Math.max(0, a.left - b.right);
        secondary = gap(a.top, a.bottom, b.top, b.bottom);
        off = Math.abs(bcy - acy);
      } else if (dir === 'right') {
        if (!(bcx > acx + 1 && b.left > a.left + a.width / 2)) return;
        primary = Math.max(0, b.left - a.right);
        secondary = gap(a.top, a.bottom, b.top, b.bottom);
        off = Math.abs(bcy - acy);
      } else if (dir === 'up') {
        if (!(bcy < acy - 1 && b.bottom < a.bottom - a.height / 2)) return;
        primary = Math.max(0, a.top - b.bottom);
        secondary = gap(a.left, a.right, b.left, b.right);
        // From something wide (a slider) into a row: start at the row's left.
        off = a.width > b.width * 1.6 ? Math.abs(b.left - a.left) : Math.abs(bcx - acx);
      } else {
        if (!(bcy > acy + 1 && b.top > a.top + a.height / 2)) return;
        primary = Math.max(0, b.top - a.bottom);
        secondary = gap(a.left, a.right, b.left, b.right);
        off = a.width > b.width * 1.6 ? Math.abs(b.left - a.left) : Math.abs(bcx - acx);
      }
      found.push({ el: el, primary: primary, secondary: secondary, off: off });
    });
    if (!found.length) return null;
    var minPrimary = Math.min.apply(null, found.map(function (f) { return f.primary; }));
    var band = found.filter(function (f) { return f.primary <= minPrimary + BAND; });
    // Up/down back past a wide slider returns to the button you came from.
    if (dir === 'up' || dir === 'down') {
      for (var i = 0; i < band.length; i++) if (band[i].el === nav.previous && band[i].secondary === 0) return band[i].el;
    }
    band.sort(function (x, y) { return (x.secondary - y.secondary) || (x.off - y.off); });
    return band[0].el;
  }

  nav.move = function (dir) {
    var cur = nav.current;
    var sc = scope();
    if (!cur || !U.inDocument(cur) || !sc.contains(cur) || !U.isVisible(cur)) {
      nav.ensure();
      return !!nav.current;
    }
    var list = candidates(sc).filter(function (el) { return el !== cur; });
    var rect = cur.getBoundingClientRect();
    var fromZone = zoneOf(cur);
    // Stay inside the sidebar / page; only left and right cross between them.
    var inZone = fromZone ? list.filter(function (el) { return fromZone.contains(el); }) : list;
    var best = pick(dir, rect, inZone);
    if (!best && fromZone && (dir === 'left' || dir === 'right')) {
      best = pick(dir, rect, list.filter(function (el) { return !fromZone.contains(el); }));
    }
    if (!best) {
      nav.emit('edge', dir);
      return false;
    }
    var toZone = zoneOf(best);
    if (toZone && toZone !== fromZone) {
      var last = toZone._navLast;
      if (last && last !== cur && U.inDocument(last) && U.isVisible(last) && toZone.contains(last) && !last.classList.contains('disabled')) {
        best = last;
      } else {
        var def = toZone.querySelector('.focusable.nav-default');
        if (def && U.isVisible(def)) best = def;
      }
    }
    setFocus(best);
    return true;
  };

  // ---------------------------------------------------------------- keys

  var okTarget = null;
  var okTimer = null;
  var lastKey = null;

  function cancelOk() {
    clearTimeout(okTimer);
    okTarget = null;
  }

  function isTyping() {
    var ae = document.activeElement;
    return !!ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA');
  }

  var DIRS = {};
  DIRS[KEY.LEFT] = 'left';
  DIRS[KEY.RIGHT] = 'right';
  DIRS[KEY.UP] = 'up';
  DIRS[KEY.DOWN] = 'down';

  function onKeyDown(e) {
    var k = e.keyCode;
    nav.repeat = (k === lastKey) ? nav.repeat + 1 : 0;
    lastKey = k;

    if (isTyping()) {
      var input = document.activeElement;
      if (k === KEY.OK) {
        e.preventDefault();
        input.blur();
        call(input, 'submit');
        return;
      }
      if (k === KEY.BACK || k === KEY.ESC) {
        e.preventDefault();
        input.blur();
        return;
      }
      if (k === KEY.UP || k === KEY.DOWN) {
        e.preventDefault();
        input.blur();
        nav.move(DIRS[k]);
        return;
      }
      return; // typing, left/right move the caret
    }

    if (nav.keyHandler && nav.keyHandler(k, e) === true) {
      e.preventDefault();
      return;
    }

    var cur = nav.current;
    if (DIRS[k]) {
      e.preventDefault();
      if (okTarget) return;
      if (cur && U.inDocument(cur) && call(cur, DIRS[k], e) === true) return;
      nav.move(DIRS[k]);
      return;
    }

    if (k === KEY.OK) {
      e.preventDefault();
      if (okTarget) return; // held: wait for keyup or the long-press timer
      if (!cur || !U.inDocument(cur)) { nav.ensure(); return; }
      if (cur.tagName === 'INPUT') {
        cur.focus();
        return;
      }
      if (nav.repeat > 0 || e.repeat) return; // key held down: act once
      if (cur._nav && cur._nav.longPress) {
        okTarget = cur;
        okTimer = setTimeout(function () {
          var t = okTarget;
          okTarget = null; // don't depend on keyup arriving
          if (!t) return;
          call(t, 'longPress');
        }, LONG_PRESS_MS);
        return;
      }
      call(cur, 'ok');
    }
  }

  function onKeyUp(e) {
    lastKey = null;
    nav.repeat = 0;
    if (e.keyCode !== KEY.OK || !okTarget) return;
    clearTimeout(okTimer);
    var t = okTarget;
    okTarget = null;
    if (t === nav.current && U.inDocument(t)) call(t, 'ok');
  }

  // ---------------------------------------------------------------- pointer

  var pressTimer = null;
  var pressFired = false;

  function focusableFrom(target) {
    var f = target && target.closest ? target.closest('.focusable') : null;
    return f && nav.inScope(f) && !f.classList.contains('disabled') ? f : null;
  }

  function onMouseOver(e) {
    var f = focusableFrom(e.target);
    if (f && f !== nav.current) setFocus(f, { scroll: false });
  }

  function onMouseDown(e) {
    var f = focusableFrom(e.target);
    pressFired = false;
    clearTimeout(pressTimer);
    if (f && f._nav && f._nav.longPress) {
      pressTimer = setTimeout(function () {
        pressFired = true;
        call(f, 'longPress');
      }, LONG_PRESS_MS);
    }
  }

  function onMouseUp() { clearTimeout(pressTimer); }

  function onClick(e) {
    var f = focusableFrom(e.target);
    if (!f) return;
    if (pressFired) { pressFired = false; e.preventDefault(); return; }
    setFocus(f, { scroll: false });
    if (f.tagName === 'INPUT') { f.focus(); return; }
    if (call(f, 'click', e) === true) return;
    call(f, 'ok');
  }

  nav.init = function () {
    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('keyup', onKeyUp, true);
    document.addEventListener('mouseover', onMouseOver);
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('mouseup', onMouseUp);
    document.addEventListener('click', onClick);
    root.addEventListener('blur', cancelOk);
  };

  nav.cancelOk = cancelOk;

  HA.nav = nav;
})(window);
