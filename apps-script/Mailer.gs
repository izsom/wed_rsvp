/**
 * Outreach: save-the-date mail merge (batched for the Gmail quota),
 * confirmation emails, calendar (.ics / Google Calendar) helpers.
 */

const HU_MONTHS = ['január', 'február', 'március', 'április', 'május', 'június',
  'július', 'augusztus', 'szeptember', 'október', 'november', 'december'];
// Java 'u' pattern: 1 = Monday … 7 = Sunday
const HU_WEEKDAYS = ['hétfő', 'kedd', 'szerda', 'csütörtök', 'péntek', 'szombat', 'vasárnap'];

const ANSWER_MESSAGES = {
  yes: 'Nagyon örülünk, hogy velünk ünnepelsz! Minden tudnivalót megtalálsz az esküvő oldalán.',
  maybe: 'Köszönjük a visszajelzést! Ha eldöntötted, az alábbi linken bármikor frissítheted a válaszod.',
  no: 'Sajnáljuk, hogy nem tudsz részt venni. Ha mégis változna a helyzet, az alábbi linken módosíthatod a válaszod.',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
  const ics = buildIcs_(cfg);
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
      sendSaveTheDateEmail_(cfg, guest, guest.email, ics);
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
  const ev = eventView_(cfg);
  const link = rsvpLink_(cfg, guest.token);
  const name = guest.name || 'Vendégünk';

  const infoLink = infoLink_(cfg);
  const htmlBody = renderTemplate_('SaveTheDate', {
    name, ev, link, infoLink, gcalLink: gcalLink_(ev, link),
  });
  const body = [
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
  ].join('\n');

  sendMail_(cfg, {
    to,
    subject: `Save the Date – ${ev.title}, ${ev.dateShort}`,
    htmlBody,
    body,
    attachments: [ics],
  });
}

function sendConfirmationEmail_(cfg, guest, answerKey, comment, questions) {
  const ev = eventView_(cfg);
  const link = rsvpLink_(cfg, guest.token);
  const name = guest.name || 'Vendégünk';
  const answerLabel = ANSWERS[answerKey];
  const message = ANSWER_MESSAGES[answerKey];
  const infoLink = infoLink_(cfg);
  // Question columns are labelled by their header without the prefix, e.g. "Q_Étkezés" → "Étkezés".
  const answers = Object.keys(questions)
    .map((col) => ({ label: col.slice(QUESTION_PREFIX.length), value: questions[col].replace(/^'/, '') }))
    .filter((a) => a.value);

  const htmlBody = renderTemplate_('Confirmation', {
    name, ev, link, infoLink, answerLabel, answers, message, comment: comment.replace(/^'/, ''),
  });
  const body = [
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
  ].join('\n');

  sendMail_(cfg, {
    to: guest.email,
    subject: `Visszajelzés rögzítve – ${ev.title}`,
    htmlBody,
    body,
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

function rsvpLink_(cfg, token) {
  const base = String(cfg.RSVP_BASE_URL || '').trim();
  if (!base) throw new Error('RSVP_BASE_URL nincs beállítva a Beállítások lapon.');
  return `${base}${base.includes('?') ? '&' : '?'}t=${encodeURIComponent(token)}`;
}

/** The info page lives next to the RSVP page: …/own_rsvp/ → …/own_rsvp/info.html */
function infoLink_(cfg) {
  const base = rsvpLink_(cfg, '').split('?')[0].replace(/[^/]*\.html$/, '');
  return `${base.replace(/\/?$/, '/')}info.html`;
}

// ---------------------------------------------------------------------------
// Event formatting
// ---------------------------------------------------------------------------

function eventView_(cfg) {
  const tz = eventTimeZone_(cfg);
  const start = toDate_(cfg.EVENT_START);
  if (!start) throw new Error('EVENT_START hiányzik vagy érvénytelen a Beállítások lapon.');
  const end = toDate_(cfg.EVENT_END) || new Date(start.getTime() + 2 * 3600 * 1000);

  const sameDay = Utilities.formatDate(start, tz, 'yyyyMMdd') === Utilities.formatDate(end, tz, 'yyyyMMdd');
  const time = (d) => Utilities.formatDate(d, tz, 'HH:mm');
  const zone = Utilities.formatDate(start, tz, 'z');
  const dateText = sameDay
    ? `${formatHuDate_(start, tz)} ${time(start)}–${time(end)} (${zone})`
    : `${formatHuDate_(start, tz)} ${time(start)} – ${formatHuDate_(end, tz)} ${time(end)} (${zone})`;

  const descriptionText = String(cfg.EVENT_DESCRIPTION || '').trim();
  const deadline = toDate_(cfg.RSVP_DEADLINE);

  return {
    title: String(cfg.EVENT_TITLE || 'Esküvő').trim(),
    location: String(cfg.EVENT_LOCATION || '').trim(),
    start,
    end,
    tz,
    dateText,
    dateShort: `${Utilities.formatDate(start, tz, 'yyyy')}. ${HU_MONTHS[Number(Utilities.formatDate(start, tz, 'M')) - 1]} ${Utilities.formatDate(start, tz, 'd')}.`,
    descriptionText,
    descriptionHtml: escapeHtml_(descriptionText).replace(/\r?\n/g, '<br>'),
    deadlineText: deadline ? formatHuDate_(deadline, tz) : '',
  };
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

function gcalLink_(ev, rsvpLink) {
  const params = {
    action: 'TEMPLATE',
    text: ev.title,
    dates: `${utcStamp_(ev.start)}/${utcStamp_(ev.end)}`,
    details: `${ev.descriptionText}\n\nVisszajelzés: ${rsvpLink}`.trim(),
    location: ev.location,
  };
  const query = Object.keys(params)
    .map((k) => `${k}=${encodeURIComponent(params[k])}`)
    .join('&');
  return `https://calendar.google.com/calendar/render?${query}`;
}

/** One .ics blob shared by all guests (no personal data inside). */
function buildIcs_(cfg) {
  const ev = eventView_(cfg);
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
    `DESCRIPTION:${escapeIcs_(`${ev.descriptionText}\n\nTudnivalók: ${infoLink_(cfg)}`.trim())}`,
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
