addEventListener('error', function (e) {
  if (!e.target || (e.target.tagName !== 'SCRIPT' && e.target.tagName !== 'LINK')) return;
  if (!sessionStorage.getItem('retried')) {
    sessionStorage.setItem('retried', '1');
    setTimeout(function () { location.reload(); }, 1500);
    return;
  }
  var button = document.createElement('button');
  button.textContent = 'Ongera ugerageze / Try again';
  button.style.cssText = 'position:fixed;left:24px;right:24px;bottom:40px;min-height:56px;border:3px solid #111;border-radius:28px;background:#f4e364;color:#111;font:700 17px sans-serif';
  button.onclick = function () { location.reload(); };
  document.body.appendChild(button);
}, true);
