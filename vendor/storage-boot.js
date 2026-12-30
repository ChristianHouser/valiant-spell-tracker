/* Load saved data before the app starts, then mirror later writes.
   On the website this is a no-op and the app script starts immediately.
   In the Android and iOS app, Capacitor Preferences is the copy that survives
   an iOS storage wipe. The app itself still reads and writes localStorage. */
(function () {
  function startApp() {
    var script = document.createElement('script');
    script.src = 'app.js?v=email-light-preview-2';
    document.body.appendChild(script);
  }

  var cap = window.Capacitor;
  var native = cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform();
  var prefs = native && cap.Plugins && cap.Plugins.Preferences;
  if (!prefs) {
    startApp();
    return;
  }

  prefs.keys().then(function (listed) {
    var keys = (listed && listed.keys) || [];
    return keys.reduce(function (chain, key) {
      return chain.then(function () {
        return prefs.get({ key: key }).then(function (got) {
          if (got && got.value != null) localStorage.setItem(key, got.value);
        });
      });
    }, Promise.resolve());
  }).then(function () {
    var write = localStorage.setItem.bind(localStorage);
    var remove = localStorage.removeItem.bind(localStorage);
    localStorage.setItem = function (key, value) {
      write(key, String(value));
      prefs.set({ key: key, value: String(value) });
    };
    localStorage.removeItem = function (key) {
      remove(key);
      prefs.remove({ key: key });
    };
  }).catch(function () {
    /* Keep going with whatever is already in localStorage. */
  }).then(startApp);
})();
