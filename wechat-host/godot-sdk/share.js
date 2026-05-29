(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createShare(options) {
    var settings = options || {};
    var wx = settings.wx || {};
    var diagnostics = settings.diagnostics;

    function messageFromError(error) {
      return (error && (error.errMsg || error.message)) || String(error);
    }

    function record(error, code, source) {
      if (diagnostics && typeof diagnostics.recordError === 'function') {
        diagnostics.recordError(error, code, source);
      }
    }

    function callWx(name, params, failCode, source) {
      if (typeof wx[name] !== 'function') {
        return Promise.resolve(fail('WX_API_UNAVAILABLE', 'wx.' + name + ' is unavailable'));
      }

      return new Promise(function (resolve) {
        var settled = false;

        function settle(result) {
          if (!settled) {
            settled = true;
            resolve(result);
          }
        }

        try {
          var result = wx[name](Object.assign({}, params || {}, {
            success: function (response) {
              settle(ok(response || undefined));
            },
            fail: function (error) {
              record(error, failCode, source);
              settle(fail(failCode, messageFromError(error), error));
            },
          }));

          if (!settled && result && typeof result.then === 'function') {
            result.then(function (response) {
              settle(ok(response));
            }, function (error) {
              record(error, failCode, source);
              settle(fail(failCode, messageFromError(error), error));
            });
          }
        } catch (error) {
          record(error, failCode, source);
          settle(fail(failCode, messageFromError(error), error));
        }
      });
    }

    return {
      shareAppMessage: function (params) {
        return callWx(
          'shareAppMessage',
          params,
          'WX_SHARE_APP_MESSAGE_FAILED',
          'godot-sdk-share-app-message',
        );
      },
      showShareMenu: function (params) {
        return callWx(
          'showShareMenu',
          params,
          'WX_SHOW_SHARE_MENU_FAILED',
          'godot-sdk-show-share-menu',
        );
      },
      hideShareMenu: function (params) {
        return callWx(
          'hideShareMenu',
          params,
          'WX_HIDE_SHARE_MENU_FAILED',
          'godot-sdk-hide-share-menu',
        );
      },
      updateShareMenu: function (params) {
        return callWx(
          'updateShareMenu',
          params,
          'WX_UPDATE_SHARE_MENU_FAILED',
          'godot-sdk-update-share-menu',
        );
      },
      onShareAppMessage: function (handler) {
        if (typeof handler !== 'function') {
          return fail('INVALID_EVENT_HANDLER', 'Event handler must be a function', { api: 'onShareAppMessage' });
        }
        if (typeof wx.onShareAppMessage !== 'function') {
          return fail('WX_API_UNAVAILABLE', 'wx.onShareAppMessage is unavailable');
        }
        try {
          wx.onShareAppMessage(handler);
          return ok(function unsubscribe() {
            if (typeof wx.offShareAppMessage === 'function') {
              wx.offShareAppMessage(handler);
            }
          });
        } catch (error) {
          record(error, 'WX_ON_SHARE_APP_MESSAGE_FAILED', 'godot-sdk-on-share-app-message');
          return fail('WX_ON_SHARE_APP_MESSAGE_FAILED', messageFromError(error), error);
        }
      },
      offShareAppMessage: function (handler) {
        if (typeof wx.offShareAppMessage !== 'function') {
          return fail('WX_API_UNAVAILABLE', 'wx.offShareAppMessage is unavailable');
        }
        wx.offShareAppMessage(handler);
        return ok(undefined);
      },
    };
  }

  var exportsObject = { createShare: createShare };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotShareModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
