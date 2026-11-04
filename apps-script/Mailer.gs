/**
 * Outreach: save-the-date mail merge (batched for the Gmail quota),
 * confirmation emails, calendar (.ics / Google Calendar) helpers.
 */

const HU_MONTHS = ['január', 'február', 'március', 'április', 'május', 'június',
  'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];
const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];
// Java 'u' pattern: 1 = Monday … 7 = Sunday
const HU_WEEKDAYS = ['hétfő', 'kedd', 'szerda', 'csütörtök', 'péntek', 'szombat', 'vasárnap'];
const EN_WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/**
 * Email texts per guest language (Nyelv column). The HTML emails are the templates
 * SaveTheDate / Confirmation (Hungarian) and SaveTheDate_EN / Confirmation_EN (English);
 * these are the subjects, plain-text versions and calendar texts.
 */
const TEXTS = {
  hu: {
    templateSuffix: '',
    guest: 'Vendégünk',
    answers: { yes: 'Igen', maybe: 'Talán', no: 'Nem' },
    answerMessages: {
      yes: 'Nagyon örülünk, hogy velünk ünnepelsz! Minden tudnivalót megtalálsz az esküvő oldalán.',
      maybe: 'Köszönjük a visszajelzést! Ha eldöntötted, az alábbi linken bármikor frissítheted a válaszod.',
      no: 'Sajnáljuk, hogy nem tudsz részt venni. Ha mégis változna a helyzet, az alábbi linken módosíthatod a válaszod.',
    },
    stdSubject: (ev) => `Save the Date – ${ev.title}, ${ev.dateShort}`,
    stdBody: (name, ev, link, infoLink) => [
      `Kedves ${name}!`,
      '',
      `SAVE THE DATE: ${ev.title}`,
      ev.dateText,
      ev.location,
      '',
      ev.descriptionText,
      '',
      'Kérjük, jelezd vissza, hogy velünk ünnepelsz-e:',
      link,
      ev.deadlineText ? `Visszajelzési határidő: ${ev.deadlineText}` : '',
      '',
      `Program, helyszín és minden tudnivaló: ${infoLink}`,
      '',
      'A naptárbejegyzést csatoltuk (.ics).',
    ],
    confirmSubject: (ev) => `Visszajelzés rögzítve – ${ev.title}`,
    confirmBody: (name, ev, answerLabel, answers, message, link, infoLink) => [
      `Kedves ${name}!`,
      '',
      `Köszönjük a visszajelzésed! ${ev.title}, ${ev.dateText}`,
      `Válaszod: ${answerLabel}`,
      ...answers.map((a) => `${a.label}: ${a.value}`),
      '',
      message,
      link,
      '',
      `Program, helyszín és minden tudnivaló: ${infoLink}`,
    ],
    calendarRsvp: 'Visszajelzés',
    calendarInfo: 'Tudnivalók',
  },
  en: {
    templateSuffix: '_EN',
    guest: 'guest',
    answers: { yes: 'Yes', maybe: 'Maybe', no: 'No' },
    answerMessages: {
      yes: "We're so happy you'll celebrate with us! You'll find all the details on the wedding page.",
      maybe: "Thank you for your reply! Once you've decided, you can update your answer any time with the link below.",
      no: "We're sorry you can't make it. If anything changes, you can update your answer with the link below.",
    },
    stdSubject: (ev) => `Save the Date – ${ev.title}, ${ev.dateShort}`,
    stdBody: (name, ev, link, infoLink) => [
      `Dear ${name},`,
      '',
      `SAVE THE DATE: ${ev.title}`,
      ev.dateText,
      ev.location,
      '',
      ev.descriptionText,
      '',
      'Please let us know whether you can celebrate with us:',
      link,
      ev.deadlineText ? `Please reply by ${ev.deadlineText}` : '',
      '',
      `Programme, venue and all details: ${infoLink}`,
      '',
      'The calendar entry is attached (.ics).',
    ],
    confirmSubject: (ev) => `Reply received – ${ev.title}`,
    confirmBody: (name, ev, answerLabel, answers, message, link, infoLink) => [
      `Dear ${name},`,
      '',
      `Thank you for your reply! ${ev.title}, ${ev.dateText}`,
      `Your answer: ${answerLabel}`,
      ...answers.map((a) => `${a.label}: ${a.value}`),
      '',
      message,
      link,
      '',
      `Programme, venue and all details: ${infoLink}`,
    ],
    calendarRsvp: 'RSVP',
    calendarInfo: 'Details',
    // Answers are stored in Hungarian (Q_ column names, option values); the English confirmation translates them.
    // A question or value missing here is shown as stored.
    questionLabels: {
      'Q_Kísérők': 'Guests you are bringing',
      'Q_Morzsaparti': 'Sunday morning get-together',
      'Q_Alvas': 'Accommodation needed',
      'Q_Étkezés': 'Dietary requirements',
      'Q_Allergia': 'Food allergies',
    },
    values: { Igen: 'Yes', Nem: 'No', Gluténmentes: 'Gluten-free', Laktózmentes: 'Lactose-free' },
  },
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Only EVENT_START is configured; calendar entries (.ics / Google Calendar) need an end, so they get this length.
const CALENDAR_DURATION_HOURS = 12;

/**
 * Sends the save-the-date to every guest without an STD_Kiküldve timestamp,
 * up to DAILY_LIMIT and the remaining Gmail quota (minus a reserve for confirmations).
 * Safe to run repeatedly: already-sent rows are skipped.
 */
function sendSaveTheDates() {
  const cfg = getConfig_();
  const reserve = numberOr_(cfg.CONFIRMATION_RESERVE, 15);
  let budget = Math.min(numberOr_(cfg.DAILY_LIMIT, 80), MailApp.getRemainingDailyQuota() - reserve);

  const { sheet, values, idx } = readGuests_();
  const icsByLang = {};
  const result = { sent: 0, failed: 0, pending: 0, skipped: 0 };

  for (let i = 1; i < values.length; i++) {
    const guest = guestFromRow_(sheet, idx, values, i);
    if (guest.stdSent) continue;
    if (!guest.token || !EMAIL_RE.test(guest.email)) {
      if (guest.email || guest.name) result.skipped++;
      continue;
    }
    if (budget <= 0) {
      result.pending++;
      continue;
    }
    try {
      if (!icsByLang[guest.lang]) icsByLang[guest.lang] = buildIcs_(cfg, guest.lang);
      sendSaveTheDateEmail_(cfg, guest, guest.email, icsByLang[guest.lang]);
      guest.set(COL.STD_SENT, new Date());
      result.sent++;
      budget--;
    } catch (err) {
      result.failed++;
      log_('std_error', guest.token, String(err));
    }
  }

  log_('std_batch', '', JSON.stringify(result));
  if (result.pending === 0 && result.failed === 0) disableDailyTrigger_();
  return result;
}

function sendSaveTheDateEmail_(cfg, guest, to, ics) {
  const t = TEXTS[guest.lang];
  const ev = eventView_(cfg, guest.lang);
  const link = rsvpLink_(cfg, guest.token, guest.lang);
  const infoLink = infoLink_(cfg, guest.lang);
  const name = guest.firstName || t.guest;

  const htmlBody = renderTemplate_(`SaveTheDate${t.templateSuffix}`, {
    name, ev, link, infoLink, gcalLink: gcalLink_(ev, link, guest.lang),
  });
  sendMail_(cfg, {
    to,
    subject: t.stdSubject(ev),
    htmlBody,
    body: t.stdBody(name, ev, link, infoLink).join('\n'),
    attachments: [ics],
  });
}

function sendConfirmationEmail_(cfg, guest, answerKey, comment, questions) {
  const t = TEXTS[guest.lang];
  const ev = eventView_(cfg, guest.lang);
  const link = rsvpLink_(cfg, guest.token, guest.lang);
  const infoLink = infoLink_(cfg, guest.lang);
  const name = guest.firstName || t.guest;
  const answerLabel = t.answers[answerKey];
  const message = t.answerMessages[answerKey];
  // Question columns are labelled by their header without the prefix ("Q_Étkezés" → "Étkezés"),
  // or by TEXTS.en.questionLabels in English emails.
  const answers = Object.keys(questions)
    .map((col) => {
      const value = questions[col].replace(/^'/, '');
      return {
        label: (t.questionLabels && t.questionLabels[col]) || col.slice(QUESTION_PREFIX.length),
        value: (t.values && t.values[value]) || value,
      };
    })
    .filter((a) => a.value);

  const htmlBody = renderTemplate_(`Confirmation${t.templateSuffix}`, {
    name, ev, link, infoLink, answerLabel, answers, message, comment: comment.replace(/^'/, ''),
  });
  sendMail_(cfg, {
    to: guest.email,
    subject: t.confirmSubject(ev),
    htmlBody,
    body: t.confirmBody(name, ev, answerLabel, answers, message, link, infoLink).join('\n'),
  });
}

function sendMail_(cfg, options) {
  const senderName = String(cfg.SENDER_NAME || '').trim();
  const replyTo = String(cfg.REPLY_TO || '').trim();
  if (senderName) options.name = senderName;
  if (replyTo) options.replyTo = replyTo;
  MailApp.sendEmail(options);
}

function renderTemplate_(file, vars) {
  const template = HtmlService.createTemplateFromFile(file);
  Object.assign(template, vars);
  return template.evaluate().getContent();
}

/** Folder of the RSVP site per language: …/wed_rsvp/ (Hungarian) or …/wed_rsvp/en/ (English). */
function siteBase_(cfg, lang) {
  const base = String(cfg.RSVP_BASE_URL || '').trim().split('?')[0]
    .replace(/[^/]*\.html$/, '').replace(/\/?$/, '/');
  if (base === '/') throw new Error('RSVP_BASE_URL nincs beállítva a Beállítások lapon.');
  return lang === 'en' ? `${base}en/` : base;
}

function rsvpLink_(cfg, token, lang) {
  return `${siteBase_(cfg, lang)}?t=${encodeURIComponent(token)}`;
}

function infoLink_(cfg, lang) {
  return `${siteBase_(cfg, lang)}info.html`;
}

// ---------------------------------------------------------------------------
// Event formatting
// ---------------------------------------------------------------------------

/** Event texts in the guest's language; English falls back to the Hungarian setting when no *_EN value is set. */
function eventView_(cfg, lang) {
  const en = lang === 'en';
  const tz = eventTimeZone_(cfg);
  const start = toDate_(cfg.EVENT_START);
  if (!start) throw new Error('EVENT_START hiányzik vagy érvénytelen a Beállítások lapon.');
  const end = new Date(start.getTime() + CALENDAR_DURATION_HOURS * 3600 * 1000);
  const formatDate = en ? formatEnDate_ : formatHuDate_;
  const descriptionText = String((en && cfg.EVENT_DESCRIPTION_EN) || cfg.EVENT_DESCRIPTION || '').trim();
  const deadline = toDate_(cfg.RSVP_DEADLINE);
  const day = Utilities.formatDate(start, tz, 'd');
  const month = Number(Utilities.formatDate(start, tz, 'M')) - 1;
  const year = Utilities.formatDate(start, tz, 'yyyy');

  return {
    title: String((en && cfg.EVENT_TITLE_EN) || cfg.EVENT_TITLE || (en ? 'Wedding' : 'Esküvő')).trim(),
    location: String(cfg.EVENT_LOCATION || '').trim(),
    start,
    end,
    tz,
    // Date only, e.g. "2027. május 29., szombat" / "Saturday, 29 May 2027" (the time is used for the calendar entry).
    dateText: formatDate(start, tz),
    dateShort: en ? `${day} ${EN_MONTHS[month]} ${year}` : `${year}. ${HU_MONTHS[month]} ${day}.`,
    descriptionText,
    descriptionHtml: escapeHtml_(descriptionText).replace(/\r?\n/g, '<br>'),
    deadlineText: deadline ? formatDate(deadline, tz) : '',
  };
}

/** e.g. "Wednesday, 20 January 2027" */
function formatEnDate_(date, tz) {
  const weekday = EN_WEEKDAYS[Number(Utilities.formatDate(date, tz, 'u')) - 1];
  const month = EN_MONTHS[Number(Utilities.formatDate(date, tz, 'M')) - 1];
  return `${weekday}, ${Utilities.formatDate(date, tz, 'd')} ${month} ${Utilities.formatDate(date, tz, 'yyyy')}`;
}

/** e.g. "2027. január 20., szerda" */
function formatHuDate_(date, tz) {
  const year = Utilities.formatDate(date, tz, 'yyyy');
  const month = HU_MONTHS[Number(Utilities.formatDate(date, tz, 'M')) - 1];
  const day = Utilities.formatDate(date, tz, 'd');
  const weekday = HU_WEEKDAYS[Number(Utilities.formatDate(date, tz, 'u')) - 1];
  return `${year}. ${month} ${day}., ${weekday}`;
}

function escapeHtml_(text) {
  return String(text)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

function utcStamp_(date) {
  return Utilities.formatDate(date, 'UTC', "yyyyMMdd'T'HHmmss'Z'");
}

function gcalLink_(ev, rsvpLink, lang) {
  const params = {
    action: 'TEMPLATE',
    text: ev.title,
    dates: `${utcStamp_(ev.start)}/${utcStamp_(ev.end)}`,
    details: `${ev.descriptionText}\n\n${TEXTS[lang].calendarRsvp}: ${rsvpLink}`.trim(),
    location: ev.location,
  };
  const query = Object.keys(params)
    .map((k) => `${k}=${encodeURIComponent(params[k])}`)
    .join('&');
  return `https://calendar.google.com/calendar/render?${query}`;
}

/** One .ics blob per language, shared by all guests of that language (no personal data inside). */
function buildIcs_(cfg, lang) {
  const ev = eventView_(cfg, lang);
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//own_rsvp//save-the-date//HU',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:std-${utcStamp_(ev.start)}@own-rsvp`,
    `DTSTAMP:${utcStamp_(new Date())}`,
    `DTSTART:${utcStamp_(ev.start)}`,
    `DTEND:${utcStamp_(ev.end)}`,
    `SUMMARY:${escapeIcs_(ev.title)}`,
    `DESCRIPTION:${escapeIcs_(`${ev.descriptionText}\n\n${TEXTS[lang].calendarInfo}: ${infoLink_(cfg, lang)}`.trim())}`,
    ev.location ? `LOCATION:${escapeIcs_(ev.location)}` : '',
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean);
  const ics = lines.map(foldIcsLine_).join('\r\n') + '\r\n';
  return Utilities.newBlob(ics, 'text/calendar', 'save-the-date.ics');
}

function escapeIcs_(text) {
  return String(text)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** RFC 5545: lines longer than 75 octets are folded (UTF-8 aware, accents count double). */
function foldIcsLine_(line) {
  const parts = [];
  let current = '';
  let bytes = 0;
  for (const ch of line) {
    const cp = ch.codePointAt(0);
    const size = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
    if (bytes + size > 75) {
      parts.push(current);
      current = ' ';
      bytes = 1;
    }
    current += ch;
    bytes += size;
  }
  parts.push(current);
  return parts.join('\r\n');
}
