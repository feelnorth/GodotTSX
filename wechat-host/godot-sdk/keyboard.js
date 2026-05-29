(function (root) {
  'use strict';

  var commonModule = typeof require === 'function'
    ? require('./common.js')
    : root.__jsbradgeGodotCommonModule;

  function createKeyboard(options) {
    var settings = options || {};
    var wx = settings.wx || {};
    var diagnostics = settings.diagnostics;
    var state = {
      visible: false,
      value: '',
      maxLength: undefined,
      multiple: false,
    };

    function callKeyboard(apiName, params, applyState) {
      if (typeof wx[apiName] !== 'function') {
        return commonModule.unavailable(apiName);
      }
      try {
        wx[apiName](Object.assign({}, params || {}));
        if (typeof applyState === 'function') {
          applyState(params || {});
        }
        return commonModule.ok(undefined);
      } catch (error) {
        commonModule.recordError(diagnostics, error, 'WX_' + apiName.toUpperCase() + '_FAILED', 'godot-sdk-keyboard-' + apiName);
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
        if (payload && typeof payload.value !== 'undefined') {
          state.value = String(payload.value);
        }
        handler(payload || {});
      };

      try {
        wx[onName](wrapped);
      } catch (error) {
        commonModule.recordError(diagnostics, error, 'WX_' + onName.toUpperCase() + '_FAILED', 'godot-sdk-keyboard-' + onName);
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
      showKeyboard: function (params) {
        return callKeyboard('showKeyboard', params, function (config) {
          state.visible = true;
          state.value = String(config.defaultValue || '');
          state.maxLength = config.maxLength;
          state.multiple = !!config.multiple;
        });
      },
      hideKeyboard: function (params) {
        return callKeyboard('hideKeyboard', params, function () {
          state.visible = false;
        });
      },
      updateKeyboard: function (params) {
        return callKeyboard('updateKeyboard', params, function (config) {
          state.value = String(config.value || '');
        });
      },
      onKeyboardInput: function (handler) {
        return registerEvent('onKeyboardInput', 'offKeyboardInput', handler);
      },
      offKeyboardInput: function (handler) {
        return unregisterEvent('offKeyboardInput', handler);
      },
      onKeyboardConfirm: function (handler) {
        return registerEvent('onKeyboardConfirm', 'offKeyboardConfirm', handler);
      },
      offKeyboardConfirm: function (handler) {
        return unregisterEvent('offKeyboardConfirm', handler);
      },
      onKeyboardComplete: function (handler) {
        return registerEvent('onKeyboardComplete', 'offKeyboardComplete', handler);
      },
      offKeyboardComplete: function (handler) {
        return unregisterEvent('offKeyboardComplete', handler);
      },
      onKeyboardHeightChange: function (handler) {
        return registerEvent('onKeyboardHeightChange', 'offKeyboardHeightChange', handler);
      },
      offKeyboardHeightChange: function (handler) {
        return unregisterEvent('offKeyboardHeightChange', handler);
      },
      getState: function () {
        return commonModule.ok(Object.assign({}, state));
      },
    };
  }

  var exportsObject = { createKeyboard: createKeyboard };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotKeyboardModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
