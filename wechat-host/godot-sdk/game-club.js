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

  function wrapButton(nativeButton) {
    return {
      nativeObject: nativeButton,
      show: function () { return callNative(nativeButton, 'show'); },
      hide: function () { return callNative(nativeButton, 'hide'); },
      destroy: function () { return callNative(nativeButton, 'destroy'); },
      onTap: function (listener) { return callNative(nativeButton, 'onTap', listener); },
      offTap: function (listener) { return callNative(nativeButton, 'offTap', listener); },
    };
  }

  function callNative(nativeObject, methodName, payload) {
    if (!nativeObject || typeof nativeObject[methodName] !== 'function') {
      return fail('NATIVE_GAME_CLUB_API_UNAVAILABLE', 'Native game club API is unavailable: ' + methodName);
    }
    try {
      return ok(nativeObject[methodName](payload));
    } catch (error) {
      return fail('NATIVE_GAME_CLUB_API_FAILED', error && error.message ? error.message : String(error), error);
    }
  }

  function createGameClub(options) {
    var settings = options || {};
    var wx = settings.wx || {};

    return {
      isSupported: function () {
        return ok({
          button: typeof wx.createGameClubButton === 'function',
          data: typeof wx.getGameClubData === 'function',
        });
      },
      createGameClubButton: function (payload) {
        if (typeof wx.createGameClubButton !== 'function') {
          return unavailable('createGameClubButton');
        }
        try {
          return ok(wrapButton(wx.createGameClubButton(payload || {})));
        } catch (error) {
          return fail('WX_GAME_CLUB_CREATE_FAILED', error && error.message ? error.message : String(error), error);
        }
      },
      getGameClubData: function (payload) {
        if (typeof wx.getGameClubData !== 'function') {
          return unavailable('getGameClubData');
        }
        try {
          return ok(wx.getGameClubData(payload || {}));
        } catch (error) {
          return fail('WX_GAME_CLUB_DATA_FAILED', error && error.message ? error.message : String(error), error);
        }
      },
    };
  }

  var exportsObject = { createGameClub: createGameClub };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__godottsxGodotGameClubModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
