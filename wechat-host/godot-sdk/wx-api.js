(function (root) {
  'use strict';

  var methodsModule = typeof require === 'function'
    ? require('./wx-api-methods.js')
    : root.__godottsxGodotWxApiMethodsModule;

  function ok(value) {
    return { ok: true, value: value };
  }

  function fail(code, message, detail) {
    return { ok: false, code: code, message: message, detail: detail };
  }

  function createMethodMap(methods) {
    var map = Object.create(null);
    for (var i = 0; i < methods.length; i += 1) {
      map[methods[i]] = true;
    }
    return map;
  }

  var GODOT_REPLACEMENT_METHODS = createMethodMap([
    'WX_CreateImageData',
    'WX_CreatePath2D',
    'WX_GetTextLineHeight',
    'WX_LoadFont',
    'WX_RevokeBufferURL',
  ]);

  var EXPLICIT_UNAVAILABLE_METHODS = createMethodMap([
    'WX_RequestMidasFriendPayment',
    'WX_RequestMidasPayment',
    'WX_RequestMidasPaymentGameItem',
  ]);

  var SEMANTIC_PREFIXES = [
    /^WX_(Show|Hide|Update)Keyboard$/,
    /^WX_(On|Off)Keyboard/,
    /^WX_(On|Off)(Show|Hide|Error|UnhandledRejection|MemoryWarning|WindowResize)$/,
    /^WX_(Get|Set|Remove)Storage/,
    /^WX_(Get|Set)ClipboardData$/,
    /^WX_(Get|Set)ScreenBrightness$/,
    /^WX_GetBatteryInfo/,
    /^WX_(VibrateShort|VibrateLong|SetKeepScreenOn|TriggerGC|UpdateWeChatApp)$/,
    /^WX_(ChooseImage|ChooseMedia|ChooseMessageFile|PreviewImage|PreviewMedia|CompressImage|SaveImageToPhotosAlbum|ScanCode)$/,
    /^WX_(NavigateToMiniProgram|OpenAppAuthorizeSetting|OpenBusinessView|OpenCard|OpenChannels|OpenCustomerService|OpenPage|OpenPrivacyContract)/,
    /^WX_(RequirePrivacyAuthorize|RequestSubscribeMessage|RequestSubscribeSystemMessage|RequestSubscribeLiveActivity|ReserveChannelsLive)$/,
    /^WX_(AddCard|AuthPrivateMessage|CheckGameLiveEnabled|CheckIsAddedToMyMiniProgram|ExitMiniProgram|ExitPointerLock|FaceDetect|InitFaceDetect|GetAccountInfoSync|GetAppAuthorizeSetting)$/,
    /^WX_Get(AvailableAudioSources|BackgroundFetchData|BackgroundFetchToken|ChannelsLiveInfo|ChannelsLiveNoticeInfo|ExptInfoSync|ExtConfig|ExtConfigSync|FuzzyLocation|GameLiveState|GroupEnterInfo|InferenceEnvInfo|LocalIPAddress|MenuButtonBoundingClientRect|NetworkType|PrivacySetting|RealtimeLogManager|ScreenRecordingState|ShareInfo|SystemInfoAsync|SystemSetting|UserCurrentGameliveInfo|UserGameLiveDetails|UserRecentGameLiveInfo|WeRunData)$/,
    /^WX_(IsPointerLocked|IsVKSupport|ReportEvent|ReportMonitor|ReportPerformance|ReportScene|ReportUserBehaviorBranchAnalytics|RequestPointerLock|RestartMiniProgram|SaveFileToDisk)$/,
    /^WX_Set(BackgroundFetchToken|Cursor|DeviceOrientation|EnableDebug|HandoffQuery|InnerAudioOption|MenuStyle|MessageToFriendQuery|PreferredFramesPerSecond|StatusBarStyle|VisualEffectOnCapture)$/,
    /^WX_(ShowShareImageMenu|StartGameLive|StopFaceDetect|FeedbackButtonSetProperty)$/,
    /^WXFeedbackButtonSetProperty$/,
    /^WX_On(BackgroundFetchData|Message)$/,
    /^WX_On(AddToFavorites|CopyUrl|Handoff|GameLiveStateChange)_Resolve$/,
    /^WX_(On|Off)(AddToFavorites|BluetoothAdapterStateChange|BluetoothDeviceFound|CopyUrl|DeviceOrientationChange|GameLiveStateChange|Handoff|InteractiveStorageModified|KeyDown|KeyUp|MouseDown|MouseMove|MouseUp|VoIPChatInterrupted|VoIPChatMembersChanged|VoIPChatSpeakersChanged|VoIPChatStateChanged|Wheel)$/,
    /^WX_(Request|Download|Upload)File$/,
    /^WX_(Request|Download|Upload)Task/,
    /^WX_(Get|Realtime)?LogManager/,
    /^WX_(UpdateManager|GetUpdateManager)/,
    /^WX_(Authorize|Login|CheckSession|GetSetting|OpenSetting|GetUserInfo)/,
    /^WX_(ShareAppMessage|ShowShareMenu|HideShareMenu|UpdateShareMenu|OnShare|OffShare)/,
    /^WX_(Create|Show|Hide|Destroy)?FeedbackButton/,
    /^WX_(Open|Close|Start|Stop|Get|Set|Read|Write|Notify|Make|Is).*Bluetooth/,
    /^WX_.*BLE/,
    /^WX_(CreateVideoDecoder|VideoDecoder)/,
    /^WX_(OperateGameRecorderVideo|GetGameClubData|CreateGameClubButton)/,
    /^WX_(Join|Exit|Update).*VoIPChat/,
    /^WX_(Start|Stop|On|Off)(Accelerometer|Compass|DeviceMotion|Gyroscope)/,
    /^WX_(On|Off)AudioInterruption/,
    /^WX_(On|Off)Network(Status|Weak)/,
    /^WX_(On|Off)UserCaptureScreen/,
    /^WX_(On|Off)ScreenRecordingStateChanged/,
    /^WX_(Start|Stop|Get|On|Off)Beacon/,
    /^WX_(ShowToast|HideToast|ShowLoading|HideLoading|ShowModal|ShowActionSheet)$/,
    /^WX_(GetSystemInfo|GetSystemInfoSync|GetDeviceInfo|GetWindowInfo|GetAppBaseInfo|GetLaunchOptionsSync|GetEnterOptionsSync)$/,
    /^WX_(OpenDataContext|GetOpenDataContext|SetUserCloudStorage|RemoveUserCloudStorage|GetUserCloudStorage|GetUserInteractiveStorage)/,
    /^WX_(CreateTCPSocket|CreateUDPSocket)/,
  ];

  function classifyMethod(methodName) {
    if (GODOT_REPLACEMENT_METHODS[methodName]) {
      return 'godotReplacement';
    }
    if (EXPLICIT_UNAVAILABLE_METHODS[methodName]) {
      return 'explicitUnavailable';
    }
    for (var i = 0; i < SEMANTIC_PREFIXES.length; i += 1) {
      if (SEMANTIC_PREFIXES[i].test(methodName)) {
        return 'semantic';
      }
    }
    return 'methodTableOnly';
  }

  function toWxApiName(methodName) {
    var stripped = String(methodName || '').replace(/^WX_?/, '');
    if (!stripped) {
      return '';
    }
    var compact = stripped.replace(/_([A-Za-z0-9])/g, function (_, character) {
      return character.toUpperCase();
    });
    return compact.charAt(0).toLowerCase() + compact.slice(1);
  }

  function wrapTask(taskId, task) {
    if (!task || typeof task !== 'object') {
      return task;
    }

    return {
      id: taskId,
      nativeTask: task,
      abort: function () {
        return callTask(task, 'abort');
      },
      onProgressUpdate: function (listener) {
        return callTask(task, 'onProgressUpdate', listener);
      },
      offProgressUpdate: function (listener) {
        return callTask(task, 'offProgressUpdate', listener);
      },
      onHeadersReceived: function (listener) {
        return callTask(task, 'onHeadersReceived', listener);
      },
      offHeadersReceived: function (listener) {
        return callTask(task, 'offHeadersReceived', listener);
      },
    };
  }

  function callTask(task, methodName, payload) {
    if (!task || typeof task[methodName] !== 'function') {
      return fail('WX_TASK_API_UNAVAILABLE', 'Task API is unavailable: ' + methodName);
    }

    try {
      return ok(task[methodName](payload));
    } catch (error) {
      return fail('WX_TASK_API_FAILED', error && error.message ? error.message : String(error), error);
    }
  }

  function createSemanticCoverage(methodList) {
    var byMethod = Object.create(null);
    var counts = {
      semantic: 0,
      godotReplacement: 0,
      explicitUnavailable: 0,
      methodTableOnly: 0,
    };
    for (var i = 0; i < methodList.length; i += 1) {
      var methodName = methodList[i];
      var status = classifyMethod(methodName);
      counts[status] += 1;
      byMethod[methodName] = {
        status: status,
        wxApiName: toWxApiName(methodName),
      };
    }
    return {
      total: methodList.length,
      semanticCount: counts.semantic,
      godotReplacementCount: counts.godotReplacement,
      explicitUnavailableCount: counts.explicitUnavailable,
      methodTableOnlyCount: counts.methodTableOnly,
      commercialClosed: counts.methodTableOnly === 0,
      byMethod: byMethod,
    };
  }

  function createWxApi(options) {
    var settings = options || {};
    var wx = settings.wx || {};
    var methods = (methodsModule && methodsModule.METHODS ? methodsModule.METHODS : []).slice();
    var methodMap = createMethodMap(methods);
    var tasks = Object.create(null);
    var objects = Object.create(null);
    var resolveConfigs = Object.create(null);
    var nextTaskId = 1;
    var nextObjectId = 1;

    function hasMethod(name) {
      return ok(methodMap[String(name || '')] === true);
    }

    function getCoverage() {
      return ok({
        total: methods.length,
        methods: methods.slice(),
      });
    }

    function getSemanticCoverage() {
      return ok(createSemanticCoverage(methods));
    }

    function registerTask(id, task) {
      var taskId = id || ('task-' + nextTaskId);
      nextTaskId += 1;
      tasks[taskId] = task;
      return ok(wrapTask(taskId, task));
    }

    function registerObject(prefix, object) {
      var id = prefix + '-' + nextObjectId;
      nextObjectId += 1;
      objects[id] = object;
      return ok({ id: id, nativeObject: object });
    }

    function invoke(name, payload) {
      var methodName = String(name || '');
      if (methodMap[methodName] !== true) {
        return fail('WX_API_METHOD_UNKNOWN', 'WX compatibility method is not declared: ' + methodName);
      }

      var specialResult = invokeSpecialMethod(methodName, payload);
      if (specialResult) {
        return specialResult;
      }

      var taskResult = invokeTaskMethod(methodName, payload);
      if (taskResult) {
        return taskResult;
      }

      var wxApiName = toWxApiName(methodName);
      if (!wxApiName || typeof wx[wxApiName] !== 'function') {
        return fail('WX_API_UNAVAILABLE', 'wx API is unavailable: ' + wxApiName, { method: methodName });
      }

      try {
        var result = wx[wxApiName](payload || {});
        if (result && /Task$/.test(wxApiName)) {
          return registerTask(null, result);
        }
        return ok(result);
      } catch (error) {
        return fail('WX_API_FAILED', error && error.message ? error.message : String(error), error);
      }
    }

    function invokeSpecialMethod(methodName, payload) {
      if (methodName === 'WX_CreateFeedbackButton') {
        if (typeof wx.createFeedbackButton !== 'function') {
          return fail('WX_API_UNAVAILABLE', 'wx API is unavailable: createFeedbackButton', { method: methodName });
        }
        try {
          return registerObject('feedback-button', wx.createFeedbackButton(payload || {}));
        } catch (error) {
          return fail('WX_API_FAILED', error && error.message ? error.message : String(error), error);
        }
      }

      if (methodName === 'WXFeedbackButtonSetProperty') {
        var id = payload && payload.id;
        var object = objects[id];
        if (!object) {
          return fail('WX_OBJECT_NOT_FOUND', 'FeedbackButton is not registered: ' + id, { id: id });
        }
        var key = payload && payload.key;
        if (!key) {
          return fail('WX_OBJECT_PROPERTY_INVALID', 'FeedbackButton property key is required', { id: id });
        }
        object[key] = parsePropertyValue(payload && payload.value, object[key]);
        return ok(true);
      }

      var resolveMatch = methodName.match(/^WX_On(AddToFavorites|CopyUrl|Handoff|GameLiveStateChange)_Resolve$/);
      if (resolveMatch) {
        resolveConfigs[resolveMatch[1]] = payload || {};
        return ok(true);
      }

      var callbackMatch = methodName.match(/^WX_On(AddToFavorites|CopyUrl|Handoff|GameLiveStateChange)$/);
      if (callbackMatch) {
        var suffix = callbackMatch[1];
        var apiName = toWxApiName(methodName);
        if (!apiName || typeof wx[apiName] !== 'function') {
          return fail('WX_API_UNAVAILABLE', 'wx API is unavailable: ' + apiName, { method: methodName });
        }
        try {
          wx[apiName](function (event) {
            if (typeof payload === 'function') {
              payload(event);
            }
            return resolveConfigs[suffix] || {};
          });
          return ok(true);
        } catch (error) {
          return fail('WX_API_FAILED', error && error.message ? error.message : String(error), error);
        }
      }

      return null;
    }

    function parsePropertyValue(value, previousValue) {
      if (typeof value !== 'string') {
        return value;
      }
      if (/^\s*(\{.*\}|\[.*\])\s*$/.test(value)) {
        try {
          var parsed = JSON.parse(value);
          if (previousValue && typeof previousValue === 'object' && parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            Object.assign(previousValue, parsed);
            return previousValue;
          }
          return parsed;
        } catch (_) {
          return value;
        }
      }
      return value;
    }

    function invokeTaskMethod(methodName, payload) {
      var match = methodName.match(/^WX_(Download|Upload|Request|Socket)?Task([A-Za-z0-9_]+)$/);
      if (!match) {
        return null;
      }

      var taskId = payload && (payload.taskId || payload.id);
      var task = taskId ? tasks[taskId] : null;
      if (!task) {
        return fail('WX_TASK_NOT_FOUND', 'Task is not registered: ' + taskId);
      }

      var action = match[2];
      var apiName = action.charAt(0).toLowerCase() + action.slice(1);
      return callTask(task, apiName, payload && payload.value);
    }

    return {
      methods: methods.slice(),
      hasMethod: hasMethod,
      getCoverage: getCoverage,
      getSemanticCoverage: getSemanticCoverage,
      registerTask: registerTask,
      invoke: invoke,
      toWxApiName: function (name) {
        return ok(toWxApiName(name));
      },
    };
  }

  function createDefaultSemanticCoverage() {
    var methods = (methodsModule && methodsModule.METHODS ? methodsModule.METHODS : []).slice();
    var api = createWxApi({ wx: {} });
    return api.getSemanticCoverage().value || createSemanticCoverage(methods);
  }

  var exportsObject = {
    createWxApi: createWxApi,
    createSemanticCoverage: createSemanticCoverage,
    createDefaultSemanticCoverage: createDefaultSemanticCoverage,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObject;
  }

  root.__godottsxGodotWxApiModule = exportsObject;
})(typeof globalThis !== 'undefined' ? globalThis : this);
