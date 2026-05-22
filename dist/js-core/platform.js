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
    }
    getSystemInfo() {
        return this.wx.getSystemInfoSync?.() ?? { platform: "wechat" };
    }
    setStorage(key, value) {
        this.wx.setStorageSync?.(key, value);
    }
    getStorage(key) {
        return this.wx.getStorageSync?.(key);
    }
    removeStorage(key) {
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
        const audio = this.wx.createInnerAudioContext?.();
        if (!audio) {
            return new MemoryMiniGameAudio(src);
        }
        audio.src = this.resolveAssetPath(src);
        return {
            src: audio.src,
            play: () => audio.play?.(),
            pause: () => audio.pause?.(),
            stop: () => audio.stop?.(),
            destroy: () => audio.destroy?.(),
        };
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
        const capabilities = {
            storage: typeof this.wx.setStorageSync === "function" && typeof this.wx.getStorageSync === "function",
            lifecycle: typeof this.wx.onShow === "function" && typeof this.wx.onHide === "function",
            touch: typeof this.wx.onTouchStart === "function",
            audio: typeof this.wx.createInnerAudioContext === "function",
            assetPath: true,
        };
        return capabilities[name] ?? false;
    }
}
export function createMiniGamePlatform(wx) {
    return wx ? new WeChatMiniGamePlatform(wx) : new MemoryMiniGamePlatform();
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
