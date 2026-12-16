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
  // Accepts 400000, 400,000, $400k and 1.2m. Returns null when the text isn't a plain amount.
  var parse = function (id) {
    var s = $(id).value.toLowerCase().replace(/[$,%\s]/g, '');
    if (s === '') return 0;
    var m = /^(\d+\.?\d*|\.\d+)([km]?)$/.exec(s);
    return m ? parseFloat(m[1]) * (m[2] === 'k' ? 1000 : m[2] === 'm' ? 1000000 : 1) : null;
  };
  var num = function (id) { return parse(id) || 0; };
  var names = { 'c-price': 'sale price', 'c-payoff': 'mortgage payoff', 'c-list': "your brokerage's compensation", 'c-buy': "buyer's agent compensation", 'c-tax': 'transfer and recordation taxes', 'c-fees': 'title fees', 'c-credit': 'repairs and credits' };
  var blank = function (id) { return $(id).value.trim() === ''; };
  var usd = function (n) { return (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US'); };
  var wasOcc = true;
  function run() {
    var bc = $('c-county').value === 'bc', who = $('c-split').value;
    $('c-bc').hidden = !bc; $('c-oth').hidden = bc;
    if (who === 'ftb' && !$('c-occ').disabled) { wasOcc = $('c-occ').checked; $('c-occ').checked = true; }
    if (who !== 'ftb' && $('c-occ').disabled) $('c-occ').checked = wasOcc;
    $('c-occ').disabled = who === 'ftb';
    var price = num('c-price'), dl = $('c-lines'); dl.textContent = '';
    var bad = Object.keys(names).filter(function (id) { return parse(id) === null && (id !== 'c-tax' || !bc); });
    if (bad.length) { $('c-total').textContent = '$\u2014'; $('c-label').textContent = 'Estimated amount left'; $('c-warn').textContent = 'Use numbers only for: ' + bad.map(function (id) { return names[id]; }).join(', ') + '.'; return; }
    if (!price) { $('c-total').textContent = '$—'; $('c-label').textContent = 'Estimated amount left'; $('c-warn').textContent = 'Enter a sale price to start.'; return; }
    var lp = num('c-list'), bp = num('c-buy');
    if (lp > 100 || bp > 100) { $('c-label').textContent = 'Estimated amount left'; $('c-total').textContent = '$—'; $('c-warn').textContent = 'Enter compensation as a percent, not a dollar amount.'; return; }
    var lines = [['Sale price', price], ['Mortgage payoff', -num('c-payoff')], ["Your brokerage's compensation", -price * lp / 100], ["Buyer's agent compensation", -price * bp / 100],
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
    if (blank('c-list')) miss.push(names['c-list']);
    if (blank('c-buy')) miss.push("buyer's agent compensation");
    if (!bc && blank('c-tax')) miss.push('transfer and recordation taxes');
    if (blank('c-fees')) miss.push('title fees');
    $('c-warn').textContent = miss.length ? 'Not included yet: ' + miss.join(', ') + '.' : '';
  }
  ids.forEach(function (id) { $(id).addEventListener('input', run); $(id).addEventListener('change', run); });
  ['c-price', 'c-payoff', 'c-tax', 'c-fees', 'c-credit'].forEach(function (id) {
    $(id).addEventListener('blur', function () { var n = num(id); if (!blank(id) && parse(id) !== null) $(id).value = n.toLocaleString('en-US'); });
  });
  $('c-reset').addEventListener('click', function () {
    ids.forEach(function (id) { var e = $(id); if (e.type === 'checkbox') e.checked = true; else if (e.tagName === 'SELECT') e.selectedIndex = 0; else e.value = ''; });
    run(); $('c-price').focus();
  });
  run();
})();
