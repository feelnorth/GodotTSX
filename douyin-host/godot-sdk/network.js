(function (root) {
  'use strict';

  var response = loadShared('response.js', '__godottsxMiniGameSharedResponse');
  var taskModule = loadShared('task.js', '__godottsxMiniGameSharedTask');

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

  function messageFromError(error) {
    return (error && (error.errMsg || error.message)) || String(error);
  }

  function normalizeSuccess(result) {
    var statusCode = result && result.statusCode;
    if (typeof statusCode === 'number' && (statusCode < 200 || statusCode > 299)) {
      return response.fail('HTTP_STATUS_ERROR', 'HTTP status ' + statusCode, {
        statusCode: statusCode,
        data: result && (result.data || result),
      });
    }
    return response.ok(result);
  }

  function failureCodeFor(apiName) {
    if (apiName === 'request') return 'TT_REQUEST_FAILED';
    if (apiName === 'downloadFile') return 'TT_DOWNLOAD_FAILED';
    if (apiName === 'uploadFile') return 'TT_UPLOAD_FAILED';
    return 'TT_NETWORK_FAILED';
  }

  function callAsync(tt, apiName, payload) {
    if (!tt || typeof tt[apiName] !== 'function') {
      return response.unavailable(apiName);
    }
    return new Promise(function (resolve) {
      var settled = false;
      function settle(result) {
        if (!settled) {
          settled = true;
          resolve(result);
        }
      }
      var requestPayload = Object.assign({}, payload || {}, {
        success: function (result) {
          settle(normalizeSuccess(result));
        },
        fail: function (error) {
          settle(response.fail(failureCodeFor(apiName), messageFromError(error), error));
        },
      });
      try {
        var nativeTask = tt[apiName](requestPayload);
        if (!settled && nativeTask && typeof nativeTask.then === 'function') {
          nativeTask.then(function (result) {
            settle(normalizeSuccess(result));
          }, function (error) {
            settle(response.fail(failureCodeFor(apiName), messageFromError(error), error));
          });
        }
      } catch (error) {
        settle(response.fail(failureCodeFor(apiName), messageFromError(error), error));
      }
    });
  }

  function callTask(tt, apiName, taskType, payload) {
    if (!tt || typeof tt[apiName] !== 'function') {
      return response.unavailable(apiName);
    }
    try {
      var settleTask;
      var promise = new Promise(function (resolve) {
        settleTask = resolve;
      });
      var requestPayload = Object.assign({}, payload || {}, {
        success: function (result) {
          settleTask(normalizeSuccess(result));
        },
        fail: function (error) {
          settleTask(response.fail(failureCodeFor(apiName), messageFromError(error), error));
        },
      });
      return taskModule.createMiniGameTask({
        type: taskType,
        nativeTask: tt[apiName](requestPayload),
        promise: promise,
      });
    } catch (error) {
      return response.normalizeError(error, 'NETWORK_TASK_FAILED');
    }
  }

  function createNetwork(options) {
    var tt = (options || {}).tt || {};
    return {
      request: function (payload) { return callAsync(tt, 'request', payload); },
      downloadFile: function (payload) { return callAsync(tt, 'downloadFile', payload); },
      uploadFile: function (payload) { return callAsync(tt, 'uploadFile', payload); },
      createRequestTask: function (payload) { return callTask(tt, 'request', 'request', payload); },
      createDownloadTask: function (payload) { return callTask(tt, 'downloadFile', 'download', payload); },
      createUploadTask: function (payload) { return callTask(tt, 'uploadFile', 'upload', payload); },
    };
  }

  var exportsObject = { createNetwork: createNetwork };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__godottsxGodotDouyinNetworkModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
