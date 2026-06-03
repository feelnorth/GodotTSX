(function (root) {
  'use strict';

  var response = loadShared('response.js', '__jsbradgeMiniGameSharedResponse');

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

  function wrapUpdateManager(manager) {
    return {
      onCheckForUpdate: function (handler) { return onManager(manager, 'onCheckForUpdate', 'offCheckForUpdate', handler); },
      onUpdateReady: function (handler) { return onManager(manager, 'onUpdateReady', 'offUpdateReady', handler); },
      onUpdateFailed: function (handler) { return onManager(manager, 'onUpdateFailed', 'offUpdateFailed', handler); },
      applyUpdate: function () { return callManager(manager, 'applyUpdate'); },
    };
  }

  function onManager(manager, onName, offName, handler) {
    if (typeof handler !== 'function') return response.fail('INVALID_EVENT_LISTENER', 'Listener is required');
    if (!manager || typeof manager[onName] !== 'function') return response.unavailable('updateManager.' + onName);
    try {
      manager[onName](handler);
      return response.ok(function unsubscribe() {
        if (typeof manager[offName] === 'function') manager[offName](handler);
      });
    } catch (error) {
      return response.normalizeError(error, 'UPDATE_MANAGER_FAILED');
    }
  }

  function callManager(manager, method, payload) {
    if (!manager || typeof manager[method] !== 'function') {
      return response.unavailable('updateManager.' + method);
    }
    try {
      return response.ok(manager[method](payload));
    } catch (error) {
      return response.normalizeError(error, 'UPDATE_MANAGER_FAILED');
    }
  }

  function createUpdate(options) {
    var tt = (options || {}).tt || {};
    return {
      getUpdateManager: function () {
        if (typeof tt.getUpdateManager !== 'function') return response.unavailable('getUpdateManager');
        return response.ok(wrapUpdateManager(tt.getUpdateManager()));
      },
    };
  }

  var exportsObject = { createUpdate: createUpdate };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__jsbradgeGodotDouyinUpdateModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
