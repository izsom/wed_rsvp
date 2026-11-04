/**
 * RSVP backend: Web App endpoints (doGet / doPost) and shared Sheet helpers.
 *
 * Deploy: Deploy → New deployment → Web app
 *   Execute as: Me   |   Who has access: Anyone
 * After every code change: Deploy → Manage deployments → Edit → Version: New version
 * (keeps the same /exec URL).
 */

const SHEETS = { GUESTS: 'Vendégek', CONFIG: 'Beállítások', LOG: 'Napló' };

const COL = {
  TOKEN: 'Token',
  LAST_NAME: 'Vezetéknév',
  FIRST_NAME: 'Keresztnév', // greetings use only this ("Kedves Sári!")
  EMAIL: 'Email',
  STD_SENT: 'STD_Kiküldve',
  ANSWER: 'Válasz',
  COMMENT: 'Megjegyzés',
  ANSWERED_AT: 'Válasz_Időpont',
  CONFIRM_SENT: 'Visszaigazolás_Kiküldve',
  // Optional: "EN" (or "English"/"angol") = English emails + docs/en/ pages; empty or anything else = Hungarian.
  LANG: 'Nyelv',
};

const GUEST_HEADERS = [
  COL.TOKEN, COL.LAST_NAME, COL.FIRST_NAME, COL.EMAIL, COL.STD_SENT,
  COL.ANSWER, COL.COMMENT, COL.ANSWERED_AT, COL.CONFIRM_SENT,
];

// API key → value stored in the Sheet
const ANSWERS = { yes: 'Igen', no: 'Nem', maybe: 'Talán' };

const MAX_COMMENT_LENGTH = 1000;

// Extra guest columns whose header starts with this are RSVP questions: the page sends
// form fields with the same name and only these columns accept guest input.
const QUESTION_PREFIX = 'Q_';

// ---------------------------------------------------------------------------
// Web App endpoints
// ---------------------------------------------------------------------------

/** GET ?t=TOKEN → guest name, current answer and event info for the RSVP page. */
function doGet(e) {
  const token = cleanToken_(e && e.parameter && e.parameter.t);
  if (!token) return json_({ ok: false, error: 'missing_token' });

  const guest = findGuest_(token);
  if (!guest) return json_({ ok: false, error: 'unknown_token' });

  const cfg = getConfig_();
  return json_({
    ok: true,
    name: guest.firstName,
    email: guest.email,
    answer: answerKey_(guest.answer),
    comment: guest.comment,
    questions: guest.questions,
    lang: guest.lang,
    closed: isClosed_(cfg),
    event: eventForClient_(cfg, guest.lang),
  });
}

/** POST {token, answer, email, comment, questions: {Q_…: value}, website} (sent as text/plain to avoid a CORS preflight). */
function doPost(e) {
  let data;
  try {
    data = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'bad_request' });
  }

  // Honeypot: humans never see this field. Pretend success, store nothing.
  if (data.website) {
    log_('honeypot', String(data.token || ''), '');
    return json_({ ok: true });
  }

  const token = cleanToken_(data.token);
  const answer = ANSWERS[data.answer];
  if (!token || !answer) return json_({ ok: false, error: 'invalid' });
  // The form always sends the address: prefilled from the Sheet, or typed in by guests who got the link in a chat.
  const email = cleanInput_(data.email).slice(0, 254);
  if (!EMAIL_RE.test(email)) return json_({ ok: false, error: 'invalid_email' });

  const cfg = getConfig_();
  if (isClosed_(cfg)) return json_({ ok: false, error: 'closed' });

  const comment = cleanInput_(data.comment);
  const posted = data.questions && typeof data.questions === 'object' ? data.questions : {};

  // Concurrent submissions queue here. If the wait is too long, the page asks the guest to resend.
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(15000)) {
    log_('busy', token, '');
    return json_({ ok: false, error: 'busy' });
  }
  let guest;
  try {
    guest = findGuest_(token);
    if (!guest) return json_({ ok: false, error: 'unknown_token' });
    const updates = { [COL.ANSWER]: answer, [COL.COMMENT]: comment, [COL.ANSWERED_AT]: new Date() };
    if (email !== guest.email) updates[COL.EMAIL] = email; // only when changed, keeps the setMany span short
    guest.email = email;
    Object.keys(guest.questions)
      .filter((col) => Object.prototype.hasOwnProperty.call(posted, col))
      .forEach((col) => {
        guest.questions[col] = cleanInput_(posted[col]);
        updates[col] = guest.questions[col];
      });
    guest.setMany(updates); // one write instead of one per cell keeps the lock short
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  log_('rsvp', token, answer);

  // The answer is saved; a failed confirmation email must not fail the request.
  try {
    if (guest.email) {
      sendConfirmationEmail_(cfg, guest, data.answer, comment, guest.questions);
      const now = new Date();
      guest.set(COL.CONFIRM_SENT, now);
      // Guests who got the link in a chat have no STD_Kiküldve; mark it so the mail merge never
      // sends them a save-the-date after they've already replied.
      if (!guest.stdSent) guest.set(COL.STD_SENT, now);
    }
  } catch (err) {
    log_('confirm_error', token, String(err));
  }

  return json_({ ok: true, answer: data.answer });
}

// ---------------------------------------------------------------------------
// Sheet helpers
// ---------------------------------------------------------------------------

