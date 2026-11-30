// Jerry Lyons | Next Step Realty — site interactions
// Lead forms submit to two places at once:
//   1. Follow Up Boss directly, via a Cloudflare Worker relay (FUB_RELAY_URL)
//      that calls FUB's official /events API. This creates a fully structured
//      lead — name, address, tags, correct lead type — and triggers FUB's own
//      agent-assignment and automation rules.
//   2. Formspree, which forwards a plain-text copy to Jerry's FUB lead-capture
//      email as a backup safety net in case the relay is ever down.
// Both are fire-and-forget: a failure in one never blocks the other, and never
// blocks the on-page "thanks" confirmation the visitor sees.

var FORMSPREE_ENDPOINT = 'https://formspree.io/f/mbdnozpq';

// Cloudflare Worker relay for Follow Up Boss integration
var FUB_RELAY_URL = 'https://fub-lead-relay.jerry-3a4.workers.dev';

// ---------------------------------------------------------------------------
// Ad tracking (added 2026-11-29 for Jerry's Google + Meta ads).
// When someone lands with utm_* / gclid / fbclid in the link, remember the
// FIRST such visit for 90 days (localStorage, this browser only, no cookies)
// and send it with every form so FUB can show which ad brought the lead.
// ---------------------------------------------------------------------------
var AD_TOUCH_KEY = 'jl_ad_touch';
var AD_TOUCH_DAYS = 90;
var AD_TOUCH_FIELDS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid'];
var currentPageTouch = null; // fallback when localStorage is blocked (private mode)

function readStoredTouch() {
  try {
    var raw = window.localStorage.getItem(AD_TOUCH_KEY);
    if (!raw) return null;
    var touch = JSON.parse(raw);
    var age = Date.now() - Date.parse(touch && touch.first_seen || '');
    if (age >= 0 && age <= AD_TOUCH_DAYS * 86400000) return touch;
    window.localStorage.removeItem(AD_TOUCH_KEY); // older than 90 days
  } catch (e) {}
  return null;
}

function readAdTouch() {
  return readStoredTouch() || currentPageTouch;
}

function captureAdTouch() {
  try {
    var params = new URLSearchParams(window.location.search);
    var touch = {};
    var found = false;
    AD_TOUCH_FIELDS.forEach(function (key) {
      var val = params.get(key);
      if (val) { touch[key] = String(val).slice(0, 150); found = true; }
    });
    if (!found) return;
    touch.landing_page = window.location.pathname;
    touch.first_seen = new Date().toISOString();
    currentPageTouch = touch;
    try {
      if (!readStoredTouch()) window.localStorage.setItem(AD_TOUCH_KEY, JSON.stringify(touch)); // first touch wins
    } catch (e) {}
  } catch (e) {}
}

// Flat copy of the ad fields (strings only) for the relay and Formspree.
function adTouchFields() {
  var touch = readAdTouch();
  var out = {};
  if (!touch) return out;
  AD_TOUCH_FIELDS.concat(['landing_page', 'first_seen']).forEach(function (key) {
    if (touch[key]) out[key] = String(touch[key]);
  });
  return out;
}

function appendAdFields(formData) {
  var fields = adTouchFields();
  Object.keys(fields).forEach(function (key) { formData.append(key, fields[key]); });
}

captureAdTouch();

// Posts the Formspree backup copy. keepalive lets it finish even if the page
// moves on to a thank-you page.
function sendToFormspree(formData) {
  appendAdFields(formData);
  return fetch(FORMSPREE_ENDPOINT, {
    method: 'POST',
    body: formData,
    headers: { 'Accept': 'application/json' },
    keepalive: true
  }).catch(function () { /* non-fatal */ });
}

// Waits for the lead requests (max a few seconds), then opens the thank-you page.
function goToThankYou(url, promises) {
  var done = false;
  function go() { if (!done) { done = true; window.location.href = url; } }
  Promise.all(promises.map(function (p) { return Promise.resolve(p).catch(function () {}); })).then(go);
  setTimeout(go, 4000);
}

// Reads every field out of a form into a plain object.
function collectFormValues(form) {
  var values = {};
  var fd = new FormData(form);
  fd.forEach(function (val, key) {
    if (typeof val === 'string') values[key] = val;
  });
  return values;
}

