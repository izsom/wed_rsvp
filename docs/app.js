(function () {
  'use strict';

  const cfg = window.RSVP_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const STATES = ['state-loading', 'state-invalid', 'state-closed', 'rsvp-form', 'state-success', 'state-error'];

  const ANSWER_LABELS = { yes: 'Igen', maybe: 'Talán', no: 'Nem' };
  const SUCCESS_MESSAGES = {
    yes: 'Nagyon örülünk, hogy velünk ünnepelsz! Minden tudnivalót megtalálsz az esküvő oldalán.',
    maybe: 'Rögzítettük: talán. Ha eldöntötted, ezen a linken bármikor frissítheted a válaszod.',
    no: 'Sajnáljuk, hogy nem tudsz részt venni. Ha változik a helyzet, ezen a linken módosíthatod a válaszod.',
  };
  const ERROR_MESSAGES = {
    invalid: 'Kérjük, válaszd ki, hogy részt veszel-e.',
    unknown_token: 'A meghívó linkje érvénytelen. Kérjük, nyisd meg közvetlenül az e-mailből.',
    closed: 'A visszajelzési határidő lejárt.',
  };

  const token = new URLSearchParams(window.location.search).get('t');
  const form = $('rsvp-form');
  const submitBtn = $('submit-btn');
  let guest = null;

  function show(id) {
    STATES.forEach((s) => { $(s).hidden = s !== id; });
  }

  function setText(id, text) {
    const el = $(id);
    el.textContent = text || '';
    el.hidden = !text;
  }

  // Extra questions: form fields named "Q_…" map 1:1 to Sheet columns (see index.html).
  function questionFields() {
    return form.querySelectorAll('[name^="Q_"]');
  }

  function isChoice(el) {
    return el.type === 'radio' || el.type === 'checkbox';
  }

  function readQuestions() {
    const out = {};
    questionFields().forEach((el) => {
      if (!(el.name in out)) out[el.name] = '';
      if (el.closest('[data-show-for]')?.hidden || (isChoice(el) && !el.checked)) return;
      const value = el.value.trim();
      if (value) out[el.name] = out[el.name] ? `${out[el.name]}, ${value}` : value;
    });
    return out;
  }

  function fillQuestions(values) {
    questionFields().forEach((el) => {
      const value = String(values[el.name] ?? '');
      if (isChoice(el)) el.checked = value.split(', ').includes(el.value);
      else el.value = value;
      if (el.tagName === 'SELECT' && el.selectedIndex < 0) el.selectedIndex = 0;
    });
  }

  function updateConditional() {
    const answer = form.querySelector('input[name="answer"]:checked')?.value;
    form.querySelectorAll('[data-show-for]').forEach((el) => {
      el.hidden = !answer || !el.dataset.showFor.split(' ').includes(answer);
    });
  }

  function isConfigured() {
    return cfg.WEB_APP_URL && !cfg.WEB_APP_URL.includes('IDE_JON_A_DEPLOYMENT_ID');
  }

  document.querySelectorAll('.contact').forEach((el) => {
    el.textContent = cfg.CONTACT_EMAIL || '';
  });

  async function load() {
    show('state-loading');
    if (!token) return show('state-invalid');
    if (!isConfigured()) {
      $('error-message').textContent = 'Az oldal még nincs beállítva (WEB_APP_URL a config.js-ben).';
      return show('state-error');
    }
    try {
      const res = await fetch(`${cfg.WEB_APP_URL}?t=${encodeURIComponent(token)}`, { cache: 'no-store' });
      const data = await res.json();
      if (!data.ok) return show('state-invalid');
      guest = data;
      render();
    } catch (err) {
      console.error(err);
      show('state-error');
    }
  }

  function render() {
    const ev = guest.event || {};
    if (ev.title) {
      $('event-title').textContent = ev.title;
      document.title = `Visszajelzés – ${ev.title}`;
    }
    setText('event-date', ev.dateText);
    setText('event-location', ev.location);
    setText('event-description', ev.description);
    setText('deadline', ev.deadlineText ? `Visszajelzési határidő: ${ev.deadlineText}` : '');
    if (ev.contact) {
      document.querySelectorAll('.contact').forEach((el) => { el.textContent = ev.contact; });
    }

    if (guest.closed) return show('state-closed');

    $('greeting').textContent = guest.name ? `Kedves ${guest.name}!` : 'Kedves Vendégünk!';
    setText('previous-answer', guest.answer
      ? `Korábbi válaszod: ${ANSWER_LABELS[guest.answer]}. Itt módosíthatod.`
      : '');
    if (guest.answer) {
      const radio = form.querySelector(`input[name="answer"][value="${guest.answer}"]`);
      if (radio) radio.checked = true;
    }
    $('comment').value = guest.comment || '';
    fillQuestions(guest.questions || {});
    updateConditional();
    show('rsvp-form');
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const checked = form.querySelector('input[name="answer"]:checked');
    if (!checked) return setText('form-error', ERROR_MESSAGES.invalid);
    setText('form-error', '');

    const payload = {
      token,
      answer: checked.value,
      comment: $('comment').value.trim(),
      questions: readQuestions(),
      website: $('website').value,
    };

    submitBtn.disabled = true;
    submitBtn.textContent = 'Küldés…';
    try {
      const res = await fetch(cfg.WEB_APP_URL, {
        method: 'POST',
        // text/plain keeps this a "simple" request → no CORS preflight (Apps Script can't answer one).
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.ok) {
        if (data.error === 'closed') return show('state-closed');
        return setText('form-error', ERROR_MESSAGES[data.error] || 'Nem sikerült elküldeni. Kérjük, próbáld újra.');
      }
      guest.answer = payload.answer;
      guest.comment = payload.comment;
      guest.questions = payload.questions;
      $('success-message').textContent = SUCCESS_MESSAGES[payload.answer];
      show('state-success');
    } catch (err) {
      console.error(err);
      setText('form-error', 'Nem sikerült kapcsolódni. Ellenőrizd az internetkapcsolatot, és próbáld újra.');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Visszajelzés küldése';
    }
  });

  form.addEventListener('change', (e) => {
    if (e.target.name === 'answer') updateConditional();
  });
  $('change-btn').addEventListener('click', render);
  $('retry-btn').addEventListener('click', load);

  load();
})();
