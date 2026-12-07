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

  function wrapAd(nativeAd, apiName) {
    return {
      nativeAd: nativeAd,
      load: function () { return call(nativeAd, 'load', apiName); },
      show: function () { return call(nativeAd, 'show', apiName); },
      onClose: function (handler) { return on(nativeAd, 'onClose', 'offClose', apiName, handler); },
    };
  }

  function on(target, onName, offName, apiName, handler) {
    if (typeof handler !== 'function') return response.fail('INVALID_EVENT_LISTENER', 'Listener is required');
    if (!target || typeof target[onName] !== 'function') return response.unavailable(apiName + '.' + onName);
    try {
      target[onName](handler);
      return response.ok(function unsubscribe() {
        if (typeof target[offName] === 'function') target[offName](handler);
      });
    } catch (error) {
      return response.normalizeError(error, 'AD_API_FAILED');
    }
  }

  function call(target, method, apiName, payload) {
    if (!target || typeof target[method] !== 'function') return response.unavailable(apiName + '.' + method);
    try {
      target[method](payload);
      return response.ok(undefined);
    } catch (error) {
      return response.normalizeError(error, 'AD_API_FAILED');
    }
  }

  function createAd(options) {
    var tt = (options || {}).tt || {};
    return {
      createRewardedVideoAd: function (payload) {
        if (typeof tt.createRewardedVideoAd !== 'function') return response.unavailable('createRewardedVideoAd');
        try { return response.ok(wrapAd(tt.createRewardedVideoAd(payload || {}), 'rewardedVideoAd')); } catch (error) { return response.normalizeError(error, 'AD_CREATE_FAILED'); }
      },
      createInterstitialAd: function (payload) {
        if (typeof tt.createInterstitialAd !== 'function') return response.unavailable('createInterstitialAd');
        try { return response.ok(wrapAd(tt.createInterstitialAd(payload || {}), 'interstitialAd')); } catch (error) { return response.normalizeError(error, 'AD_CREATE_FAILED'); }
      },
    };
  }

  var exportsObject = { createAd: createAd };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__godottsxGodotDouyinAdModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
