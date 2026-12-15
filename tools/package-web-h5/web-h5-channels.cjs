"use strict";

// 海外 WebGL2 / 出海 H5 轻游戏渠道容器规范（纯框架层，零广告/支付/登录业务耦合）。
// 对齐 Cocos Creator 3.8 Web Mobile / Web Desktop 与海外主流 H5 容器部署规范。

const WEB_H5_CHANNELS = Object.freeze({
  standard: Object.freeze({
    id: "standard",
    displayName: "通用出海 H5 / 自托管 WebGL2",
    enName: "Standard Overseas WebGL2 H5 (Self-Hosted / CDN)",
    defaultOutputDir: "build/web-h5",
    defaultZipName: "godottsx-web-h5-standard.zip",
    defaultBuildZip: false,
    defaultCompression: "br-gz",
    includeServerConfigs: true,
    includePwaManifest: true,
    requireRelativePathsOnly: true,
    strictCspZeroInline: true,
    preventIframeScrollKeys: true,
    enableTelegramViewportExpand: false,
    description:
      "支持 Cloudflare Pages / Nginx / Vercel / OSS 自托管，默认产出 Brotli (.br) + Gzip (.gz) 双流式压缩包、PWA 清单与服务端 Brotli 响应头模板。",
  }),
  itch: Object.freeze({
    id: "itch",
    displayName: "Itch.io HTML5 容器",
    enName: "Itch.io HTML5 Embed ZIP",
    defaultOutputDir: "build/web-h5-itch",
    defaultZipName: "godottsx-web-h5-itch.zip",
    defaultBuildZip: true,
    defaultCompression: "gz",
    includeServerConfigs: false,
    includePwaManifest: false,
    requireRelativePathsOnly: true,
    strictCspZeroInline: true,
    preventIframeScrollKeys: true,
    enableTelegramViewportExpand: false,
    description:
      "100% 相对路径、无需 SharedArrayBuffer/COOP-COEP、自带客户端流式解压，自动产出可直接上传 Itch.io 的 HTML5 ZIP。",
  }),
  poki: Object.freeze({
    id: "poki",
    displayName: "Poki / CrazyGames 海外门户容器",
    enName: "Poki / CrazyGames Web Portal Container",
    defaultOutputDir: "build/web-h5-poki",
    defaultZipName: "godottsx-web-h5-poki.zip",
    defaultBuildZip: true,
    defaultCompression: "gz",
    includeServerConfigs: false,
    includePwaManifest: false,
    requireRelativePathsOnly: true,
    strictCspZeroInline: true,
    preventIframeScrollKeys: true,
    enableTelegramViewportExpand: false,
    description:
      "适配海外门户 iframe 全屏容器（100dvh、方向键/空格防滚动穿透、切后台自动静音恢复），保留零业务耦合的 GodotTSXWebHost 生命周期桥。",
  }),
  discord: Object.freeze({
    id: "discord",
    displayName: "Discord Activities 嵌入式容器",
    enName: "Discord Activities Embedded App Container",
    defaultOutputDir: "build/web-h5-discord",
    defaultZipName: "godottsx-web-h5-discord.zip",
    defaultBuildZip: true,
    defaultCompression: "gz",
    includeServerConfigs: false,
    includePwaManifest: false,
    requireRelativePathsOnly: true,
    strictCspZeroInline: true,
    preventIframeScrollKeys: true,
    enableTelegramViewportExpand: false,
    description:
      "严格 CSP 零内联脚本/零 eval() 模块加载器、全相对路径适配 Discord 代理前缀、自适应容器缩放与音频解锁。",
  }),
  telegram: Object.freeze({
    id: "telegram",
    displayName: "Telegram Mini Apps 容器",
    enName: "Telegram Mini Apps WebView Container",
    defaultOutputDir: "build/web-h5-telegram",
    defaultZipName: "godottsx-web-h5-telegram.zip",
    defaultBuildZip: true,
    defaultCompression: "gz",
    includeServerConfigs: false,
    includePwaManifest: false,
    requireRelativePathsOnly: true,
    strictCspZeroInline: true,
    preventIframeScrollKeys: true,
    enableTelegramViewportExpand: true,
    description:
      "适配移动端 Telegram WebView（viewport-fit=cover 刘海安全区、防下拉回弹与橡皮筋滚动、首屏触摸音频自动解锁与视口展开）。",
  }),
});

const ALL_WEB_H5_CHANNELS = Object.freeze(Object.keys(WEB_H5_CHANNELS));
const VALID_COMPRESSIONS = Object.freeze(["br-gz", "br", "gz", "none"]);
const VALID_SCALE_MODES = Object.freeze(["responsive", "fit-landscape", "fit-portrait"]);
const VALID_ORIENTATIONS = Object.freeze(["auto", "landscape", "portrait"]);

function getWebH5ChannelSpec(channelId) {
  const key = String(channelId || "standard").trim().toLowerCase();
  return WEB_H5_CHANNELS[key] || null;
}

