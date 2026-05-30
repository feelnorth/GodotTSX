(function (root) {
  'use strict';

  var response = loadShared('response.js', '__jsbradgeMiniGameSharedResponse');

  function loadShared(fileName, globalName) {
    if (root[globalName]) {
      return root[globalName];
    }
    if (typeof require === 'function') {
      var candidates = [
        '../../mini-game-host/shared-sdk/' + fileName,
        '../mini-game-host/shared-sdk/' + fileName,
      ];
      for (var i = 0; i < candidates.length; i += 1) {
        try {
          return require(candidates[i]);
        } catch (_) {
          // Try the next source/package layout.
        }
      }
    }
    throw new Error('Shared mini-game module is unavailable: ' + fileName);
  }

  function createOpenCapabilities(options) {
    var tt = (options || {}).tt || {};

    function call(apiName, payload) {
      if (typeof tt[apiName] !== 'function') {
        return response.unavailable(apiName);
      }
      try {
        return response.ok(tt[apiName](payload || {}));
      } catch (error) {
        return response.normalizeError(error, 'OPEN_CAPABILITY_FAILED');
      }
    }

    return {
      login: function (payload) { return call('login', payload); },
      shareAppMessage: function (payload) { return call('shareAppMessage', payload); },
      createRewardedVideoAd: function (payload) { return call('createRewardedVideoAd', payload); },
      getOpenDataContext: function (payload) { return call('getOpenDataContext', payload); },
      callCloudFunction: function (payload) { return call('callCloudFunction', payload); },
    };
  }

  var exportsObject = { createOpenCapabilities: createOpenCapabilities };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__jsbradgeGodotDouyinOpenCapabilitiesModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
