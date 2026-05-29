(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function unavailable(apiName) {
    return fail('WX_API_UNAVAILABLE', 'wx API is unavailable: ' + apiName, { apiName: apiName });
  }

  function callNative(nativeObject, methodName, payload) {
    if (!nativeObject || typeof nativeObject[methodName] !== 'function') {
      return fail('NATIVE_AD_API_UNAVAILABLE', 'Native ad API is unavailable: ' + methodName);
    }
    try {
      return ok(nativeObject[methodName](payload));
    } catch (error) {
      return fail('NATIVE_AD_API_FAILED', error && error.message ? error.message : String(error), error);
    }
  }

  function wrapNativeAd(kind, nativeObject) {
    return {
      kind: kind,
      nativeObject: nativeObject,
      load: function () { return callNative(nativeObject, 'load'); },
      show: function () { return callNative(nativeObject, 'show'); },
      hide: function () { return callNative(nativeObject, 'hide'); },
      destroy: function () { return callNative(nativeObject, 'destroy'); },
      onLoad: function (listener) { return callNative(nativeObject, 'onLoad', listener); },
      offLoad: function (listener) { return callNative(nativeObject, 'offLoad', listener); },
      onError: function (listener) { return callNative(nativeObject, 'onError', listener); },
      offError: function (listener) { return callNative(nativeObject, 'offError', listener); },
      onClose: function (listener) { return callNative(nativeObject, 'onClose', listener); },
      offClose: function (listener) { return callNative(nativeObject, 'offClose', listener); },
      onResize: function (listener) { return callNative(nativeObject, 'onResize', listener); },
      offResize: function (listener) { return callNative(nativeObject, 'offResize', listener); },
    };
  }

  function createAd(options) {
    var settings = options || {};
    var wx = settings.wx || {};

    function create(apiName, kind, payload) {
      if (typeof wx[apiName] !== 'function') {
        return unavailable(apiName);
      }
      try {
        return ok(wrapNativeAd(kind, wx[apiName](payload || {})));
      } catch (error) {
        return fail('WX_AD_CREATE_FAILED', error && error.message ? error.message : String(error), error);
      }
    }

    return {
      isSupported: function () {
        return ok({
          rewardedVideo: typeof wx.createRewardedVideoAd === 'function',
          interstitial: typeof wx.createInterstitialAd === 'function',
          banner: typeof wx.createBannerAd === 'function',
          custom: typeof wx.createCustomAd === 'function',
          feedbackButton: typeof wx.createFeedbackButton === 'function',
        });
      },
      createRewardedVideoAd: function (payload) {
        return create('createRewardedVideoAd', 'rewardedVideo', payload);
      },
      createInterstitialAd: function (payload) {
        return create('createInterstitialAd', 'interstitial', payload);
      },
      createBannerAd: function (payload) {
        return create('createBannerAd', 'banner', payload);
      },
      createCustomAd: function (payload) {
        return create('createCustomAd', 'custom', payload);
      },
      createFeedbackButton: function (payload) {
        return create('createFeedbackButton', 'feedbackButton', payload);
      },
    };
  }

  var exportsObject = { createAd: createAd };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotAdModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