function normalizeWebH5Options(raw = {}) {
  const channelId = String(raw.channel || "standard").trim().toLowerCase() || "standard";
  const spec = getWebH5ChannelSpec(channelId);
  if (!spec) {
    throw new Error(
      `不支持的海外 WebGL2 H5 渠道：${channelId}（可选：${ALL_WEB_H5_CHANNELS.join(", ")}）`,
    );
  }
  const compression = String(raw.compression || spec.defaultCompression).trim().toLowerCase();
  if (!VALID_COMPRESSIONS.includes(compression)) {
    throw new Error(
      `不支持的压缩模式：${compression}（可选：${VALID_COMPRESSIONS.join(", ")}）`,
    );
  }
  const scaleMode = String(raw.scaleMode || "responsive").trim().toLowerCase();
  if (!VALID_SCALE_MODES.includes(scaleMode)) {
    throw new Error(
      `不支持的画布适配模式：${scaleMode}（可选：${VALID_SCALE_MODES.join(", ")}）`,
    );
  }
  const orientation = String(raw.orientation || "auto").trim().toLowerCase();
  if (!VALID_ORIENTATIONS.includes(orientation)) {
    throw new Error(
      `不支持的屏幕方向提示：${orientation}（可选：${VALID_ORIENTATIONS.join(", ")}）`,
    );
  }
  const parsedDpr = raw.maxDpr !== undefined && raw.maxDpr !== "" ? Number(raw.maxDpr) : 2.0;
  const maxDpr = Number.isFinite(parsedDpr) ? Math.min(4.0, Math.max(1.0, parsedDpr)) : 2.0;
  const buildZip =
    raw.zip === undefined || raw.zip === null
      ? spec.defaultBuildZip
      : raw.zip === true || String(raw.zip).toLowerCase() === "true";
  const includeUncompressed =
    compression === "none" ||
    raw.includeUncompressed === true ||
    String(raw.includeUncompressed || "").toLowerCase() === "true";

  return {
    channel: spec.id,
    spec,
    compression,
    scaleMode,
    orientation,
    maxDpr,
    buildZip,
    includeUncompressed,
  };
}

function createCloudflareHeadersText() {
  return [
    "# Cloudflare Pages / Netlify precompressed Brotli & Gzip headers generated by GodotTSX",
    "/*.wasm.br",
    "  Content-Type: application/wasm",
    "  Content-Encoding: br",
    "  Cache-Control: public, max-age=31536000, immutable",
    "",
    "/*.pck.br",
    "  Content-Type: application/octet-stream",
    "  Content-Encoding: br",
    "  Cache-Control: public, max-age=31536000, immutable",
    "",
    "/*.wasm.gz",
    "  Content-Type: application/wasm",
    "  Content-Encoding: gzip",
    "  Cache-Control: public, max-age=31536000, immutable",
    "",
    "/*.pck.gz",
    "  Content-Type: application/octet-stream",
    "  Content-Encoding: gzip",
    "  Cache-Control: public, max-age=31536000, immutable",
    "",
    "/index.html",
    "  Cache-Control: no-cache",
    "",
  ].join("\n");
}

function createVercelConfigJson() {
  return JSON.stringify(
    {
      headers: [
        {
          source: "/godot/(.*)\\.wasm\\.br",
          headers: [
            { key: "Content-Type", value: "application/wasm" },
            { key: "Content-Encoding", value: "br" },
            { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
          ],
        },
        {
          source: "/godot/(.*)\\.pck\\.br",
          headers: [
            { key: "Content-Type", value: "application/octet-stream" },
            { key: "Content-Encoding", value: "br" },
            { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
          ],
        },
        {
          source: "/godot/(.*)\\.wasm\\.gz",
          headers: [
            { key: "Content-Type", value: "application/wasm" },
            { key: "Content-Encoding", value: "gzip" },
            { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
          ],
        },
        {
          source: "/godot/(.*)\\.pck\\.gz",
          headers: [
            { key: "Content-Type", value: "application/octet-stream" },
            { key: "Content-Encoding", value: "gzip" },
            { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
          ],
        },
        {
          source: "/index.html",
          headers: [{ key: "Cache-Control", value: "no-cache" }],
        },
      ],
    },
    null,
    2,
  ) + "\n";
}

function createNginxBrotliSnippet() {
  return [
    "# Nginx snippet for GodotTSX Overseas WebGL2 H5 precompressed .br / .gz assets",
    "location ~* \\.wasm\\.br$ {",
    "    add_header Content-Encoding br;",
    "    default_type application/wasm;",
    "    add_header Cache-Control \"public, max-age=31536000, immutable\";",
    "}",
    "location ~* \\.pck\\.br$ {",
    "    add_header Content-Encoding br;",
    "    default_type application/octet-stream;",
    "    add_header Cache-Control \"public, max-age=31536000, immutable\";",
    "}",
    "location ~* \\.wasm\\.gz$ {",
    "    add_header Content-Encoding gzip;",
    "    default_type application/wasm;",
    "    add_header Cache-Control \"public, max-age=31536000, immutable\";",
    "}",
    "location ~* \\.pck\\.gz$ {",
    "    add_header Content-Encoding gzip;",
    "    default_type application/octet-stream;",
    "    add_header Cache-Control \"public, max-age=31536000, immutable\";",
    "}",
    "",
  ].join("\n");
}

module.exports = {
  WEB_H5_CHANNELS,
  ALL_WEB_H5_CHANNELS,
  VALID_COMPRESSIONS,
  VALID_SCALE_MODES,
  VALID_ORIENTATIONS,
  getWebH5ChannelSpec,
  normalizeWebH5Options,
  createCloudflareHeadersText,
  createVercelConfigJson,
  createNginxBrotliSnippet,
};
