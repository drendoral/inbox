/* Inbox — UI */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var textEl = $('text'), listEl = $('list'), searchEl = $('search'), toastEl = $('toast');
  var settingsDlg = $('settings'), menuEl = $('menu'), menuBtn = $('menuBtn');
  var PAGE = 20;
  var limit = PAGE;
  var openId = null;
  var lastCount = null;
  var entries = [];

  var ICON_OK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13l5 5L20 6"/></svg>';
  var ICON_WAIT = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>';

  // ------------------------------------------------------------ helpers
  function toast(msg, ms) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toast.t);
    toast.t = setTimeout(function () { toastEl.classList.remove('show'); }, ms || 1800);
  }
  function focusBox() {
    if (settingsDlg.open) return;
    textEl.focus({ preventScroll: true });
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmtTime(d) {
    var h = d.getHours() % 12 || 12;
    return pad(h) + ':' + pad(d.getMinutes()) + (d.getHours() < 12 ? ' AM' : ' PM');
  }
  function fmtDate(d) {
    return 'On ' + DAYS[d.getDay()] + ', ' + pad(d.getDate()) + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
  }
  function el(tagName, cls, text) {
    var n = document.createElement(tagName);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  // ------------------------------------------------------------ list
  function render() {
    var q = searchEl.value.trim().toLowerCase();
    var shown = entries.filter(function (e) {
      if (e.status === 'delete') return false;
      var m = e.meaning && typeof e.meaning === 'object' ? ' ' + (e.meaning.fa || '') + ' ' + (e.meaning.en || '') : '';
      return !q || (e.text + ' ' + e.tag + m).toLowerCase().indexOf(q) !== -1;
    });
    listEl.textContent = '';
    shown.slice(0, limit).forEach(function (e) {
      var isOpen = e.key === openId;
      var li = el('li', 'entry' + (isOpen ? ' open' : ''));
      var main = el('button', 'entry-main');
      main.type = 'button';
      main.setAttribute('aria-expanded', String(isOpen));
      var txt = el('span', 'entry-text', e.text);
      txt.dir = 'auto';
      main.appendChild(txt);
      main.addEventListener('click', function () {
        openId = isOpen ? null : e.key;
        render();
      });
      li.appendChild(main);

      var meta = el('div', 'entry-meta');
      var st = el('span', 'state state-' + e.status);
      st.innerHTML = e.status === 'sent' ? ICON_OK + 'Sent'
        : ICON_WAIT + (e.status === 'sending' ? 'Sending…' : 'Waiting to send');
      if (e.ts) {
        var d = new Date(e.ts);
        meta.appendChild(st);
        meta.appendChild(el('span', null, fmtTime(d)));
        meta.appendChild(el('span', null, fmtDate(d)));
      } else {
        meta.appendChild(el('span', null, 'Older note in your doc'));
      }
      li.appendChild(meta);
      if (e.meaning) li.appendChild(renderMeaning(e.meaning));

      var extra = el('div', 'entry-extra');
      if (e.tag) extra.appendChild(el('span', 'tag', e.tag));
      if (e.id) {
        var armed = armedDelete === e.id;
        var del = el('button', 'del' + (armed ? ' del-armed' : ''), armed ? 'Tap again to delete' : 'Delete');
        del.type = 'button';
        del.addEventListener('click', function () { removeEntry(e); });
        extra.appendChild(del);
      } else {
        extra.appendChild(el('span', 'tag-note', 'Edit older notes in the doc itself'));
      }
      li.appendChild(extra);
      listEl.appendChild(li);
    });
    listEl.hidden = shown.length === 0;
    $('empty').hidden = shown.length > 0;
    $('empty').textContent = q ? 'No matches.' : 'Nothing yet. Your phrases will show up here.';
    $('more').hidden = shown.length <= limit;
    renderMenu();
  }

  function renderMeaning(m) {
    if (m === 'pending') {
      // A thin colour tape with a light sweeping across while Gemini works.
      var wait = el('div', 'meaning-loading');
      if (navigator.onLine) {
        var tape = el('div', 'tape');
        tape.appendChild(el('div', 'tape-light'));
        wait.appendChild(tape);
      }
      wait.appendChild(el('p', 'tape-text',
        navigator.onLine ? 'Finding the meaning…' : 'Meaning will come when you are online'));
      return wait;
    }
    var box = el('div', 'meaning');
    if (m === 'none') {
      box.classList.add('meaning-wait');
      box.textContent = 'Meaning not available';
    } else {
      if (m.fa) { var fa = el('p', 'meaning-fa', m.fa); fa.dir = 'rtl'; fa.lang = 'fa'; box.appendChild(fa); }
      if (m.en) box.appendChild(el('p', 'meaning-en', m.en));
      if (m.example) box.appendChild(el('p', 'meaning-ex', '“' + m.example + '”'));
    }
    return box;
  }

  /**
   * The list is the doc's own lines (same on every device), plus anything this
   * device hasn't got into the doc yet. Entries being deleted are hidden.
   */
  var unsentCount = 0;
  function reload() {
    return Promise.all([PI.allEntries(), PI.cachedDocList()]).then(function (r) {
      var local = r[0], doc = r[1];
      var deleting = {}, inDoc = {};
      local.forEach(function (e) { if (e.status === 'delete') deleting[e.id] = true; });
      doc.entries.forEach(function (d) { if (d.id) inDoc[d.id] = true; });

      var mine = local.filter(function (e) {
        return e.status !== 'delete' && !inDoc[e.id];
      });
      var fromDoc = doc.entries.slice().reverse().map(function (d, i) {
        return {
          id: d.id, key: d.id || 'line-' + i, text: d.text, tag: d.tag || '',
          ts: d.ts ? docTime(d.ts) : null, status: 'sent', meaning: d.meaning || null
        };
      }).filter(function (e) { return !(e.id && deleting[e.id]); });

      mine.forEach(function (e) { e.key = e.id; });
      entries = mine.concat(fromDoc);
      unsentCount = local.filter(function (e) { return e.status !== 'sent'; }).length;
      lastCount = doc.at ? doc.entries.length : lastCount;
      render();
    });
  }
  function docTime(s) { // "YYYY-MM-DD HH:MM" (Vancouver time, written by the script)
    var p = s.split(/[- :]/).map(Number);
    return new Date(p[0], p[1] - 1, p[2], p[3], p[4]).getTime();
  }

  /** Fetches the doc's list (every device sees the same), then redraws. */
  function refreshList() {
    if (!navigator.onLine) return reload();
    return PI.loadDocList().then(reload, reload);
  }

  function renderMenu() {
    var unsent = unsentCount;
    $('count').textContent = lastCount == null ? '…' : lastCount;
    $('toSend').hidden = !unsent;
    $('toSend').textContent = unsent + (unsent === 1 ? ' entry' : ' entries') + ' still on this device';
    $('sendNow').hidden = !unsent || !navigator.onLine;
    $('offline').hidden = navigator.onLine;
  }

  function refreshCount() { return refreshList(); }

  // ------------------------------------------------------------ menu
  function setMenu(open) {
    menuEl.hidden = !open;
    menuBtn.setAttribute('aria-expanded', String(open));
    if (open) refreshCount();
  }
  menuBtn.addEventListener('click', function (ev) { ev.stopPropagation(); setMenu(menuEl.hidden); });
  document.addEventListener('click', function (ev) {
    if (!menuEl.hidden && !menuEl.contains(ev.target)) setMenu(false);
  });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') setMenu(false); });
  $('sendNow').addEventListener('click', function () { setMenu(false); sync(true); });
  $('openSettings').addEventListener('click', function () { setMenu(false); openSettings(); });

  // ------------------------------------------------------------ sync
  var retryTimer = null;
  function sync(loud) {
    return PI.flush().then(function (r) {
      return refreshList().then(function () {
        if (loud) toast(r.pending ? 'Some entries are still waiting' : 'All sent');
        scheduleRetry(r.pending > 0);
      });
    }, function (err) {
      reload();
      scheduleRetry(true);
      if (err.message === 'unauthorized') toast('Token rejected. Check ☰ › Connection settings', 3500);
      else if (err.message === 'not_configured') openSettings();
      else if (loud) toast('Could not send right now. Will retry.');
    });
  }
  function scheduleRetry(needed) {
    clearTimeout(retryTimer);
    if (needed) retryTimer = setTimeout(sync, navigator.onLine ? 30000 : 120000);
  }
  function requestBackgroundSync() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.ready.then(function (reg) {
      if (reg.sync) return reg.sync.register('phrase-sync');
    }).catch(function () {});
  }

  // ------------------------------------------------------------ actions
  // The "?" button (or a leading "?" / Persian "؟") asks for the meaning.
  // It is on by default and switches back on after every post.
  var MEANING_SIGN = /^\s*[?؟]\s*/;
  var meaningBtn = $('meaningBtn');
  var meaningOn = true;

  function setMeaning(on) {
    meaningOn = on;
    meaningBtn.setAttribute('aria-pressed', String(on));
  }
  meaningBtn.addEventListener('click', function () { setMeaning(!meaningOn); focusBox(); });
  textEl.addEventListener('input', function () {
    if (MEANING_SIGN.test(textEl.value)) setMeaning(true);
    fitBox();
  });

  // The box grows with its text (CSS field-sizing). Show a scrollbar only
  // once it has reached its maximum height; Chrome otherwise shows one for a
  // 1px rounding difference.
  function fitBox() {
    requestAnimationFrame(function () {
      textEl.style.overflowY = textEl.scrollHeight > textEl.clientHeight + 4 ? 'auto' : 'hidden';
    });
  }

  function post() {
    stopListening();
    var raw = textEl.value.trim();
    var wantMeaning = meaningOn || MEANING_SIGN.test(raw);
    var text = raw.replace(MEANING_SIGN, '').trim();
    if (!text) { focusBox(); return; }
    textEl.value = '';
    setMeaning(true);
    fitBox();
    focusBox();
    PI.addEntry({ text: text, tag: guessTag(text), context: '', wantMeaning: wantMeaning }).then(function () {
      if (navigator.vibrate) navigator.vibrate(12);
      toast(navigator.onLine ? 'Posted' : 'Saved. Will send when online');
      requestBackgroundSync();
      openId = null;
      return reload().then(function () { sync(); });
    }).catch(function (err) {
      textEl.value = raw;
      setMeaning(wantMeaning);
      fitBox();
      toast('Could not save: ' + err.message, 3000);
    });
  }

  // Deleting takes two taps: "Delete", then "Tap again to delete" within a few
  // seconds. (A browser confirm() pop-up doesn't show inside the Android app.)
  var armedDelete = null, armTimer = null;
  function removeEntry(e) {
    if (armedDelete !== e.id) {
      armedDelete = e.id;
      clearTimeout(armTimer);
      armTimer = setTimeout(function () { armedDelete = null; render(); }, 4000);
      render();
      return;
    }
    armedDelete = null;
    clearTimeout(armTimer);
    openId = null;
    PI.deleteEntry(e.id).then(reload).then(function () {
      toast(navigator.onLine ? 'Deleted' : 'Will delete from the doc when online');
      requestBackgroundSync();
      return sync();
    });
  }

  $('composer').addEventListener('submit', function (ev) { ev.preventDefault(); post(); });
  textEl.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); post(); }
  });
  searchEl.addEventListener('input', function () { limit = PAGE; render(); });
  $('more').addEventListener('click', function () { limit += PAGE; render(); });

  // ------------------------------------------------------------ hold-to-talk
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var micBtn = $('mic');
  var holding = false, rec = null, pressedAt = 0, heardSomething = false;

  function setMicUi(on) {
    micBtn.classList.toggle('on', on);
    $('listening').hidden = !on;
  }

  function startSession() {
    // One recognition session per phrase; restarted while the button is held
    // (Android ends a session after a short pause).
    var base = textEl.value;
    if (base && !/\s$/.test(base)) base += ' ';
    rec = new SR();
    rec.lang = 'en-US';
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = function (ev) {
      var said = '';
      for (var i = 0; i < ev.results.length; i++) said += ev.results[i][0].transcript;
      said = said.trim();
      if (said) heardSomething = true;
      if (!base.trim() && said) said = said.charAt(0).toUpperCase() + said.slice(1);
      textEl.value = base + said;
      fitBox();
      textEl.scrollTop = textEl.scrollHeight;
    };
    rec.onerror = function (ev) {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        holding = false;
        toast(window.AndroidSpeech
          ? 'Microphone is blocked. Allow it in Settings › Apps › Inbox › Permissions.'
          : 'Microphone is blocked. Allow it in Chrome site settings.', 3500);
      } else if (ev.error === 'network') {
        holding = false;
        toast('Voice needs an internet connection.', 3000);
      } else if (ev.error === 'not-supported') {
        holding = false;
        toast('Voice typing is not available on this device.', 3000);
      }
    };
    rec.onend = function () {
      rec = null;
      if (holding) { try { startSession(); return; } catch (err) { holding = false; } }
      setMicUi(false);
      var len = textEl.value.length;
      textEl.setSelectionRange(len, len);
    };
    try { rec.start(); } catch (err) { rec = null; setMicUi(false); }
  }

  function stopListening() {
    holding = false;
    if (rec) { try { rec.stop(); } catch (err) { /* already stopped */ } }
  }

  if (!SR) {
    micBtn.addEventListener('click', function () {
      toast('Voice typing is not supported in this browser. Use Chrome.', 3000);
    });
  } else {
    micBtn.addEventListener('pointerdown', function (ev) {
      ev.preventDefault();
      if (holding) return;
      try { micBtn.setPointerCapture(ev.pointerId); } catch (err) { /* ignore */ }
      holding = true;
      heardSomething = false;
      pressedAt = Date.now();
      setMicUi(true);
      if (navigator.vibrate) navigator.vibrate(15);
      if (!rec) startSession();
    });
    var release = function () {
      if (!holding) return;
      stopListening();
      if (Date.now() - pressedAt < 400 && !heardSomething) toast('Hold the mic while you speak');
    };
    micBtn.addEventListener('pointerup', release);
    micBtn.addEventListener('pointercancel', release);
    micBtn.addEventListener('lostpointercapture', release);
    micBtn.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
  }

  // ------------------------------------------------------------ settings
  function openSettings() {
    if (settingsDlg.open) return;
    PI.getSettings().then(function (s) {
      $('setUrl').value = s.url;
      $('setToken').value = s.token;
      $('settingsMsg').textContent = '';
      $('settingsMsg').className = 'msg';
      $('cancelSettings').hidden = !(s.url && s.token);
      settingsDlg.showModal();
    });
  }
  $('cancelSettings').addEventListener('click', function () { settingsDlg.close(); focusBox(); });
  settingsDlg.addEventListener('cancel', function (ev) {
    if ($('cancelSettings').hidden) ev.preventDefault(); // must connect first
  });

  $('settingsForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var cfg = { url: $('setUrl').value.trim(), token: $('setToken').value.trim() };
    var msg = $('settingsMsg');
    if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(cfg.url)) {
      msg.className = 'msg err';
      msg.textContent = 'The URL should start with https://script.google.com/ and end with /exec';
      return;
    }
    msg.className = 'msg';
    msg.textContent = 'Testing connection…';
    $('saveSettings').disabled = true;
    PI.ping(cfg).then(function (r) {
      return PI.saveSettings(cfg).then(function () {
        msg.className = 'msg ok';
        msg.textContent = 'Connected to “' + r.doc + '”.';
        setTimeout(function () { settingsDlg.close(); focusBox(); }, 700);
        sync();
      });
    }, function (err) {
      msg.className = 'msg err';
      msg.textContent = err.message === 'unauthorized' ? 'Wrong token.'
        : 'Could not reach the script (' + err.message + '). Check the URL and that you are online.';
    }).then(function () { $('saveSettings').disabled = false; });
  });

  // ------------------------------------------------------------ online / offline
  function onNet() {
    renderMenu();
    if (navigator.onLine) sync();
  }
  window.addEventListener('online', onNet);
  window.addEventListener('offline', onNet);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') { focusBox(); reload(); sync(); }
    else stopListening();
  });
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', function (ev) {
      if (ev.data === 'synced') { refreshList(); }
    });
  }

  // ------------------------------------------------------------ share target
  function takeShared() {
    var params = new URLSearchParams(location.search);
    // The shared text is the phrase; the title (usually a page name) or the
    // link are only used when nothing else was shared.
    var shared = [params.get('text'), params.get('title'), params.get('url')]
      .map(function (s) { return (s || '').trim(); })
      .filter(Boolean)[0];
    if (shared) textEl.value = shared;
    fitBox();
    if (location.search) history.replaceState(null, '', location.pathname);
  }

  // ------------------------------------------------------------ start
  takeShared();
  focusBox();
  textEl.setSelectionRange(textEl.value.length, textEl.value.length);
  reload().then(function () {
    return PI.getSettings();
  }).then(function (s) {
    if (!s.url || !s.token) openSettings();
    else sync();
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
})();
