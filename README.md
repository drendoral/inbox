# Inbox

A tiny installable phone app (PWA) that sends English phrases straight into the Google Doc
**daily in doc 001**, one line per entry:

```
<text> [<tag>] [<context>] [YYYY-MM-DD HH:MM] ⟨<id>⟩
```

**Setup:** see [SETUP.md](SETUP.md) (click by click).

## How it works

- **App** (`index.html`, `app.js`, `core.js`, `tagger.js`, `sw.js`): static files on GitHub Pages.
  New entries are queued on the device (IndexedDB) and sent automatically, also after being offline.
  The list shown is the **doc's own lines**, so every device sees the same list, and lines removed
  from the doc disappear from the app. Works offline and can be installed from Chrome.
- **Backend** (`apps-script/Code.gs`): a Google Apps Script web app running as you. It only accepts
  requests that carry your secret token. Actions: `add`, `delete` (by id), `list`, `count`, `ping`.
  It touches only the doc, plus one outside call: Google's Gemini AI, for meanings.
- **Meanings:** tap the **?** beside the mic (or start the text with `?`). The script asks Gemini
  (free key, script property `GEMINI_KEY`) and stores `Farsi — English — e.g. example` in the
  line's `[context]`. If a model's free quota runs out, it switches to another free model by itself.

## Features

Two tabs: **Add** (just the text box, plus the last post with its meaning) and **History** (entries
grouped by category, with category chips and search) · **Farsi → English**: anything typed in Farsi is
translated to natural English · Big text box focused on open · **Post** and Ctrl/Cmd+Enter · **hold-to-talk** voice input (en-US) ·
**? meaning in Farsi** with explanation and example · **automatic tags** (Word for a thing / Work /
Couldn't say) · the doc's entries with search, tap to open, delete, "⋮" to show more · ☰ menu with
the line count and connection settings · share target · light and dark mode.

## Files

| Path | What |
|---|---|
| `apps-script/Code.gs` | Paste into the doc's Apps Script editor |
| `apps-script/appsscript.json` | Reference manifest (optional) |
| `icons/` | App icons (normal and maskable) and header logo, made by `tools/make-icons.ps1` |
| `tests/test.html` | Automated tests: runs `Code.gs` against a fake Google Doc, plus tags and the sync queue |
| `tools/serve.ps1` | Local test server: `powershell -ExecutionPolicy Bypass -File tools\serve.ps1`, then open `http://localhost:8765/tests/test.html` |
