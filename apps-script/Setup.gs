/**
 * Sheet menu, one-time setup, tokens, test send, daily trigger, status.
 */

// Plus-ones question (docs/index.html); summed into the expected headcount in showStatus().
// (Literal, not built from QUESTION_PREFIX: top-level code can't rely on Code.gs loading first.)
const PLUS_ONES_COL = 'Q_Kísérők';
const HEADER_COLOR = '#3d5e45';

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('RSVP')
    .addItem('1. Munkalapok létrehozása', 'setupSheets')
    .addItem('2. Tokenek generálása', 'generateTokens')
    .addItem('3. Teszt email magamnak', 'testSend')
    .addSeparator()
    .addItem('Save-the-date kiküldése (következő adag)', 'menuSendBatch')
    .addItem('Napi automatikus küldés bekapcsolása', 'enableDailyTrigger')
    .addItem('Napi automatikus küldés kikapcsolása', 'menuDisableDailyTrigger')
    .addSeparator()
    .addItem('Állapot / kvóta', 'showStatus')
    .addToUi();
}

/** Creates the three tabs with headers and example values. Never overwrites existing tabs. */
function setupSheets() {
  const ss = SpreadsheetApp.getActive();
  ss.setSpreadsheetTimeZone(Session.getScriptTimeZone());
  const created = [];

  if (!ss.getSheetByName(SHEETS.GUESTS)) {
    const sheet = ss.insertSheet(SHEETS.GUESTS);
    // Example question columns, matching the example fields in docs/index.html.
    const headers = GUEST_HEADERS.concat([COL.LANG, PLUS_ONES_COL, `${QUESTION_PREFIX}Étkezés`, `${QUESTION_PREFIX}Allergia`]);
    styleHeader_(sheet.getRange(1, 1, 1, headers.length).setValues([headers]));
    sheet.getRange(2, 2, 1, 3).setValues([['Teszt', 'Elek', Session.getEffectiveUser().getEmail()]]);
    sheet.setFrozenRows(1);
    const answerCol = GUEST_HEADERS.indexOf(COL.ANSWER) + 1;
    sheet.getRange(2, answerCol, sheet.getMaxRows() - 1, 1).setDataValidation(
      SpreadsheetApp.newDataValidation()
        .requireValueInList(Object.values(ANSWERS), true)
        .setAllowInvalid(false)
        .build()
    );
    sheet.getRange(2, headers.indexOf(COL.LANG) + 1, sheet.getMaxRows() - 1, 1).setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(['HU', 'EN'], true).build()
    );
    [COL.STD_SENT, COL.ANSWERED_AT, COL.CONFIRM_SENT].forEach((h) => {
      sheet.getRange(2, GUEST_HEADERS.indexOf(h) + 1, sheet.getMaxRows() - 1, 1)
        .setNumberFormat('yyyy-mm-dd hh:mm');
    });
    created.push(SHEETS.GUESTS);
  }

  if (!ss.getSheetByName(SHEETS.CONFIG)) {
    const sheet = ss.insertSheet(SHEETS.CONFIG);
    const rows = [
      ['Kulcs', 'Érték', 'Leírás'],
      ['EVENT_TITLE', 'Anna & Péter esküvője', 'Az esküvő neve (e-mailek, naptár, oldal)'],
      ['EVENT_START', new Date(2027, 5, 12, 15, 0), 'Kezdés (dátum + idő) – ez jelenik meg a meghívóban'],
      ['EVENT_LOCATION', 'Helyszín neve, 1234 Város, Fő utca 1.', 'Helyszín és cím (e-mailek, naptár, oldal)'],
      ['TIMEZONE', 'Europe/Vienna', 'Az esküvő időzónája'],
      ['EVENT_DESCRIPTION', 'Összeházasodunk! Tartsd szabadon a napot, szeretnénk, ha velünk ünnepelnél.', 'Rövid leírás (több sor is lehet)'],
      ['EVENT_TITLE_EN', "Anna & Péter's wedding", 'Az esküvő neve angolul (Nyelv = EN vendégeknek)'],
      ['EVENT_DESCRIPTION_EN', "We're getting married! Please save the date – we'd love you to celebrate with us.", 'Leírás angolul (Nyelv = EN vendégeknek)'],
      ['RSVP_DEADLINE', new Date(2027, 2, 31), 'Visszajelzési határidő (üresen hagyható)'],
      ['RSVP_BASE_URL', 'https://FELHASZNALONEV.github.io/own_rsvp/', 'A GitHub Pages oldal címe'],
      ['SENDER_NAME', 'Anna & Péter', 'Feladó neve az e-mailekben'],
      ['REPLY_TO', '', 'Válaszcím (üresen hagyva: a saját Gmail címed)'],
      ['DAILY_LIMIT', 80, 'Max. save-the-date e-mail futtatásonként'],
      ['CONFIRMATION_RESERVE', 15, 'Napi kvótából visszatartott e-mailek a visszaigazolásokhoz'],
    ];
    sheet.getRange(1, 1, rows.length, 3).setValues(rows);
    styleHeader_(sheet.getRange(1, 1, 1, 3));
    sheet.getRange('B3').setNumberFormat('yyyy-mm-dd hh:mm');
    sheet.getRange('B9').setNumberFormat('yyyy-mm-dd');
    sheet.setFrozenRows(1);
    sheet.autoResizeColumns(1, 3);
    created.push(SHEETS.CONFIG);
  }

  if (!ss.getSheetByName(SHEETS.LOG)) {
    const sheet = ss.insertSheet(SHEETS.LOG);
    styleHeader_(sheet.getRange(1, 1, 1, 4).setValues([['Időpont', 'Művelet', 'Token', 'Részletek']]));
    sheet.setFrozenRows(1);
    created.push(SHEETS.LOG);
  }

  SpreadsheetApp.getUi().alert(created.length
    ? `Létrehozva: ${created.join(', ')}. Töltsd ki a Beállítások lapot!`
    : 'Minden munkalap már létezik – nem változott semmi.');
}

