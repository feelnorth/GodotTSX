(function (root) {
  'use strict';

  var commonModule = typeof require === 'function'
    ? require('./common.js')
    : root.__jsbradgeGodotCommonModule;

  function createUpdate(options) {
    var settings = options || {};
    var wx = settings.wx || {};
    var diagnostics = settings.diagnostics;

    function wrapManager(rawManager) {
      function onEvent(onName, offName, handler) {
        if (!rawManager || typeof rawManager[onName] !== 'function') {
          return commonModule.fail('WX_UPDATE_EVENT_UNAVAILABLE', onName + ' is unavailable', { api: onName });
        }
        rawManager[onName](handler);
        return commonModule.ok(function unsubscribe() {
          if (rawManager && typeof rawManager[offName] === 'function') {
            rawManager[offName](handler);
          }
        });
      }

      return {
        kind: 'update-manager',
        raw: rawManager,
        onCheckForUpdate: function (handler) {
          return onEvent('onCheckForUpdate', 'offCheckForUpdate', handler);
        },
        onUpdateReady: function (handler) {
          return onEvent('onUpdateReady', 'offUpdateReady', handler);
        },
        onUpdateFailed: function (handler) {
          return onEvent('onUpdateFailed', 'offUpdateFailed', handler);
        },
        applyUpdate: function () {
          if (!rawManager || typeof rawManager.applyUpdate !== 'function') {
            return commonModule.fail('WX_UPDATE_APPLY_UNAVAILABLE', 'applyUpdate is unavailable');
          }
          rawManager.applyUpdate();
          return commonModule.ok(undefined);
        },
      };
    }

    return {
      getUpdateManager: function () {
        if (typeof wx.getUpdateManager !== 'function') {
          return commonModule.unavailable('getUpdateManager');
        }
        try {
          return commonModule.ok(wrapManager(wx.getUpdateManager()));
        } catch (error) {
          commonModule.recordError(diagnostics, error, 'WX_GET_UPDATE_MANAGER_FAILED', 'godot-sdk-update-manager');
          return commonModule.fail('WX_GET_UPDATE_MANAGER_FAILED', commonModule.messageFromError(error), error);
        }
      },
    };
  }

  var exportsObject = { createUpdate: createUpdate };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotUpdateModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
