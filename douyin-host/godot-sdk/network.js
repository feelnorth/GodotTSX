(function (root) {
  'use strict';

  var response = loadShared('response.js', '__jsbradgeMiniGameSharedResponse');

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

  function wrapTask(kind, nativeTask) {
    return {
      kind: kind,
      nativeTask: nativeTask,
      abort: function () {
        if (nativeTask && typeof nativeTask.abort === 'function') {
          return response.ok(nativeTask.abort());
        }
        return response.unavailable(kind + '.abort');
      },
    };
  }

  function callTask(tt, apiName, payload) {
    if (!tt || typeof tt[apiName] !== 'function') {
      return response.unavailable(apiName);
    }
    try {
      return response.ok(wrapTask(apiName, tt[apiName](payload || {})));
    } catch (error) {
      return response.normalizeError(error, 'NETWORK_TASK_FAILED');
    }
  }

  function createNetwork(options) {
    var tt = (options || {}).tt || {};
    return {
      request: function (payload) { return callTask(tt, 'request', payload); },
      downloadFile: function (payload) { return callTask(tt, 'downloadFile', payload); },
      uploadFile: function (payload) { return callTask(tt, 'uploadFile', payload); },
    };
  }

  var exportsObject = { createNetwork: createNetwork };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__jsbradgeGodotDouyinNetworkModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