// Sends a lead straight to Follow Up Boss via the relay. Non-blocking and
// silently no-ops if the relay isn't configured yet or the request fails —
// the Formspree backup still covers the lead either way.
function sendToFUB(formType, tagsCsv, values, pageUrl) {
  if (!FUB_RELAY_URL || FUB_RELAY_URL.indexOf('REPLACE-WITH') !== -1) return;

  var name = values.name || '';
  var firstName = values.firstName || '';
  var lastName = values.lastName || '';
  if (!firstName && name) {
    var parts = name.trim().split(/\s+/);
    firstName = parts.shift() || '';
    lastName = parts.join(' ');
  }

  var knownKeys = ['name', 'firstName', 'lastName', 'email', 'phone', 'address', 'city', 'state', 'zip', 'timeline'];
  var extra = [];
  Object.keys(values).forEach(function (k) {
    if (knownKeys.indexOf(k) === -1 && values[k]) extra.push(k + ': ' + values[k]);
  });

  var payload = {
    formType: formType,
    tags: tagsCsv ? tagsCsv.split(',').map(function (t) { return t.trim(); }).filter(Boolean) : [],
    firstName: firstName,
    lastName: lastName,
    email: values.email || '',
    phone: values.phone || '',
    address: values.address || '',
    city: values.city || '',
    state: values.state || '',
    zip: values.zip || '',
    timeline: values.timeline || '',
    message: extra.join('; '),
    pageUrl: pageUrl || window.location.href,
    utm: adTouchFields()
  };

  return fetch(FUB_RELAY_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    keepalive: true
  }).catch(function () { /* non-fatal; Formspree backup still covers this lead */ });
}

