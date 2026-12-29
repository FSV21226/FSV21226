const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const roots = ['../samsung-tv', '../samsung-tv/FirstSeries', '../samsung-tv-package'];
for (const root of roots) {
  const source = fs.readFileSync(root + '/js/app.js', 'utf8');
  test(root + ': startup syntax and nonblocking video library', () => {
    new vm.Script(source);
    assert.doesNotMatch(source, /,\s*\)/, 'Trailing function commas break Chromium 56');
    const html = fs.readFileSync(root + '/index.html', 'utf8');
    assert.match(html, /<script defer src="js\/hls.min.js">/);
    assert.ok(html.indexOf('src="js/hls.min.js"') < html.indexOf('src="js/app.js'));
  });
  for (const scenario of ['success', 'http', 'unauthorized', 'invalid', 'network', 'timeout']) {
    test(root + ': catalogue ' + scenario, async () => {
      let request;
      function XHR() { request = this; }
      XHR.prototype.open = function (method, url, async) {
        assert.equal(method, 'GET');
        assert.equal(url, 'https://example.test/api/catalog');
        assert.equal(async, true);
      };
      XHR.prototype.setRequestHeader = function (name, value) { assert.equal(name, "Authorization"); assert.equal(value, "Bearer test-token"); };
      XHR.prototype.send = function () {};
      const start = source.indexOf('  function fetchCatalog() {');
      const end = source.indexOf('  function loadCatalog()', start);
      const context = {state: {authToken: "test-token"}, XMLHttpRequest: XHR, API: 'https://example.test', Promise, Error, JSON, Array};
      vm.createContext(context);
      vm.runInContext(source.slice(start, end), context);
      const pending = context.fetchCatalog();
      assert.equal(request.timeout, 20000);
      if (scenario === 'timeout') request.ontimeout();
      else if (scenario === 'network') request.onerror();
      else {
        request.status = scenario === 'http' ? 503 : scenario === 'unauthorized' ? 401 : 200;
        request.responseText = scenario === 'invalid' ? '{}' : '{"series":[{"id":"one"}]}';
        request.onload();
      }
      if (scenario === 'success') assert.equal((await pending).series[0].id, 'one');
      else await assert.rejects(pending, scenario === "unauthorized" ? {status: 401} : undefined);
    });
  }
}
