(function (root) {
  'use strict';

  var response = loadShared('response.js', '__godottsxMiniGameSharedResponse');

  function loadShared(fileName, globalName) {
    if (root[globalName]) return root[globalName];
    if (typeof require === 'function') {
      var candidates = ['../../mini-game-host/shared-sdk/' + fileName, '../mini-game-host/shared-sdk/' + fileName];
      for (var i = 0; i < candidates.length; i += 1) {
        try { return require(candidates[i]); } catch (_) {}
      }
    }
    throw new Error('Shared mini-game module is unavailable: ' + fileName);
  }

  function createOpenData(options) {
    var tt = (options || {}).tt || {};
    return {
      getOpenDataContext: function () {
        if (typeof tt.getOpenDataContext !== 'function') return response.unavailable('getOpenDataContext');
        try { return response.ok(tt.getOpenDataContext()); } catch (error) { return response.normalizeError(error, 'OPEN_DATA_CONTEXT_FAILED'); }
      },
    };
  }

  var exportsObject = { createOpenData: createOpenData };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__godottsxGodotDouyinOpenDataModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
