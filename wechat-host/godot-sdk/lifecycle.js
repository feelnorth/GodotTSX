(function (root) {
  'use strict';

  var commonModule = typeof require === 'function'
    ? require('./common.js')
    : root.__jsbradgeGodotCommonModule;

  function createLifecycle(options) {
    var settings = options || {};
    var wx = settings.wx || {};
    var diagnostics = settings.diagnostics;

    function callSync(apiName, fallbackFromSystemInfo) {
      if (typeof wx[apiName] !== 'function') {
        if (fallbackFromSystemInfo && typeof wx.getSystemInfoSync === 'function') {
          try {
            return commonModule.ok(fallbackFromSystemInfo(wx.getSystemInfoSync()));
          } catch (error) {
            commonModule.recordError(diagnostics, error, 'WX_' + apiName.toUpperCase() + '_FAILED', 'godot-sdk-lifecycle-' + apiName);
            return commonModule.fail('WX_' + apiName.toUpperCase() + '_FAILED', commonModule.messageFromError(error), error);
          }
        }
        return commonModule.unavailable(apiName);
      }

      try {
        return commonModule.ok(wx[apiName]());
      } catch (error) {
        commonModule.recordError(diagnostics, error, 'WX_' + apiName.toUpperCase() + '_FAILED', 'godot-sdk-lifecycle-' + apiName);
        return commonModule.fail('WX_' + apiName.toUpperCase() + '_FAILED', commonModule.messageFromError(error), error);
      }
    }

    function registerEvent(onName, offName, handler) {
      if (typeof handler !== 'function') {
        return commonModule.fail('INVALID_EVENT_HANDLER', 'Event handler must be a function', { api: onName });
      }
      if (typeof wx[onName] !== 'function') {
        return commonModule.unavailable(onName);
      }

      var wrapped = function (payload) {
        handler(payload || {});
      };
      try {
        wx[onName](wrapped);
      } catch (error) {
        commonModule.recordError(diagnostics, error, 'WX_' + onName.toUpperCase() + '_FAILED', 'godot-sdk-lifecycle-' + onName);
        return commonModule.fail('WX_' + onName.toUpperCase() + '_FAILED', commonModule.messageFromError(error), error);
      }

      return commonModule.ok(function unsubscribe() {
        if (typeof wx[offName] === 'function') {
          wx[offName](wrapped);
        }
      });
    }

    function unregisterEvent(offName, handler) {
      if (typeof wx[offName] !== 'function') {
        return commonModule.unavailable(offName);
      }
      wx[offName](handler);
      return commonModule.ok(undefined);
    }

    return {
      getSystemInfoSync: function () {
        return callSync('getSystemInfoSync');
      },
      getSystemInfo: function (params) {
        return commonModule.callWxAsync(wx, 'getSystemInfo', params, {
          diagnostics: diagnostics,
          failCode: 'WX_GET_SYSTEM_INFO_FAILED',
          source: 'godot-sdk-lifecycle-get-system-info',
        });
      },
      getWindowInfo: function () {
        return callSync('getWindowInfo', function (systemInfo) {
          return {
            windowWidth: systemInfo.windowWidth || systemInfo.screenWidth,
            windowHeight: systemInfo.windowHeight || systemInfo.screenHeight,
            pixelRatio: systemInfo.pixelRatio || 1,
          };
        });
      },
      getDeviceInfo: function () {
        return callSync('getDeviceInfo', function (systemInfo) {
          return {
            brand: systemInfo.brand,
            model: systemInfo.model,
            system: systemInfo.system,
            platform: systemInfo.platform,
          };
        });
      },
      getLaunchOptionsSync: function () {
        return callSync('getLaunchOptionsSync');
      },
      getEnterOptionsSync: function () {
        return callSync('getEnterOptionsSync');
      },
      onShow: function (handler) {
        return registerEvent('onShow', 'offShow', handler);
      },
      offShow: function (handler) {
        return unregisterEvent('offShow', handler);
      },
      onHide: function (handler) {
        return registerEvent('onHide', 'offHide', handler);
      },
      offHide: function (handler) {
        return unregisterEvent('offHide', handler);
      },
      onMemoryWarning: function (handler) {
        return registerEvent('onMemoryWarning', 'offMemoryWarning', handler);
      },
      offMemoryWarning: function (handler) {
        return unregisterEvent('offMemoryWarning', handler);
      },
      onWindowResize: function (handler) {
        return registerEvent('onWindowResize', 'offWindowResize', handler);
      },
      offWindowResize: function (handler) {
        return unregisterEvent('offWindowResize', handler);
      },
    };
  }

  var exportsObject = { createLifecycle: createLifecycle };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotLifecycleModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
