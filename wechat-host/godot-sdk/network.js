(function (root) {
  'use strict';

  var commonModule = typeof require === 'function'
    ? require('./common.js')
    : root.__godottsxGodotCommonModule;

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createNetwork(options) {
    var settings = options || {};
    var wx = settings.wx || {};
    var diagnostics = settings.diagnostics;

    function record(error, code, source) {
      if (diagnostics && typeof diagnostics.recordError === 'function') {
        diagnostics.recordError(error, code, source);
      }
    }

    function messageFromError(error) {
      return (error && (error.errMsg || error.message)) || String(error);
    }

    function requestValue(response) {
      return {
        statusCode: response && response.statusCode,
        data: response && response.data,
        header: response && response.header,
      };
    }

    function normalizeRequestSuccess(response) {
      var statusCode = response && response.statusCode;
      if (typeof statusCode === 'number') {
        if (statusCode >= 200 && statusCode <= 299) {
          return ok(requestValue(response));
        }
        return fail('HTTP_STATUS_ERROR', 'HTTP status ' + statusCode, {
          statusCode: statusCode,
          data: response && response.data,
        });
      }
      return ok(requestValue(response));
    }

    function normalizeDownloadSuccess(response) {
      var statusCode = response && response.statusCode;
      if (statusCode !== undefined && statusCode !== null && (statusCode < 200 || statusCode > 299)) {
        return fail('HTTP_STATUS_ERROR', 'HTTP status ' + statusCode, {
          statusCode: statusCode,
          data: response && (response.data || response),
        });
      }
      return ok(response);
    }

    function normalizeUploadSuccess(response) {
      var statusCode = response && response.statusCode;
      if (statusCode !== undefined && statusCode !== null && (statusCode < 200 || statusCode > 299)) {
        return fail('HTTP_STATUS_ERROR', 'HTTP status ' + statusCode, {
          statusCode: statusCode,
          data: response && (response.data || response),
        });
      }
      return ok(response);
    }

    function callAsync(apiName, params, source, failCode, normalizeSuccess) {
      if (typeof wx[apiName] !== 'function') {
        return Promise.resolve(fail('WX_API_UNAVAILABLE', 'wx.' + apiName + ' is unavailable'));
      }

      return new Promise(function (resolve) {
        var settled = false;

        function settle(result) {
          if (!settled) {
            settled = true;
            resolve(result);
          }
        }

        var requestParams = Object.assign({}, params || {}, {
          success: function (response) {
            settle(normalizeSuccess(response));
          },
          fail: function (error) {
            record(error, failCode, source);
            settle(fail(failCode, messageFromError(error), error));
          },
        });

        try {
          var task = wx[apiName](requestParams);
          if (!settled && task && typeof task.then === 'function') {
            task.then(function (response) {
              settle(normalizeSuccess(response));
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

    function registerTaskEvent(task, onName, offName, handler) {
      if (!task || typeof task[onName] !== 'function') {
        return fail('WX_TASK_EVENT_UNAVAILABLE', onName + ' is unavailable', { event: onName });
      }
      task[onName](handler);
      return ok(function unsubscribe() {
        if (task && typeof task[offName] === 'function') {
          task[offName](handler);
        }
      });
    }

    function createTaskObject(type, rawTask, promise) {
      var state = {
        id: commonModule.createTaskId(type),
        type: type,
        aborted: false,
      };

      return {
        id: state.id,
        type: state.type,
        rawTask: rawTask,
        promise: promise,
        abort: function () {
          state.aborted = true;
          if (rawTask && typeof rawTask.abort === 'function') {
            rawTask.abort();
          }
          return ok(undefined);
        },
        onHeadersReceived: function (handler) {
          return registerTaskEvent(rawTask, 'onHeadersReceived', 'offHeadersReceived', handler);
        },
        offHeadersReceived: function (handler) {
          if (rawTask && typeof rawTask.offHeadersReceived === 'function') {
            rawTask.offHeadersReceived(handler);
          }
          return ok(undefined);
        },
        onProgressUpdate: function (handler) {
          return registerTaskEvent(rawTask, 'onProgressUpdate', 'offProgressUpdate', handler);
        },
        offProgressUpdate: function (handler) {
          if (rawTask && typeof rawTask.offProgressUpdate === 'function') {
            rawTask.offProgressUpdate(handler);
          }
          return ok(undefined);
        },
        getState: function () {
          return ok(Object.assign({}, state));
        },
      };
    }

    function createWxTask(apiName, params, type, source, failCode, normalizeSuccess) {
      if (typeof wx[apiName] !== 'function') {
        return fail('WX_API_UNAVAILABLE', 'wx.' + apiName + ' is unavailable');
      }

      var rawTask = null;
      var promise = new Promise(function (resolve) {
        var settled = false;

        function settle(result) {
          if (!settled) {
            settled = true;
            resolve(result);
          }
        }

        var requestParams = Object.assign({}, params || {}, {
          success: function (response) {
            settle(normalizeSuccess(response));
          },
          fail: function (error) {
            record(error, failCode, source);
            settle(fail(failCode, messageFromError(error), error));
          },
        });

        try {
          rawTask = wx[apiName](requestParams);
          if (!settled && rawTask && typeof rawTask.then === 'function') {
            rawTask.then(function (response) {
              settle(normalizeSuccess(response));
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

      return ok(createTaskObject(type, rawTask, promise));
    }

    return {
      request: function (params) {
        return callAsync('request', params, 'godot-sdk-network-request', 'WX_REQUEST_FAILED', normalizeRequestSuccess);
      },
      downloadFile: function (params) {
        return callAsync('downloadFile', params, 'godot-sdk-network-download', 'WX_DOWNLOAD_FAILED', normalizeDownloadSuccess);
      },
      uploadFile: function (params) {
        return callAsync('uploadFile', params, 'godot-sdk-network-upload', 'WX_UPLOAD_FAILED', normalizeUploadSuccess);
      },
      createRequestTask: function (params) {
        return createWxTask('request', params, 'request', 'godot-sdk-network-request-task', 'WX_REQUEST_FAILED', normalizeRequestSuccess);
      },
      createDownloadTask: function (params) {
        return createWxTask('downloadFile', params, 'download', 'godot-sdk-network-download-task', 'WX_DOWNLOAD_FAILED', normalizeDownloadSuccess);
      },
      createUploadTask: function (params) {
        return createWxTask('uploadFile', params, 'upload', 'godot-sdk-network-upload-task', 'WX_UPLOAD_FAILED', normalizeUploadSuccess);
      },
    };
  }

  var exportsObject = { createNetwork: createNetwork };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__godottsxGodotNetworkModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
