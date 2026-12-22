// Manager portal as a web app. Registers the service worker and, on the
// dashboard, offers "keep it on this device" in the card at #a2hs (same
// pattern as the Elevate portal). Safe to load on any page: with no #a2hs
// box it only registers the service worker.
(function () {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js').catch(function () {}); });
  }

  var ua = navigator.userAgent;
  var ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  var KEY = 'grs_app_no', box = document.getElementById('a2hs'), ask = null;
  if (!box) return;

  function said() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function no() { try { localStorage.setItem(KEY, '1'); } catch (e) { /* fine */ } box.innerHTML = ''; }
  function offer(title, how, button) {
    if (installed || said()) return;
    box.innerHTML = '<div style="background:#fff;border:1px solid #e7e2d9;border-left:4px solid #EC4B32;border-radius:13px;padding:14px 18px 6px;margin:0 0 4px;font-size:14px;line-height:1.45;color:#17150f">'
      + '<b style="font-size:15.5px;letter-spacing:-.01em">' + title + '</b><p style="margin:4px 0 6px;color:#6f685d">' + how + '</p>'
      + '<div style="display:flex;gap:18px;align-items:center">'
      + (button ? '<button type="button" data-a="yes" style="min-height:44px;border:0;border-radius:9px;background:#EC4B32;color:#fff;font:inherit;font-weight:700;padding:0 20px;cursor:pointer">Install app</button>' : '')
      + '<button type="button" data-a="no" style="min-height:44px;border:0;background:none;color:#6f685d;font:inherit;font-weight:600;text-decoration:underline;padding:0;cursor:pointer">' + (button ? 'Not now' : 'Hide this') + '</button></div></div>';
  }
  box.addEventListener('click', function (e) {
    var a = e.target.getAttribute && e.target.getAttribute('data-a');
    if (a === 'no') no();
    if (a === 'yes' && ask) { ask.prompt(); ask.userChoice.then(function () { ask = null; box.innerHTML = ''; }); }
  });

  // Android and computers (Chrome, Edge): the browser hands over a one-tap install.
  addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); ask = e;
    var phone = /Android/.test(ua);
    offer('Keep GRS Safety on this ' + (phone ? 'phone' : 'computer'), 'It gets its own icon and opens like an app.', true);
  });
  addEventListener('appinstalled', function () { installed = true; box.innerHTML = ''; });

  // An iPhone has no button for this: it is done from the Share menu, in Safari.
  if (ios) {
    if (/FBAN|FBAV|Instagram|GSA\//.test(ua)) offer('Keep GRS Safety on your phone', 'Open this page in <b>Safari</b> to add it to your home screen.', false);
    else offer('Keep GRS Safety on your phone', 'Tap <b>Share</b> (the square with an arrow, sometimes behind the three dots), then <b>Add to Home Screen</b>. You sign in once more the first time you open it.', false);
  }
})();