function styleHeader_(range) {
  range.setFontWeight('bold').setBackground(HEADER_COLOR).setFontColor('#ffffff');
}

/** Fills empty Token cells (rows that have a name or email) with unique random tokens. */
function generateTokens() {
  const { sheet, values, idx } = readGuests_();
  const existing = new Set(values.slice(1).map((r) => String(r[idx[COL.TOKEN]]).trim()).filter(Boolean));
  let count = 0;

  for (let i = 1; i < values.length; i++) {
    const guest = guestFromRow_(sheet, idx, values, i);
    if (guest.token || (!guest.name && !guest.email)) continue;
    let token;
    do {
      token = Utilities.getUuid().replace(/-/g, '').slice(0, 16);
    } while (existing.has(token));
    existing.add(token);
    guest.set(COL.TOKEN, token);
    count++;
  }
  SpreadsheetApp.getUi().alert(`${count} új token generálva.`);
}

/**
 * Sends the save-the-date to your own address, once per language: for the first guest with a token
 * of each language in the Nyelv column (rows are not marked as sent).
 */
function testSend() {
  const ui = SpreadsheetApp.getUi();
  const { sheet, values, idx } = readGuests_();
  const byLang = {};
  for (let i = 1; i < values.length; i++) {
    const g = guestFromRow_(sheet, idx, values, i);
    if (g.token && !byLang[g.lang]) byLang[g.lang] = g;
  }
  const guests = Object.values(byLang);
  if (!guests.length) {
    ui.alert('Nincs tokennel rendelkező vendég. Futtasd előbb: Tokenek generálása.');
    return;
  }
  const me = Session.getEffectiveUser().getEmail();
  const cfg = getConfig_();
  guests.forEach((g) => sendSaveTheDateEmail_(cfg, g, me, buildIcs_(cfg, g.lang)));
  ui.alert(`Teszt e-mail elküldve ide: ${me}\n` +
    guests.map((g) => `${g.lang.toUpperCase()}: ${g.name} linkjével: ${rsvpLink_(cfg, g.token, g.lang)}`).join('\n'));
}

function menuSendBatch() {
  const r = sendSaveTheDates();
  SpreadsheetApp.getUi().alert(
    `Elküldve: ${r.sent}\nHiba: ${r.failed}\nVárakozik (kvóta miatt): ${r.pending}\nKihagyva (hiányzó token/e-mail): ${r.skipped}`
  );
}

/** Runs sendSaveTheDates() every day around 9:00 until everyone is sent (then removes itself). */
function enableDailyTrigger() {
  disableDailyTrigger_();
  ScriptApp.newTrigger('sendSaveTheDates').timeBased().everyDays(1).atHour(9).create();
  SpreadsheetApp.getUi().alert('Napi automatikus küldés bekapcsolva (kb. 9:00). Ha mindenki megkapta, magától kikapcsol.');
}

function menuDisableDailyTrigger() {
  const removed = disableDailyTrigger_();
  SpreadsheetApp.getUi().alert(removed ? 'Napi küldés kikapcsolva.' : 'Nem volt bekapcsolva.');
}

function disableDailyTrigger_() {
  let removed = 0;
  ScriptApp.getProjectTriggers()
    .filter((t) => t.getHandlerFunction() === 'sendSaveTheDates')
    .forEach((t) => { ScriptApp.deleteTrigger(t); removed++; });
  return removed;
}

function showStatus() {
  const { sheet, values, idx } = readGuests_();
  const s = { total: 0, sent: 0, notSent: 0, yes: 0, no: 0, maybe: 0, none: 0, headcount: 0 };
  for (let i = 1; i < values.length; i++) {
    const g = guestFromRow_(sheet, idx, values, i);
    if (!g.email && !g.name) continue;
    s.total++;
    g.stdSent ? s.sent++ : s.notSent++;
    const key = answerKey_(g.answer);
    key ? s[key]++ : s.none++;
    if (key === 'yes') s.headcount += 1 + numberOr_(g.questions[PLUS_ONES_COL], 0);
  }
  const triggerOn = ScriptApp.getProjectTriggers().some((t) => t.getHandlerFunction() === 'sendSaveTheDates');
  SpreadsheetApp.getUi().alert([
    `Vendégek: ${s.total}`,
    `Save-the-date elküldve: ${s.sent} | még nem: ${s.notSent}`,
    `Igen: ${s.yes} | Talán: ${s.maybe} | Nem: ${s.no} | Nincs válasz: ${s.none}`,
    idx[PLUS_ONES_COL] !== undefined ? `Várható létszám (Igen + kísérők): ${s.headcount}` : '',
    `Mai hátralévő e-mail kvóta: ${MailApp.getRemainingDailyQuota()}`,
    `Napi automatikus küldés: ${triggerOn ? 'BE' : 'KI'}`,
  ].filter(Boolean).join('\n'));
}
