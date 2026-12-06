/* Inbox — UI */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var textEl = $('text'), searchEl = $('search'), toastEl = $('toast');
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
    if (settingsDlg.open || tab !== 'add') return;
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

  /** True when the text has Persian (Farsi) letters. */
  function isFarsi(s) {
    s = String(s || '');
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      if (c >= 0x0600 && c <= 0x06FF) return true;
    }
    return false;
  }

  // ------------------------------------------------------------ categories
  // History is grouped by the entry's tag. Entries written in Farsi get their
  // own group (their tag in the doc stays as it is). Old lines have no tag.
  var FARSI_CAT = 'Farsi → English', OLDER_CAT = 'Older notes';
  var CATS = ['Word for a thing', 'Work', FARSI_CAT, "Couldn't say"];
  var CAT_COLOR = { 'Word for a thing': '#4C8BF5', 'Work': '#E0703A' };
  CAT_COLOR[FARSI_CAT] = '#1E9E4A';
  var PEEK = 5;       // entries shown per group under "All"
  var filter = 'All';
  function catOf(e) {
    if (isFarsi(e.text)) return FARSI_CAT;
    return e.tag || OLDER_CAT;
  }

  // ------------------------------------------------------------ history
  function render() {
    var q = searchEl.value.trim().toLowerCase();
    var shown = entries.filter(function (e) {
      if (e.status === 'delete') return false;
      var m = e.meaning && typeof e.meaning === 'object' ? ' ' + (e.meaning.fa || '') + ' ' + (e.meaning.en || '') : '';
      return !q || (e.text + ' ' + e.tag + m).toLowerCase().indexOf(q) !== -1;
    });

    // categories in a fixed order, then any other tags, then old untagged lines
    var byCat = {}, order = CATS.slice();
    shown.forEach(function (e) {
      var c = catOf(e);
      (byCat[c] = byCat[c] || []).push(e);
      if (order.indexOf(c) === -1 && c !== OLDER_CAT) order.push(c);
    });
    order.push(OLDER_CAT);
    if (filter !== 'All' && !byCat[filter] && order.indexOf(filter) === -1) filter = 'All';

    var chips = $('chips');
    chips.textContent = '';
    ['All'].concat(order).forEach(function (name) {
      var n = name === 'All' ? shown.length : (byCat[name] || []).length;
      if (!n && name !== 'All' && name !== filter) return;
      var b = el('button', 'chip');
      b.type = 'button';
      b.setAttribute('aria-pressed', String(filter === name));
      b.appendChild(el('span', null, name));
      b.appendChild(el('b', null, String(n)));
      b.addEventListener('click', function () { filter = name; limit = PAGE; render(); scrollTo(0, 0); });
      chips.appendChild(b);
      if (filter === name && name !== 'All') {
        requestAnimationFrame(function () { b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
      }
    });

    var groupsEl = $('groups');
    groupsEl.textContent = '';
    var more = false;
    order.forEach(function (c) {
      var list = byCat[c];
      if (!list || (filter !== 'All' && filter !== c)) return;
      var cut = filter !== 'All' ? limit : q ? list.length : PEEK;
      var sec = el('section', 'group');
      var h = el('h2', 'group-head');
      var dot = el('span', 'dot');
      dot.style.background = CAT_COLOR[c] || 'var(--faint)';
      h.appendChild(dot);
      h.appendChild(el('span', null, c));
      h.appendChild(el('span', 'group-n', '· ' + list.length));
      sec.appendChild(h);
      var ul = el('ul', 'timeline');
      list.slice(0, cut).forEach(function (e) { ul.appendChild(renderEntry(e)); });
      sec.appendChild(ul);
      if (list.length > cut) {
        if (filter !== 'All') more = true;
        else {
          var all = el('button', 'see-all', 'Show all ' + list.length);
          all.type = 'button';
          all.addEventListener('click', function () { filter = c; limit = PAGE; render(); scrollTo(0, 0); });
          sec.appendChild(all);
        }
      }
      groupsEl.appendChild(sec);
    });

    $('empty').hidden = shown.length > 0;
    $('empty').textContent = q ? 'No matches.' : 'Nothing yet. Your phrases will show up here.';
    $('more').hidden = !more;
    renderLast();
    renderMenu();
  }

  function renderEntry(e) {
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
      if (e.meaning) li.appendChild(renderMeaning(e.meaning, isFarsi(e.text)));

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
      return li;
  }

  // ------------------------------------------------------------ last post (Add tab)
  // What you just posted, with its meaning or translation as it arrives, so
  // you don't have to switch tabs to read it.
  var lastId = null;
  function renderLast() {
    var box = $('lastPost');
    var e = lastId && entries.filter(function (x) { return x.id === lastId && x.status !== 'delete'; })[0];
    box.hidden = !e;
    box.textContent = '';
    if (!e) return;
    var cat = catOf(e);
    box.appendChild(el('p', 'last-head', 'Posted to ' + cat));
    var t = el('p', 'last-text', e.text);
    t.dir = 'auto';
    box.appendChild(t);
    if (e.meaning) box.appendChild(renderMeaning(e.meaning, isFarsi(e.text)));
    var go = el('button', 'last-go', 'See it in History →');
    go.type = 'button';
    box.appendChild(go);
  }
  // On the box, not the button: syncing redraws the button, which could swallow a tap.
  $('lastPost').addEventListener('click', function (ev) {
    if (!ev.target.closest('.last-go')) return;
    var e = entries.filter(function (x) { return x.id === lastId; })[0];
    if (!e) return;
    filter = catOf(e); limit = PAGE; openId = e.key;
    showTab('history');
  });

  // ------------------------------------------------------------ tabs
  var tab = 'add', unseen = 0;
  function showTab(name) {
    tab = name;
    var add = name === 'add';
    $('addPanel').hidden = !add;
    $('historyPanel').hidden = add;
    $('tabAdd').setAttribute('aria-selected', String(add));
    $('tabHistory').setAttribute('aria-selected', String(!add));
    if (!add) { unseen = 0; stopListening(); }
    renderBadge();
    render();
    scrollTo(0, 0);
    if (add) focusBox();
  }
  function renderBadge() {
    $('newBadge').hidden = !unseen;
    $('newBadge').textContent = unseen;
  }
  $('tabAdd').addEventListener('click', function () { showTab('add'); });
  $('tabHistory').addEventListener('click', function () { showTab('history'); });

  function renderMeaning(m, translating) {
    var word = translating ? 'Translation' : 'Meaning';
    if (m === 'pending') {
      // A thin colour tape with a light sweeping across while Gemini works.
      var wait = el('div', 'meaning-loading');
      if (navigator.onLine) {
        var tape = el('div', 'tape');
        tape.appendChild(el('div', 'tape-light'));
        wait.appendChild(tape);
      }
      wait.appendChild(el('p', 'tape-text',
        navigator.onLine ? (translating ? 'Translating to English…' : 'Finding the meaning…')
          : word + ' will come when you are online'));
      return wait;
    }
    var box = el('div', 'meaning');
    if (m === 'none') {
      box.classList.add('meaning-wait');
      box.textContent = word + ' not available';
    } else {
      if (m.fa) { var fa = el('p', 'meaning-fa', m.fa); fa.dir = 'rtl'; fa.lang = 'fa'; box.appendChild(fa); }
      // A translation (no Farsi part) shows its English as the main line.
      if (m.en) box.appendChild(el('p', m.fa ? 'meaning-en' : 'meaning-main', m.en));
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
    renderMe();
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
    syncBusy++; renderMe();
    return PI.flush().then(function (r) {
      return refreshList().then(function () {
        syncErr = navigator.onLine ? null : syncErr;
        if (navigator.onLine) lastSync = Date.now();
        if (loud) toast(r.pending ? 'Some entries are still waiting' : 'All sent');
        scheduleRetry(r.pending > 0);
      });
    }, function (err) {
      syncErr = navigator.onLine ? err.message : null;
      reload();
      scheduleRetry(true);
      if (err.message === 'unauthorized') toast('Token rejected. Check ☰ › Connection settings', 3500);
      else if (err.message === 'not_configured') openSettings();
      else if (loud) toast('Could not send right now. Will retry.');
    }).then(function () { syncBusy--; renderMe(); });
  }

  // ------------------------------------------------------------ you (picture + sync ring)
  // Your Google picture at the top right, as in Mind and Ledger. The ring
  // around it is the sync state: green synced, yellow spinning while syncing,
  // orange when entries are still on this device, red on a problem, grey when
  // not connected yet. Tap it to sync now.
  var syncBusy = 0, syncErr = null, lastSync = 0, configured = false;
  var meBtn = $('meBtn'), meRing = $('meRing'), mePhoto = $('mePhoto');

  function meState() {
    if (!configured) return 'off';
    if (syncBusy) return 'busy';
    if (syncErr) return 'err';
    if (unsentCount || !navigator.onLine) return 'wait';
    return lastSync ? 'ok' : 'off';
  }
  function meStatus(state) {
    if (state === 'off') return configured ? 'Tap to sync' : 'Not connected: tap to connect your Google Doc';
    if (state === 'busy') return 'Syncing…';
    if (state === 'err') return syncErr === 'unauthorized' ? 'Token rejected: check Connection settings' : 'Sync problem: tap to try again';
    if (state === 'wait') return navigator.onLine
      ? unsentCount + (unsentCount === 1 ? ' entry' : ' entries') + ' still on this device: tap to send'
      : 'Offline: entries will send later';
    var ago = Math.round((Date.now() - lastSync) / 60000);
    return 'Synced ' + (ago < 1 ? 'just now' : ago < 60 ? ago + ' min ago' : Math.round(ago / 60) + ' h ago') + '. Tap to sync now';
  }
  function renderMe() {
    var state = meState();
    meBtn.className = 'me-btn me-' + state;
    meRing.setAttribute('class', 'ring ' + (state === 'busy' ? 'spin' : 'turn'));
    var label = meStatus(state);
    meBtn.setAttribute('aria-label', label);
    meBtn.title = label;
  }
  function showMe(me) {
    if (!me || !me.photo) return;
    mePhoto.onload = function () { mePhoto.hidden = false; $('meInitial').hidden = true; };
    mePhoto.onerror = function () { mePhoto.hidden = true; $('meInitial').hidden = false; };
    mePhoto.src = me.photo;
  }
  function loadMe() {
    PI.cachedMe().then(function (me) {
      showMe(me);
      if (navigator.onLine && (!me || Date.now() - me.at > 864e5)) PI.loadMe().then(showMe, function () {});
    });
  }
  var noteTimer = null;
  function syncNote(text, bad) {
    var n = $('syncNote');
    n.textContent = text;
    n.className = 'sync-note' + (bad ? ' bad' : '');
    n.hidden = false;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(function () { n.hidden = true; }, bad ? 5000 : 2200);
  }
  meBtn.addEventListener('click', function (ev) {
    ev.stopPropagation();
    setMenu(false);
    if (!configured) { openSettings(); return; }
    if (syncBusy) return;
    if (!navigator.onLine) { syncNote('Offline: entries will send later', true); return; }
    sync().then(function () {
      var s = meState();
      if (s === 'err') syncNote(meStatus(s), true);
      else syncNote(s === 'wait' ? 'Some entries are still waiting' : '✓ Synced just now');
    });
  });
  setInterval(renderMe, 60000); // keeps "synced N min ago" fresh

  // ------------------------------------------------------------ pull down to refresh
  // Drag the page down from the very top: sends anything waiting, then reloads
  // the app (fresh code from GitHub too); it syncs again as it starts.
  var PULL_AT = 70;
  var pullEl = $('pull'), pullText = $('pullText');
  var pullFrom = null, pullDist = 0, pulling = false;
  function setPull(y, ready, busy) {
    if (y == null) { pullEl.hidden = true; pullEl.style.transform = ''; return; }
    pullEl.hidden = false;
    pullEl.className = 'pull' + (ready ? ' ready' : '') + (busy ? ' busy' : '');
    pullEl.style.transform = 'translate(-50%, ' + y + 'px) rotate(0)';
    pullEl.querySelector('svg').style.transform = busy ? '' : 'rotate(' + Math.round(y * 4) + 'deg)';
    pullText.textContent = busy ? 'Syncing…' : ready ? 'Release to refresh' : 'Pull to refresh';
  }
  function scrolledInside(target) {
    // a scrolled-down text box or list should scroll, not pull
    for (var n = target; n && n !== document.body; n = n.parentElement) {
      if (n.scrollTop > 0) return true;
    }
    return false;
  }
  window.addEventListener('touchstart', function (ev) {
    pullFrom = !pulling && ev.touches.length === 1 && window.scrollY <= 0 && !settingsDlg.open &&
      menuEl.hidden && !holding && !scrolledInside(ev.target)
      ? { x: ev.touches[0].clientX, y: ev.touches[0].clientY } : null;
    pullDist = 0;
  }, { passive: true });
  window.addEventListener('touchmove', function (ev) {
    if (!pullFrom) return;
    var dx = ev.touches[0].clientX - pullFrom.x, dy = ev.touches[0].clientY - pullFrom.y;
    if (!pullDist && (Math.abs(dx) > Math.abs(dy) || dy < 0 || window.scrollY > 0)) {
      if (Math.abs(dx) > 8 || Math.abs(dy) > 8) pullFrom = null;
      return;
    }
    pullDist = Math.max(0, dy) / 2;
    if (pullDist > 4) setPull(Math.min(pullDist, PULL_AT + 16), pullDist >= PULL_AT, false);
    else setPull(null);
  }, { passive: true });
  function pullEnd() {
    var go = !!pullFrom && pullDist >= PULL_AT;
    pullFrom = null; pullDist = 0;
    if (!go) { setPull(null); return; }
    pulling = true;
    setPull(PULL_AT, true, true);
    if (navigator.vibrate) navigator.vibrate(12);
    if (!navigator.onLine) {
      pulling = false; setPull(null);
      toast('You are offline. Entries will send later.', 2500);
      return;
    }
    // Keep what is typed in the box across the reload.
    try { sessionStorage.setItem('inbox-draft', textEl.value); } catch (err) { /* ignore */ }
    var done = function () { location.reload(); };
    (configured ? PI.flush() : Promise.resolve()).then(done, done);
  }
  window.addEventListener('touchend', pullEnd, { passive: true });
  window.addEventListener('touchcancel', pullEnd, { passive: true });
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
    showFaHint();
  });
  // Farsi is always translated, so say so while it is being typed.
  function showFaHint() {
    $('faHint').hidden = !isFarsi(textEl.value) || !$('listening').hidden;
  }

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
    var text = raw.replace(MEANING_SIGN, '').trim();
    // Anything written in Farsi is always translated to English.
    var wantMeaning = meaningOn || MEANING_SIGN.test(raw) || isFarsi(text);
    if (!text) { focusBox(); return; }
    textEl.value = '';
    setMeaning(true);
    fitBox();
    showFaHint();
    focusBox();
    PI.addEntry({ text: text, tag: guessTag(text), context: '', wantMeaning: wantMeaning }).then(function (e) {
      lastId = e.id;
      unseen++;
      renderBadge();
      if (navigator.vibrate) navigator.vibrate(12);
      toast(navigator.onLine ? 'Posted' : 'Saved. Will send when online');
      requestBackgroundSync();
      openId = null;
      return reload().then(function () { sync(); });
    }).catch(function (err) {
      textEl.value = raw;
      setMeaning(wantMeaning);
      fitBox();
      showFaHint();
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
    showFaHint();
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
        configured = true;
        sync();
        PI.loadMe().then(showMe, function () {});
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
    showFaHint();
    if (location.search) history.replaceState(null, '', location.pathname);
  }

  // ------------------------------------------------------------ start
  try {
    var draft = sessionStorage.getItem('inbox-draft');
    sessionStorage.removeItem('inbox-draft');
    if (draft && !textEl.value) textEl.value = draft;
  } catch (err) { /* ignore */ }
  takeShared();
  focusBox();
  textEl.setSelectionRange(textEl.value.length, textEl.value.length);
  reload().then(function () {
    return PI.getSettings();
  }).then(function (s) {
    configured = !!(s.url && s.token);
    renderMe();
    if (!configured) openSettings();
    else { loadMe(); sync(); }
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
})();
