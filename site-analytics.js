// Google Analytics 4 lead and contact tracking. No form fields or personal details are sent.
(function () {
  'use strict';
  function send(name, params) {
    try {
      if (typeof window.gtag === 'function') {
        params.transport_type = 'beacon';
        window.gtag('event', name, params);
      }
    } catch (e) {}
  }

  window.jlTrackLead = function (formId) {
    send('generate_lead', {
      form_id: String(formId || 'website-form'),
      page_path: window.location.pathname
    });
  };

  function onClick(e) {
    if (e.type === 'auxclick' && e.button !== 1) return;
    try {
      var target = e.target;
      if (target && target.nodeType !== 1) target = target.parentElement;
      var link = target && target.closest ? target.closest('a[href], area[href]') : null;
      if (!link) return;
      var href = (link.getAttribute('href') || '').trim().toLowerCase();
      if (href.indexOf('tel:') === 0) {
        send('phone_call_click', { page_path: window.location.pathname });
      } else if (href.indexOf('mailto:') === 0) {
        send('email_click', { page_path: window.location.pathname });
      }
    } catch (err) {}
  }

  document.addEventListener('click', onClick, true);
  document.addEventListener('auxclick', onClick, true);
})();
