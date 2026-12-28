// Asks for what the first page needs while the app's code is still on its way, instead of after it
// (SPEC-platform §8.7): who is signed in, what the dashboard shows, and the texts in the visitor's
// language. It's a plain script loaded from <head>, because the CSP forbids inline scripts, and it
// comes after theme-init.js, which has set the language. src/client/lib/early.ts hands the answers
// to the app.
// The address is untrusted: only one that can be a workspace's goes into a request, and only to
// this server.
(function () {
  // The page's texts. The build writes each language's file on this script's tag.
  var files = document.currentScript.dataset;
  var texts = files[document.documentElement.lang];
  if (texts) {
    var link = document.createElement('link');
    link.rel = 'modulepreload';
    link.href = texts;
    link.crossOrigin = '';
    document.head.appendChild(link);
  }

  // The session, for a page inside a workspace, but not for its login page.
  var match = /^\/c\/([a-z0-9-]{3,40})(?:\/(.*))?$/.exec(location.pathname);
  if (!match || /^login(\/|$)/.test(match[2] || '')) return;
  var base = '/api/c/' + match[1];

  function ask(url) {
    var answer = fetch(url, {
      credentials: 'same-origin',
      headers: { accept: 'application/json' },
    });
    answer.catch(function () {}); // the app asks again and says so if that fails too
    early[url] = answer;
  }
  var early = (window.erpEarly = {});
  ask(base + '/session');
  // The dashboard is the page at the workspace's own address, the first one after signing in.
  if (!match[2]) ask(base + '/dashboard');
})();