document.addEventListener('DOMContentLoaded', function () {
  // Mobile nav toggle
  var toggle = document.querySelector('.menu-toggle');
  var nav = document.querySelector('.main-nav');
  if (toggle && nav) {
    toggle.addEventListener('click', function () {
      var isOpen = nav.style.display === 'flex';
      nav.style.display = isOpen ? 'none' : 'flex';
      nav.style.flexDirection = 'column';
      nav.style.position = 'absolute';
      nav.style.top = '64px';
      nav.style.left = '0';
      nav.style.right = '0';
      nav.style.background = '#fff';
      nav.style.padding = '18px 24px';
      nav.style.borderBottom = '1px solid #E4E2DA';
    });
  }

  // Floating chat widget (Ben Kinney-style proactive greeting)
  var chatWidget = document.getElementById('chat-widget');
  if (chatWidget) {
    var chatGreeting = document.getElementById('chat-greeting');
    var chatBubbleBtn = document.getElementById('chat-bubble-btn');
    var chatGreetingClose = document.getElementById('chat-greeting-close');
    var chatBadge = document.getElementById('chat-badge');

    var greetingTimer = setTimeout(function () {
      if (chatGreeting) chatGreeting.classList.add('visible');
    }, 2500);

    function dismissGreeting() {
      clearTimeout(greetingTimer);
      if (chatGreeting) chatGreeting.classList.remove('visible');
    }
    function clearBadge() {
      if (chatBadge) chatBadge.classList.add('hidden');
    }

    if (chatGreetingClose) {
      chatGreetingClose.addEventListener('click', function (e) {
        e.stopPropagation();
        dismissGreeting();
      });
    }
    if (chatGreeting) {
      chatGreeting.addEventListener('click', function () {
        clearBadge();
        dismissGreeting();
        if (chatBubbleBtn) chatBubbleBtn.click();
      });
    }
    if (chatBubbleBtn) {
      chatBubbleBtn.addEventListener('click', function () {
        clearBadge();
        dismissGreeting();
      });
    }
  }

  // Live lead-capture form submission (e.g. "Schedule My Free Call")
  document.querySelectorAll('form[data-lead-form]').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var panel = form.closest('.form-panel');
      var confirmBox = panel ? panel.querySelector('.confirm-box') : null;
      var values = collectFormValues(form);
      var formData = new FormData(form);
      formData.append('_subject', 'New Website Lead: ' + (form.dataset.leadForm || 'Website Form'));
      if (form.dataset.fubTags) formData.append('fub_tags', form.dataset.fubTags);

      var fubSent = sendToFUB(form.dataset.leadForm || 'general', form.dataset.fubTags || '', values);
      var backupSent = sendToFormspree(formData);

      // Forms with data-thank-you go to their thank-you page (where the ad
      // "Lead" conversion fires); the rest keep the on-page confirmation.
      if (form.dataset.thankYou) {
        var btn = form.querySelector('button[type="submit"]');
        if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
        goToThankYou(form.dataset.thankYou, [fubSent, backupSent]);
        return;
      }
      backupSent.finally(function () {
        form.style.display = 'none';
        if (confirmBox) confirmBox.style.display = 'block';
      });
    });
  });

  // Home value thank-you page: show the estimate the form just returned.
  var tyHomeValue = document.getElementById('ty-home-value');
  if (tyHomeValue) {
    var report = null;
    try { report = JSON.parse(window.sessionStorage.getItem('jl_home_value_report') || 'null'); } catch (e) {}
    if (report && report.estimate) {
      document.getElementById('val-estimate').textContent = formatValuationMoney(report.estimate);
      document.getElementById('val-low').textContent = formatValuationMoney(report.rangeLow);
      document.getElementById('val-high').textContent = formatValuationMoney(report.rangeHigh);
      document.getElementById('val-address').textContent = report.formattedAddress || '';
      document.getElementById('val-email').textContent = report.emailedTo || 'your email';
      var tyMonthly = document.getElementById('val-monthly-note');
      if (tyMonthly) tyMonthly.textContent = report.monthlyUpdates ? 'You are also signed up for a refreshed home value and neighborhood market update once a month. You can unsubscribe anytime.' : '';
      tyHomeValue.style.display = 'block';
    } else {
      var tyFallback = document.getElementById('ty-home-value-fallback');
      if (tyFallback) tyFallback.style.display = 'block';
    }
  }

  // Guided quiz modal (Ben Kinney-style: intent -> timeline -> contact -> thanks)
  var quizOverlay = document.getElementById('quiz-overlay');
  if (quizOverlay) {
    var progressBar = document.getElementById('quiz-progress-bar');
    var steps = quizOverlay.querySelectorAll('.quiz-step');
    var state = { intent: null, intentLabel: null, timeline: null };

    function goToStep(n) {
      steps.forEach(function (s) {
        s.classList.toggle('active', s.getAttribute('data-step') === String(n));
      });
      if (progressBar) progressBar.style.width = (n * 25) + '%';
    }
    function openQuiz() {
      state = { intent: null, intentLabel: null, timeline: null };
      goToStep(1);
      quizOverlay.classList.add('open');
    }
    function closeQuiz() {
      quizOverlay.classList.remove('open');
    }
    document.querySelectorAll('[data-open-quiz]').forEach(function (btn) {
      btn.addEventListener('click', openQuiz);
    });
    var quizClose = document.getElementById('quiz-close');
    if (quizClose) quizClose.addEventListener('click', closeQuiz);
    var quizDone = document.getElementById('quiz-done');
    if (quizDone) quizDone.addEventListener('click', closeQuiz);
    quizOverlay.addEventListener('click', function (e) {
      if (e.target === quizOverlay) closeQuiz();
    });
    quizOverlay.querySelectorAll('[data-step="1"] .quiz-option-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.intent = btn.dataset.intent;
        state.intentLabel = btn.dataset.answer;
        goToStep(2);
      });
    });
    quizOverlay.querySelectorAll('[data-step="2"] .quiz-option-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.timeline = btn.dataset.answer;
        goToStep(3);
      });
    });
    quizOverlay.querySelectorAll('.quiz-back').forEach(function (btn) {
      btn.addEventListener('click', function () {
        goToStep(btn.dataset.back);
      });
    });
    var quizForm = document.getElementById('quiz-contact-form');
    if (quizForm) {
      quizForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var heading = document.getElementById('quiz-thanks-heading');
        var body = document.getElementById('quiz-thanks-body');
        var label = state.intentLabel || 'your situation';
        if (body) {
          body.textContent = "Thanks — since you're " + label.toLowerCase() + " (timeline: " + (state.timeline || 'flexible') + "), I'll follow up personally within one business day with next steps tailored to that.";
        }

        var values = collectFormValues(quizForm);
        values.timeline = state.timeline || '';
        sendToFUB('quiz', state.intent || 'General Inquiry', values);

        var formData = new FormData(quizForm);
        formData.append('_subject', 'New Website Lead: Quiz (' + (state.intentLabel || 'General Inquiry') + ')');
        formData.append('intent', state.intent || '');
        formData.append('timeline', state.timeline || '');

        sendToFormspree(formData).finally(function () {
          goToStep(4);
        });
      });
    }
  }

  // Footer contact form submission
  var footerForm = document.getElementById('footer-contact-form');
  if (footerForm) {
    footerForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var select = footerForm.querySelector('select[name="footer-intent"]');
      var intent = select ? select.value : 'General Inquiry';
      var confirmBox = footerForm.parentElement.querySelector('.confirm-box');
      var values = collectFormValues(footerForm);
      var formData = new FormData(footerForm);
      formData.append('_subject', 'New Website Lead: Footer Form (' + intent + ')');

      sendToFUB('footer-contact', intent, values);

      sendToFormspree(formData).finally(function () {
        footerForm.style.display = 'none';
        if (confirmBox) confirmBox.style.display = 'block';
      });
    });
  }

  // Home valuation form — the secure Worker retrieves a real automated value,
  // creates the FUB lead, and emails a branded report from Jerry's work mailbox.
  var valForm = document.getElementById('valuation-form');
  if (valForm) {
    // Mailed postcard/letter QR codes link here with ?src=mail-<batch>: keep it with the lead.
    var mailSrc = (location.search.match(/[?&]src=(mail-[\w-]{1,20})/) || [])[1] || '';
    var mailField = document.getElementById('val-mail-source');
    if (mailField && mailSrc) mailField.value = mailSrc.toLowerCase();
    valForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var resultBox = document.getElementById('valuation-result');
      var values = collectFormValues(valForm);
      // Monthly updates are a separate, optional opt-in. The required "consent"
      // box only covers the requested report and follow-up about this request.
      var monthlyOptIn = values.monthlyUpdates === 'yes';
      var fubTags = 'Website Seller Lead, Home Valuation Lead' + (monthlyOptIn ? ', Home Report Subscriber' : '');
      var submitButton = document.getElementById('valuation-submit');
      var status = document.getElementById('valuation-status');
      var originalLabel = submitButton.textContent;
      status.className = 'valuation-status';
      status.textContent = 'Calculating your estimate and preparing the email…';
      submitButton.disabled = true;
      submitButton.textContent = 'Preparing report…';

      var payload = {
        formType: 'home-valuation',
        tags: fubTags.split(',').map(function (tag) { return tag.trim(); }),
        firstName: values.firstName || '', lastName: values.lastName || '',
        email: values.email || '', phone: values.phone || '',
        address: values.address || '', city: values.city || '', state: values.state || '', zip: values.zip || '',
        timeline: values.timeline || '', consent: values.consent === 'yes', monthlyOptIn: monthlyOptIn, company: values.company || '',
        message: values.mailSource ? 'Came from mailed piece QR code (' + values.mailSource + ')' : '',
        pageUrl: window.location.href,
        utm: adTouchFields()
      };

      var formData = new FormData(valForm);
      formData.append('_subject', 'New Website Lead: Website – Home Valuation');
      formData.append('fub_tags', fubTags);

      fetch(FUB_RELAY_URL, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
      }).then(function (response) {
        return response.json().catch(function () { return {}; }).then(function (body) {
          if (!response.ok || !body.ok) throw new Error(body.error || 'We could not complete the report.');
          return body;
        });
      }).then(function (report) {
        // Normal path: save the estimate and open the thank-you page, which shows it.
        var saved = false;
        try {
          window.sessionStorage.setItem('jl_home_value_report', JSON.stringify({
            estimate: report.estimate, rangeLow: report.rangeLow, rangeHigh: report.rangeHigh,
            formattedAddress: report.formattedAddress || payload.address,
            emailedTo: report.emailedTo || payload.email, monthlyUpdates: Boolean(report.monthlyUpdates)
          }));
          saved = true;
        } catch (e) {}
        if (saved) {
          status.textContent = 'Done! Opening your estimate…';
          goToThankYou('site-thank-you-home-value.html', [sendToFormspree(formData)]);
          return;
        }
        // Storage blocked: show the estimate right here, like before.
        document.getElementById('val-estimate').textContent = formatValuationMoney(report.estimate);
        document.getElementById('val-low').textContent = formatValuationMoney(report.rangeLow);
        document.getElementById('val-high').textContent = formatValuationMoney(report.rangeHigh);
        document.getElementById('val-address').textContent = report.formattedAddress || payload.address;
        document.getElementById('val-email').textContent = report.emailedTo || payload.email;
        var monthlyNote = document.getElementById('val-monthly-note');
        if (monthlyNote) {
          monthlyNote.textContent = report.monthlyUpdates
            ? 'You are also enrolled for a refreshed home value and neighborhood market update once a month. You can unsubscribe anytime.'
            : '';
        }
        valForm.style.display = 'none';
        if (resultBox) resultBox.style.display = 'block';
        sendToFormspree(formData); // FUB already has the structured lead
      }).catch(function (error) {
        status.className = 'valuation-status error';
        status.textContent = error.message || 'We could not complete the report. Please verify the address or call Jerry at (410) 430-3877.';
        submitButton.disabled = false;
        submitButton.textContent = originalLabel;
      });
    });
  }
});

function formatValuationMoney(value) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(Number(value) || 0);
}

// Anonymous page-view counter: page path + the site the visitor came from.
// No cookies, no IP or personal data stored. Lets the website agent see which
// pages people visit and where they come from (Google, Facebook, etc.).
(function () {
  try {
    var host = location.hostname;
    if (host !== 'jerrylyonsrealestate.com' && host !== 'www.jerrylyonsrealestate.com') return;
    var ref = '';
    try { ref = document.referrer ? new URL(document.referrer).hostname : ''; } catch (e) {}
    // Mailed-piece QR codes link here with ?src=mail-<batch>; count those scans as their own "source".
    var src = (location.search.match(/[?&]src=(mail-[\w-]{1,20})/) || [])[1];
    if (src) ref = 'qr-' + src.toLowerCase();
    var payload = JSON.stringify({ p: location.pathname, r: ref });
    navigator.sendBeacon('https://jerry-chat-agent.jerry-3a4.workers.dev/hit', new Blob([payload], { type: 'text/plain' }));
  } catch (e) {}
})();
