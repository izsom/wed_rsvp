# own_rsvp – DIY Save the Date + RSVP

Free, self-hosted save-the-date mailing and RSVP for a wedding.

- **Google Sheet** – guest list, send status and answers (single source of truth)
- **Google Apps Script** – mail merge (save-the-date + .ics), RSVP Web App backend, confirmation emails
- **GitHub Pages** (`docs/`) – the RSVP page guests open from their personal link, plus a public info page (`info.html`)

Guest-facing texts are Hungarian (informal "te" form) or English, per guest: the **Nyelv** column decides (see [Languages](#languages-hu--en)). Edit them in `apps-script/*.html`, `TEXTS` in `apps-script/Mailer.gs`, `docs/index.html` / `docs/en/index.html` and `STRINGS` in `docs/app.js`.

```
Sheet ──Apps Script── sendSaveTheDates() ──► Gmail ──► guest
  ▲                                                     │ https://<user>.github.io/own_rsvp/?t=TOKEN
  │  doGet(?t=TOKEN)  ◄──── GitHub Pages RSVP page ◄────┘
  └─ doPost(answer)  → row updated + confirmation email
```

## What to do

**Starting from scratch?** Follow [Setup](#setup) steps 1–5 in order.

**Already set up with the earlier version (no questions / info page)?** Do this instead:
1. In the Apps Script editor, replace the contents of `Code`, `Mailer`, `Setup`, `Confirmation` and `SaveTheDate` with the files from `apps-script/`, and create the HTML files `SaveTheDate_EN` and `Confirmation_EN` from the files of the same name.
2. **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy.** Saving alone does not update the live Web App.
3. In **Beállítások**, add a row with key `EVENT_LOCATION` and the venue name + address as its value (shown in the emails, the calendar entry and on the RSVP page). Update `EVENT_TITLE`, `EVENT_DESCRIPTION` and `SENDER_NAME` for the wedding if they still have the old texts.
4. In **Vendégek**, add a column header for each question you want, e.g. `Q_Kísérők`, `Q_Étkezés` and `Q_Allergia` for the example fields. See [RSVP questions](#rsvp-questions). The RSVP form now also asks for or confirms the guest's email address (see [Guests without an email address](#guests-without-an-email-address-link-sent-in-a-chat)); this needs the new `Code.gs` deployed and `docs/` pushed. Replace the `Név` column with two columns, `Vezetéknév` (surname) and `Keresztnév` (first name); the emails and the page greet guests by first name only. Optional: give row 1 of each tab the green header look of new Sheets (select the row → fill colour `#3d5e45`, white bold text).
5. Adjust the questions in `docs/index.html` and fill in `docs/info.html`. See [Info page](#info-page).
6. If you change the questions, update the privacy note at the bottom of `docs/index.html` to match (see [Limits & notes](#limits--notes)).
7. Push to `main`, then repeat the end-to-end test ([step 4](#4-test-end-to-end)).

### Where to edit what

| What | Where |
|---|---|
| Wedding title, date, venue, deadline, sender, limits | **Beállítások** tab in the Sheet |
| Guests | **Vendégek** tab (`Vezetéknév`, `Keresztnév`, `Email`, then generate tokens; greetings use only `Keresztnév`) |
| RSVP questions | `Q_…` columns in **Vendégek** + fields in `docs/index.html` |
| Info page (program, venue, FAQ, news) | `docs/info.html` (English: `docs/en/info.html`) |
| Email texts | `apps-script/SaveTheDate.html`, `apps-script/Confirmation.html` (English: `*_EN.html`), `TEXTS` in `apps-script/Mailer.gs` (subjects, plain text, answer messages, English question labels) |
| RSVP page texts | `docs/index.html` (English: `docs/en/index.html`), `STRINGS` in `docs/app.js` |
| Guest language | **Nyelv** column in **Vendégek** (`HU` / `EN`) |
| English title / description | `EVENT_TITLE_EN`, `EVENT_DESCRIPTION_EN` in **Beállítások** |
| Web App URL, contact email | `docs/config.js` |

Changes in the Sheet take effect immediately. Changes in `docs/` go live a minute or two after you push. Changes in `apps-script/` need a new deployment version.

## Setup

### 1. Google Sheet + Apps Script
1. Create a new Google Sheet (with the Gmail account that should send the emails).
2. **Extensions → Apps Script**. In the editor create these files and paste the contents from `apps-script/`:
   - Script files: `Code`, `Mailer`, `Setup` (the editor adds `.gs`)
   - HTML files: `SaveTheDate`, `Confirmation`, `SaveTheDate_EN`, `Confirmation_EN` (names must match exactly)
   - **Project Settings → Show "appsscript.json"**, then replace its contents with `apps-script/appsscript.json`.
3. Reload the Sheet → a new **RSVP** menu appears. Run **RSVP → 1. Munkalapok létrehozása** and grant the permissions (Google shows an "unverified app" warning for your own script: *Advanced → Go to … (unsafe)* – that's expected).
4. Fill in the **Beállítások** tab (title, start date + time, venue, description, deadline, sender name …). Leave `RSVP_BASE_URL` for step 3.
5. Enter guests in **Vendégek** (`Vezetéknév`, `Keresztnév`, `Email`), then **RSVP → 2. Tokenek generálása**.
6. Decide which extra questions to ask. The new sheet already has the example columns `Q_Kísérők`, `Q_Étkezés` and `Q_Allergia`. Rename, delete or add `Q_…` columns to match the fields you'll put in `docs/index.html` ([RSVP questions](#rsvp-questions)).

### 2. Deploy the Web App
1. In the Apps Script editor: **Deploy → New deployment → Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
2. Copy the `/exec` URL into `docs/config.js` (`WEB_APP_URL`) and set `CONTACT_EMAIL`.
3. **After every script change:** *Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy*. This keeps the same URL. (Saving alone does **not** update the live Web App.)

### 3. GitHub Pages
1. Edit the questions in `docs/index.html` and replace the `[…]` placeholders in `docs/info.html`. Then push this repo to GitHub.
2. Repo **Settings → Pages → Deploy from a branch → `main` / `docs`**.
3. Put the resulting URL (e.g. `https://<user>.github.io/own_rsvp/`) into `RSVP_BASE_URL` in the Sheet.

### 4. Test end-to-end
1. **RSVP → 3. Teszt email magamnak** – sends the save-the-date for the first guest to *you* (row is not marked as sent).
2. Check the email (Gmail + Outlook if possible), open the .ics, click "Visszajelzek".
3. The page should greet the guest by name. Submit *Igen* with the questions filled in. Check that the row in **Vendégek** is updated, including the `Q_…` columns, and that the confirmation email arrives listing your answers.
4. Open the link again. Your previous answers should be filled in. Submit *Nem*: the row is overwritten and the questions shown only for yes/maybe are cleared.
5. Click the info page link on the RSVP page and in both emails. All of them should open `info.html`.
6. Open the page without `?t=` or with a wrong token → "Nem találjuk a meghívódat", nothing written.
7. Test on a phone.

### 5. Send for real
- **RSVP → Save-the-date kiküldése (következő adag)** sends up to `DAILY_LIMIT` emails (and never more than the remaining Gmail quota minus `CONFIRMATION_RESERVE`). Already-sent rows (`STD_Kiküldve` filled) are always skipped, so it's safe to run again.
- For a big list: **RSVP → Napi automatikus küldés bekapcsolása** runs the batch every day ~9:00 and switches itself off once everyone has been sent.
- **RSVP → Állapot / kvóta** shows sent / pending / answer counts.
- Problems are written to the **Napló** tab.

### Guests without an email address (link sent in a chat)
- Leave their `Email` cell empty. The mail merge skips them (counted as *Kihagyva*, skipped), so you send their personal link yourself, e.g. via WhatsApp or Messenger. To build the links in the Sheet, add a helper column with a formula like the one below. Adjust the column letters to your sheet: here `A` = Token, `J` = Nyelv.
  `="https://izsom.github.io/wed_rsvp/"&IF(UPPER(J2)="EN","en/","")&"?t="&A2`
- The RSVP form has a required email field: prefilled from the `Email` cell when you know the address, empty otherwise. Guests can change it. On submit, the address is saved to the `Email` cell and the confirmation goes there.
- When the confirmation is sent, an empty `STD_Kiküldve` is filled in too, so a guest who already replied never gets a late save-the-date.
- The thank-you screen shows the address the confirmation went to, so guests can spot a typo and fix it with *Válasz módosítása* (change answer). A mistyped address that doesn't exist bounces back to your Gmail inbox ("Mail Delivery Subsystem"). Correct the `Email` cell then.

## RSVP questions
Besides yes/no/maybe and the comment, the form can ask any extra questions:

1. Add a column to **Vendégek** whose header starts with `Q_`, e.g. `Q_Étkezés`.
2. Add a form field with exactly that `name` to `docs/index.html` (text, select, number, radio or checkbox). Checkbox groups are saved comma-separated.
3. Optional: wrap fields in `<div data-show-for="yes maybe" hidden>` to show them only for those answers. Hidden fields are saved empty, so a guest switching to *Nem* clears them.

No script change or redeploy needed. Only `Q_` columns accept guest input; answers are prefilled when the guest opens the link again and listed in the confirmation email (labelled without the `Q_` prefix). New Sheets created by **Munkalapok létrehozása** come with the example columns `Q_Kísérők` (plus-ones, 0–3), `Q_Étkezés` and `Q_Allergia` matching the example fields.

If a `Q_Kísérők` column exists, **RSVP → Állapot / kvóta** also shows the expected headcount: everyone who answered *Igen* plus their plus-ones.

## Languages (HU / EN)
Each guest gets one language, set in the optional **Nyelv** column of **Vendégek**: `EN` (also `English` / `angol`) = English, anything else or empty = Hungarian. Without the column, everyone is Hungarian.

| | Hungarian | English |
|---|---|---|
| Save-the-date + confirmation email | `SaveTheDate`, `Confirmation` | `SaveTheDate_EN`, `Confirmation_EN` |
| RSVP link | `RSVP_BASE_URL?t=TOKEN` | `RSVP_BASE_URL` + `en/?t=TOKEN` |
| Info page | `docs/info.html` | `docs/en/info.html` |
| Title / description | `EVENT_TITLE`, `EVENT_DESCRIPTION` | `EVENT_TITLE_EN`, `EVENT_DESCRIPTION_EN` (empty → Hungarian text) |

- Dates are formatted per language ("2027. május 29., szombat" / "Saturday, 29 May 2027"); the subject, plain-text version and calendar entry follow the language too.
- Answers are stored in Hungarian whatever the language (the English form shows "Yes", saves "Igen"). The English confirmation translates them back using `questionLabels` / `values` in `TEXTS.en` (`Mailer.gs`) – add new questions there.
- **RSVP → 3. Teszt email magamnak** sends one test per language present in the sheet.
- Keep `docs/index.html` ↔ `docs/en/index.html` and `docs/info.html` ↔ `docs/en/info.html` in sync (same `Q_` field names).
- Existing Sheet: add the **Nyelv** column and the two `*_EN` rows in **Beállítások** by hand.

## Info page
`docs/info.html` is a static page (program, venue, dress code, accommodation, FAQ, news) that works without a personal link. Replace the `[…]` placeholders and push. It's linked from the RSVP page and from both emails (the URL is `RSVP_BASE_URL` + `info.html`).

## Limits & notes
- Personal Gmail: **~100 recipients/day** via Apps Script, confirmations included. 300 guests ≈ 4 days → start early. (`DAILY_LIMIT` 80 + reserve 15 is a sensible default.)
- The Web App URL is public, but it only reads/writes rows with a valid 16-char random token; a honeypot field filters simple bots; comments are capped at 1000 chars and guarded against formula injection.
- To resend to someone, clear their `STD_Kiküldve` cell.
- GDPR: the page shows a short privacy note listing the collected data (including the example diet/allergy questions). Keep it in sync with your questions. Allergies and dietary needs tied to religion count as sensitive data, so say what you collect and why. Delete the Sheet (or the personal columns) after the event.
- Later (formal invitation / reminder): copy `sendSaveTheDates()` + a new HTML template and filter rows by `Válasz = Igen`.

## Optional: edit locally with clasp
```bash
npm i -g @google/clasp
clasp login
clasp clone <scriptId> --rootDir apps-script   # scriptId: Project Settings → IDs
clasp push                                      # then create a new deployment version
```
