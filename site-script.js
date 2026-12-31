// Jerry Lyons | Next Step Realty — site interactions
// Lead forms submit to two places at once:
//   1. Follow Up Boss directly, via a Cloudflare Worker relay (FUB_RELAY_URL)
//      that calls FUB's official /events API. This creates a fully structured
//      lead — name, address, tags, correct lead type — and triggers FUB's own
//      agent-assignment and automation rules.
//   2. Formspree, which forwards a plain-text copy to Jerry's FUB lead-capture
//      email as a backup safety net in case the relay is ever down.
// A failure in one never blocks the other. Each one reports true (it arrived)
// or false, and the visitor only sees "thanks" when at least one arrived. If
// both fail, the form stays filled in and asks them to call or text Jerry.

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
  }).then(function (response) { return response.ok; }).catch(function () { return false; });
}

// Waits for the lead requests (max a few seconds), then opens the thank-you page.
function goToThankYou(url, promises) {
  var done = false;
  function go() { if (!done) { done = true; window.location.href = url; } }
  Promise.all(promises.map(function (p) { return Promise.resolve(p).catch(function () {}); })).then(go);
  setTimeout(go, 4000);
}

// Records one GA4 lead per submission as soon as any copy of the lead arrives.
function trackLeadWhenArrived(form, promises) {
  var tracked = false;
  promises.forEach(function (p) {
    Promise.resolve(p).then(function (ok) {
      if (!ok || tracked) return;
      tracked = true;
      try {
        if (typeof window.jlTrackLead === 'function') window.jlTrackLead(form.id || 'website-form');
      } catch (e) {}
    }).catch(function () {});
  });
  return promises;
}

// True once the lead has arrived somewhere. Gives a slow second copy up to 3
// more seconds to finish. False when every copy failed or nothing answered in 20 seconds.
function leadArrived(promises) {
  return new Promise(function (resolve) {
    var anyArrived = false;
    var checks = promises.map(function (p) {
      return Promise.resolve(p).then(function (ok) {
        if (ok && !anyArrived) { anyArrived = true; setTimeout(function () { resolve(true); }, 3000); }
      }).catch(function () {});
    });
    Promise.all(checks).then(function () { resolve(anyArrived); });
    setTimeout(function () { resolve(anyArrived); }, 20000);
  });
}

// Both copies failed: say so, and give the visitor a way to reach Jerry now.
function showLeadError(form) {
  var box = form.querySelector('.lead-send-error');
  if (!box) {
    box = document.createElement('p');
    box.className = 'lead-send-error';
    box.setAttribute('role', 'alert');
    box.style.cssText = 'margin:14px 0 0;padding:12px 14px;border:1px solid #b3261e;background:#fff;color:#8c1d18;font-weight:600;line-height:1.5';
    box.innerHTML = 'Your message did not go through. Please <a href="tel:+14104303877" style="color:#8c1d18;text-decoration:underline">call</a> or <a href="sms:+14104303877" style="color:#8c1d18;text-decoration:underline">text</a> Jerry at (410) 430-3877, or try again.';
    form.appendChild(box);
  }
  box.style.display = 'block';
}

// Locks the button while a form sends, so one click makes one lead.
function setSending(form, sending) {
  var btn = form.querySelector('button[type="submit"]');
  if (sending) { var old = form.querySelector('.lead-send-error'); if (old) old.style.display = 'none'; }
  if (!btn) return;
  if (sending) { btn.dataset.label = btn.textContent; btn.textContent = 'Sending…'; } else if (btn.dataset.label) { btn.textContent = btn.dataset.label; }
  btn.disabled = sending;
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

// Sends a lead to Follow Up Boss via the relay, which saves it first. Resolves
// to true only when the relay says it has the lead.
function sendToFUB(formType, tagsCsv, values, pageUrl) {
  if (!FUB_RELAY_URL || FUB_RELAY_URL.indexOf('REPLACE-WITH') !== -1) return Promise.resolve(false);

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
  }).then(function (response) {
    return response.json().catch(function () { return {}; }).then(function (body) {
      return Boolean((response.ok && body.ok) || body.leadSaved);
    });
  }).catch(function () { return false; });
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
      setSending(form, true);
      leadArrived(trackLeadWhenArrived(form, [fubSent, backupSent])).then(function (ok) {
        if (!ok) { setSending(form, false); showLeadError(form); return; }
        if (form.dataset.thankYou) { window.location.href = form.dataset.thankYou; return; }
        setSending(form, false);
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
        setSending(quizForm, true);
        var quizSent = sendToFUB('quiz', state.intent || 'General Inquiry', values);

        var formData = new FormData(quizForm);
        formData.append('_subject', 'New Website Lead: Quiz (' + (state.intentLabel || 'General Inquiry') + ')');
        formData.append('intent', state.intent || '');
        formData.append('timeline', state.timeline || '');

        leadArrived(trackLeadWhenArrived(quizForm, [quizSent, sendToFormspree(formData)])).then(function (ok) {
          setSending(quizForm, false);
          if (!ok) { showLeadError(quizForm); return; }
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

      setSending(footerForm, true);
      leadArrived(trackLeadWhenArrived(footerForm, [sendToFUB('footer-contact', intent, values), sendToFormspree(formData)])).then(function (ok) {
        setSending(footerForm, false);
        if (!ok) { showLeadError(footerForm); return; }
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

      var valuationReceived;
      var valuationArrived = new Promise(function (resolve) { valuationReceived = resolve; });
      trackLeadWhenArrived(valForm, [valuationArrived]);

      fetch(FUB_RELAY_URL, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
      }).then(function (response) {
        return response.json().catch(function () { return {}; }).then(function (body) {
          if (!response.ok || !body.ok) {
            var failed = new Error(body.error || 'We could not complete the report.');
            failed.leadSaved = Boolean(body.leadSaved);
            throw failed;
          }
          return body;
        });
      }).then(function (report) {
        valuationReceived(true);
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
        function finish(text) {
          status.textContent = text;
          submitButton.disabled = false;
          submitButton.textContent = originalLabel;
        }
        // No estimate, but Jerry still has the request.
        var received = ' Jerry received your request. You can also call or text him at (410) 430-3877.';
        var failText = error instanceof TypeError ? 'We could not reach the estimate service.' : (error.message || 'We could not complete the report.');
        if (error.leadSaved) { valuationReceived(true); finish(failText + received); return; }
        sendToFormspree(formData).then(function (ok) {
          if (ok) valuationReceived(true);
          finish(ok ? failText + received : 'Your request did not go through. Please call or text Jerry at (410) 430-3877.');
        });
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
