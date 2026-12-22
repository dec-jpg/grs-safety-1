// Registers the service worker so the portal and the site sign-in page can be
// installed to a phone or tablet home screen. Safe to load on any page.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
