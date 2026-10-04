# own_rsvp – DIY Save the Date + RSVP

Free, self-hosted save-the-date mailing and RSVP for a virtual event.

- **Google Sheet** – guest list, send status and answers (single source of truth)
- **Google Apps Script** – mail merge (save-the-date + .ics), RSVP Web App backend, confirmation emails
- **GitHub Pages** (`docs/`) – the RSVP page guests open from their personal link

Guest-facing texts are Hungarian (informal "te" form). Edit them in `apps-script/*.html`, `apps-script/Mailer.gs` (`ANSWER_MESSAGES`) and `docs/index.html` / `docs/app.js`.

```
Sheet ──Apps Script── sendSaveTheDates() ──► Gmail ──► guest
  ▲                                                     │ https://<user>.github.io/own_rsvp/?t=TOKEN
  │  doGet(?t=TOKEN)  ◄──── GitHub Pages RSVP page ◄────┘
  └─ doPost(answer)  → row updated + confirmation email
```

## Setup

### 1. Google Sheet + Apps Script
1. Create a new Google Sheet (with the Gmail account that should send the emails).
2. **Extensions → Apps Script**. In the editor create these files and paste the contents from `apps-script/`:
   - Script files: `Code`, `Mailer`, `Setup` (the editor adds `.gs`)
   - HTML files: `SaveTheDate`, `Confirmation` (names must match exactly)
   - **Project Settings → Show "appsscript.json"**, then replace its contents with `apps-script/appsscript.json`.
3. Reload the Sheet → a new **RSVP** menu appears. Run **RSVP → 1. Munkalapok létrehozása** and grant the permissions (Google shows an "unverified app" warning for your own script: *Advanced → Go to … (unsafe)* – that's expected).
4. Fill in the **Beállítások** tab (event title, start/end, description, deadline, sender name …). Leave `RSVP_BASE_URL` for step 3.
5. Enter guests in **Vendégek** (`Név`, `Email`), then **RSVP → 2. Tokenek generálása**.

### 2. Deploy the Web App
1. In the Apps Script editor: **Deploy → New deployment → Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
2. Copy the `/exec` URL into `docs/config.js` (`WEB_APP_URL`) and set `CONTACT_EMAIL`.
3. **After every script change:** *Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy*. This keeps the same URL. (Saving alone does **not** update the live Web App.)

### 3. GitHub Pages
1. Push this repo to GitHub.
2. Repo **Settings → Pages → Deploy from a branch → `main` / `docs`**.
3. Put the resulting URL (e.g. `https://<user>.github.io/own_rsvp/`) into `RSVP_BASE_URL` in the Sheet.

### 4. Test end-to-end
1. **RSVP → 3. Teszt email magamnak** – sends the save-the-date for the first guest to *you* (row is not marked as sent).
2. Check the email (Gmail + Outlook if possible), open the .ics, click "Visszajelzek".
3. The page should greet the guest by name → submit *Igen* → row in **Vendégek** updated, confirmation email arrives. Submit again with *Nem* → row overwritten.
4. Open the page without `?t=` or with a wrong token → "Nem találjuk a meghívódat", nothing written.
5. Test on a phone.

### 5. Send for real
- **RSVP → Save-the-date kiküldése (következő adag)** sends up to `DAILY_LIMIT` emails (and never more than the remaining Gmail quota minus `CONFIRMATION_RESERVE`). Already-sent rows (`STD_Kiküldve` filled) are always skipped, so it's safe to run again.
- For a big list: **RSVP → Napi automatikus küldés bekapcsolása** runs the batch every day ~9:00 and switches itself off once everyone has been sent.
- **RSVP → Állapot / kvóta** shows sent / pending / answer counts.
- Problems are written to the **Napló** tab.

## Limits & notes
- Personal Gmail: **~100 recipients/day** via Apps Script, confirmations included. 300 guests ≈ 4 days → start early. (`DAILY_LIMIT` 80 + reserve 15 is a sensible default.)
- The Web App URL is public, but it only reads/writes rows with a valid 16-char random token; a honeypot field filters simple bots; comments are capped at 1000 chars and guarded against formula injection.
- To resend to someone, clear their `STD_Kiküldve` cell.
- GDPR: the page shows a short privacy note. Delete the Sheet (or the personal columns) after the event.
- Later (join link / reminder): copy `sendSaveTheDates()` + a new HTML template and filter rows by `Válasz = Igen`.

## Optional: edit locally with clasp
```bash
npm i -g @google/clasp
clasp login
clasp clone <scriptId> --rootDir apps-script   # scriptId: Project Settings → IDs
clasp push                                      # then create a new deployment version
```
