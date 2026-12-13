(function (root) {
  'use strict';

  var PLATFORMS = Object.freeze([
    'wechat',
    'douyin',
    'qq',
    'alipay',
    'taobao',
    'meituan',
    'bilibili',
    'kuaishou',
    'huawei',
    'oppo',
    'vivo',
    'xiaomi',
    'honor',
  ]);
  var NAMESPACES = Object.freeze({
    wechat: 'wx',
    douyin: 'tt',
    qq: 'qq',
    alipay: 'my',
    taobao: 'my',
    meituan: 'mt',
    bilibili: 'bl',
    kuaishou: 'ks',
    huawei: 'qg',
    oppo: 'qg',
    vivo: 'qg',
    xiaomi: 'qg',
    honor: 'qg',
  });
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
    'diagnosticsRelease',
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

  function validateStageSnapshot(snapshot) {
    var stages = (snapshot && snapshot.stages) || {};
    var requiredStages = ['STAGE_DOUYIN_B', 'STAGE_DOUYIN_C', 'STAGE_DOUYIN_D'];
    for (var i = 0; i < requiredStages.length; i += 1) {
      var key = requiredStages[i];
      if (stages[key] !== true) {
        return fail('STAGE_SNAPSHOT_INCOMPLETE', 'Stage is not closed: ' + key, snapshot);
      }
    }
    if (!Object.prototype.hasOwnProperty.call(stages, 'STAGE_DOUYIN_E')) {
      return fail('STAGE_SNAPSHOT_INCOMPLETE', 'Stage metadata is missing: STAGE_DOUYIN_E', snapshot);
    }
    return ok(true);
  }

  var exportsObject = {
    PLATFORMS: PLATFORMS,
    NAMESPACES: NAMESPACES,
    CAPABILITY_GROUPS: CAPABILITY_GROUPS,
    createPlatformSnapshot: createPlatformSnapshot,
    validatePlatformSnapshot: validatePlatformSnapshot,
    validateStageSnapshot: validateStageSnapshot,
  };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }
  root.__godottsxMiniGamePlatformContract = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
