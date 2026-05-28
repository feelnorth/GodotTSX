export class MemoryMiniGamePlatform {
    constructor() {
        this.name = "memory";
        this.storage = new Map();
        this.handlers = new Map();
    }
    getSystemInfo() {
        return { platform: "memory", screenWidth: 0, screenHeight: 0, pixelRatio: 1 };
    }
    setStorage(key, value) {
        this.storage.set(key, value);
    }
    getStorage(key) {
        return this.storage.get(key);
    }
    removeStorage(key) {
        this.storage.delete(key);
    }
    onShow(handler) {
        return this.addHandler("show", handler);
    }
    onHide(handler) {
        return this.addHandler("hide", handler);
    }
    onTouchStart(handler) {
        return this.addHandler("touchStart", payload => handler(payload.touches ?? []));
    }
    onTouchMove(handler) {
        return this.addHandler("touchMove", payload => handler(payload.touches ?? []));
    }
    onTouchEnd(handler) {
        return this.addHandler("touchEnd", payload => handler(payload.touches ?? []));
    }
    createAudio(src) {
        return new MemoryMiniGameAudio(src);
    }
    resolveAssetPath(path) {
        return path;
    }
    capability(name) {
        return ["storage", "lifecycle", "touch", "audio", "assetPath"].includes(name);
    }
    emit(type, payload = {}) {
        for (const handler of this.handlers.get(type) ?? []) {
            handler(payload);
        }
    }
    addHandler(type, handler) {
        if (!this.handlers.has(type)) {
            this.handlers.set(type, new Set());
        }
        this.handlers.get(type)?.add(handler);
        return () => this.handlers.get(type)?.delete(handler);
    }
}
export class WeChatMiniGamePlatform {
    constructor(wx) {
        this.wx = wx;
        this.name = "wechat";
        this.godotSdk = wx.__jsbradgeGodotSDK ?? findGlobalGodotWechatSdk();
    }
    getSystemInfo() {
        return this.wx.getSystemInfoSync?.() ?? { platform: "wechat" };
    }
    setStorage(key, value) {
        if (this.trySetSdkStorage(key, value)) {
            return;
        }
        this.wx.setStorageSync?.(key, value);
    }
    getStorage(key) {
        const sdkResult = this.tryGetSdkStorage(key);
        if (sdkResult.ok) {
            return sdkResult.value;
        }
        return this.wx.getStorageSync?.(key);
    }
    removeStorage(key) {
        if (this.tryRemoveSdkStorage(key)) {
            return;
        }
        this.wx.removeStorageSync?.(key);
    }
    onShow(handler) {
        this.wx.onShow?.(handler);
        return () => this.wx.offShow?.(handler);
    }
    onHide(handler) {
        this.wx.onHide?.(handler);
        return () => this.wx.offHide?.(handler);
    }
    onTouchStart(handler) {
        const wrapped = (event) => handler(event.touches ?? []);
        this.wx.onTouchStart?.(wrapped);
        return () => this.wx.offTouchStart?.(wrapped);
    }
    onTouchMove(handler) {
        const wrapped = (event) => handler(event.touches ?? []);
        this.wx.onTouchMove?.(wrapped);
        return () => this.wx.offTouchMove?.(wrapped);
    }
    onTouchEnd(handler) {
        const wrapped = (event) => handler(event.changedTouches ?? []);
        this.wx.onTouchEnd?.(wrapped);
        return () => this.wx.offTouchEnd?.(wrapped);
    }
    createAudio(src) {
        const resolvedSrc = this.resolveAssetPath(src);
        const sdkAudio = this.tryCreateSdkAudio(resolvedSrc);
        if (sdkAudio) {
            return sdkAudio;
        }
        const audio = this.wx.createInnerAudioContext?.();
        if (!audio) {
            return new MemoryMiniGameAudio(resolvedSrc);
        }
        audio.src = resolvedSrc;
        return {
            src: audio.src,
            play: () => audio.play?.(),
            pause: () => audio.pause?.(),
            stop: () => audio.stop?.(),
            destroy: () => audio.destroy?.(),
        };
    }
    trySetSdkStorage(key, value) {
        try {
            return this.godotSdk?.storage?.setJson?.(key, value)?.ok === true;
        }
        catch (error) {
            return false;
        }
    }
    tryGetSdkStorage(key) {
        try {
            const result = this.godotSdk?.storage?.getJson?.(key);
            if (result?.ok === true) {
                return { ok: true, value: result.value };
            }
        }
        catch (error) {
            // Fall back to wx storage when the SDK is present but unavailable.
        }
        return { ok: false };
    }
    tryRemoveSdkStorage(key) {
        try {
            return this.godotSdk?.storage?.remove?.(key)?.ok === true;
        }
        catch (error) {
            return false;
        }
    }
    tryCreateSdkAudio(src) {
        try {
            const result = this.godotSdk?.audio?.createAudio?.(src);
            if (result?.ok === true && isMiniGameAudioLike(result.value)) {
                return result.value;
            }
        }
        catch (error) {
            // Fall back to wx audio when the SDK is present but unavailable.
        }
        return undefined;
    }
    resolveAssetPath(path) {
        if (/^(https?:|wxfile:|res:|data:)/.test(path)) {
            return path;
        }
        const userDataPath = this.wx.env?.USER_DATA_PATH;
        if (path.startsWith("user://") && userDataPath) {
            return `${userDataPath}/${path.slice("user://".length)}`;
        }
        return path;
    }
    capability(name) {
        const hasSdkStorage = typeof this.godotSdk?.storage?.setJson === "function" && typeof this.godotSdk?.storage?.getJson === "function";
        const hasWxStorage = typeof this.wx.setStorageSync === "function" && typeof this.wx.getStorageSync === "function";
        const hasSdkAudio = typeof this.godotSdk?.audio?.createAudio === "function";
        const hasWxAudio = typeof this.wx.createInnerAudioContext === "function";
        const capabilities = {
            storage: hasSdkStorage || hasWxStorage,
            lifecycle: typeof this.wx.onShow === "function" && typeof this.wx.onHide === "function",
            touch: typeof this.wx.onTouchStart === "function",
            audio: hasSdkAudio || hasWxAudio,
            assetPath: true,
        };
        return capabilities[name] ?? false;
    }
}
export function createMiniGamePlatform(wx) {
    return wx ? new WeChatMiniGamePlatform(wx) : new MemoryMiniGamePlatform();
}
function findGlobalGodotWechatSdk() {
    const globalRoot = globalThis;
    return globalRoot.__jsbradgeGodotSDK;
}
function isMiniGameAudioLike(value) {
    if (!value || typeof value !== "object") {
        return false;
    }
    const audio = value;
    return (typeof audio.src === "string" &&
        typeof audio.play === "function" &&
        typeof audio.pause === "function" &&
        typeof audio.stop === "function" &&
        typeof audio.destroy === "function");
}
class MemoryMiniGameAudio {
    constructor(src) {
        this.src = src;
        this.playing = false;
    }
    play() {
        this.playing = true;
    }
    pause() {
        this.playing = false;
    }
    stop() {
        this.playing = false;
    }
    destroy() {
        this.playing = false;
    }
}