function getSheet_(name) {
  const sheet = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sheet) throw new Error(`Hiányzó munkalap: "${name}". Futtasd: RSVP → Munkalapok létrehozása.`);
  return sheet;
}

/** Config tab: column A = key, column B = value. */
function getConfig_() {
  const values = getSheet_(SHEETS.CONFIG).getDataRange().getValues();
  const cfg = {};
  for (let i = 1; i < values.length; i++) {
    const key = String(values[i][0]).trim();
    if (key) cfg[key] = values[i][1];
  }
  return cfg;
}

function readGuests_() {
  const sheet = getSheet_(SHEETS.GUESTS);
  const values = sheet.getDataRange().getValues();
  const idx = {};
  values[0].forEach((h, i) => { idx[String(h).trim()] = i; });
  GUEST_HEADERS.forEach((h) => {
    if (idx[h] === undefined) throw new Error(`Hiányzó oszlop a "${SHEETS.GUESTS}" lapon: ${h}`);
  });
  return { sheet, values, idx };
}

function guestFromRow_(sheet, idx, values, i) {
  const row = values[i];
  const rowNumber = i + 1;
  const questions = {};
  Object.keys(idx)
    .filter((h) => h.startsWith(QUESTION_PREFIX))
    .forEach((h) => { questions[h] = String(row[idx[h]]); });
  const lastName = String(row[idx[COL.LAST_NAME]]).trim();
  const firstName = String(row[idx[COL.FIRST_NAME]]).trim();
  return {
    row: rowNumber,
    token: String(row[idx[COL.TOKEN]]).trim(),
    firstName,
    // Full name (Hungarian order) for status messages and logs; guest-facing texts use firstName.
    name: [lastName, firstName].filter(Boolean).join(' '),
    email: String(row[idx[COL.EMAIL]]).trim(),
    stdSent: row[idx[COL.STD_SENT]],
    answer: String(row[idx[COL.ANSWER]]).trim(),
    comment: String(row[idx[COL.COMMENT]]),
    lang: idx[COL.LANG] === undefined ? 'hu' : langOf_(row[idx[COL.LANG]]),
    questions,
    set(col, value) {
      sheet.getRange(rowNumber, idx[col] + 1).setValue(value);
    },
    /**
     * Writes several cells of this row ({header: value}) in a single call. The cells in between are
     * rewritten with the values just read (formulas are kept), so call it inside the script lock.
     */
    setMany(updates) {
      const cols = Object.keys(updates).map((h) => idx[h]);
      const first = Math.min(...cols);
      const range = sheet.getRange(rowNumber, first + 1, 1, Math.max(...cols) - first + 1);
      const formulas = range.getFormulas()[0];
      const out = row.slice(first, first + formulas.length).map((v, k) => formulas[k] || v);
      Object.keys(updates).forEach((h) => { out[idx[h] - first] = updates[h]; });
      range.setValues([out]);
    },
  };
}

function findGuest_(token) {
  const { sheet, values, idx } = readGuests_();
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][idx[COL.TOKEN]]).trim() === token) {
      return guestFromRow_(sheet, idx, values, i);
    }
  }
  return null;
}

function log_(action, token, detail) {
  try {
    getSheet_(SHEETS.LOG).appendRow([new Date(), action, token, detail]);
  } catch (err) {
    console.error('log failed', err);
  }
}

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function cleanToken_(value) {
  const token = String(value || '').trim();
  return /^[A-Za-z0-9_-]{6,64}$/.test(token) ? token : '';
}

/** 'en' for "EN" / "English" / "angol" (any case), otherwise 'hu'. */
function langOf_(value) {
  return /^(en|angol)/i.test(String(value).trim()) ? 'en' : 'hu';
}

function answerKey_(label) {
  return Object.keys(ANSWERS).find((k) => ANSWERS[k] === label) || null;
}

function cleanInput_(value) {
  return sanitizeCell_(String(value == null ? '' : value).trim().slice(0, MAX_COMMENT_LENGTH));
}

/** Prevent formula injection when user text lands in a cell. */
function sanitizeCell_(text) {
  return /^[=+\-@]/.test(text) ? `'${text}` : text;
}

function toDate_(value) {
  if (value instanceof Date) return value;
  if (!value) return null;
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d;
}

function numberOr_(value, fallback) {
  const n = Number(value);
  return value !== '' && Number.isFinite(n) ? n : fallback;
}

function eventTimeZone_(cfg) {
  return String(cfg.TIMEZONE || '').trim() || Session.getScriptTimeZone();
}

/** Deadline given as a date only (00:00) counts as open until the end of that day. */
function isClosed_(cfg) {
  const deadline = toDate_(cfg.RSVP_DEADLINE);
  if (!deadline) return false;
  let end = deadline.getTime();
  if (Utilities.formatDate(deadline, eventTimeZone_(cfg), 'HH:mm') === '00:00') end += 24 * 3600 * 1000;
  return Date.now() >= end;
}

function eventForClient_(cfg, lang) {
  const ev = eventView_(cfg, lang);
  return {
    title: ev.title,
    dateText: ev.dateText,
    location: ev.location,
    description: ev.descriptionText,
    deadlineText: ev.deadlineText,
    contact: String(cfg.REPLY_TO || '').trim(),
  };
}
