/*
 * Inside the Inbox Android app, the page runs in Android's WebView, which has
 * no working voice typing. The app offers window.AndroidSpeech instead; this
 * wraps it in the SpeechRecognition interface app.js already uses.
 * In Chrome (no AndroidSpeech) it does nothing.
 */
(function () {
  if (!window.AndroidSpeech) return;
  var current = null;

  function AndroidSpeechRecognition() {
    this.lang = 'en-US';
    this.interimResults = true;
    this.continuous = false;
    this.onresult = null;
    this.onerror = null;
    this.onend = null;
  }
  AndroidSpeechRecognition.prototype.start = function () {
    current = this;
    window.AndroidSpeech.start(this.lang || 'en-US');
  };
  AndroidSpeechRecognition.prototype.stop = function () { window.AndroidSpeech.stop(); };
  AndroidSpeechRecognition.prototype.abort = AndroidSpeechRecognition.prototype.stop;

  // Called by the app: type is "result", "error" or "end".
  window.__androidSpeech = function (type, text) {
    var r = current;
    if (!r) return;
    if (type === 'result' && r.onresult) r.onresult({ results: [[{ transcript: text }]] });
    else if (type === 'error' && r.onerror) r.onerror({ error: text });
    else if (type === 'end') { current = null; if (r.onend) r.onend(); }
  };

  window.SpeechRecognition = window.webkitSpeechRecognition = AndroidSpeechRecognition;
})();
