(function (root) {
  'use strict';

  var response = loadShared('response.js', '__godottsxMiniGameSharedResponse');
  var authModule = typeof require === 'function'
    ? require('./auth.js')
    : root.__godottsxGodotDouyinAuthModule;
  var userModule = typeof require === 'function'
    ? require('./user.js')
    : root.__godottsxGodotDouyinUserModule;
  var shareModule = typeof require === 'function'
    ? require('./share.js')
    : root.__godottsxGodotDouyinShareModule;
  var openDataModule = typeof require === 'function'
    ? require('./open-data.js')
    : root.__godottsxGodotDouyinOpenDataModule;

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
    var auth = authModule.createAuth({ tt: tt });
    var user = userModule.createUser({ tt: tt });
    var share = shareModule.createShare({ tt: tt });
    var openData = openDataModule.createOpenData({ tt: tt });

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
      authorize: auth.authorize,
      getUserInfo: user.getUserInfo,
      shareAppMessage: share.shareAppMessage,
      createRewardedVideoAd: function (payload) { return call('createRewardedVideoAd', payload); },
      getOpenDataContext: openData.getOpenDataContext,
      callCloudFunction: function (payload) { return call('callCloudFunction', payload); },
    };
  }

  var exportsObject = { createOpenCapabilities: createOpenCapabilities };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__godottsxGodotDouyinOpenCapabilitiesModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
