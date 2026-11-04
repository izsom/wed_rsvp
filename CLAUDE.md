# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Self-hosted save-the-date mailer + RSVP for a wedding, with no build step, no package manager, and no tests. Three parts:

- **Google Sheet**: the only data store. Tabs are `Vendégek` (guests), `Beállítások` (key/value config), `Napló` (log).
- **`apps-script/`**: a Google Apps Script project (V8) bound to the Sheet. It handles the Sheet menu, mail merge, and the Web App JSON API.
- **`docs/`**: a static RSVP page (`index.html` + `app.js`) and a public info page (`info.html`, plain hand-edited HTML). Both share `style.css` (green CSS-variable tokens, light only on purpose — matches the emails) and load Cormorant Garamond + Jost from Google Fonts. English copies live in `docs/en/` (same ids and `Q_` field names; option `value`s stay Hungarian so the Sheet gets one vocabulary); there is no language switch on purpose — the guest's **Nyelv** cell picks the page via the emailed link. `app.js` picks its UI texts from `STRINGS[<html lang>]`; the header texts come from `doGet` in the guest's language. GitHub Pages serves it from `main` / `docs`; it is plain HTML/CSS/vanilla JS, with no framework or bundler.

Guest-facing texts exist in Hungarian (informal "te" form — keep that tone) and English; every guest-facing change needs both. Code comments and identifiers are English.

## Running / deploying

There is no local build, lint, or test. Changes only take effect once deployed:

- **Apps Script**: paste the files into the Apps Script editor, or use `clasp push` (`.clasp.json` is gitignored). The live Web App does **not** change on save. You need *Deploy → Manage deployments → Edit → Version: New version* every time, which keeps the same `/exec` URL.
- **Frontend**: push to `main` and GitHub Pages serves `docs/`. To try it locally, serve `docs/` statically (e.g. `python3 -m http.server -d docs`) and open `?t=<token>`. This needs a real `WEB_APP_URL` in `docs/config.js`. The placeholder `IDE_JON_A_DEPLOYMENT_ID` is detected and shows an error state.
- The manual end-to-end test plan is in README.md §4.

## Architecture

**Flow:** `sendSaveTheDates()` emails each guest a personal link `RSVP_BASE_URL?t=TOKEN`. The page calls `doGet(?t=)` to get the name, current answer, and event info, then `doPost` to save the answer and the (required, editable) email field, written back to the `Email` column. Guests whose link was shared in a chat start with an empty `Email`. Saving also sends a confirmation email to that address, and fills an empty `STD_Kiküldve` so the mail merge never sends them a save-the-date afterwards.

Apps Script files share one global scope. There are no imports, and functions in any `.gs` file can call each other:
- `Code.gs`: `doGet`/`doPost`, Sheet access helpers, and shared constants (`SHEETS`, `COL`, `GUEST_HEADERS`, `ANSWERS`). Helpers with a trailing `_` are private, so they can't be called from the menu or `google.script.run`.
- `Mailer.gs`: batched mail merge, confirmation email, `eventView_()` (Hungarian date formatting used by emails *and* the API), and `.ics`/Google Calendar link generation.
- `Setup.gs`: the `onOpen` menu, sheet creation with the default config rows, token generation, test send, the daily trigger, and status.
- `SaveTheDate.html` / `Confirmation.html` (+ `_EN` variants): HtmlService templates rendered via `renderTemplate_(file, vars)`. `<?= ?>` escapes and `<?!= ?>` is raw (only for pre-escaped `descriptionHtml`). They use inline styles for email-client compatibility. File names must match exactly.

Key conventions and invariants:
- **Columns are found by header name**, not position (`readGuests_()` builds a header→index map and throws if a `GUEST_HEADERS` entry is missing). To add a column, add it to `COL` and `GUEST_HEADERS`. Existing sheets also need the header added by hand, because `setupSheets()` never touches existing tabs.
- **Questions**: guest columns whose header starts with `QUESTION_PREFIX` (`Q_`) are RSVP questions. The form fields with the same `name` are collected by `app.js` (`readQuestions`/`fillQuestions`), sent as `questions: {Q_…: value}`, and `doPost` writes only keys that match an existing `Q_` column. `doGet` returns them for prefilling and the confirmation email lists them. Adding a question needs no backend change. `data-show-for="yes maybe"` hides fields per answer, and hidden fields are sent empty.
- **Answers**: the API uses the keys `yes`/`no`/`maybe` and the Sheet stores `Igen`/`Nem`/`Talán` (`ANSWERS`, `answerKey_()`). The confirmation copy lives in `TEXTS[lang].answerMessages` in `Mailer.gs`, and a similar copy is duplicated in `STRINGS[lang].success` in `docs/app.js`. Keep them in sync.
- **Language**: `guest.lang` (`'hu'`/`'en'`) comes from the optional `Nyelv` column via `langOf_()` (`Code.gs`). It selects `TEXTS[lang]` + template suffix (`Mailer.gs`), `eventView_(cfg, lang)` (`*_EN` config with Hungarian fallback, per-language date format), and the site folder in `siteBase_()` (`…/` vs `…/en/`). English confirmations translate stored Hungarian answers via `TEXTS.en.questionLabels` / `values`.
- **Config** comes from the `Beállítások` tab, read fresh on every call by `getConfig_()`. New settings need a default row in `setupSheets()` and a fallback in code (see `numberOr_`).
- **CORS**: the frontend POSTs JSON as `text/plain` so the browser doesn't send a preflight, which Apps Script can't answer. Don't change the content type.
- **Security**: tokens are validated by regex in `cleanToken_()`. A filled honeypot field `website` means the request pretends to succeed and stores nothing. Comments are capped at `MAX_COMMENT_LENGTH` and passed through `sanitizeCell_()` against formula injection. Writes run under `LockService`. A failed confirmation email must not fail the RSVP; it is logged to `Napló` instead.
- **Quota**: `sendSaveTheDates()` is idempotent (it skips rows with `STD_Kiküldve` set). It sends `min(DAILY_LIMIT, remaining quota − CONFIRMATION_RESERVE)` and removes its own daily trigger once nothing is pending. A personal Gmail account allows about 100 recipients/day.
- **Deadline**: `isClosed_()` treats a date-only deadline (00:00) as open until the end of that day, in the event's `TIMEZONE`.
