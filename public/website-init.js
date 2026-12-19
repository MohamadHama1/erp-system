// Prepares the website before its first paint (SPEC-website §3.5, §7): the language and direction,
// whether the 3D world can run, and hiding the text while its fonts and its language load, so
// nothing on screen shifts. It's a plain script loaded from <head>, because the CSP forbids inline
// scripts. It follows src/client/website/params.ts, and tests/website-init.test.ts checks that the
// two agree. Values from the address and storage are untrusted: only allowlisted ones are used.
(function () {
  var languages = ['en', 'sv', 'de', 'ar'];
  var root = document.documentElement;
  var params = new window.URLSearchParams(window.location.search);

  function read(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  var language = params.get('lang');
  if (languages.indexOf(language) < 0) language = read('erp.language');
  if (languages.indexOf(language) < 0) {
    language = 'en';
    var preferred = navigator.languages || [navigator.language || ''];
    for (var i = 0; i < preferred.length; i++) {
      var primary = String(preferred[i]).toLowerCase().split('-')[0];
      if (languages.indexOf(primary) >= 0) {
        language = primary;
        break;
      }
    }
  }

  root.classList.add('js');
  root.setAttribute('lang', language);
  root.setAttribute('dir', language === 'ar' ? 'rtl' : 'ltr');

  // Text set in a fallback font wraps differently from the real one, so the text stays hidden until
  // the main script has its fonts, and shows anyway after 3 seconds if they're slow (§7).
  root.classList.add('is-loading-fonts');
  window.setTimeout(function () {
    root.classList.remove('is-loading-fonts');
  }, 3000);

  // The page is written in English. Another language's text is loaded by the main script; until
  // then the text stays hidden, and shows anyway after 4 seconds if that script never arrives.
  if (language !== 'en') {
    root.classList.add('is-translating');
    window.setTimeout(function () {
      root.classList.remove('is-translating');
    }, 4000);
  }

  // The 3D world runs unless the visitor asks for less motion or less data, the address asks for
  // the calm version, or the browser has no WebGL2. The main script makes sure WebGL2 really works.
  var reducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var saveData = Boolean(navigator.connection && navigator.connection.saveData);
  if (!reducedMotion && !saveData && !params.has('calm') && 'WebGL2RenderingContext' in window) {
    root.classList.add('world');
  }
})();
