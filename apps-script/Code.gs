/**
 * Inbox — Google Apps Script backend.
 *
 * Paste this into the Apps Script editor of the doc "daily in doc 001"
 * (Extensions > Apps Script), then run `setup` once. See SETUP.md.
 *
 * What it does for the app:
 *   add    — append ONE paragraph:  <text> [<tag>] [<context>] [YYYY-MM-DD HH:MM] ⟨<id>⟩
 *            (with "meaning", <context> is  Farsi — English explanation — e.g. example)
 *   delete — remove the paragraph with that ⟨id⟩ (when you delete it in the app)
 *   list   — the doc's lines, so every device shows the same list as the doc
 *   count  — how many non-empty lines are in the doc
 *   me     — your Google picture and email, for the round picture at the top
 */

var CONFIG = {
  TIMEZONE: 'America/Vancouver',
  DEFAULT_TAG: "Couldn't say",
  MAX_TEXT: 5000,
  GEMINI_MODEL: 'gemini-2.5-flash' // can be overridden with the script property GEMINI_MODEL
};

// ---------------------------------------------------------------- setup

/** Run this ONCE from the editor. Remembers the doc and creates your token. */
function setup() {
  var props = PropertiesService.getScriptProperties();
  props.setProperty('DOC_ID', DocumentApp.getActiveDocument().getId());

  var token = props.getProperty('TOKEN');
  if (!token) {
    token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
    props.setProperty('TOKEN', token);
  }

  Logger.log('Setup done. Writing to doc: "%s"', getDoc_().getName());
  Logger.log('YOUR TOKEN (copy this into the app):  %s', token);
}

/** Run if you ever need to see the token again. */
function showToken() {
  Logger.log('YOUR TOKEN:  %s', PropertiesService.getScriptProperties().getProperty('TOKEN'));
}

/** Run if you think the token leaked. You must then update it in the app. */
function resetToken() {
  PropertiesService.getScriptProperties().deleteProperty('TOKEN');
  setup();
}

// ---------------------------------------------------------------- web app

function doGet(e) {
  return handle_((e && e.parameter) || {});
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: 'bad_json' });
  }
  return handle_(body);
}

