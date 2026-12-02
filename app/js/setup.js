/*
 * First-run setup: connect the TV to Home Assistant.
 *
 * Three ways in:
 *   1. Phone: scan the QR code, sign in on the phone (needs the app's service)
 *   2. Remote: type the address, then a username/password (needs the service)
 *      or a long-lived access token
 *   3. Launch parameters {haUrl, token} (from Home Assistant or SSH; see README)
 *
 * Username/password sign-ins are swapped for a long-lived token straight
 * away, so the TV never stores the password and never needs to refresh.
 */
(function (root) {
  'use strict';

  var HA = root.HA = root.HA || {};
  var U = HA.util;
  var I = HA.icons;
  var C = HA.ui;
  var settings = HA.settings;
  var platform = HA.platform;
  var nav = HA.nav;
  var el = U.el;

  var setup = HA.setup = {};
  var state = null;

  function screen() { return document.getElementById('screen'); }

  function stamp() {
    var d = new Date();
    return d.getFullYear() + '-' + U.pad2(d.getMonth() + 1) + '-' + U.pad2(d.getDate()) + ' ' + U.pad2(d.getHours()) + ':' + U.pad2(d.getMinutes());
  }

  /*
   * Turns a short-lived access token (from a sign-in) into a long-lived one,
   * then removes the short-lived login from the user's token list.
   */
  setup.longLived = function (haUrl, accessToken) {
    var s1 = new HA.Socket(haUrl, accessToken);
    var userName = '';
    return s1.connect().then(function () {
      return s1.send({ type: 'auth/current_user' }).then(function (u) { userName = (u && u.name) || ''; }, function () {});
    }).then(function () {
      return s1.send({ type: 'auth/long_lived_access_token', client_name: 'HA Home on TV (' + stamp() + ')', lifespan: 3650 });
    }).then(function (llat) {
      if (!llat || typeof llat !== 'string') throw { message: 'Home Assistant didn\'t return a token' };
      return s1.send({ type: 'auth/refresh_tokens' }).then(function (list) {
        var cur = (list || []).filter(function (t) { return t.is_current; })[0];
        return { llat: llat, oldId: cur && cur.type === 'normal' ? cur.id : null };
      }, function () { return { llat: llat, oldId: null }; });
    }).then(function (r) {
      s1.close();
      if (!r.oldId) return { token: r.llat, name: userName };
      var s2 = new HA.Socket(haUrl, r.llat);
      return s2.connect().then(function () {
        return s2.send({ type: 'auth/delete_refresh_token', refresh_token_id: r.oldId });
      }).then(function () { s2.close(); return { token: r.llat, name: userName }; },
        function () { s2.close(); return { token: r.llat, name: userName }; });
    }, function (err) {
      s1.close();
      throw err;
    });
  };

  /* Checks a token works; resolves with the user's name. */
  setup.test = function (haUrl, token) {
    var s = new HA.Socket(haUrl, token);
    return s.connect().then(function () {
      return s.send({ type: 'auth/current_user' }).then(function (u) { s.close(); return (u && u.name) || ''; },
        function () { s.close(); return ''; });
    }, function (err) { s.close(); throw err; });
  };

  function explain(err) {
    if (!err) return 'Something went wrong';
    if (err.code === 'auth_invalid') return 'Home Assistant rejected that token. Make a new long-lived token and try again.';
    if (err.code === 'network' || err.code === 'timeout') {
      return 'Couldn\'t reach Home Assistant at that address. Check it from the TV\'s network (usually http://IP:8123).';
    }
    return err.message || err.errorText || 'Something went wrong';
  }

  /* Saves working details and starts the app. */
  function finish(haUrl, token, name, fromPhone) {
    settings.set('haUrl', haUrl);
    settings.set('token', token);
    if (fromPhone) platform.luna('pairResult', { ok: true, name: name || '' });
    C.toast(name ? 'Connected. Hello ' + name.split(' ')[0] + '!' : 'Connected to Home Assistant');
    setup.close();
    HA.app.start();
  }

  /* Credentials from any source: phone, TV form or launch parameters. */
  setup.useCredentials = function (haUrl, token, longLived, fromPhone) {
    haUrl = U.normaliseUrl(haUrl);
    if (!haUrl || !token) return;
    setBusy(true, fromPhone ? 'Details received from your phone. Connecting…' : 'Connecting…');
    var p = longLived
      ? setup.test(haUrl, token).then(function (name) { return { token: token, name: name }; })
      : setup.longLived(haUrl, token);
    p.then(function (r) {
      finish(haUrl, r.token, r.name, fromPhone);
    }, function (err) {
      var msg = explain(err);
      if (fromPhone) platform.luna('pairResult', { ok: false, message: msg });
      setBusy(false);
      showError(msg);
    });
  };

  // ---------------------------------------------------------------- screen

  function setBusy(busy, text) {
    if (!state) return;
    state.busy = busy;
    U.toggleClass(state.root, 'busy', busy);
    if (text) setStatus(text, 'info');
  }

  function setStatus(text, kind) {
    if (!state) return;
    state.status.className = 'su-status ' + (kind || '');
    U.setText(state.status, text || '');
  }

  function showError(text) { setStatus(text, 'error'); }

  function field(label, input) {
    return el('label', { cls: 'su-field' }, [el('span', { text: label }), input]);
  }

  function input(type, placeholder, key, value) {
    var i = el('input', {
      cls: 'focusable', data: { navkey: key },
      attrs: { type: type, placeholder: placeholder, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' }
    });
    if (value) i.value = value;
    return i;
  }

  setup.isOpen = function () { return !!state; };

  /*
   * opts.error         message to show (e.g. token rejected)
   * opts.fromSettings  Back returns to the app instead of leaving it
   */
  setup.open = function (opts) {
    opts = opts || {};
    if (state) setup.close();
    if (HA.detail.isOpen()) HA.detail.close(true);
    var scr = screen();
    U.clear(scr);
    var service = platform.hasLuna();
    var mode = service ? 'login' : 'token';

    var urlIn = input('url', 'http://192.168.0.10:8123', 'su:url', settings.get('haUrl'));
    var userIn = input('text', 'Username', 'su:user');
    var passIn = input('password', 'Password', 'su:pass');
    var codeIn = input('text', '6-digit code', 'su:code');
    var tokenIn = input('text', 'Paste or type the token', 'su:token');
    var status = el('div', { cls: 'su-status' });
    var flowId = null;

    var loginPane = el('div', { cls: 'su-pane' }, [field('Username', userIn), field('Password', passIn)]);
    var mfaPane = el('div', { cls: 'su-pane', attrs: { hidden: '' } }, [field('2-factor code', codeIn)]);
    var tokenPane = el('div', { cls: 'su-pane', attrs: { hidden: '' } }, [
      field('Long-lived access token', tokenIn),
      el('p', { cls: 'su-note', text: 'In Home Assistant: your profile → Security → Long-lived access tokens → Create token.' })
    ]);

    var go = C.button({ icon: 'check', label: service ? 'Sign in' : 'Connect', key: 'su:go', cls: 'primary', ok: submit });

    function setMode(m) {
      mode = m;
      flowId = null;
      loginPane.hidden = m !== 'login';
      tokenPane.hidden = m !== 'token';
      mfaPane.hidden = true;
      go.setLabel(m === 'login' ? 'Sign in' : 'Connect');
      if (modeOpts) modeOpts.setValue(m);
      setStatus('');
    }

    var modeOpts = null;
    if (service) {
      modeOpts = C.options({
        key: 'su:mode', cls: 'su-modes',
        options: [{ value: 'login', label: 'Username & password' }, { value: 'token', label: 'Access token' }],
        value: mode,
        onSelect: setMode
      });
    }

    function submit() {
      if (state.busy) return;
      var haUrl = U.normaliseUrl(urlIn.value);
      if (!haUrl) { showError('Enter your Home Assistant address first.'); nav.focus(urlIn); return; }
      urlIn.value = haUrl;
      if (mode === 'token') {
        var t = tokenIn.value.replace(/\s+/g, '');
        if (t.length < 20) { showError('Enter a long-lived access token.'); nav.focus(tokenIn); return; }
        setup.useCredentials(haUrl, t, true, false);
        return;
      }
      var params;
      if (flowId) {
        params = { haUrl: haUrl, flowId: flowId, code: codeIn.value.trim() };
        if (!params.code) { showError('Enter the code from your authenticator app.'); return; }
      } else {
        params = { haUrl: haUrl, username: userIn.value.trim(), password: passIn.value };
        if (!params.username || !params.password) { showError('Enter your username and password.'); return; }
      }
      setBusy(true, 'Signing in…');
      platform.luna('login', params, function (res) {
        if (!state) return;
        setBusy(false);
        if (!res.returnValue) { showError(res.errorText || 'Sign-in failed'); return; }
        if (res.mfa) {
          flowId = res.flowId;
          loginPane.hidden = true;
          mfaPane.hidden = false;
          codeIn.value = '';
          nav.focus(codeIn);
          setStatus(res.errorText || 'Enter the code from your authenticator app.', res.errorText ? 'error' : 'info');
          return;
        }
        passIn.value = '';
        setup.useCredentials(haUrl, res.accessToken, false, false);
      });
    }

    [urlIn, userIn, passIn, codeIn, tokenIn].forEach(function (i) {
      i._nav = { submit: function () {
        if (i === urlIn) nav.focus(mode === 'login' ? userIn : tokenIn);
        else if (i === userIn) nav.focus(passIn);
        else submit();
      } };
    });

    // Left card: phone
    var qrBox = el('div', { cls: 'su-qr' }, [el('div', { cls: 'muted', text: service ? 'Starting…' : '' })]);
    var phoneUrl = el('div', { cls: 'su-url' });
    var phoneCard = el('section', { cls: 'su-card' }, [
      el('h2', { html: I.svg('phone') + '<span>Use your phone</span>' }),
      el('p', { text: 'Scan the code with your phone camera, then sign in there. It\'s the easiest way.' }),
      qrBox, phoneUrl
    ]);
    if (!service) {
      U.clear(qrBox);
      qrBox.appendChild(el('p', { cls: 'muted', text: 'Phone setup works when the app is installed on the TV.' }));
    }

    var remoteCard = el('section', { cls: 'su-card' }, [
      el('h2', { html: I.svg('remote') + '<span>Use the remote</span>' }),
      field('Home Assistant address', urlIn),
      modeOpts, loginPane, mfaPane, tokenPane,
      el('div', { cls: 'btn-row' }, [go]),
      status
    ]);

    var rootEl = el('div', { cls: 'setup' }, [
      el('div', { cls: 'su-head' }, [
        el('div', { cls: 'brand-mark', html: I.svg('home') }),
        el('div', {}, [el('h1', { text: 'Connect to Home Assistant' }),
          el('p', { text: 'You only need to do this once. Press OK on a box to type.' })])
      ]),
      el('div', { cls: 'su-cards' }, [phoneCard, remoteCard]),
      el('p', { cls: 'su-foot', text: 'Other ways (from Home Assistant or over SSH) are in the README on GitHub.' })
    ]);
    scr.appendChild(rootEl);
    scr.hidden = false;
    document.body.classList.add('screen-open');

    state = { root: rootEl, status: status, busy: false, fromSettings: !!opts.fromSettings, sub: null };
    setMode(mode);
    if (opts.error) showError(opts.error);

    nav.pushScope(scr, settings.get('haUrl') ? (service ? userIn : tokenIn) : urlIn);
    HA.app.setHints('setup');

    if (service) {
      state.sub = platform.luna('pairing', { subscribe: true, haUrl: settings.get('haUrl') || '' }, function (res) {
        if (!state) return;
        if (res.returnValue === false) {
          U.clear(qrBox);
          qrBox.appendChild(el('p', { cls: 'muted', text: 'Phone setup isn\'t available: ' + (res.errorText || 'service not running') }));
          return;
        }
        if (res.type === 'info') {
          U.clear(qrBox);
          if (res.url) {
            qrBox.innerHTML = root.QR ? root.QR.svg(res.url, 6) : '';
            U.setText(phoneUrl, res.shortUrl + '  ·  code ' + res.key);
          } else {
            qrBox.appendChild(el('p', { cls: 'muted', text: res.error || 'The TV doesn\'t seem to be on a network.' }));
          }
        } else if (res.type === 'credentials') {
          if (res.haUrl) urlIn.value = res.haUrl;
          setup.useCredentials(res.haUrl, res.accessToken, !!res.longLived, true);
        }
      }, true);
    }
  };

  setup.close = function () {
    if (!state) return;
    if (state.sub) state.sub.cancel();
    state = null;
    var scr = screen();
    nav.popScope(scr);
    scr.hidden = true;
    U.clear(scr);
    document.body.classList.remove('screen-open');
    HA.app.setHints();
  };

  /* BACK on the setup screen. */
  setup.back = function () {
    if (state && state.fromSettings && settings.hasCredentials()) {
      setup.close();
      return;
    }
    platform.exit();
  };
})(window);
