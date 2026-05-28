(function (root) {
  'use strict';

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
    var noCallbackTimeoutMs = 30;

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

    function callbackNotInvoked(apiName) {
      return fail(
        'WX_CALLBACK_NOT_INVOKED',
        'wx.' + apiName + ' did not invoke success or fail callback.',
        { api: apiName },
      );
    }

    function callAsync(apiName, params, source, failCode, normalizeSuccess) {
      if (typeof wx[apiName] !== 'function') {
        return Promise.resolve(fail('WX_API_UNAVAILABLE', 'wx.' + apiName + ' is unavailable'));
      }

      return new Promise(function (resolve) {
        var settled = false;
        var noCallbackTimer = null;

        function settle(result) {
          if (!settled) {
            settled = true;
            if (noCallbackTimer !== null) {
              clearTimeout(noCallbackTimer);
              noCallbackTimer = null;
            }
            resolve(result);
          }
        }

        function startNoCallbackTimer(name) {
          noCallbackTimer = setTimeout(function () {
            settle(callbackNotInvoked(name));
          }, noCallbackTimeoutMs);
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
          } else if (!settled && task === undefined) {
            startNoCallbackTimer(apiName);
          }
        } catch (error) {
          record(error, failCode, source);
          settle(fail(failCode, messageFromError(error), error));
        }
      });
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
    };
  }

  var exportsObject = { createNetwork: createNetwork };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotNetworkModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