function handle_(req) {
  var token = PropertiesService.getScriptProperties().getProperty('TOKEN');
  if (!token || !req || String(req.token || '') !== token) {
    return json_({ ok: false, error: 'unauthorized' });
  }
  try {
    switch (req.action) {
      case 'count':  return json_({ ok: true, count: countEntries_() });
      case 'list':   return json_({ ok: true, entries: listEntries_() });
      case 'add':    return json_(addEntry_(req));
      case 'delete': return json_(deleteById_(req.id));
      case 'ping':   return json_({ ok: true, doc: getDoc_().getName() });
      case 'me':     return json_(me_());
      default:       return json_({ ok: false, error: 'unknown_action' });
    }
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ---------------------------------------------------------------- you

/**
 * Your Google profile picture and email (Drive tells them; the permission is
 * "see your Drive files' names", nothing more). Kept for 6 hours.
 */
function me_() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('me');
  if (hit) return JSON.parse(hit);
  var res = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/about?fields=user(photoLink,emailAddress,displayName)', {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) return { ok: false, error: 'me_' + res.getResponseCode() };
  var u = JSON.parse(res.getContentText()).user || {};
  var out = { ok: true, photo: u.photoLink || '', email: u.emailAddress || '', name: u.displayName || '' };
  cache.put('me', JSON.stringify(out), 6 * 3600);
  return out;
}

/** Run once from the editor after updating the code: allows the new permission and shows what the app will get. */
function testMe() {
  CacheService.getScriptCache().remove('me');
  Logger.log(JSON.stringify(me_()));
}

// ---------------------------------------------------------------- entries

function addEntry_(req) {
  var id = cleanId_(req.id);
  if (!id) return { ok: false, error: 'missing_id' };
  var text = oneLine_(req.text).slice(0, CONFIG.MAX_TEXT);
  if (!text) return { ok: false, error: 'empty_text' };
  var tag = oneLine_(req.tag) || CONFIG.DEFAULT_TAG;
  var context = oneLine_(req.context);

  // Entries sent with "meaning" get the Farsi, a short English explanation and
  // an example from Gemini, all stored in the [context] part of the line so
  // every device (and the English project) can see them.
  var meaning = null, meaningError = null;
  if (req.meaning) {
    try {
      meaning = lookupMeaning_(text);
      if (!context && meaning) context = formatMeaning_(meaning);
    } catch (err) {
      meaningError = String(err && err.message || err);
    }
  }
  var when = req.ts ? new Date(Number(req.ts)) : new Date();
  if (isNaN(when.getTime())) when = new Date();
  var stamp = Utilities.formatDate(when, CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm');

  var line = text + ' [' + tag + '] [' + context + '] [' + stamp + '] ⟨' + id + '⟩';

  return withLock_(function () {
    var body = getDoc_().getBody();
    // Idempotent: the app may retry after a lost response.
    if (findParagraphsWithId_(body, id).length) return { ok: true, id: id, duplicate: true };

    var n = body.getNumChildren();
    var last = n ? body.getChild(n - 1) : null;
    var para;
    if (last && last.getType() === DocumentApp.ElementType.PARAGRAPH && isBlank_(last.asParagraph())) {
      para = last.asParagraph().setText(line); // reuse the empty last line
    } else {
      para = body.appendParagraph(line);
    }
    para.setHeading(DocumentApp.ParagraphHeading.NORMAL);
    var res = { ok: true, id: id };
    if (meaning) res.meaning = meaning;
    if (meaningError) res.meaning_error = meaningError;
    return res;
  });
}

// ---------------------------------------------------------------- meanings (Gemini)

/**
 * Asks Google's Gemini AI what an English word, slang or sentence means.
 * Needs a free key saved as the script property GEMINI_KEY (see SETUP.md).
 * Returns { fa: Farsi meaning, en: simple English explanation, example }.
 */
function lookupMeaning_(text) {
  var props = PropertiesService.getScriptProperties();
  var key = props.getProperty('GEMINI_KEY');
  if (!key) throw new Error('no_gemini_key');
  var model = props.getProperty('GEMINI_MODEL') || CONFIG.GEMINI_MODEL;
  var prompt = meaningPrompt_(text);

  var res = callGemini_(key, model, prompt);
  // 404: Google retired the model. 429: its free quota is used up (or was
  // removed). Either way, try the other current "flash" models, newest first,
  // and remember the one that answers.
  var code = res.getResponseCode();
  if (code === 404 || code === 429) {
    var tried = {}; tried[model] = true;
    var candidates = flashModels_(key).filter(function (m) { return !tried[m]; }).slice(0, 4);
    for (var i = 0; i < candidates.length && (code === 404 || code === 429); i++) {
      res = callGemini_(key, candidates[i], prompt);
      code = res.getResponseCode();
      if (code === 200) props.setProperty('GEMINI_MODEL', candidates[i]);
    }
  }
  if (code !== 200) {
    var why = '';
    try { why = JSON.parse(res.getContentText()).error.message; } catch (err) { why = ''; }
    throw new Error('gemini_' + code + (why ? ': ' + oneLine_(why).slice(0, 300) : ''));
  }
  return parseMeaningReply_(res);
}

/** True when the text is written in Persian (Farsi) letters. */
function isFarsi_(text) {
  text = String(text || '');
  for (var i = 0; i < text.length; i++) {
    var c = text.charCodeAt(i);
    if (c >= 0x0600 && c <= 0x06FF) return true;
  }
  return false;
}

function meaningPrompt_(text) {
  // Written in Farsi: the user wants to know how to say it in English.
  if (isFarsi_(text)) {
    return 'A Persian (Farsi) speaker living in Canada wants to say this in English:\n' +
      '"' + text + '"\n\n' +
      'Reply with JSON only, with these fields:\n' +
      '"fa": an empty string.\n' +
      '"en": the natural English a Canadian would actually say (not a word-for-word translation). ' +
      'If there is also a common casual way, add it after " / ".\n' +
      '"example": one natural example sentence using it.';
  }
  return 'A Persian (Farsi) speaker living in Canada heard or read this English and does not understand it:\n' +
    '"' + text + '"\n\n' +
    'Reply with JSON only, with these fields:\n' +
    '"fa": the meaning in natural Farsi, short (a few words, or one short sentence for a full sentence).\n' +
    '"en": a simple English explanation of what it means and when people say it (max 25 words).\n' +
    '"example": one natural example sentence a Canadian would say.\n' +
    'If it is slang or an idiom, explain the real meaning, not the literal words.';
}

function parseMeaningReply_(res) {
  var body = JSON.parse(res.getContentText());
  var out = body.candidates && body.candidates[0] && body.candidates[0].content &&
            body.candidates[0].content.parts && body.candidates[0].content.parts[0].text;
  var m = JSON.parse(String(out || '{}').replace(/^```(?:json)?|```$/g, ''));
  return {
    fa: oneLine_(m.fa).slice(0, 300),
    en: oneLine_(m.en).slice(0, 400),
    example: oneLine_(m.example).slice(0, 300)
  };
}

var GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta/models';

/**
 * Ways to ask the model not to "think" before answering (a short meaning
 * doesn't need it, and thinking adds seconds). Newer models accept different
 * settings, so each is tried in turn; the one a model accepts is remembered.
 */
var THINKING_MODES = {
  off: { thinkingBudget: 0 },
  minimal: { thinkingLevel: 'minimal' },
  normal: null
};
var THINKING_ORDER = ['off', 'minimal', 'normal'];

function callGemini_(key, model, prompt) {
  var props = PropertiesService.getScriptProperties();
  var remembered = props.getProperty('GEMINI_THINKING_' + model);
  var order = remembered ? [remembered] : THINKING_ORDER;
  var res;
  for (var i = 0; i < order.length; i++) {
    var config = { responseMimeType: 'application/json', temperature: 0.3 };
    if (THINKING_MODES[order[i]]) config.thinkingConfig = THINKING_MODES[order[i]];
    res = UrlFetchApp.fetch(GEMINI_API + '/' + encodeURIComponent(model) + ':generateContent', {
      method: 'post',
      contentType: 'application/json',
      headers: { 'x-goog-api-key': key },
      muteHttpExceptions: true,
      payload: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: config })
    });
    if (res.getResponseCode() !== 400) {
      if (res.getResponseCode() === 200 && !remembered) props.setProperty('GEMINI_THINKING_' + model, order[i]);
      return res;
    }
    // 400 = this model doesn't accept that thinking setting: try the next one.
  }
  return res;
}

