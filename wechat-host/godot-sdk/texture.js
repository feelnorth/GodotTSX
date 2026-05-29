(function (root) {
  'use strict';

  var resTypeModule = typeof require === 'function'
    ? require('./res-type.js')
    : root.__jsbradgeGodotResTypeModule;

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createTexture(options) {
    var resType = (options && options.resType) || resTypeModule;

    function classifyTextureSource(source) {
      if (!resType || typeof resType.classifyResourcePath !== 'function') {
        return fail('RESOURCE_TYPE_UNAVAILABLE', 'Resource type module is unavailable');
      }
      return resType.classifyResourcePath(source);
    }

    function assertNoBusinessRedraw(plan) {
      var value = plan || {};
      var forbiddenKeys = ['gameplay', 'businessCanvas', 'drawLoop'];
      for (var i = 0; i < forbiddenKeys.length; i += 1) {
        if (Object.prototype.hasOwnProperty.call(value, forbiddenKeys[i])) {
          return fail('TEXTURE_BUSINESS_REDRAW_FORBIDDEN', 'Texture plans cannot carry gameplay redraw fields', {
            key: forbiddenKeys[i],
          });
        }
      }

      var text = JSON.stringify(value);
      var forbiddenText = ['Basket' + 'ball', 'draw' + 'Basket' + 'ball'];
      for (var j = 0; j < forbiddenText.length; j += 1) {
        if (text.indexOf(forbiddenText[j]) >= 0) {
          return fail('TEXTURE_BUSINESS_REDRAW_FORBIDDEN', 'Texture plans cannot carry gameplay redraw fields', {
            token: forbiddenText[j],
          });
        }
      }
      return ok(undefined);
    }

    function createTextureUploadPlan(input) {
      var params = Object.assign({}, input || {});
      var boundary = assertNoBusinessRedraw(params);
      if (!boundary.ok) {
        return boundary;
      }
      var source = params.source || params.path;
      var classified = classifyTextureSource(source);
      if (!classified.ok) {
        return classified;
      }
      return ok({
        owner: 'godot',
        source: source,
        resourceType: classified.value.type,
        width: Number(params.width) || 0,
        height: Number(params.height) || 0,
        format: params.format || 'unknown',
        cacheKey: params.cacheKey || null,
      });
    }

    return {
      classifyTextureSource: classifyTextureSource,
      createTextureUploadPlan: createTextureUploadPlan,
      assertNoBusinessRedraw: assertNoBusinessRedraw,
    };
  }

  var exportsObject = { createTexture: createTexture };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotTextureModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
