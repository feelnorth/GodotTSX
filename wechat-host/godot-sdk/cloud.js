(function (root) {
  'use strict';

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function unavailable(apiName) {
    return fail('WX_API_UNAVAILABLE', 'wx.cloud API is unavailable: ' + apiName, { apiName: apiName });
  }

  function callCloud(cloud, apiName, payload) {
    if (!cloud || typeof cloud[apiName] !== 'function') {
      return unavailable(apiName);
    }
    try {
      return ok(cloud[apiName](payload || {}));
    } catch (error) {
      return fail('WX_CLOUD_API_FAILED', error && error.message ? error.message : String(error), error);
    }
  }

  function createCloud(options) {
    var settings = options || {};
    var cloud = (settings.wx && settings.wx.cloud) || {};

    return {
      isSupported: function () {
        return ok({
          cloud: !!cloud,
          init: typeof cloud.init === 'function',
          callFunction: typeof cloud.callFunction === 'function',
          database: typeof cloud.database === 'function',
        });
      },
      init: function (payload) {
        return callCloud(cloud, 'init', payload);
      },
      callFunction: function (payload) {
        return callCloud(cloud, 'callFunction', payload);
      },
      uploadFile: function (payload) {
        return callCloud(cloud, 'uploadFile', payload);
      },
      downloadFile: function (payload) {
        return callCloud(cloud, 'downloadFile', payload);
      },
      getTempFileURL: function (payload) {
        return callCloud(cloud, 'getTempFileURL', payload);
      },
      deleteFile: function (payload) {
        return callCloud(cloud, 'deleteFile', payload);
      },
      callContainer: function (payload) {
        return callCloud(cloud, 'callContainer', payload);
      },
      database: function (payload) {
        return callCloud(cloud, 'database', payload);
      },
    };
  }

  var exportsObject = { createCloud: createCloud };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__godottsxGodotCloudModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
