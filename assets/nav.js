// Shared bottom navigation + offline setup for every Matchday Tools page.
// Usage: <script src="<root>/assets/nav.js" data-page="home|squad|face|checklist"></script>
(function () {
  var me = document.currentScript;
  var root = new URL('../', me.src).href;
  var page = me.getAttribute('data-page');
  var items = [
    { id: 'home', href: '', label: 'Home', icon: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>' },
    { id: 'squad', href: 'squad-book/', label: 'Squad', icon: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.6c2.6-.2 4.8 1.3 5.5 4.4"/>' },
    { id: 'face', href: 'face-check/', label: 'Player check', icon: '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="9" cy="10" r="1"/><circle cx="15" cy="10" r="1"/><path d="M8.5 15c1.8 1.6 5.2 1.6 7 0"/>' },
    { id: 'checklist', href: 'checklist/', label: 'Checklist', icon: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M3.5 6l1.5 1.5L7.5 5M3.5 12l1.5 1.5L7.5 11M3.5 18l1.5 1.5L7.5 17"/>' }
  ];

  var css = document.createElement('style');
  css.textContent =
    'body{padding-bottom:calc(64px + env(safe-area-inset-bottom))}' +
    '.mt-nav{position:fixed;left:0;right:0;bottom:0;z-index:50;display:flex;background:#fff;border-top:1px solid #ddd;' +
    'padding-bottom:env(safe-area-inset-bottom);box-shadow:0 -2px 8px rgba(0,0,0,.05)}' +
    '.mt-nav a{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-height:58px;' +
    'font:12px/1.2 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#555;text-decoration:none}' +
    '.mt-nav a svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}' +
    '.mt-nav a[aria-current=page]{color:#0a5c36;font-weight:700}' +
    '.mt-nav a[aria-current=page] svg{stroke-width:2.4}' +
    '.mt-nav a:focus-visible,a:focus-visible,button:focus-visible,select:focus-visible,input:focus-visible,label:focus-within{outline:3px solid #f4c430;outline-offset:2px}' +
    '.mt-offline{position:fixed;top:0;left:0;right:0;z-index:60;background:#333;color:#fff;text-align:center;font:12px system-ui,sans-serif;padding:3px;display:none}' +
    'body.is-offline .mt-offline{display:block}' +
    '@media print{.mt-nav,.mt-offline{display:none!important}body{padding-bottom:0}}';
  document.head.appendChild(css);

  function build() {
    var nav = document.createElement('nav');
    nav.className = 'mt-nav';
    nav.setAttribute('aria-label', 'Main');
    nav.innerHTML = items.map(function (it) {
      return '<a href="' + root + it.href + '"' + (it.id === page ? ' aria-current="page"' : '') + '>' +
        '<svg viewBox="0 0 24 24" aria-hidden="true">' + it.icon + '</svg><span>' + it.label + '</span></a>';
    }).join('');
    document.body.appendChild(nav);

    var off = document.createElement('div');
    off.className = 'mt-offline';
    off.textContent = 'Offline: tools still work on this phone';
    document.body.appendChild(off);
    function net() { document.body.classList.toggle('is-offline', !navigator.onLine); }
    window.addEventListener('online', net); window.addEventListener('offline', net); net();
  }
  if (document.body) build(); else document.addEventListener('DOMContentLoaded', build);

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register(root + 'sw.js').catch(function () {});
  }
  window.MatchdayRoot = root;
})();
