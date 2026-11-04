(function () {
  'use strict';

  const cfg = window.RSVP_CONFIG || {};
  const $ = (id) => document.getElementById(id);
  const STATES = ['state-loading', 'state-invalid', 'state-closed', 'rsvp-form', 'state-success', 'state-error'];
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/; // same as EMAIL_RE in apps-script/Mailer.gs

  // Texts set from script, per page language (<html lang="hu"> → docs/index.html, lang="en" → docs/en/index.html,
  // the page English guests' links point to).
  const STRINGS = {
    hu: {
      answers: { yes: 'Igen', maybe: 'Talán', no: 'Nem' },
      success: {
        yes: 'Nagyon örülünk, hogy velünk ünnepelsz! Minden tudnivalót megtalálsz az esküvő oldalán.',
        maybe: 'Rögzítettük: talán. Ha eldöntötted, ezen a linken bármikor frissítheted a válaszod.',
        no: 'Sajnáljuk, hogy nem tudsz részt venni. Ha változik a helyzet, ezen a linken módosíthatod a válaszod.',
      },
      errors: {
        invalid: 'Kérjük, válaszd ki, hogy részt veszel-e.',
        unknown_token: 'A meghívó linkje érvénytelen. Kérjük, nyisd meg közvetlenül az e-mailből.',
        closed: 'A visszajelzési határidő lejárt.',
        invalid_email: 'Kérjük, adj meg egy érvényes e-mail címet – ide küldjük a visszaigazolást.',
        busy: 'Most sokan válaszolnak egyszerre. Kérjük, várj pár másodpercet, és küldd el újra.',
      },
      notConfigured: 'Az oldal még nincs beállítva (WEB_APP_URL a config.js-ben).',
      sendFailed: 'Nem sikerült elküldeni. Kérjük, próbáld újra.',
      offline: 'Nem sikerült kapcsolódni. Ellenőrizd az internetkapcsolatot, és próbáld újra.',
      sending: 'Küldés…',
      greeting: (name) => (name ? `Kedves ${name}!` : 'Kedves Vendégünk!'),
      previous: (label) => `Korábbi válaszod: ${label}. Itt módosíthatod.`,
      deadline: (text) => `Visszajelzési határidő: ${text}`,
      pageTitle: (title) => `Visszajelzés – ${title}`,
      sentTo: 'Visszaigazolást küldtünk ide: ',
    },
    en: {
      answers: { yes: 'Yes', maybe: 'Maybe', no: 'No' },
      success: {
        yes: "We're so happy you'll celebrate with us! You'll find all the details on the wedding page.",
        maybe: "Noted: maybe. Once you've decided, you can update your answer any time with this link.",
        no: "We're sorry you can't make it. If anything changes, you can update your answer with this link.",
      },
      errors: {
        invalid: 'Please let us know whether you can come.',
        unknown_token: "This invitation link isn't valid. Please open it directly from the email.",
        closed: 'The reply deadline has passed.',
        invalid_email: "Please enter a valid email address – we'll send your confirmation there.",
        busy: 'Lots of people are replying right now. Please wait a few seconds and send it again.',
      },
      notConfigured: 'This page is not set up yet (WEB_APP_URL in config.js).',
      sendFailed: "Your reply couldn't be sent. Please try again.",
      offline: "Couldn't connect. Check your internet connection and try again.",
      sending: 'Sending…',
      greeting: (name) => (name ? `Dear ${name},` : 'Dear guest,'),
      previous: (label) => `Your previous answer: ${label}. You can change it here.`,
      deadline: (text) => `Please reply by ${text}`,
      pageTitle: (title) => `RSVP – ${title}`,
      sentTo: "We've sent a confirmation to ",
    },
  };
  const lang = document.documentElement.lang === 'en' ? 'en' : 'hu';
  const T = STRINGS[lang];

  const token = new URLSearchParams(window.location.search).get('t');
  const form = $('rsvp-form');
  const submitBtn = $('submit-btn');
  const submitLabel = submitBtn.textContent;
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
      $('error-message').textContent = T.notConfigured;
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
    // The backend sends the event texts in the guest's language (Nyelv column), matching this page.
    if (ev.title) {
      $('event-title').textContent = ev.title;
      document.title = T.pageTitle(ev.title);
    }
    setText('event-date', ev.dateText);
    setText('event-location', ev.location);
    setText('event-description', ev.description);
    setText('deadline', ev.deadlineText ? T.deadline(ev.deadlineText) : '');
    if (ev.contact) {
      document.querySelectorAll('.contact').forEach((el) => { el.textContent = ev.contact; });
    }

    if (guest.closed) return show('state-closed');

    $('greeting').textContent = T.greeting(guest.name);
    setText('previous-answer', guest.answer ? T.previous(T.answers[guest.answer]) : '');
    if (guest.answer) {
      const radio = form.querySelector(`input[name="answer"][value="${guest.answer}"]`);
      if (radio) radio.checked = true;
    }
    $('email').value = guest.email || '';
    $('comment').value = guest.comment || '';
    fillQuestions(guest.questions || {});
    updateConditional();
    show('rsvp-form');
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const checked = form.querySelector('input[name="answer"]:checked');
    if (!checked) return setText('form-error', T.errors.invalid);
    const email = $('email').value.trim();
    if (!EMAIL_RE.test(email)) {
      $('email').focus();
      return setText('form-error', T.errors.invalid_email);
    }
    setText('form-error', '');

    const payload = {
      token,
      answer: checked.value,
      email,
      comment: $('comment').value.trim(),
      questions: readQuestions(),
      website: $('website').value,
    };

    submitBtn.disabled = true;
    submitBtn.textContent = T.sending;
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
        return setText('form-error', T.errors[data.error] || T.sendFailed);
      }
      guest.answer = payload.answer;
      guest.email = email;
      guest.comment = payload.comment;
      guest.questions = payload.questions;
      $('success-message').textContent = T.success[payload.answer];
      // Show where the confirmation went, so a typo is easy to spot (and fix via "change answer").
      const strong = document.createElement('strong');
      strong.textContent = email;
      $('success-email').replaceChildren(T.sentTo, strong, '.');
      show('state-success');
    } catch (err) {
      console.error(err);
      setText('form-error', T.offline);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = submitLabel;
    }
  });

  form.addEventListener('change', (e) => {
    if (e.target.name === 'answer') updateConditional();
  });
  $('change-btn').addEventListener('click', render);
  $('retry-btn').addEventListener('click', load);

  load();
})();
