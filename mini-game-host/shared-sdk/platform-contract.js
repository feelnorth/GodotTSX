(function (root) {
  'use strict';

  var PLATFORMS = Object.freeze(['wechat', 'douyin']);
  var NAMESPACES = Object.freeze({ wechat: 'wx', douyin: 'tt' });
  var CAPABILITY_GROUPS = Object.freeze([
    'hostEntry',
    'lifecycle',
    'system',
    'fileSystem',
    'resourceCache',
    'networkTask',
    'storage',
    'canvas',
    'input',
    'audio',
    'media',
    'font',
    'openCapabilities',
    'ad',
    'cloud',
    'diagnostics',
    'packageStructure',
    'remoteAssets',
    'commercialRelease',
  ]);

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createPlatformSnapshot(options) {
    var settings = options || {};
    var platformId = settings.platformId;
    return ok({
      platformId: platformId,
      apiNamespace: settings.apiNamespace || NAMESPACES[platformId],
      capabilities: Object.assign({}, settings.capabilities || {}),
    });
  }

  function validatePlatformSnapshot(snapshot) {
    if (!snapshot || PLATFORMS.indexOf(snapshot.platformId) < 0) {
      return fail('PLATFORM_UNKNOWN', 'Platform is not declared', snapshot);
    }
    if (snapshot.apiNamespace !== NAMESPACES[snapshot.platformId]) {
      return fail('PLATFORM_NAMESPACE_MISMATCH', 'Platform namespace does not match platform id', snapshot);
    }
    return ok(true);
  }

  var exportsObject = {
    PLATFORMS: PLATFORMS,
    NAMESPACES: NAMESPACES,
    CAPABILITY_GROUPS: CAPABILITY_GROUPS,
    createPlatformSnapshot: createPlatformSnapshot,
    validatePlatformSnapshot: validatePlatformSnapshot,
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__jsbradgeMiniGamePlatformContract = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
