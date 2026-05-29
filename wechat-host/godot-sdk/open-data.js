(function (root) {
  'use strict';

  var commonModule = typeof require === 'function'
    ? require('./common.js')
    : root.__jsbradgeGodotCommonModule;

  function createOpenData(options) {
    var settings = options || {};
    var wx = settings.wx || {};
    var targetRoot = settings.root || root || {};
    var cachedContext = null;
    var state = {
      visible: false,
      rect: null,
    };

    function getOpenDataContext() {
      if (cachedContext) {
        return commonModule.ok(cachedContext);
      }
      if (typeof wx.getOpenDataContext !== 'function') {
        return commonModule.unavailable('getOpenDataContext');
      }
      try {
        cachedContext = wx.getOpenDataContext();
        return commonModule.ok(cachedContext);
      } catch (error) {
        return commonModule.fail('WX_GET_OPEN_DATA_CONTEXT_FAILED', commonModule.messageFromError(error), error);
      }
    }

    function getSharedCanvas() {
      var contextResult = getOpenDataContext();
      if (!contextResult.ok) {
        return contextResult;
      }
      if (!contextResult.value || !contextResult.value.canvas) {
        return commonModule.fail('WX_SHARED_CANVAS_UNAVAILABLE', 'Open data sharedCanvas is unavailable');
      }
      return commonModule.ok(contextResult.value.canvas);
    }

    function postMessage(message) {
      var contextResult = getOpenDataContext();
      if (!contextResult.ok) {
        return contextResult;
      }
      if (!contextResult.value || typeof contextResult.value.postMessage !== 'function') {
        return commonModule.fail('WX_OPEN_DATA_POST_MESSAGE_UNAVAILABLE', 'openDataContext.postMessage is unavailable');
      }
      contextResult.value.postMessage(message || {});
      return commonModule.ok(undefined);
    }

    function show(rect) {
      var config = rect || {};
      var width = Number(config.width || 0);
      var height = Number(config.height || 0);
      if (!(width > 0) || !(height > 0)) {
        return commonModule.fail('INVALID_OPEN_DATA_RECT', 'Open data width and height must be greater than zero', {
          width: width,
          height: height,
        });
      }

      var canvasResult = getSharedCanvas();
      if (!canvasResult.ok) {
        return canvasResult;
      }

      canvasResult.value.width = width;
      canvasResult.value.height = height;
      var nextRect = {
        x: Number(config.x || 0),
        y: Number(config.y || 0),
        width: width,
        height: height,
      };
      var messageResult = postMessage({
        type: 'WXRender',
        x: nextRect.x,
        y: nextRect.y,
        width: nextRect.width,
        height: nextRect.height,
        devicePixelRatio: targetRoot.devicePixelRatio || 1,
      });
      if (!messageResult.ok) {
        return messageResult;
      }
      state.visible = true;
      state.rect = nextRect;
      return commonModule.ok(Object.assign({ visible: true }, nextRect));
    }

    function hide() {
      var messageResult = postMessage({ type: 'WXDestroy' });
      if (!messageResult.ok) {
        return messageResult;
      }
      state.visible = false;
      state.rect = null;
      return commonModule.ok({ visible: false });
    }

    return {
      getOpenDataContext: getOpenDataContext,
      getSharedCanvas: getSharedCanvas,
      postMessage: postMessage,
      show: show,
      hide: hide,
      getState: function () {
        return commonModule.ok({
          visible: state.visible,
          rect: state.rect ? Object.assign({}, state.rect) : null,
        });
      },
    };
  }

  var exportsObject = { createOpenData: createOpenData };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__jsbradgeGodotOpenDataModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
