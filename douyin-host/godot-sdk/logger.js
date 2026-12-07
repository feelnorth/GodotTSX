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

  function wrapLogger(nativeLogger) {
    return {
      log: function () { return callLogger(nativeLogger, 'log', arguments); },
      info: function () { return callLogger(nativeLogger, 'info', arguments); },
      warn: function () { return callLogger(nativeLogger, 'warn', arguments); },
      error: function () { return callLogger(nativeLogger, 'error', arguments); },
      setFilterMsg: function (message) { return callLogger(nativeLogger, 'setFilterMsg', [message]); },
      addFilterMsg: function (message) { return callLogger(nativeLogger, 'addFilterMsg', [message]); },
    };
  }

  function callLogger(nativeLogger, method, args) {
    if (!nativeLogger || typeof nativeLogger[method] !== 'function') {
      return response.unavailable('logger.' + method);
    }
    try {
      nativeLogger[method].apply(nativeLogger, Array.prototype.slice.call(args || []));
      return response.ok(undefined);
    } catch (error) {
      return response.normalizeError(error, 'LOGGER_FAILED');
    }
  }

  function createLogger(options) {
    var tt = (options || {}).tt || {};
    return {
      getLogManager: function () {
        if (typeof tt.getLogManager !== 'function') return response.unavailable('getLogManager');
        return response.ok(wrapLogger(tt.getLogManager()));
      },
      getRealtimeLogManager: function () {
        if (typeof tt.getRealtimeLogManager !== 'function') return response.unavailable('getRealtimeLogManager');
        return response.ok(wrapLogger(tt.getRealtimeLogManager()));
      },
    };
  }

  var exportsObject = { createLogger: createLogger };
  if (typeof module !== 'undefined' && module.exports) module.exports = exportsObject;
  root.__godottsxGodotDouyinLoggerModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