/**
 * The "flash" models this key can use, best first: the small, fast "lite"
 * ones (quickest for short meanings, and usually the most free quota), then
 * the bigger flash models. Newest first within each group.
 */
function flashModels_(key) {
  var res = UrlFetchApp.fetch(GEMINI_API + '?pageSize=200', {
    headers: { 'x-goog-api-key': key }, muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) return [];
  var names = (JSON.parse(res.getContentText()).models || [])
    .filter(function (m) {
      return /flash/.test(m.name) && !/image|tts|audio|live|exp|preview|thinking/.test(m.name) &&
             (m.supportedGenerationMethods || []).indexOf('generateContent') !== -1;
    })
    .map(function (m) { return m.name.replace(/^models\//, ''); })
    .sort(function (a, b) { return b.localeCompare(a, 'en', { numeric: true }); });
  var full = names.filter(function (n) { return !/lite/.test(n); });
  var lite = names.filter(function (n) { return /lite/.test(n); });
  return lite.concat(full);
}

/**
 * Run once from the editor: times a real meaning question on each fast
 * ("lite") model this key can use, and keeps the quickest one that works.
 */
function chooseFastModel() {
  var props = PropertiesService.getScriptProperties();
  var key = props.getProperty('GEMINI_KEY');
  if (!key) throw new Error('Save your GEMINI_KEY in Project Settings first.');
  var models = flashModels_(key).filter(function (n) { return /lite/.test(n); }).slice(0, 4);
  if (!models.length) throw new Error('No "lite" models are offered to this key.');
  var best = null;
  models.forEach(function (model) {
    var t0 = Date.now();
    var res = callGemini_(key, model, meaningPrompt_('hold your horses'));
    var secs = (Date.now() - t0) / 1000;
    var ok = res.getResponseCode() === 200;
    if (ok) { try { parseMeaningReply_(res); } catch (e) { ok = false; } }
    Logger.log('%s: %s', model, ok ? secs.toFixed(1) + ' s' : 'not available (' + res.getResponseCode() + ')');
    if (ok && (!best || secs < best.secs)) best = { model: model, secs: secs };
  });
  if (!best) throw new Error('None of the lite models answered. Keeping the current model.');
  props.setProperty('GEMINI_MODEL', best.model);
  Logger.log('Using %s from now on (%s s).', best.model, best.secs.toFixed(1));
}

/** Run from the editor after saving your Gemini key: checks it works and how fast. */
function testMeaning() {
  var props = PropertiesService.getScriptProperties();
  var t0 = Date.now();
  var m = lookupMeaning_('no cap');
  var first = Date.now() - t0;
  t0 = Date.now();
  lookupMeaning_('break a leg');
  var second = Date.now() - t0;
  var model = props.getProperty('GEMINI_MODEL') || CONFIG.GEMINI_MODEL;
  Logger.log('Model: %s (thinking: %s)', model, props.getProperty('GEMINI_THINKING_' + model) || '?');
  Logger.log('Gemini answered in %s s (first try) and %s s (second try)',
             (first / 1000).toFixed(1), (second / 1000).toFixed(1));
  Logger.log('Farsi: %s', m.fa);
  Logger.log('English: %s', m.en);
  Logger.log('Example: %s', m.example);
  Logger.log('OK - the meaning feature works.');
}

function deleteById_(rawId) {
  var id = cleanId_(rawId);
  if (!id) return { ok: false, error: 'missing_id' };
  return withLock_(function () {
    var body = getDoc_().getBody();
    var hits = findParagraphsWithId_(body, id);
    hits.forEach(function (p) {
      // Google Docs refuses to remove the last paragraph, so leave an empty one.
      if (body.getChildIndex(p) === body.getNumChildren() - 1) body.appendParagraph('');
      p.removeFromParent();
    });
    return { ok: true, removed: hits.length };
  });
}

var MEANING_SEP = ' — ';
var ENTRY_RE = /^(.*?) \[([^\[\]]*)\] \[(.*)\] \[(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\] ⟨([A-Za-z0-9_-]{4,40})⟩$/;

/** "Farsi — English — e.g. example", with brackets swapped so the line stays parseable. */
function formatMeaning_(m) {
  var parts = [m.fa, m.en, m.example ? 'e.g. ' + m.example : '']
    .map(function (s) { return oneLine_(s).replace(/\[/g, '(').replace(/\]/g, ')').replace(/ — /g, ' - '); })
    .filter(function (s) { return s; });
  return parts.join(MEANING_SEP);
}

/** Turns the [context] part back into { fa, en, example } (null when empty). */
function parseMeaning_(context) {
  context = norm_(context);
  if (!context) return null;
  var parts = context.split(MEANING_SEP);
  if (parts.length === 1) {
    return /[\u0600-\u06FF]/.test(context) ? { fa: context } : { en: context };
  }
  // Translations of Farsi entries have no Farsi part: they start with the English.
  var m = isFarsi_(parts[0]) ? { fa: parts[0] } : { en: parts[0] };
  parts.slice(1).forEach(function (p) {
    if (/^e\.g\. /.test(p)) m.example = p.slice(5);
    else m.en = m.en ? m.en + MEANING_SEP + p : p;
  });
  return m;
}

/** One doc paragraph → an entry for the app's list. Older lines have no id. */
function parseLine_(raw) {
  var text = norm_(raw);
  if (!text) return null;
  var m = text.match(ENTRY_RE);
  if (!m) return { id: null, text: text };
  var e = { id: m[5], text: m[1], tag: m[2], ts: m[4] };
  var meaning = parseMeaning_(m[3]);
  if (meaning) e.meaning = meaning;
  return e;
}

/** All lines of the doc, in doc order (oldest first). Capped to keep replies small. */
function listEntries_() {
  var out = [];
  getDoc_().getBody().getParagraphs().forEach(function (p) {
    var e = parseLine_(p.getText());
    if (e) out.push(e);
  });
  return out.slice(-1000);
}

function countEntries_() {
  var paras = getDoc_().getBody().getParagraphs();
  var count = 0;
  for (var i = 0; i < paras.length; i++) if (norm_(paras[i].getText())) count++;
  return count;
}

// ---------------------------------------------------------------- helpers

var docCache_ = null;

function getDoc_() {
  if (!docCache_) {
    var id = PropertiesService.getScriptProperties().getProperty('DOC_ID');
    if (!id) throw new Error('Run setup() once from the doc\'s Apps Script editor.');
    docCache_ = DocumentApp.openById(id);
  }
  return docCache_;
}

function findParagraphsWithId_(body, id) {
  var marker = '⟨' + id + '⟩';
  return body.getParagraphs().filter(function (p) { return p.getText().indexOf(marker) !== -1; });
}

/** True for a paragraph with no visible text and nothing else in it (no image, drawing…). */
function isBlank_(p) {
  if (norm_(p.getText()) !== '') return false;
  for (var i = 0; i < p.getNumChildren(); i++) {
    if (p.getChild(i).getType() !== DocumentApp.ElementType.TEXT) return false;
  }
  return true;
}

/**
 * Strip invisible characters, collapse spaces, trim. Keeps U+200C, the
 * Persian half-space, which is part of correct Farsi spelling (as in "mi-gam").
 */
function norm_(s) {
  return String(s == null ? '' : s)
    .replace(/[\u200B\u200D\u2060\uFEFF]/g, '')
    .replace(/[\s\u00A0]+/g, ' ')
    .trim();
}

function oneLine_(s) { return norm_(String(s == null ? '' : s).replace(/[\r\n]+/g, ' ')); }

function cleanId_(s) {
  var id = String(s == null ? '' : s).replace(/[⟨⟩\s]/g, '');
  return /^[A-Za-z0-9_-]{4,40}$/.test(id) ? id : '';
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return fn(); } finally { lock.releaseLock(); }
}
