// Applies the saved design, theme and language to <html> before the first paint, so the page never
// flashes the wrong look (SPEC-platform §8.4). It's a plain script loaded from <head>, because the CSP
// forbids inline scripts. It follows the same rules as src/client/lib/preferences.ts, and
// tests/theme-init.test.ts checks that the two agree. Saved values are untrusted: only allowlisted
// values are used.
(function () {
  var designs = ['soft', 'classic', 'violet', 'workspace', 'sky'];
  var themes = ['light', 'dark', 'system'];
  var languages = ['en', 'sv', 'de', 'ar'];

  function read(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function pick(value, allowed, fallback) {
    return allowed.indexOf(value) >= 0 ? value : fallback;
  }

  var design = pick(read('erp.design'), designs, 'soft');
  var theme = pick(read('erp.theme'), themes, 'system');
  var systemDark =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;

  var language = read('erp.language');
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

  var root = document.documentElement;
  root.setAttribute('data-design', design);
  if (theme === 'dark' || (theme === 'system' && systemDark)) root.classList.add('dark');
  else root.classList.remove('dark');
  root.setAttribute('lang', language);
  root.setAttribute('dir', language === 'ar' ? 'rtl' : 'ltr');
})();
