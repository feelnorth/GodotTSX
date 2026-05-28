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

    function record(error, code, source) {
      if (diagnostics && typeof diagnostics.recordError === 'function') {
        diagnostics.recordError(error, code, source);
      }
    }

    function callAsync(apiName, params, source) {
      if (typeof wx[apiName] !== 'function') {
        return Promise.resolve(fail('WX_API_UNAVAILABLE', 'wx.' + apiName + ' is unavailable'));
      }

      return new Promise(function (resolve) {
        var settled = false;
        var requestParams = Object.assign({}, params || {}, {
          success: function (response) {
            settled = true;
            resolve(ok(response));
          },
          fail: function (error) {
            settled = true;
            record(error, 'WX_' + apiName.toUpperCase() + '_FAILED', source);
            resolve(fail('WX_' + apiName.toUpperCase() + '_FAILED', error && error.errMsg ? error.errMsg : String(error), error));
          },
        });

        try {
          var task = wx[apiName](requestParams);
          if (!settled && task && typeof task.then === 'function') {
            task.then(function (response) {
              resolve(ok(response));
            }, function (error) {
              record(error, 'WX_' + apiName.toUpperCase() + '_FAILED', source);
              resolve(fail('WX_' + apiName.toUpperCase() + '_FAILED', error.message || String(error), error));
            });
          } else if (!settled && task === undefined) {
            resolve(ok(undefined));
          }
        } catch (error) {
          record(error, 'WX_' + apiName.toUpperCase() + '_FAILED', source);
          resolve(fail('WX_' + apiName.toUpperCase() + '_FAILED', error.message || String(error), error));
        }
      });
    }

    return {
      request: function (params) {
        return callAsync('request', params, 'godot-sdk-network-request');
      },
      downloadFile: function (params) {
        return callAsync('downloadFile', params, 'godot-sdk-network-download');
      },
    };
  }

  var exportsObject = { createNetwork: createNetwork };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotNetworkModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
