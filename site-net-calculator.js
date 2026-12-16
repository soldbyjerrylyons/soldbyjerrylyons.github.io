// Seller net calculator. Runs in the browser only; nothing is stored or sent.
(function () {
  function taxes(price, who, occupied) {
    var ftb = who === 'ftb';
    var state = price * (ftb ? 0.0025 : 0.005);
    var county = Math.max(0, price - (occupied || ftb ? 22000 : 0)) * 0.015;
    var rec = Math.ceil(price / 500) * 2.5;
    var share = who === 'half' ? 0.5 : who === 'none' ? 0 : 1;
    return (state + county + rec) * share;
  }
  if (typeof module !== 'undefined') { module.exports = taxes; return; }
  var $ = function (id) { return document.getElementById(id); };
  var ids = ['c-price', 'c-payoff', 'c-list', 'c-buy', 'c-county', 'c-split', 'c-occ', 'c-tax', 'c-fees', 'c-credit'];
  var num = function (id) { var v = parseFloat($(id).value.replace(/[^0-9.]/g, '')); return isFinite(v) ? v : 0; };
  var blank = function (id) { return $(id).value.trim() === ''; };
  var usd = function (n) { return (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US'); };
  function run() {
    var bc = $('c-county').value === 'bc', who = $('c-split').value;
    $('c-bc').hidden = !bc; $('c-oth').hidden = bc;
    if (who === 'ftb') $('c-occ').checked = true;
    $('c-occ').disabled = who === 'ftb';
    var price = num('c-price'), dl = $('c-lines'); dl.textContent = '';
    if (!price) { $('c-total').textContent = '$—'; $('c-label').textContent = 'Estimated amount left'; $('c-warn').textContent = 'Enter a sale price to start.'; return; }
    var lp = num('c-list'), bp = num('c-buy');
    if (lp > 100 || bp > 100) { $('c-label').textContent = 'Estimated amount left'; $('c-total').textContent = '$—'; $('c-warn').textContent = 'Enter compensation as a percent, not a dollar amount.'; return; }
    var lines = [['Sale price', price], ['Mortgage payoff', -num('c-payoff')], ["Your agent's compensation", -price * lp / 100], ["Buyer's agent compensation", -price * bp / 100],
      ['Transfer and recordation taxes', -(bc ? taxes(price, who, $('c-occ').checked) : num('c-tax'))], ['Title and release fees', -num('c-fees')], ['Repairs, credits, HOA fees', -num('c-credit')]];
    var net = 0;
    lines.forEach(function (l) {
      net += l[1]; if (!l[1]) return;
      var dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = l[0]; dd.textContent = usd(l[1]); dl.appendChild(dt); dl.appendChild(dd);
    });
    $('c-total').textContent = usd(Math.abs(net));
    $('c-label').textContent = net < 0 ? 'Estimated shortfall you may need to cover' : 'Estimated amount left';
    var miss = [];
    if (blank('c-payoff')) miss.push('mortgage payoff');
    if (blank('c-list')) miss.push("your agent's compensation");
    if (blank('c-buy')) miss.push("buyer's agent compensation");
    if (!bc && blank('c-tax')) miss.push('transfer and recordation taxes');
    if (blank('c-fees')) miss.push('title fees');
    $('c-warn').textContent = miss.length ? 'Not included yet: ' + miss.join(', ') + '.' : '';
  }
  ids.forEach(function (id) { $(id).addEventListener('input', run); $(id).addEventListener('change', run); });
  ['c-price', 'c-payoff', 'c-tax', 'c-fees', 'c-credit'].forEach(function (id) {
    $(id).addEventListener('blur', function () { var n = num(id); if (!blank(id)) $(id).value = n.toLocaleString('en-US'); });
  });
  $('c-reset').addEventListener('click', function () {
    ids.forEach(function (id) { var e = $(id); if (e.type === 'checkbox') e.checked = true; else if (e.tagName === 'SELECT') e.selectedIndex = 0; else e.value = ''; });
    run(); $('c-price').focus();
  });
  run();
})();
