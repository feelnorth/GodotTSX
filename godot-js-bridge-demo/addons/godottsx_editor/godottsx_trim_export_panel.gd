@tool
extends VBoxContainer

const I18n := preload("res://addons/godottsx_editor/godottsx_i18n.gd")


const EXPORT_PROFILES_SCHEMA := "godottsx-export-profiles-v1"

const TRIM_PRESET_MAP := {
	"full-3d": {
		"3d": true, "physics_2d": true, "physics_3d": true, "navigation": true,
		"xr": false, "text_advanced": true, "audio_ogg": true, "audio_mp3": true,
		"video_theora": false, "webrtc": false, "mbedtls": true, "gdscript": false
	},
	"2d-standard": {
		"3d": false, "physics_2d": true, "physics_3d": false, "navigation": false,
		"xr": false, "text_advanced": true, "audio_ogg": true, "audio_mp3": true,
		"video_theora": false, "webrtc": false, "mbedtls": true, "gdscript": false
	},
	"2d-ultra": {
		"3d": false, "physics_2d": false, "physics_3d": false, "navigation": false,
		"xr": false, "text_advanced": false, "audio_ogg": false, "audio_mp3": false,
		"video_theora": false, "webrtc": false, "mbedtls": false, "gdscript": false
	}
}

const TRIM_MODULE_LABELS := {
	"3d": "3D 渲染与场景 (disable_3d)",
	"physics_2d": "2D 物理引擎 (GodotPhysics2D)",
	"physics_3d": "3D 物理引擎 (GodotPhysics3D)",
	"navigation": "2D/3D 导航寻路",
	"xr": "XR / OpenXR",
	"text_advanced": "矢量动态字体 (FreeType/TextServerFB)",
	"audio_ogg": "Ogg/Vorbis 音频",
	"audio_mp3": "MP3 音频",
	"video_theora": "Theora 视频",
	"webrtc": "WebRTC",
	"mbedtls": "mbedTLS",
	"gdscript": "GDScript 运行时"
}

const TRIM_SAVINGS_BROTLI_KB := {
	"3d": 1180, "physics_2d": 240, "physics_3d": 360, "navigation": 165,
	"xr": 90, "text_advanced": 430, "audio_ogg": 85, "audio_mp3": 45,
	"video_theora": 68, "webrtc": 70, "mbedtls": 145, "gdscript": 220
}

const QUICKGAME_RPK_IDS := ["huawei", "oppo", "vivo", "xiaomi", "honor"]

const MINIGAME_PLATFORM_OPTIONS := [
	{"id": "wechat", "label": "微信小游戏 (wx)"},
	{"id": "douyin", "label": "抖音小游戏 (tt)"},
	{"id": "qq", "label": "QQ 小游戏 (qq)"},
	{"id": "alipay", "label": "支付宝小游戏 (my / mini.project.json)"},
	{"id": "taobao", "label": "淘宝小游戏 (my / 创意互动)"},
	{"id": "meituan", "label": "美团小游戏 (mt / 全小写路径)"},
	{"id": "bilibili", "label": "哔哩哔哩小游戏 (bl / HighPerformance+)"},
	{"id": "kuaishou", "label": "快手小游戏 (ks)"},
	{"id": "huawei", "label": "华为快游戏 (qg / 签名 .rpk)"},
	{"id": "oppo", "label": "OPPO 小游戏 (qg / 签名 .rpk)"},
	{"id": "vivo", "label": "vivo 小游戏 (qg / 签名 .rpk)"},
	{"id": "xiaomi", "label": "小米快游戏 (qg / 签名 .rpk)"},
	{"id": "honor", "label": "荣耀小游戏 (qg / 签名 .rpk)"},
	{"id": "domestic-extended", "label": "批量：新增 11 大国内小游戏与快游戏"},
	{"id": "all", "label": "全量：国内全部 13 大小游戏与快游戏"}
]

const TARGET_NAVIGATION_GROUPS := [
	{
		"group": "桌面与主机端",
		"items": [
			{
				"id": "windows",
				"tree_label": "Windows 桌面端 (.exe)",
				"title": "Windows 桌面端正式发行包 (.exe)",
				"meta": "运行时: V8 字节码 + TS2CPP v2 C++20 机器码  |  安全加固: ChaCha20-Poly1305 + Ed25519 验签",
				"default_out": "build/windows",
				"page": "windows",
				"cta": "立即构建 Windows 发行包"
			},
			{
				"id": "macos",
				"tree_label": "macOS 通用桌面端 (.dylib / JSC)",
				"title": "macOS Apple Silicon + Intel 通用桌面端",
				"meta": "运行时: 系统原生 JavaScriptCore.framework (arm64 + x86_64 Universal)  |  免下载百兆 V8",
				"default_out": "build/macos",
				"page": "macos",
				"cta": "立即构建 macOS 发行包"
			},
			{
				"id": "linux",
				"tree_label": "Linux x64 桌面端 (.so / Steam Deck)",
				"title": "Linux x86_64 / SteamOS 桌面发行包",
				"meta": "运行时: 便携原生 QuickJS-ng (.so)  |  兼容 Ubuntu / Arch / Steam Deck 开箱即用",
				"default_out": "build/linux",
				"page": "linux",
				"cta": "立即构建 Linux 发行包"
			}
		]
	},
	{
		"group": "原生移动与鸿蒙",
		"items": [
			{
				"id": "android",
				"tree_label": "Android 原生 (.apk)",
				"title": "Android 原生加固包 (.apk)",
				"meta": "运行时: V8 + NDK Clang++ 单体 C++20 机器码  |  白盒密钥烙印 + PCK 完整性封条",
				"default_out": "build/android",
				"page": "android",
				"cta": "立即构建 Android APK"
			},
			{
				"id": "ios",
				"tree_label": "iOS / macOS (JSC AOT)",
				"title": "iOS / macOS 静态合规构建包",
				"meta": "运行时: JavaScriptCore 多线程 ContextGroup + 静态 C++20 AOT  |  严格 W^X 零动态 JIT",
				"default_out": "build/ios-jsc-aot",
				"page": "ios",
				"cta": "生成 iOS / macOS AOT 工程"
			},
			{
				"id": "ohos",
				"tree_label": "HarmonyOS NEXT (.hap)",
				"title": "华为 HarmonyOS NEXT 鸿蒙原生工程",
				"meta": "运行时: 官方 C-ABI libjsvm.so (jitless) + TS2CPP + 裸 ptrcall 槽洗牌 + Ed25519 .pak",
				"default_out": "build/harmonyos-next",
				"page": "ohos",
				"cta": "生成 HarmonyOS NEXT 工程"
			}
		]
	},
	{
		"group": "国内小游戏 (8 平台)",
		"items": [
			{
				"id": "wechat",
				"tree_label": "微信小游戏 (wx)",
				"title": "微信小游戏发布包",
				"meta": "API 宿主: wx.*  |  主包上限: 4 MB / 总分包: 30 MB  |  配置: game.json + project.config.json",
				"default_out": "build/wechatgame",
				"appid_hint": "例如 wxddc7f3a7f1c5a60e（留空读取 godottsx.minigame.json）",
				"page": "minigame",
				"cta": "立即导出 微信小游戏"
			},
			{
				"id": "douyin",
				"tree_label": "抖音小游戏 (tt)",
				"title": "抖音小游戏发布包",
				"meta": "API 宿主: tt.*  |  主包上限: 4 MB / 总分包: 30 MB  |  原生高性能 WebGL2 适配",
				"default_out": "build/douyingame",
				"appid_hint": "例如 ttd955afe847317fb202（留空读取 godottsx.minigame.json）",
				"page": "minigame",
				"cta": "立即导出 抖音小游戏"
			},
			{
				"id": "qq",
				"tree_label": "QQ 小游戏 (qq)",
				"title": "QQ 小游戏发布包",
				"meta": "API 宿主: qq.*  |  主包上限: 4 MB / 总分包: 30 MB  |  支持分包与远程 PCK 磁盘缓存",
				"default_out": "build/qqgame",
				"appid_hint": "例如 1108100302（留空使用项目默认配置）",
				"page": "minigame",
				"cta": "立即导出 QQ 小游戏"
			},
			{
				"id": "alipay",
				"tree_label": "支付宝小游戏 (my)",
				"title": "支付宝小游戏发布包",
				"meta": "API 宿主: my.*  |  主包上限: 4 MB / 总分包: 20 MB  |  配置: mini.project.json + game.json",
				"default_out": "build/alipaygame",
				"appid_hint": "例如 2021000000000000（16 位数字 AppID）",
				"page": "minigame",
				"cta": "立即导出 支付宝小游戏"
			},
			{
				"id": "taobao",
				"tree_label": "淘宝小游戏 (my)",
				"title": "淘宝小游戏 / 创意互动发布包",
				"meta": "API 宿主: my.*  |  主包上限: 4 MB / 总分包: 20 MB  |  配置: mini.project.json",
				"default_out": "build/taobaogame",
				"appid_hint": "例如 3000000000000000（淘宝开放平台 AppID）",
				"page": "minigame",
				"cta": "立即导出 淘宝小游戏"
			},
			{
				"id": "meituan",
				"tree_label": "美团小游戏 (mt)",
				"title": "美团小游戏发布包",
				"meta": "API 宿主: mt.* (wx 兼容桥接)  |  主包上限: 4 MB  |  强制全小写包内相对路径",
				"default_out": "build/meituangame",
				"appid_hint": "例如 mt_appid_xxxx（留空使用项目配置）",
				"page": "minigame",
				"cta": "立即导出 美团小游戏"
			},
			{
				"id": "bilibili",
				"tree_label": "哔哩哔哩小游戏 (bl)",
				"title": "哔哩哔哩小游戏发布包",
				"meta": "API 宿主: bl.*  |  主包上限: 4 MB / 总分包: 30 MB  |  默认启用 HighPerformance+ WebGL2",
				"default_out": "build/bilibiligame",
				"appid_hint": "例如 biligame00000001",
				"page": "minigame",
				"cta": "立即导出 哔哩哔哩小游戏"
			},
			{
				"id": "kuaishou",
				"tree_label": "快手小游戏 (ks)",
				"title": "快手小游戏发布包",
				"meta": "API 宿主: ks.*  |  主包上限: 4 MB / 总分包: 30 MB  |  支持 Wasm 分包与远程 PCK",
				"default_out": "build/kuaishougame",
				"appid_hint": "例如 ks0000000000000001",
				"page": "minigame",
				"cta": "立即导出 快手小游戏"
			}
		]
	},
	{
		"group": "硬件快游戏 (.rpk)",
		"items": [
			{
				"id": "huawei",
				"tree_label": "华为快游戏 (qg)",
				"title": "华为快游戏签名包 (.rpk)",
				"meta": "API 宿主: qg.*  |  清单: manifest.json (resource 分包)  |  支持 debug / release X.509 签名",
				"default_out": "build/huaweigame",
				"appid_hint": "例如 100000001（华为 AppGallery Connect AppID）",
				"page": "minigame",
				"cta": "立即导出 华为快游戏 (.rpk)"
			},
			{
				"id": "oppo",
				"tree_label": "OPPO 小游戏 (qg)",
				"title": "OPPO 快游戏签名包 (.rpk)",
				"meta": "API 宿主: qg.*  |  清单: manifest.json + main.js  |  支持 debug / release X.509 签名",
				"default_out": "build/oppogame",
				"appid_hint": "例如 30000001（OPPO 开放平台 AppID）",
				"page": "minigame",
				"cta": "立即导出 OPPO 小游戏 (.rpk)"
			},
			{
				"id": "vivo",
				"tree_label": "vivo 小游戏 (qg)",
				"title": "vivo 快游戏签名包 (.rpk)",
				"meta": "API 宿主: qg.*  |  结构: minigame.config.js + src/ 隔离目录  |  支持正式证书签名",
				"default_out": "build/vivogame",
				"appid_hint": "例如 100000002（vivo 开放平台 AppID）",
				"page": "minigame",
				"cta": "立即导出 vivo 小游戏 (.rpk)"
			},
			{
				"id": "xiaomi",
				"tree_label": "小米快游戏 (qg)",
				"title": "小米快游戏签名包 (.rpk)",
				"meta": "API 宿主: qg.*  |  清单: manifest.json + main.js  |  支持 debug / release X.509 签名",
				"default_out": "build/xiaomigame",
				"appid_hint": "例如 2882303761517",
				"page": "minigame",
				"cta": "立即导出 小米快游戏 (.rpk)"
			},
			{
				"id": "honor",
				"tree_label": "荣耀小游戏 (qg)",
				"title": "荣耀快游戏签名包 (.rpk)",
				"meta": "API 宿主: qg.*  |  主包上限: 5 MB  |  支持 debug / release X.509 签名 .rpk",
				"default_out": "build/honorgame",
				"appid_hint": "例如 101000001（荣耀开发者服务平台 AppID）",
				"page": "minigame",
				"cta": "立即导出 荣耀小游戏 (.rpk)"
			}
		]
	},
	{
		"group": "海外 WebGL2 / 出海 H5",
		"items": [
			{
				"id": "web-h5",
				"tree_label": "出海 WebGL2 H5 (Itch/Poki/Discord/TG)",
				"title": "海外 WebGL2 轻游戏与出海 H5 发行包",
				"meta": "Brotli (.wasm.br/.pck.br) + Gzip 浏览器流式解压  |  移动端首屏触摸音频解锁  |  自适应 DPR 与严格零 eval CSP",
				"default_out": "build/web-h5",
				"page": "web-h5",
				"cta": "立即导出海外 WebGL2 H5 包"
			}
		]
	},
	{
		"group": "批量与引擎管线",
		"items": [
			{
				"id": "batch-minigames",
				"tree_label": "小游戏矩阵批量构建",
				"title": "国内小游戏 / 快游戏矩阵一键批量构建",
				"meta": "单次构建同时产出全部 13 大（或新增 11 大）平台工程与签名 .rpk，自动读取各平台已保存配置",
				"default_out": "build",
				"page": "minigame",
				"cta": "一键批量构建小游戏矩阵"
			},
			{
				"id": "hotupdate",
				"tree_label": "双核热更补丁包 (.jse)",
				"title": "全平台双核加密热更新补丁包 (.jse)",
				"meta": "分离 vendor.jse 与增量 logic.jse  |  纯 TS SHA-256 校验落盘 + 连续启动崩溃自动回滚",
				"default_out": "build/hotupdate",
				"page": "hotupdate",
				"cta": "立即生成热更补丁包 (.jse)"
			},
			{
				"id": "asset-bundles",
				"tree_label": "跨平台资源分包 (.pck)",
				"title": "跨平台按需加载资源分包编译器 (AssetBundle)",
				"meta": "依赖图自动共享抽取  |  小游戏 2A 零 MEMFS 磁盘直读  |  H5 2B 安全卸载回收  |  原生直挂 PCK",
				"default_out": "build/asset-bundles",
				"page": "asset-bundles",
				"cta": "立即编译资源分包 (.pck)"
			},
			{
				"id": "engine-trim",
				"tree_label": "Web 引擎模块裁剪",
				"title": "Web / 小游戏 Wasm 引擎子系统裁剪与防裁坏体检",
				"meta": "可视化维护 godottsx.trim.json，静态扫描 .tscn / .ts 引用冲突并导出 SCons custom.py",
				"default_out": ".",
				"page": "engine-trim",
				"cta": "保存配置并生成 custom.py"
			}
		]
	}
]

const FORM_LABEL_MIN_WIDTH := 148.0

var _target_specs_by_id: Dictionary = {}
var _selected_target_id: String = "windows"
var _selected_minigame_id: String = "qq"
var _active_minigame_form_id: String = ""
var _minigame_profiles: Dictionary = {}
var _shared_remote_url_override: String = ""
var _shared_remote_mode_active: bool = false
var _is_standalone_window: bool = false
var _syncing_profile: bool = false
var _loading_minigame_form: bool = false
var _log_drawer_open: bool = false

# Navigation & Layout Shell
var _main_split: HSplitContainer
var _target_filter_edit: LineEdit
var _target_tree: Tree
var _tree_items_by_target_id: Dictionary = {}
var _header_title_label: Label
var _header_meta_label: Label
var _audit_pkg_btn: Button
var _open_devtools_btn: Button
var _open_output_dir_btn: Button
var _popout_window_btn: Button
var _pages_by_key: Dictionary = {}

# Shared / Engine Trim Controls
var _preset_option: OptionButton
var _profile_option: OptionButton
var _module_checks: Dictionary = {}
var _estimate_label: Label

# Cross-Platform Asset Bundles Controls
var _bundle_platform_option: OptionButton
var _bundle_version_edit: LineEdit
var _bundle_compression_option: OptionButton
var _bundle_out_edit: LineEdit
var _bundle_sign_check: CheckBox

# Windows Controls
var _win_out_edit: LineEdit
var _win_profile_option: OptionButton
var _protect_win_check: CheckBox
var _win_gdclass_aot_check: CheckBox
var _win_trim_bindings_check: CheckBox

# macOS / Linux Desktop Controls
var _macos_arch_option: OptionButton
var _macos_app_name_edit: LineEdit
var _macos_out_edit: LineEdit
var _linux_arch_option: OptionButton
var _linux_app_name_edit: LineEdit
var _linux_out_edit: LineEdit

# Android Controls
var _android_out_edit: LineEdit
var _android_archs_option: OptionButton
var _android_profile_option: OptionButton
var _android_gdclass_aot_check: CheckBox
var _android_trim_bindings_check: CheckBox

# iOS / macOS Controls
var _ios_out_edit: LineEdit
var _ios_profile_option: OptionButton

# HarmonyOS NEXT Controls
var _ohos_bundle_edit: LineEdit
var _ohos_archs_option: OptionButton
var _ohos_out_edit: LineEdit
var _ohos_strict_check: CheckBox
var _ohos_devtools_edit: LineEdit

# Mini-Game / Quick-Game Controls
var _minigame_platform_option: OptionButton
var _mg_batch_scope_row: Dictionary = {}
var _mg_batch_scope_option: OptionButton
var _mg_spec_summary_label: Label
var _mg_appid_row: Dictionary = {}
var _mg_appid_edit: LineEdit
var _mg_package_row: Dictionary = {}
var _mg_package_edit: LineEdit
var _mg_orientation_row: Dictionary = {}
var _mg_orientation_option: OptionButton
var _mg_version_row: Dictionary = {}
var _mg_version_name_edit: LineEdit
var _mg_version_code_spin: SpinBox
var _mg_out_row: Dictionary = {}
var _mg_out_edit: LineEdit
var _mg_pck_mode_option: OptionButton
var _mg_remote_url_row: Dictionary = {}
var _minigame_remote_url_edit: LineEdit
var _mg_devtools_row: Dictionary = {}
var _mg_devtools_edit: LineEdit

# QuickGame .rpk Release Signing Card & Controls
var _mg_rpk_sign_card: PanelContainer
var _mg_rpk_sign_mode_option: OptionButton
var _mg_rpk_cert_row: Dictionary = {}
var _mg_rpk_cert_edit: LineEdit
var _mg_rpk_key_row: Dictionary = {}
var _mg_rpk_key_edit: LineEdit
var _mg_rpk_gen_row: Dictionary = {}
var _mg_rpk_cert_status_label: Label

# Overseas WebGL2 H5 Controls
var _web_h5_channel_option: OptionButton
var _web_h5_compression_option: OptionButton
var _web_h5_scale_mode_option: OptionButton
var _web_h5_orientation_option: OptionButton
var _web_h5_max_dpr_option: OptionButton
var _web_h5_title_edit: LineEdit
var _web_h5_out_edit: LineEdit
var _web_h5_zip_check: CheckBox

# Hot-Update Controls
var _hotupdate_version_edit: LineEdit
var _hotupdate_target_option: OptionButton
var _hotupdate_profile_option: OptionButton

# Log Drawer & Sticky Footer
var _log_drawer: PanelContainer
var _result_output: TextEdit
var _footer_status_label: Label
var _save_profiles_btn: Button
var _toggle_log_btn: Button
var _clear_log_btn: Button
var _secondary_action_btn: Button
var _primary_action_btn: Button

var _cli_runner_callback: Callable
var _async_cli_runner_callback: Callable
var _popout_callback: Callable
var _installer_callback: Callable
var _runtime_module_banner: PanelContainer
var _runtime_module_banner_lbl: Label
var _runtime_module_install_btn: Button
var _runtime_module_open_installer_btn: Button
var _missing_runtime_module_id := ""
var _trim_config_path := "res://godottsx.trim.json"
var _export_profiles_path := "res://.godottsx/export-profiles.json"


static func create_standalone_export_window(
	panel_script: Script,
	cli_runner: Callable = Callable(),
	async_runner: Callable = Callable(),
	initial_target: String = ""
) -> Window:
	var win := Window.new()
	win.name = "GodotTSXBuildExportCenterWindow"
	win.title = I18n.t("GodotTSX 构建与全平台发布中心 (Build & Export Profiles)", "GodotTSX Build & Multi-Platform Export Center")
	win.size = Vector2i(1060, 700)
	win.min_size = Vector2i(760, 480)

	var bg := PanelContainer.new()
	bg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var bg_style := StyleBoxFlat.new()
	bg_style.bg_color = Color(0.10, 0.11, 0.13, 1.0)
	bg_style.content_margin_left = 12
	bg_style.content_margin_right = 12
	bg_style.content_margin_top = 12
	bg_style.content_margin_bottom = 12
	bg.add_theme_stylebox_override("panel", bg_style)
	win.add_child(bg)

	var panel_ctrl: Control = panel_script.new()
	panel_ctrl.name = "StandaloneTrimExportPanel"
	if cli_runner.is_valid():
		panel_ctrl.call("set_cli_runner", cli_runner)
	if async_runner.is_valid():
		panel_ctrl.call("set_async_cli_runner", async_runner)
	panel_ctrl.call("set_standalone_window_mode", true)
	if not initial_target.strip_edges().is_empty():
		panel_ctrl.call("select_target", initial_target.strip_edges())
	bg.add_child(panel_ctrl)
	return win


func _init() -> void:
	name = "GodotTSXTrimExportPanel"
	custom_minimum_size = Vector2(480, 240)
	size_flags_horizontal = Control.SIZE_EXPAND_FILL
	size_flags_vertical = Control.SIZE_EXPAND_FILL
	add_theme_constant_override("separation", 6)
	_index_target_specs()
	_init_default_minigame_profiles()
	_build_ui()


func _index_target_specs() -> void:
	_target_specs_by_id.clear()
	for group_entry in TARGET_NAVIGATION_GROUPS:
		var group_dict: Dictionary = group_entry
		var items: Array = group_dict.get("items", [])
		for raw_item in items:
			var item: Dictionary = raw_item
			_target_specs_by_id[String(item["id"])] = item


func _create_empty_minigame_profile() -> Dictionary:
	return {
		"appId": "",
		"packageName": "",
		"orientation": "landscape",
		"versionName": "1.0.0",
		"versionCode": 1,
		"outDir": "",
		"pckMode": "local",
		"remoteUrl": "",
		"signingMode": "debug",
		"releaseCertPath": "",
		"releaseKeyPath": "",
		"devtoolsPath": ""
	}


func _init_default_minigame_profiles() -> void:
	_minigame_profiles.clear()
	for pid in get_supported_minigame_platform_ids():
		_minigame_profiles[pid] = _create_empty_minigame_profile()


func set_cli_runner(cb: Callable) -> void:
	_cli_runner_callback = cb


func set_async_cli_runner(cb: Callable) -> void:
	_async_cli_runner_callback = cb


func set_popout_callback(cb: Callable) -> void:
	_popout_callback = cb
	_refresh_popout_button_visibility()


func set_installer_callback(cb: Callable) -> void:
	_installer_callback = cb
	if _runtime_module_open_installer_btn != null:
		_runtime_module_open_installer_btn.visible = cb.is_valid()


func set_export_profiles_path(custom_path: String) -> void:
	_export_profiles_path = custom_path.strip_edges()


func set_standalone_window_mode(enabled: bool) -> void:
	_is_standalone_window = enabled
	_refresh_popout_button_visibility()
	if enabled:
		_set_log_drawer_open(true)


func _refresh_popout_button_visibility() -> void:
	if _popout_window_btn != null:
		_popout_window_btn.visible = (not _is_standalone_window) and _popout_callback.is_valid()


func _make_card_style(bg: Color, border: Color, left_accent_px: int = 1, pad_h: int = 12, pad_v: int = 10) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg
	sb.border_color = border
	sb.border_width_left = left_accent_px
	sb.border_width_right = 1
	sb.border_width_top = 1
	sb.border_width_bottom = 1
	sb.corner_radius_top_left = 5
	sb.corner_radius_top_right = 5
	sb.corner_radius_bottom_left = 5
	sb.corner_radius_bottom_right = 5
	sb.content_margin_left = pad_h
	sb.content_margin_right = pad_h
	sb.content_margin_top = pad_v
	sb.content_margin_bottom = pad_v
	return sb


func _make_primary_button_style(bg: Color, border: Color) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg
	sb.border_color = border
	sb.border_width_left = 1
	sb.border_width_right = 1
	sb.border_width_top = 1
	sb.border_width_bottom = 1
	sb.corner_radius_top_left = 4
	sb.corner_radius_top_right = 4
	sb.corner_radius_bottom_left = 4
	sb.corner_radius_bottom_right = 4
	sb.content_margin_left = 16
	sb.content_margin_right = 16
	sb.content_margin_top = 6
	sb.content_margin_bottom = 6
	return sb


func _create_section_card_with_box(parent: Control, section_title: String) -> Dictionary:
	var card := PanelContainer.new()
	card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	card.add_theme_stylebox_override(
		"panel",
		_make_card_style(Color(0.13, 0.14, 0.17, 0.72), Color(0.24, 0.27, 0.32, 0.75), 1, 14, 12)
	)
	parent.add_child(card)

	var inner := VBoxContainer.new()
	inner.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	inner.add_theme_constant_override("separation", 10)
	card.add_child(inner)

	var title_lbl := Label.new()
	title_lbl.text = section_title
	title_lbl.add_theme_font_size_override("font_size", 13)
	title_lbl.modulate = Color(0.86, 0.91, 0.98)
	inner.add_child(title_lbl)

	var sep := HSeparator.new()
	sep.modulate = Color(1, 1, 1, 0.35)
	inner.add_child(sep)
	return {"card": card, "inner": inner}


func _create_section_card(parent: Control, section_title: String) -> VBoxContainer:
	var pair := _create_section_card_with_box(parent, section_title)
	return pair["inner"] as VBoxContainer


func _create_form_grid(parent: Control) -> GridContainer:
	var grid := GridContainer.new()
	grid.columns = 2
	grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	grid.add_theme_constant_override("h_separation", 16)
	grid.add_theme_constant_override("v_separation", 10)
	parent.add_child(grid)
	return grid


func _add_form_row(grid: GridContainer, label_text: String, field_control: Control) -> Dictionary:
	var lbl := Label.new()
	lbl.text = label_text
	lbl.custom_minimum_size.x = FORM_LABEL_MIN_WIDTH
	lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	lbl.modulate = Color(0.82, 0.85, 0.90)
	grid.add_child(lbl)

	field_control.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	grid.add_child(field_control)
	return {"label": lbl, "control": field_control}


func _set_form_row_visible(row: Dictionary, is_vis: bool) -> void:
	if row.has("label") and row["label"] is Control:
		(row["label"] as Control).visible = is_vis
	if row.has("control") and row["control"] is Control:
		(row["control"] as Control).visible = is_vis


func _create_profile_dropdown() -> OptionButton:
	var opt := OptionButton.new()
	opt.add_item(I18n.t("compact（包体体积优先）", "compact (Smaller binary size)"), 0)
	opt.add_item(I18n.t("speed（高频吞吐优先）", "speed (Maximum runtime throughput)"), 1)
	opt.item_selected.connect(_on_any_profile_option_selected)
	return opt


func _build_ui() -> void:
	_minigame_platform_option = OptionButton.new()
	_minigame_platform_option.visible = false
	for idx in range(MINIGAME_PLATFORM_OPTIONS.size()):
		var item: Dictionary = MINIGAME_PLATFORM_OPTIONS[idx]
		_minigame_platform_option.add_item(String(item["label"]), idx)
	_minigame_platform_option.select(2)
	add_child(_minigame_platform_option)

	_main_split = HSplitContainer.new()
	_main_split.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_main_split.size_flags_vertical = Control.SIZE_EXPAND_FILL
	add_child(_main_split)

	_build_left_navigation_sidebar(_main_split)
	_build_right_workspace(_main_split)

	_populate_navigation_tree("")
	_load_trim_config_if_exists()
	var restored_target := _load_export_profiles_if_exists()
	_update_estimate_label()
	select_target(restored_target if not restored_target.is_empty() else "windows")


func _build_left_navigation_sidebar(parent: Control) -> void:
	var sidebar_card := PanelContainer.new()
	sidebar_card.custom_minimum_size = Vector2(195, 160)
	sidebar_card.add_theme_stylebox_override(
		"panel",
		_make_card_style(Color(0.11, 0.12, 0.14, 0.80), Color(0.22, 0.25, 0.30, 0.80), 1, 8, 8)
	)
	parent.add_child(sidebar_card)

	var side_vbox := VBoxContainer.new()
	side_vbox.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	side_vbox.size_flags_vertical = Control.SIZE_EXPAND_FILL
	side_vbox.add_theme_constant_override("separation", 6)
	sidebar_card.add_child(side_vbox)

	var nav_title := Label.new()
	nav_title.text = I18n.t("发布目标平台 (Build Profiles)", "Build Profiles / Targets")
	nav_title.add_theme_font_size_override("font_size", 12)
	nav_title.modulate = Color(0.75, 0.80, 0.88)
	side_vbox.add_child(nav_title)

	_target_filter_edit = LineEdit.new()
	_target_filter_edit.placeholder_text = I18n.t("搜索平台 (如 qq / rpk / 鸿蒙)...", "Filter targets (e.g. windows / ios / web)...")
	_target_filter_edit.clear_button_enabled = true
	_target_filter_edit.text_changed.connect(_on_target_filter_changed)
	side_vbox.add_child(_target_filter_edit)

	_target_tree = Tree.new()
	_target_tree.hide_root = true
	_target_tree.select_mode = Tree.SELECT_SINGLE
	_target_tree.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_target_tree.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_target_tree.item_selected.connect(_on_tree_item_selected)
	side_vbox.add_child(_target_tree)


func _build_right_workspace(parent: Control) -> void:
	var right_col := VBoxContainer.new()
	right_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right_col.size_flags_vertical = Control.SIZE_EXPAND_FILL
	right_col.add_theme_constant_override("separation", 6)
	parent.add_child(right_col)

	# 1. Context Header Banner
	var header_card := PanelContainer.new()
	header_card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	header_card.add_theme_stylebox_override(
		"panel",
		_make_card_style(Color(0.14, 0.16, 0.20, 0.88), Color(0.24, 0.54, 0.92, 0.95), 3, 12, 8)
	)
	right_col.add_child(header_card)

	var header_row := HBoxContainer.new()
	header_row.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	header_row.add_theme_constant_override("separation", 10)
	header_card.add_child(header_row)

	var title_box := VBoxContainer.new()
	title_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title_box.add_theme_constant_override("separation", 2)
	header_row.add_child(title_box)

	_header_title_label = Label.new()
	_header_title_label.text = "Windows 桌面端正式发行包 (.exe)"
	_header_title_label.add_theme_font_size_override("font_size", 15)
	title_box.add_child(_header_title_label)

	_header_meta_label = Label.new()
	_header_meta_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_header_meta_label.add_theme_font_size_override("font_size", 12)
	_header_meta_label.modulate = Color(0.74, 0.79, 0.86)
	title_box.add_child(_header_meta_label)

	var header_btns := HBoxContainer.new()
	header_btns.alignment = BoxContainer.ALIGNMENT_END
	header_btns.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	header_btns.add_theme_constant_override("separation", 6)
	header_row.add_child(header_btns)

	_audit_pkg_btn = Button.new()
	_audit_pkg_btn.text = I18n.t("包体与贴图体检", "Audit Size & Textures")
	_audit_pkg_btn.tooltip_text = I18n.t("检查 4MB/30MB 包体红线、.pck Top-N 大文件归因及移动端 ETC2/ASTC 贴图防黑块合规性", "Audit 4MB/30MB package limits, .pck large assets, and ETC2/ASTC mobile texture compliance")
	_audit_pkg_btn.visible = false
	_audit_pkg_btn.pressed.connect(_on_audit_minigame_pressed)
	header_btns.add_child(_audit_pkg_btn)

	_open_devtools_btn = Button.new()
	_open_devtools_btn.text = I18n.t("开发者工具预览", "Open DevTools")
	_open_devtools_btn.tooltip_text = I18n.t("自动寻址并拉起当前平台对应的官方开发者工具 / DevEco Studio 打开导出目录", "Launch platform DevTools / DevEco Studio on the export directory")
	_open_devtools_btn.visible = false
	_open_devtools_btn.pressed.connect(_on_open_devtools_pressed)
	header_btns.add_child(_open_devtools_btn)

	_open_output_dir_btn = Button.new()
	_open_output_dir_btn.text = I18n.t("打开目录", "Open Folder")
	_open_output_dir_btn.pressed.connect(_on_open_output_dir_pressed)
	header_btns.add_child(_open_output_dir_btn)

	_popout_window_btn = Button.new()
	_popout_window_btn.text = I18n.t("↗ 独立大窗", "↗ Pop Out")
	_popout_window_btn.tooltip_text = I18n.t("在宽敞的独立窗口中打开构建与全平台发布中心", "Open Build & Export Center in a standalone window")
	_popout_window_btn.visible = false
	_popout_window_btn.pressed.connect(_on_popout_window_pressed)
	header_btns.add_child(_popout_window_btn)

	# 1b. On-demand missing runtime module banner (Unity Hub style)
	_runtime_module_banner = PanelContainer.new()
	_runtime_module_banner.name = "RuntimeModuleMissingBanner"
	_runtime_module_banner.visible = false
	_runtime_module_banner.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_runtime_module_banner.add_theme_stylebox_override(
		"panel",
		_make_card_style(Color(0.24, 0.17, 0.08, 0.88), Color(0.92, 0.65, 0.22, 0.95), 3, 12, 8)
	)
	right_col.add_child(_runtime_module_banner)

	var mod_row := HBoxContainer.new()
	mod_row.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	mod_row.add_theme_constant_override("separation", 10)
	_runtime_module_banner.add_child(mod_row)

	_runtime_module_banner_lbl = Label.new()
	_runtime_module_banner_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_runtime_module_banner_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_runtime_module_banner_lbl.modulate = Color(1.0, 0.88, 0.62)
	mod_row.add_child(_runtime_module_banner_lbl)

	_runtime_module_install_btn = Button.new()
	_runtime_module_install_btn.text = I18n.t("一键安装该平台运行库", "Install Runtime Module")
	_runtime_module_install_btn.pressed.connect(_on_install_missing_runtime_module_pressed)
	mod_row.add_child(_runtime_module_install_btn)

	_runtime_module_open_installer_btn = Button.new()
	_runtime_module_open_installer_btn.text = I18n.t("打开安装向导", "Open Installer")
	_runtime_module_open_installer_btn.visible = _installer_callback.is_valid()
	_runtime_module_open_installer_btn.pressed.connect(_on_open_installer_from_export_pressed)
	mod_row.add_child(_runtime_module_open_installer_btn)

	# 2. Scrollable Contextual Inspector Area
	var scroll := ScrollContainer.new()
	scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	right_col.add_child(scroll)

	var scroll_margin := MarginContainer.new()
	scroll_margin.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll_margin.add_theme_constant_override("margin_left", 2)
	scroll_margin.add_theme_constant_override("margin_right", 6)
	scroll_margin.add_theme_constant_override("margin_top", 2)
	scroll_margin.add_theme_constant_override("margin_bottom", 4)
	scroll.add_child(scroll_margin)

	var pages_stack := VBoxContainer.new()
	pages_stack.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	pages_stack.add_theme_constant_override("separation", 10)
	scroll_margin.add_child(pages_stack)

	_build_page_windows(pages_stack)
	_build_page_macos(pages_stack)
	_build_page_linux(pages_stack)
	_build_page_android(pages_stack)
	_build_page_ios(pages_stack)
	_build_page_ohos(pages_stack)
	_build_page_minigame(pages_stack)
	_build_page_web_h5(pages_stack)
	_build_page_hotupdate(pages_stack)
	_build_page_asset_bundles(pages_stack)
	_build_page_engine_trim(pages_stack)

	# 3. Collapsible Build Output Console Drawer
	_log_drawer = PanelContainer.new()
	_log_drawer.visible = false
	_log_drawer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_log_drawer.add_theme_stylebox_override(
		"panel",
		_make_card_style(Color(0.09, 0.10, 0.12, 0.92), Color(0.22, 0.25, 0.30, 0.85), 1, 8, 6)
	)
	right_col.add_child(_log_drawer)

	_result_output = TextEdit.new()
	_result_output.editable = false
	_result_output.placeholder_text = "构建、签名与包体体检输出日志将显示在此处..."
	_result_output.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_result_output.custom_minimum_size = Vector2(200, 120)
	_log_drawer.add_child(_result_output)

	# 4. Sticky Bottom Action Bar
	var footer_card := PanelContainer.new()
	footer_card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	footer_card.add_theme_stylebox_override(
		"panel",
		_make_card_style(Color(0.12, 0.13, 0.16, 0.90), Color(0.24, 0.27, 0.33, 0.85), 1, 10, 7)
	)
	right_col.add_child(footer_card)

	var footer_row := HBoxContainer.new()
	footer_row.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	footer_row.add_theme_constant_override("separation", 8)
	footer_card.add_child(footer_row)

	_footer_status_label = Label.new()
	_footer_status_label.text = I18n.t("就绪", "Ready")
	_footer_status_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_footer_status_label.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	_footer_status_label.modulate = Color(0.76, 0.81, 0.88)
	footer_row.add_child(_footer_status_label)

	_save_profiles_btn = Button.new()
	_save_profiles_btn.text = I18n.t("保存配置", "Save Profiles")
	_save_profiles_btn.tooltip_text = I18n.t("将所有平台的导出设置持久化保存至 .godottsx/export-profiles.json", "Save all target export settings to .godottsx/export-profiles.json")
	_save_profiles_btn.pressed.connect(_on_save_profiles_pressed)
	footer_row.add_child(_save_profiles_btn)

	_toggle_log_btn = Button.new()
	_toggle_log_btn.text = I18n.t("构建日志 ▴", "Build Log ▴")
	_toggle_log_btn.pressed.connect(_on_toggle_log_pressed)
	footer_row.add_child(_toggle_log_btn)

	_clear_log_btn = Button.new()
	_clear_log_btn.text = I18n.t("清空", "Clear")
	_clear_log_btn.visible = false
	_clear_log_btn.pressed.connect(_on_clear_log_pressed)
	footer_row.add_child(_clear_log_btn)

	_secondary_action_btn = Button.new()
	_secondary_action_btn.visible = false
	_secondary_action_btn.pressed.connect(_on_secondary_action_pressed)
	footer_row.add_child(_secondary_action_btn)

	_primary_action_btn = Button.new()
	_primary_action_btn.text = "立即构建 Windows 发行包"
	_primary_action_btn.custom_minimum_size = Vector2(184, 30)
	_primary_action_btn.add_theme_stylebox_override(
		"normal",
		_make_primary_button_style(Color(0.17, 0.44, 0.82, 0.96), Color(0.32, 0.62, 0.98, 1.0))
	)
	_primary_action_btn.add_theme_stylebox_override(
		"hover",
		_make_primary_button_style(Color(0.22, 0.50, 0.90, 1.0), Color(0.45, 0.72, 1.0, 1.0))
	)
	_primary_action_btn.add_theme_stylebox_override(
		"pressed",
		_make_primary_button_style(Color(0.13, 0.36, 0.70, 1.0), Color(0.28, 0.56, 0.92, 1.0))
	)
	_primary_action_btn.pressed.connect(_on_primary_action_pressed)
	footer_row.add_child(_primary_action_btn)


func _build_page_windows(stack: Control) -> void:
	var page := VBoxContainer.new()
	page.name = "PageWindows"
	page.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	page.add_theme_constant_override("separation", 10)
	stack.add_child(page)
	_pages_by_key["windows"] = page

	var sec := _create_section_card(page, I18n.t("Windows 桌面端构建与代码加固设置", "Windows Desktop Build & Release Hardening"))
	var grid := _create_form_grid(sec)

	_win_out_edit = LineEdit.new()
	_win_out_edit.placeholder_text = I18n.t("默认 build/windows（留空输出到项目默认目录）", "Default: build/windows")
	_add_form_row(grid, I18n.t("输出目录", "Output Directory"), _win_out_edit)

	_win_profile_option = _create_profile_dropdown()
	_add_form_row(grid, I18n.t("绑定性能档案", "Binding Profile"), _win_profile_option)

	_protect_win_check = CheckBox.new()
	_protect_win_check.text = I18n.t("启用 V8 无源码字节码 + AEAD 加密加固 (.jse + 密钥烙印 Shipping DLL)", "Enable V8 source-free bytecode + AEAD encryption (.jse + Shipping DLL)")
	_protect_win_check.button_pressed = bool(ProjectSettings.get_setting("godottsx/security/protect_windows_release", true))
	_protect_win_check.toggled.connect(_on_protect_win_toggled)
	_add_form_row(grid, I18n.t("正式包加密保护", "Release Protection"), _protect_win_check)

	_win_gdclass_aot_check = CheckBox.new()
	_win_gdclass_aot_check.text = I18n.t("启用 TS2CPP v2 强类型脚本转 C++20 机器码 (--gdclass-aot)", "Enable TS2CPP v2 C++20 AOT compilation (--gdclass-aot)")
	_win_gdclass_aot_check.button_pressed = false
	_add_form_row(grid, I18n.t("TS2CPP 机器码化", "TS2CPP AOT"), _win_gdclass_aot_check)

	_win_trim_bindings_check = CheckBox.new()
	_win_trim_bindings_check.text = I18n.t("物理裁掉项目未引用的 Godot 引擎类绑定 (--trim-bindings)", "Strip unused Godot C++ class bindings (--trim-bindings)")
	_win_trim_bindings_check.button_pressed = false
	_add_form_row(grid, I18n.t("绑定层物理裁剪", "Trim Bindings"), _win_trim_bindings_check)


func _build_page_macos(stack: Control) -> void:
	var page := VBoxContainer.new()
	page.name = "PageMacOs"
	page.visible = false
	page.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	page.add_theme_constant_override("separation", 10)
	stack.add_child(page)
	_pages_by_key["macos"] = page

	var sec := _create_section_card(page, "macOS 通用桌面端发行设置 (JavaScriptCore)")
	var grid := _create_form_grid(sec)

	_macos_arch_option = OptionButton.new()
	_macos_arch_option.add_item("universal（Apple Silicon arm64 + Intel x86_64 通用，推荐）", 0)
	_macos_arch_option.add_item("arm64（仅 Apple Silicon M1/M2/M3/M4）", 1)
	_macos_arch_option.add_item("x86_64（仅 Intel Mac）", 2)
	_add_form_row(grid, "目标架构", _macos_arch_option)

	_macos_app_name_edit = LineEdit.new()
	_macos_app_name_edit.placeholder_text = "留空默认读取项目名"
	_add_form_row(grid, "应用名称", _macos_app_name_edit)

	_macos_out_edit = LineEdit.new()
	_macos_out_edit.placeholder_text = "默认 build/macos（留空使用默认输出目录）"
	_add_form_row(grid, "输出目录", _macos_out_edit)

	var hint_lbl := Label.new()
	hint_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	hint_lbl.modulate = Color(0.76, 0.82, 0.88)
	hint_lbl.text = "预编译 libgodottsx_runtime.dylib 由 GitHub Actions macos-latest 自动构建并发布于 Releases；在 Mac 上运行 npm run download:runtime-binaries 即可按需拉取。"
	_add_form_row(grid, "运行时分发", hint_lbl)


func _build_page_linux(stack: Control) -> void:
	var page := VBoxContainer.new()
	page.name = "PageLinux"
	page.visible = false
	page.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	page.add_theme_constant_override("separation", 10)
	stack.add_child(page)
	_pages_by_key["linux"] = page

	var sec := _create_section_card(page, "Linux / Steam Deck 桌面发行设置 (.so)")
	var grid := _create_form_grid(sec)

	_linux_arch_option = OptionButton.new()
	_linux_arch_option.add_item("x86_64（主流 Linux 桌面与 Steam Deck，推荐）", 0)
	_linux_arch_option.add_item("arm64（ARM64 Linux 工作站 / 树莓派）", 1)
	_add_form_row(grid, "目标架构", _linux_arch_option)

	_linux_app_name_edit = LineEdit.new()
	_linux_app_name_edit.placeholder_text = "留空默认读取项目名"
	_add_form_row(grid, "应用名称", _linux_app_name_edit)

	_linux_out_edit = LineEdit.new()
	_linux_out_edit.placeholder_text = "默认 build/linux（留空使用默认输出目录）"
	_add_form_row(grid, "输出目录", _linux_out_edit)

	var hint_lbl := Label.new()
	hint_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	hint_lbl.modulate = Color(0.76, 0.82, 0.88)
	hint_lbl.text = "预编译 libgodottsx_runtime.so 由 GitHub Actions ubuntu-latest 自动构建并发布于 Releases；在 Linux 上运行 npm run download:runtime-binaries 即可拉取。"
	_add_form_row(grid, "运行时分发", hint_lbl)


func _build_page_android(stack: Control) -> void:
	var page := VBoxContainer.new()
	page.name = "PageAndroid"
	page.visible = false
	page.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	page.add_theme_constant_override("separation", 10)
	stack.add_child(page)
	_pages_by_key["android"] = page

	var sec := _create_section_card(page, "Android 原生 APK 构建与安全加固设置")
	var grid := _create_form_grid(sec)

	_android_out_edit = LineEdit.new()
	_android_out_edit.placeholder_text = "默认 build/android（可指定目录或目标 .apk 文件路径）"
	_add_form_row(grid, "输出路径", _android_out_edit)

	_android_archs_option = OptionButton.new()
	_android_archs_option.add_item("arm64-v8a（推荐真机发行）", 0)
	_android_archs_option.add_item("arm64-v8a + x86_64（真机与模拟器双架构）", 1)
	_add_form_row(grid, "目标 ABI 架构", _android_archs_option)

	_android_profile_option = _create_profile_dropdown()
	_add_form_row(grid, "绑定性能档案", _android_profile_option)

	_android_gdclass_aot_check = CheckBox.new()
	_android_gdclass_aot_check.text = "启用 NDK Clang++ TS2CPP v2 机器码与符号洗牌 (--gdclass-aot)"
	_android_gdclass_aot_check.button_pressed = false
	_add_form_row(grid, "TS2CPP 机器码化", _android_gdclass_aot_check)

	_android_trim_bindings_check = CheckBox.new()
	_android_trim_bindings_check.text = "物理裁掉项目未引用的 Godot 引擎类绑定 (--trim-bindings)"
	_android_trim_bindings_check.button_pressed = false
	_add_form_row(grid, "绑定层物理裁剪", _android_trim_bindings_check)


func _build_page_ios(stack: Control) -> void:
	var page := VBoxContainer.new()
	page.name = "PageIos"
	page.visible = false
	page.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	page.add_theme_constant_override("separation", 10)
	stack.add_child(page)
	_pages_by_key["ios"] = page

	var sec := _create_section_card(page, "iOS / macOS 静态 AOT 构建设置")
	var grid := _create_form_grid(sec)

	_ios_out_edit = LineEdit.new()
	_ios_out_edit.placeholder_text = "默认 build/ios-jsc-aot（留空使用默认输出目录）"
	_add_form_row(grid, "输出工程目录", _ios_out_edit)

	_ios_profile_option = _create_profile_dropdown()
	_add_form_row(grid, "绑定性能档案", _ios_profile_option)

	var compliance_lbl := Label.new()
	compliance_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	compliance_lbl.modulate = Color(0.76, 0.82, 0.88)
	compliance_lbl.text = "自动筛选纯静态计算模块生成 godottsx_ios_static_aot.cpp，配合系统内置 JavaScriptCore 运行，100% 满足 Apple App Store W^X 无动态可执行内存规范。"
	_add_form_row(grid, "App Store 合规", compliance_lbl)


func _build_page_ohos(stack: Control) -> void:
	var page := VBoxContainer.new()
	page.name = "PageOhos"
	page.visible = false
	page.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	page.add_theme_constant_override("separation", 10)
	stack.add_child(page)
	_pages_by_key["ohos"] = page

	var sec := _create_section_card(page, "华为 HarmonyOS NEXT 原生工程 (.hap) 设置")
	var grid := _create_form_grid(sec)

	_ohos_bundle_edit = LineEdit.new()
	_ohos_bundle_edit.text = "com.godottsx.game"
	_ohos_bundle_edit.placeholder_text = "三段式反向域名包名，例如 com.studio.game"
	_add_form_row(grid, "应用包名 (Bundle)", _ohos_bundle_edit)

	_ohos_archs_option = OptionButton.new()
	_ohos_archs_option.add_item("arm64-v8a（鸿蒙真机标准架构）", 0)
	_ohos_archs_option.add_item("arm64-v8a,x86_64（含 DevEco 模拟器）", 1)
	_add_form_row(grid, "目标 ABI 架构", _ohos_archs_option)

	_ohos_out_edit = LineEdit.new()
	_ohos_out_edit.placeholder_text = "默认 build/harmonyos-next（留空使用默认目录）"
	_add_form_row(grid, "输出工程目录", _ohos_out_edit)

	_ohos_strict_check = CheckBox.new()
	_ohos_strict_check.text = "AppGallery 严格审核模式（强制 0 RUN_DYN_CODE，纯 jitless JSVM-API + TS2CPP）"
	_ohos_strict_check.button_pressed = true
	_add_form_row(grid, "应用市场合规", _ohos_strict_check)

	_ohos_devtools_edit = LineEdit.new()
	_ohos_devtools_edit.placeholder_text = "可选：DevEco Studio (devecostudio64.exe) 路径，留空自动寻址"
	_add_form_row(grid, "DevEco Studio 路径", _ohos_devtools_edit)


func _build_page_minigame(stack: Control) -> void:
	var page := VBoxContainer.new()
	page.name = "PageMinigame"
	page.visible = false
	page.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	page.add_theme_constant_override("separation", 10)
	stack.add_child(page)
	_pages_by_key["minigame"] = page

	var sec := _create_section_card(page, "平台身份配置与首包资源分发设置")
	var grid := _create_form_grid(sec)

	_mg_batch_scope_option = OptionButton.new()
	_mg_batch_scope_option.add_item("全量发布：国内全部 13 大小游戏与快游戏 (all)", 0)
	_mg_batch_scope_option.add_item("扩展矩阵：新增 11 大国内小游戏与快游戏 (domestic-extended)", 1)
	_mg_batch_scope_row = _add_form_row(grid, "批量导出范围", _mg_batch_scope_option)

	_mg_spec_summary_label = Label.new()
	_mg_spec_summary_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_mg_spec_summary_label.modulate = Color(0.78, 0.84, 0.92)
	_add_form_row(grid, "宿主环境规范", _mg_spec_summary_label)

	_mg_appid_edit = LineEdit.new()
	_mg_appid_edit.placeholder_text = "填写当前平台 AppID（留空读取 godottsx.minigame.json）"
	_mg_appid_edit.text_changed.connect(func(_t: String): _flush_active_minigame_form_to_memory())
	_mg_appid_row = _add_form_row(grid, "平台 AppID", _mg_appid_edit)

	_mg_package_edit = LineEdit.new()
	_mg_package_edit.placeholder_text = "三段式快游戏包名，例如 com.studio.game（留空按项目名自动生成）"
	_mg_package_edit.text_changed.connect(func(_t: String): _flush_active_minigame_form_to_memory())
	_mg_package_row = _add_form_row(grid, "快游戏包名 (Package)", _mg_package_edit)

	_mg_orientation_option = OptionButton.new()
	_mg_orientation_option.add_item("横屏 (landscape)", 0)
	_mg_orientation_option.add_item("竖屏 (portrait)", 1)
	_mg_orientation_option.item_selected.connect(func(_i: int): _flush_active_minigame_form_to_memory())
	_mg_orientation_row = _add_form_row(grid, "屏幕方向", _mg_orientation_option)

	var ver_box := HBoxContainer.new()
	ver_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	ver_box.add_theme_constant_override("separation", 10)
	_mg_version_name_edit = LineEdit.new()
	_mg_version_name_edit.text = "1.0.0"
	_mg_version_name_edit.placeholder_text = "语义版本号 (如 1.0.0)"
	_mg_version_name_edit.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_mg_version_name_edit.text_changed.connect(func(_t: String): _flush_active_minigame_form_to_memory())
	ver_box.add_child(_mg_version_name_edit)
	var vcode_lbl := Label.new()
	vcode_lbl.text = "构建号 (VersionCode):"
	vcode_lbl.modulate = Color(0.80, 0.84, 0.90)
	ver_box.add_child(vcode_lbl)
	_mg_version_code_spin = SpinBox.new()
	_mg_version_code_spin.min_value = 1
	_mg_version_code_spin.max_value = 999999
	_mg_version_code_spin.step = 1
	_mg_version_code_spin.value = 1
	_mg_version_code_spin.value_changed.connect(func(_v: float): _flush_active_minigame_form_to_memory())
	ver_box.add_child(_mg_version_code_spin)
	_mg_version_row = _add_form_row(grid, "版本号与构建号", ver_box)

	_mg_out_edit = LineEdit.new()
	_mg_out_edit.placeholder_text = "默认按平台标准目录输出（留空自动匹配）"
	_mg_out_edit.text_changed.connect(func(_t: String): _flush_active_minigame_form_to_memory())
	_mg_out_row = _add_form_row(grid, "自定义输出目录", _mg_out_edit)

	_mg_pck_mode_option = OptionButton.new()
	_mg_pck_mode_option.add_item("本地分包模式（主 PCK 打入 godot-pack 分包，免配 CDN）", 0)
	_mg_pck_mode_option.add_item("远程 CDN 模式（首包剥离 PCK + 本地磁盘 LRU 持久化缓存）", 1)
	_mg_pck_mode_option.item_selected.connect(_on_mg_pck_mode_selected)
	_add_form_row(grid, "主资源包 (PCK) 模式", _mg_pck_mode_option)

	_minigame_remote_url_edit = LineEdit.new()
	_minigame_remote_url_edit.placeholder_text = "https://cdn.example.com/game/releases/v1"
	_minigame_remote_url_edit.text_changed.connect(func(_t: String): _flush_active_minigame_form_to_memory())
	_mg_remote_url_row = _add_form_row(grid, "远程 CDN 基址 URL", _minigame_remote_url_edit)
	_set_form_row_visible(_mg_remote_url_row, false)

	_mg_devtools_edit = LineEdit.new()
	_mg_devtools_edit.placeholder_text = "可选：官方开发者工具可执行文件路径（留空自动探测本机默认安装路径）"
	_mg_devtools_edit.text_changed.connect(func(_t: String): _flush_active_minigame_form_to_memory())
	_mg_devtools_row = _add_form_row(grid, "开发者工具路径", _mg_devtools_edit)

	# Second Card: Hardware QuickGame (.rpk) Release Signing Settings (Shown ONLY on huawei/oppo/vivo/xiaomi/honor)
	var rpk_pair := _create_section_card_with_box(page, "硬件快游戏 (.rpk) X.509 签名证书设置")
	_mg_rpk_sign_card = rpk_pair["card"] as PanelContainer
	_mg_rpk_sign_card.visible = false
	var rpk_inner := rpk_pair["inner"] as VBoxContainer
	var rpk_grid := _create_form_grid(rpk_inner)

	_mg_rpk_sign_mode_option = OptionButton.new()
	_mg_rpk_sign_mode_option.add_item("调试自签名证书 (debug — 供快应用调试器真机联调)", 0)
	_mg_rpk_sign_mode_option.add_item("正式版证书签名 (release — 提审上架应用市场必填)", 1)
	_mg_rpk_sign_mode_option.item_selected.connect(_on_mg_rpk_sign_mode_selected)
	_add_form_row(rpk_grid, "RPK 签名级别", _mg_rpk_sign_mode_option)

	_mg_rpk_cert_edit = LineEdit.new()
	_mg_rpk_cert_edit.placeholder_text = "默认 .godottsx/quickgame-sign/release/certificate.pem"
	_mg_rpk_cert_edit.text_changed.connect(func(_t: String): _flush_active_minigame_form_to_memory())
	_mg_rpk_cert_row = _add_form_row(rpk_grid, "正式证书 (certificate)", _mg_rpk_cert_edit)

	_mg_rpk_key_edit = LineEdit.new()
	_mg_rpk_key_edit.placeholder_text = "默认 .godottsx/quickgame-sign/release/private.pem"
	_mg_rpk_key_edit.text_changed.connect(func(_t: String): _flush_active_minigame_form_to_memory())
	_mg_rpk_key_row = _add_form_row(rpk_grid, "正式私钥 (private)", _mg_rpk_key_edit)

	var cert_action_box := HBoxContainer.new()
	cert_action_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	cert_action_box.add_theme_constant_override("separation", 10)
	var gen_cert_btn := Button.new()
	gen_cert_btn.text = "一键生成 25 年期正式版 RSA 证书"
	gen_cert_btn.pressed.connect(_on_generate_quickgame_cert_pressed)
	cert_action_box.add_child(gen_cert_btn)
	_mg_rpk_cert_status_label = Label.new()
	_mg_rpk_cert_status_label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_mg_rpk_cert_status_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_mg_rpk_cert_status_label.modulate = Color(0.68, 0.84, 0.74)
	cert_action_box.add_child(_mg_rpk_cert_status_label)
	_mg_rpk_gen_row = _add_form_row(rpk_grid, "正式证书管理", cert_action_box)

	_update_rpk_release_rows_visibility(false)


func _build_page_web_h5(stack: Control) -> void:
	var page := VBoxContainer.new()
	page.name = "PageWebH5"
	page.visible = false
	page.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	page.add_theme_constant_override("separation", 10)
	stack.add_child(page)
	_pages_by_key["web-h5"] = page

	var sec := _create_section_card(page, "海外 WebGL2 容器与流式压缩设置（零业务耦合）")
	var grid := _create_form_grid(sec)

	_web_h5_channel_option = OptionButton.new()
	_web_h5_channel_option.add_item("通用自托管 H5 / CDN (standard — 含 Cloudflare/Vercel/Nginx 配置)", 0)
	_web_h5_channel_option.add_item("Itch.io HTML5 容器 (itch — 100% 相对路径 + 自动打 ZIP)", 1)
	_web_h5_channel_option.add_item("Poki / CrazyGames 门户容器 (poki — iframe 焦点防滚动穿透)", 2)
	_web_h5_channel_option.add_item("Discord Activities 容器 (discord — 严格零 eval/零内联 CSP)", 3)
	_web_h5_channel_option.add_item("Telegram Mini Apps 容器 (telegram — Safe-Area + 视口展开)", 4)
	_web_h5_channel_option.item_selected.connect(_on_web_h5_channel_selected)
	_add_form_row(grid, "海外发行容器", _web_h5_channel_option)

	_web_h5_compression_option = OptionButton.new()
	_web_h5_compression_option.add_item("Brotli + Gzip 双流式包 (br-gz — CDN 用 .br，静态宿主自动回退 .gz)", 0)
	_web_h5_compression_option.add_item("仅 Gzip 流式包 (gz — 门户单 ZIP 体积减半，原生 DecompressionStream)", 1)
	_web_h5_compression_option.add_item("仅 Brotli 压缩包 (br — 需服务器返回 Content-Encoding: br)", 2)
	_web_h5_compression_option.add_item("不压缩原始输出 (none — 仅本地直开调试)", 3)
	_add_form_row(grid, "流式压缩编码", _web_h5_compression_option)

	_web_h5_max_dpr_option = OptionButton.new()
	_web_h5_max_dpr_option.add_item("2.0x（推荐 — 兼顾 Retina 清晰度与移动端 GPU 功耗）", 0)
	_web_h5_max_dpr_option.add_item("1.5x（轻载省电 — 适合中低端出海安卓机）", 1)
	_web_h5_max_dpr_option.add_item("1.0x（极致帧率 — 锁定逻辑分辨率）", 2)
	_web_h5_max_dpr_option.add_item("3.0x（原生超清 — 高端桌面/旗舰机）", 3)
	_add_form_row(grid, "自适应 DPR 上限", _web_h5_max_dpr_option)

	_web_h5_scale_mode_option = OptionButton.new()
	_web_h5_scale_mode_option.add_item("全屏自适应填充 (responsive — 100dvh + 刘海安全区)", 0)
	_web_h5_scale_mode_option.add_item("横屏 16:9 等比留黑适配 (fit-landscape)", 1)
	_web_h5_scale_mode_option.add_item("竖屏 9:16 等比留黑适配 (fit-portrait)", 2)
	_add_form_row(grid, "画布缩放策略", _web_h5_scale_mode_option)

	_web_h5_orientation_option = OptionButton.new()
	_web_h5_orientation_option.add_item("自动跟随视口 (auto)", 0)
	_web_h5_orientation_option.add_item("建议横屏提示 (landscape)", 1)
	_web_h5_orientation_option.add_item("建议竖屏提示 (portrait)", 2)
	_add_form_row(grid, "移动端方向提示", _web_h5_orientation_option)

	_web_h5_title_edit = LineEdit.new()
	_web_h5_title_edit.placeholder_text = "留空自动读取项目名，显示在浏览器标签与启动进度卡片"
	_add_form_row(grid, "页面标题 (Title)", _web_h5_title_edit)

	_web_h5_out_edit = LineEdit.new()
	_web_h5_out_edit.placeholder_text = "默认按渠道输出（如 build/web-h5 或 build/web-h5-itch）"
	_add_form_row(grid, "自定义输出目录", _web_h5_out_edit)

	_web_h5_zip_check = CheckBox.new()
	_web_h5_zip_check.text = "同时打包免解压单文件上传包 (dist/godottsx-web-h5-<channel>.zip)"
	_web_h5_zip_check.button_pressed = false
	_add_form_row(grid, "渠道上传 ZIP", _web_h5_zip_check)


func _web_h5_channel_id_from_index(idx: int) -> String:
	match idx:
		1:
			return "itch"
		2:
			return "poki"
		3:
			return "discord"
		4:
			return "telegram"
	return "standard"


func _web_h5_compression_from_index(idx: int) -> String:
	match idx:
		1:
			return "gz"
		2:
			return "br"
		3:
			return "none"
	return "br-gz"


func _web_h5_max_dpr_from_index(idx: int) -> float:
	match idx:
		1:
			return 1.5
		2:
			return 1.0
		3:
			return 3.0
	return 2.0


func _web_h5_scale_mode_from_index(idx: int) -> String:
	match idx:
		1:
			return "fit-landscape"
		2:
			return "fit-portrait"
	return "responsive"


func _web_h5_orientation_from_index(idx: int) -> String:
	match idx:
		1:
			return "landscape"
		2:
			return "portrait"
	return "auto"


func _on_web_h5_channel_selected(index: int) -> void:
	var is_portal := index > 0
	if _web_h5_zip_check != null:
		_web_h5_zip_check.button_pressed = is_portal
	if _web_h5_compression_option != null:
		_web_h5_compression_option.select(1 if is_portal else 0)


func _build_page_hotupdate(stack: Control) -> void:
	var page := VBoxContainer.new()
	page.name = "PageHotupdate"
	page.visible = false
	page.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	page.add_theme_constant_override("separation", 10)
	stack.add_child(page)
	_pages_by_key["hotupdate"] = page

	var sec := _create_section_card(page, "双核加密热更补丁包 (.jse) 构建设置")
	var grid := _create_form_grid(sec)

	_hotupdate_version_edit = LineEdit.new()
	_hotupdate_version_edit.text = "1.0.1"
	_hotupdate_version_edit.placeholder_text = "热更补丁语义化版本号，例如 1.0.1"
	_add_form_row(grid, "补丁版本号", _hotupdate_version_edit)

	_hotupdate_target_option = OptionButton.new()
	_hotupdate_target_option.add_item("minigame（13 平台双核 vendor.jse + logic.jse）", 0)
	_hotupdate_target_option.add_item("windows（桌面端增量 patch.windows.pck）", 1)
	_hotupdate_target_option.add_item("all（同时生成小游戏与桌面端热更包）", 2)
	_add_form_row(grid, "热更目标端", _hotupdate_target_option)

	_hotupdate_profile_option = _create_profile_dropdown()
	_add_form_row(grid, "绑定性能档案", _hotupdate_profile_option)

	var note_lbl := Label.new()
	note_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	note_lbl.modulate = Color(0.76, 0.82, 0.88)
	note_lbl.text = "构建自动拆分稳定框架层 (vendor.jse) 与高频业务层 (logic.jse)，离线符号表隔离存放于 .godottsx/symbols/，运行时内置 SHA-256 完整性门禁与崩溃自动回滚。"
	_add_form_row(grid, "安全与回滚机制", note_lbl)


func _build_page_asset_bundles(stack: Control) -> void:
	var page := VBoxContainer.new()
	page.name = "PageAssetBundles"
	page.visible = false
	page.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	page.add_theme_constant_override("separation", 10)
	stack.add_child(page)
	_pages_by_key["asset-bundles"] = page

	var sec := _create_section_card(page, "跨平台资源分包编译设置 (godottsx.bundles.json)")
	var grid := _create_form_grid(sec)

	_bundle_platform_option = OptionButton.new()
	_bundle_platform_option.add_item("all（通用：保留全平台贴图变体）", 0)
	_bundle_platform_option.add_item("minigame（小游戏：保留 ETC2/ASTC，剔除桌面 S3TC/BPTC）", 1)
	_bundle_platform_option.add_item("web-h5（海外 H5：保留全变体 + Brotli/Gzip）", 2)
	_bundle_platform_option.add_item("android（Android：保留 ETC2/ASTC）", 3)
	_bundle_platform_option.add_item("ios（iOS：保留 ETC2/ASTC）", 4)
	_bundle_platform_option.add_item("windows（Windows 桌面：保留 S3TC/BPTC）", 5)
	_add_form_row(grid, "目标平台贴图裁剪", _bundle_platform_option)

	_bundle_version_edit = LineEdit.new()
	_bundle_version_edit.text = "1.0.0"
	_bundle_version_edit.placeholder_text = "分包清单版本号，例如 1.0.0"
	_add_form_row(grid, "分包清单版本", _bundle_version_edit)

	_bundle_compression_option = OptionButton.new()
	_bundle_compression_option.add_item("none（纯 .pck，适合原生与小游戏 2A 磁盘直读）", 0)
	_bundle_compression_option.add_item("br-gz（同时产出 .pck.br 与 .pck.gz，推荐出海 H5）", 1)
	_bundle_compression_option.add_item("br（仅产出 Brotli .pck.br）", 2)
	_bundle_compression_option.add_item("gz（仅产出 Gzip .pck.gz）", 3)
	_add_form_row(grid, "传输压缩伴随产物", _bundle_compression_option)

	_bundle_out_edit = LineEdit.new()
	_bundle_out_edit.text = "build/asset-bundles"
	_bundle_out_edit.placeholder_text = "默认 build/asset-bundles"
	_add_form_row(grid, "分包输出目录", _bundle_out_edit)

	_bundle_sign_check = CheckBox.new()
	_bundle_sign_check.text = "使用项目 Ed25519 私钥签名 asset-bundles.catalog.json（防 CDN 篡改）"
	_bundle_sign_check.button_pressed = false
	_add_form_row(grid, "清单防篡改签名", _bundle_sign_check)

	var util_row := HBoxContainer.new()
	util_row.add_theme_constant_override("separation", 8)
	sec.add_child(util_row)

	var init_btn := Button.new()
	init_btn.text = "初始化 godottsx.bundles.json"
	init_btn.pressed.connect(_on_init_asset_bundles_pressed)
	util_row.add_child(init_btn)

	var audit_btn := Button.new()
	audit_btn.text = "运行分包合规体检"
	audit_btn.pressed.connect(_on_audit_asset_bundles_pressed)
	util_row.add_child(audit_btn)

	var note_lbl := Label.new()
	note_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	note_lbl.modulate = Color(0.76, 0.82, 0.88)
	note_lbl.text = "编辑器开发期 AssetBundle.load() 自动跳过挂载直接读 res:// 源资源；小游戏静态 WASM 采用 2A 零 MEMFS 磁盘直读，H5 采用 2B 分层安全卸载 + FS.unlink，原生直挂 PCK 零额外内存。"
	_add_form_row(grid, "全平台运行架构", note_lbl)


func _build_page_engine_trim(stack: Control) -> void:
	var page := VBoxContainer.new()
	page.name = "PageEngineTrim"
	page.visible = false
	page.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	page.add_theme_constant_override("separation", 10)
	stack.add_child(page)
	_pages_by_key["engine-trim"] = page

	var preset_sec := _create_section_card(page, "Web / 小游戏 Wasm 引擎裁剪预设与体积预估")
	var preset_grid := _create_form_grid(preset_sec)

	_preset_option = OptionButton.new()
	_preset_option.add_item("full-3d（全量 3D + 2D）", 0)
	_preset_option.add_item("2d-standard（2D 标准游戏）", 1)
	_preset_option.add_item("2d-ultra（2D 极致轻量 < 3 MB）", 2)
	_preset_option.item_selected.connect(_on_preset_selected)
	_add_form_row(preset_grid, "功能裁剪预设", _preset_option)

	_profile_option = _create_profile_dropdown()
	_add_form_row(preset_grid, "绑定性能档案", _profile_option)

	_estimate_label = Label.new()
	_estimate_label.text = "预估 .wasm.br: ~4.84 MB"
	_estimate_label.modulate = Color(0.56, 0.86, 0.68)
	_add_form_row(preset_grid, "Wasm 压缩体积预估", _estimate_label)

	var mod_sec := _create_section_card(page, "引擎子系统裁剪矩阵 (godottsx.trim.json)")
	var mod_grid := GridContainer.new()
	mod_grid.columns = 2
	mod_grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	mod_grid.add_theme_constant_override("h_separation", 18)
	mod_grid.add_theme_constant_override("v_separation", 8)
	mod_sec.add_child(mod_grid)

	for mod_id in TRIM_MODULE_LABELS.keys():
		var cb := CheckBox.new()
		cb.text = String(TRIM_MODULE_LABELS[mod_id])
		cb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		cb.button_pressed = bool(TRIM_PRESET_MAP["full-3d"].get(mod_id, false))
		cb.toggled.connect(_on_module_toggled)
		mod_grid.add_child(cb)
		_module_checks[mod_id] = cb

	var util_row := HBoxContainer.new()
	util_row.add_theme_constant_override("separation", 8)
	mod_sec.add_child(util_row)

	var save_btn := Button.new()
	save_btn.text = "保存 godottsx.trim.json"
	save_btn.pressed.connect(_on_save_trim_pressed)
	util_row.add_child(save_btn)

	var scan_btn := Button.new()
	scan_btn.text = "运行静态防裁坏体检"
	scan_btn.pressed.connect(_on_scan_conflicts_pressed)
	util_row.add_child(scan_btn)

	var gen_py_btn := Button.new()
	gen_py_btn.text = "生成 SCons custom.py"
	gen_py_btn.pressed.connect(_on_generate_custom_py_pressed)
	util_row.add_child(gen_py_btn)


const TARGET_GROUP_LABELS_EN := {
	"桌面与主机端": "Desktop & Console",
	"原生移动与鸿蒙": "Native Mobile & HarmonyOS",
	"国内小游戏 (8 平台)": "Mini-Games (8 Platforms)",
	"硬件快游戏 (.rpk)": "Quick-Games (.rpk)",
	"海外 WebGL2 / 出海 H5": "WebGL2 / HTML5",
	"批量与引擎管线": "Batch & Pipeline Tools"
}

const TARGET_ITEMS_EN := {
	"windows": {"tree": "Windows Desktop (.exe)", "title": "Windows Desktop Release (.exe)", "cta": "Build Windows Release"},
	"macos": {"tree": "macOS Universal (.dylib / JSC)", "title": "macOS Universal Desktop (arm64 + x64)", "cta": "Build macOS Release"},
	"linux": {"tree": "Linux x64 (.so / Steam Deck)", "title": "Linux x86_64 / SteamOS Desktop", "cta": "Build Linux Release"},
	"android": {"tree": "Android Native (.apk)", "title": "Android Native Hardened (.apk)", "cta": "Build Android APK"},
	"ios": {"tree": "iOS / macOS (JSC AOT)", "title": "iOS / macOS Static AOT Project", "cta": "Generate iOS AOT Project"},
	"ohos": {"tree": "HarmonyOS NEXT (.hap)", "title": "HarmonyOS NEXT Native Project", "cta": "Generate HarmonyOS Project"},
	"wechat": {"tree": "WeChat Mini-Game (wx)", "title": "WeChat Mini-Game Package", "cta": "Export WeChat Mini-Game"},
	"douyin": {"tree": "Douyin Mini-Game (tt)", "title": "Douyin Mini-Game Package", "cta": "Export Douyin Mini-Game"},
	"qq": {"tree": "QQ Mini-Game (qq)", "title": "QQ Mini-Game Package", "cta": "Export QQ Mini-Game"},
	"alipay": {"tree": "Alipay Mini-Game (my)", "title": "Alipay Mini-Game Package", "cta": "Export Alipay Mini-Game"},
	"taobao": {"tree": "Taobao Mini-Game (my)", "title": "Taobao Mini-Game Package", "cta": "Export Taobao Mini-Game"},
	"meituan": {"tree": "Meituan Mini-Game (mt)", "title": "Meituan Mini-Game Package", "cta": "Export Meituan Mini-Game"},
	"bilibili": {"tree": "Bilibili Mini-Game (bl)", "title": "Bilibili Mini-Game Package", "cta": "Export Bilibili Mini-Game"},
	"kuaishou": {"tree": "Kuaishou Mini-Game (ks)", "title": "Kuaishou Mini-Game Package", "cta": "Export Kuaishou Mini-Game"},
	"huawei": {"tree": "Huawei Quick-Game (qg)", "title": "Huawei Quick-Game Signed (.rpk)", "cta": "Export Huawei .rpk"},
	"oppo": {"tree": "OPPO Quick-Game (qg)", "title": "OPPO Quick-Game Signed (.rpk)", "cta": "Export OPPO .rpk"},
	"vivo": {"tree": "vivo Quick-Game (qg)", "title": "vivo Quick-Game Signed (.rpk)", "cta": "Export vivo .rpk"},
	"xiaomi": {"tree": "Xiaomi Quick-Game (qg)", "title": "Xiaomi Quick-Game Signed (.rpk)", "cta": "Export Xiaomi .rpk"},
	"honor": {"tree": "Honor Quick-Game (qg)", "title": "Honor Quick-Game Signed (.rpk)", "cta": "Export Honor .rpk"},
	"web-h5": {"tree": "WebGL2 HTML5 (Itch/Poki/Discord/TG)", "title": "WebGL2 HTML5 Distribution Package", "cta": "Export WebGL2 HTML5"},
	"batch-minigames": {"tree": "Batch Mini-Game Matrix", "title": "Batch Export All Mini-Game Targets", "cta": "Batch Build Mini-Games"},
	"hotupdate": {"tree": "Dual-Core HotUpdate (.jse)", "title": "Cross-Platform Dual-Core HotUpdate (.jse)", "cta": "Build HotUpdate Patch"},
	"asset-bundles": {"tree": "Asset Bundles (.pck)", "title": "Cross-Platform Asset Bundle Compiler", "cta": "Compile Asset Bundles"},
	"engine-trim": {"tree": "Web Engine Trim", "title": "Web / Mini-Game Engine Module Trimming", "cta": "Save & Generate custom.py"}
}


static func _loc_group_title(zh_title: String) -> String:
	return I18n.t(zh_title, String(TARGET_GROUP_LABELS_EN.get(zh_title, zh_title)))


static func _loc_item_field(spec: Dictionary, field_zh: String, field_en: String) -> String:
	var tid := String(spec.get("id", ""))
	var zh_val := String(spec.get(field_zh, tid))
	if I18n.is_zh():
		return zh_val
	var en_map: Dictionary = TARGET_ITEMS_EN.get(tid, {})
	return String(en_map.get(field_en, zh_val))


func _populate_navigation_tree(filter_keyword: String) -> void:
	if _target_tree == null:
		return
	_target_tree.clear()
	_tree_items_by_target_id.clear()
	var root_item: TreeItem = _target_tree.create_item()
	var kw := filter_keyword.strip_edges().to_lower()

	for group_entry in TARGET_NAVIGATION_GROUPS:
		var group_dict: Dictionary = group_entry
		var group_title_raw := String(group_dict.get("group", ""))
		var group_title := _loc_group_title(group_title_raw)
		var raw_items: Array = group_dict.get("items", [])
		var matched_items: Array = []
		for raw_item in raw_items:
			var item: Dictionary = raw_item
			if kw.is_empty():
				matched_items.append(item)
			else:
				var haystack := (
					String(item.get("id", "")) + " " +
					String(item.get("tree_label", "")) + " " +
					_loc_item_field(item, "tree_label", "tree") + " " +
					String(item.get("title", "")) + " " +
					_loc_item_field(item, "title", "title") + " " +
					group_title_raw + " " + group_title
				).to_lower()
				if haystack.contains(kw):
					matched_items.append(item)
		if matched_items.is_empty():
			continue

		var cat_item: TreeItem = _target_tree.create_item(root_item)
		cat_item.set_text(0, group_title)
		cat_item.set_selectable(0, false)
		cat_item.set_custom_color(0, Color(0.62, 0.70, 0.82))

		for matched in matched_items:
			var spec: Dictionary = matched
			var tid := String(spec["id"])
			var leaf: TreeItem = _target_tree.create_item(cat_item)
			leaf.set_text(0, "  " + _loc_item_field(spec, "tree_label", "tree"))
			leaf.set_metadata(0, tid)
			_tree_items_by_target_id[tid] = leaf
			if tid == _selected_target_id:
				leaf.select(0)


func _on_target_filter_changed(new_text: String) -> void:
	_populate_navigation_tree(new_text)


func _on_tree_item_selected() -> void:
	if _target_tree == null:
		return
	var sel: TreeItem = _target_tree.get_selected()
	if sel == null:
		return
	var meta: Variant = sel.get_metadata(0)
	if meta is String and not String(meta).is_empty():
		_apply_target_selection(String(meta), false)


func select_target(target_id: String) -> bool:
	var clean_id := target_id.strip_edges().to_lower()
	if clean_id == "all" or clean_id == "domestic-extended":
		if _mg_batch_scope_option != null:
			_mg_batch_scope_option.select(1 if clean_id == "domestic-extended" else 0)
		clean_id = "batch-minigames"
	if not _target_specs_by_id.has(clean_id):
		return false
	_apply_target_selection(clean_id, true)
	return true


func get_selected_target_id() -> String:
	return _selected_target_id


func is_page_visible_for_target(page_key: String) -> bool:
	if not _pages_by_key.has(page_key):
		return false
	var ctrl: Control = _pages_by_key[page_key]
	return ctrl.visible


func _sync_hidden_minigame_option(platform_id: String) -> void:
	if _minigame_platform_option == null:
		return
	for idx in range(MINIGAME_PLATFORM_OPTIONS.size()):
		var entry: Dictionary = MINIGAME_PLATFORM_OPTIONS[idx]
		if String(entry.get("id", "")) == platform_id:
			_minigame_platform_option.select(idx)
			return


func _flush_active_minigame_form_to_memory() -> void:
	if _loading_minigame_form:
		return
	if _active_minigame_form_id.is_empty() or not _minigame_profiles.has(_active_minigame_form_id):
		return
	var prof: Dictionary = _minigame_profiles[_active_minigame_form_id]
	if _mg_appid_edit != null:
		prof["appId"] = _mg_appid_edit.text.strip_edges()
	if _mg_package_edit != null:
		prof["packageName"] = _mg_package_edit.text.strip_edges()
	if _mg_orientation_option != null:
		prof["orientation"] = "portrait" if _mg_orientation_option.selected == 1 else "landscape"
	if _mg_version_name_edit != null:
		var vn := _mg_version_name_edit.text.strip_edges()
		prof["versionName"] = vn if not vn.is_empty() else "1.0.0"
	if _mg_version_code_spin != null:
		prof["versionCode"] = maxi(1, int(_mg_version_code_spin.value))
	if _mg_out_edit != null:
		prof["outDir"] = _mg_out_edit.text.strip_edges()
	if _mg_pck_mode_option != null:
		prof["pckMode"] = "remote" if _mg_pck_mode_option.selected == 1 else "local"
	if _minigame_remote_url_edit != null:
		prof["remoteUrl"] = _minigame_remote_url_edit.text.strip_edges()
		_shared_remote_url_override = String(prof["remoteUrl"])
		_shared_remote_mode_active = (_mg_pck_mode_option != null and _mg_pck_mode_option.selected == 1)
	if _mg_devtools_edit != null:
		prof["devtoolsPath"] = _mg_devtools_edit.text.strip_edges()
	if _mg_rpk_sign_mode_option != null:
		prof["signingMode"] = "release" if _mg_rpk_sign_mode_option.selected == 1 else "debug"
	if _mg_rpk_cert_edit != null:
		prof["releaseCertPath"] = _mg_rpk_cert_edit.text.strip_edges()
	if _mg_rpk_key_edit != null:
		prof["releaseKeyPath"] = _mg_rpk_key_edit.text.strip_edges()
	_minigame_profiles[_active_minigame_form_id] = prof


func _load_minigame_profile_into_form(platform_id: String) -> void:
	if not _minigame_profiles.has(platform_id):
		return
	_loading_minigame_form = true
	_active_minigame_form_id = platform_id
	var prof: Dictionary = _minigame_profiles[platform_id]

	if _mg_appid_edit != null:
		_mg_appid_edit.text = String(prof.get("appId", ""))
	if _mg_package_edit != null:
		_mg_package_edit.text = String(prof.get("packageName", ""))
	if _mg_orientation_option != null:
		_mg_orientation_option.select(1 if String(prof.get("orientation", "landscape")) == "portrait" else 0)
	if _mg_version_name_edit != null:
		_mg_version_name_edit.text = String(prof.get("versionName", "1.0.0"))
	if _mg_version_code_spin != null:
		_mg_version_code_spin.value = float(maxi(1, int(prof.get("versionCode", 1))))
	if _mg_out_edit != null:
		_mg_out_edit.text = String(prof.get("outDir", ""))
	var is_remote := (String(prof.get("pckMode", "local")) == "remote") or _shared_remote_mode_active
	var remote_url := String(prof.get("remoteUrl", ""))
	if remote_url.is_empty() and not _shared_remote_url_override.is_empty():
		remote_url = _shared_remote_url_override
	if _mg_pck_mode_option != null:
		_mg_pck_mode_option.select(1 if is_remote else 0)
	if _minigame_remote_url_edit != null:
		_minigame_remote_url_edit.text = remote_url
	_set_form_row_visible(_mg_remote_url_row, is_remote)
	if _mg_devtools_edit != null:
		_mg_devtools_edit.text = String(prof.get("devtoolsPath", ""))

	var is_release := String(prof.get("signingMode", "debug")) == "release"
	if _mg_rpk_sign_mode_option != null:
		_mg_rpk_sign_mode_option.select(1 if is_release else 0)
	if _mg_rpk_cert_edit != null:
		_mg_rpk_cert_edit.text = String(prof.get("releaseCertPath", ""))
	if _mg_rpk_key_edit != null:
		_mg_rpk_key_edit.text = String(prof.get("releaseKeyPath", ""))
	_update_rpk_release_rows_visibility(is_release)
	_refresh_quickgame_cert_status_label()
	_loading_minigame_form = false


func _update_rpk_release_rows_visibility(is_release: bool) -> void:
	_set_form_row_visible(_mg_rpk_cert_row, is_release)
	_set_form_row_visible(_mg_rpk_key_row, is_release)
	_set_form_row_visible(_mg_rpk_gen_row, is_release)


func _refresh_quickgame_cert_status_label() -> void:
	if _mg_rpk_cert_status_label == null:
		return
	var default_cert := "res://.godottsx/quickgame-sign/release/certificate.pem"
	var default_key := "res://.godottsx/quickgame-sign/release/private.pem"
	if FileAccess.file_exists(default_cert) and FileAccess.file_exists(default_key):
		_mg_rpk_cert_status_label.text = "已检测到项目正式签名证书 (.godottsx/quickgame-sign/release/)"
		_mg_rpk_cert_status_label.modulate = Color(0.56, 0.88, 0.68)
	else:
		_mg_rpk_cert_status_label.text = "尚未生成正式版证书，点击左侧按钮即可一键生成"
		_mg_rpk_cert_status_label.modulate = Color(0.86, 0.78, 0.56)


func _apply_target_selection(target_id: String, sync_tree: bool) -> void:
	if not _target_specs_by_id.has(target_id):
		return
	_flush_active_minigame_form_to_memory()
	_selected_target_id = target_id
	var spec: Dictionary = _target_specs_by_id[target_id]
	var active_page := String(spec.get("page", "windows"))

	if sync_tree and _tree_items_by_target_id.has(target_id):
		var item: TreeItem = _tree_items_by_target_id[target_id]
		if item != null and _target_tree.get_selected() != item:
			item.select(0)

	if active_page == "minigame" and target_id != "batch-minigames":
		_selected_minigame_id = target_id
		_sync_hidden_minigame_option(target_id)
		_load_minigame_profile_into_form(target_id)
	elif target_id == "batch-minigames":
		_active_minigame_form_id = ""
		var batch_id := "domestic-extended" if (_mg_batch_scope_option != null and _mg_batch_scope_option.selected == 1) else "all"
		_sync_hidden_minigame_option(batch_id)

	for key in _pages_by_key.keys():
		var page_ctrl: Control = _pages_by_key[key]
		page_ctrl.visible = (String(key) == active_page)

	if _header_title_label != null:
		_header_title_label.text = _loc_item_field(spec, "title", "title")
	if _header_meta_label != null:
		_header_meta_label.text = I18n.t("%s  |  默认输出: %s", "%s  |  Output: %s") % [
			String(spec.get("meta", "")),
			String(spec.get("default_out", "build"))
		]

	var is_single_minigame := (active_page == "minigame" and target_id != "batch-minigames")
	var is_rpk_quickgame := QUICKGAME_RPK_IDS.has(target_id)
	refresh_runtime_module_banner()
	if _audit_pkg_btn != null:
		_audit_pkg_btn.visible = (active_page == "minigame")
	if _open_devtools_btn != null:
		_open_devtools_btn.visible = (is_single_minigame or target_id == "ohos")

	if active_page == "minigame":
		var is_batch := (target_id == "batch-minigames")
		_set_form_row_visible(_mg_batch_scope_row, is_batch)
		_set_form_row_visible(_mg_appid_row, not is_batch)
		_set_form_row_visible(_mg_package_row, is_rpk_quickgame)
		_set_form_row_visible(_mg_orientation_row, not is_batch)
		_set_form_row_visible(_mg_version_row, not is_batch)
		_set_form_row_visible(_mg_out_row, not is_batch)
		_set_form_row_visible(_mg_devtools_row, not is_batch)
		if _mg_rpk_sign_card != null:
			_mg_rpk_sign_card.visible = is_rpk_quickgame
		if _mg_spec_summary_label != null:
			_mg_spec_summary_label.text = String(spec.get("meta", ""))
		if _mg_appid_edit != null and not is_batch:
			_mg_appid_edit.placeholder_text = String(spec.get("appid_hint", "填写当前平台 AppID"))
		if _mg_out_edit != null and not is_batch:
			_mg_out_edit.placeholder_text = "默认 %s（留空自动按平台规范目录输出）" % String(spec.get("default_out", "build"))

	if _primary_action_btn != null:
		_primary_action_btn.text = _loc_item_field(spec, "cta", "cta")
	if _secondary_action_btn != null:
		if target_id == "engine-trim":
			_secondary_action_btn.visible = true
			_secondary_action_btn.text = I18n.t("运行静态防裁坏体检", "Run Trim Compatibility Scan")
		elif target_id == "asset-bundles":
			_secondary_action_btn.visible = true
			_secondary_action_btn.text = I18n.t("运行分包合规体检", "Audit Asset Bundles")
		elif is_single_minigame:
			_secondary_action_btn.visible = true
			_secondary_action_btn.text = I18n.t("一键全量导出 13 大平台", "Export All 13 Mini-Games")
		else:
			_secondary_action_btn.visible = false
	if _footer_status_label != null:
		_footer_status_label.text = I18n.t("就绪 · 当前目标：%s", "Ready · Target: %s") % _loc_item_field(spec, "tree_label", "tree")


func _on_any_profile_option_selected(index: int) -> void:
	if _syncing_profile:
		return
	_sync_binding_profile_controls(index)


func _sync_binding_profile_controls(index: int) -> void:
	_syncing_profile = true
	var clamped := clampi(index, 0, 1)
	for opt in [_profile_option, _win_profile_option, _android_profile_option, _ios_profile_option, _hotupdate_profile_option]:
		if opt != null and opt.selected != clamped:
			opt.select(clamped)
	_syncing_profile = false


func _get_active_binding_profile() -> String:
	if _profile_option != null and _profile_option.selected == 1:
		return "speed"
	return "compact"


func _on_mg_pck_mode_selected(index: int) -> void:
	_set_form_row_visible(_mg_remote_url_row, index == 1)
	_shared_remote_mode_active = (index == 1)
	_flush_active_minigame_form_to_memory()


func _on_mg_rpk_sign_mode_selected(index: int) -> void:
	_update_rpk_release_rows_visibility(index == 1)
	_refresh_quickgame_cert_status_label()
	_flush_active_minigame_form_to_memory()


func _set_log_drawer_open(open: bool) -> void:
	_log_drawer_open = open
	if _log_drawer != null:
		_log_drawer.visible = open
	if _clear_log_btn != null:
		_clear_log_btn.visible = open
	if _toggle_log_btn != null:
		_toggle_log_btn.text = "收起日志 ▾" if open else "构建日志 ▴"


func _on_toggle_log_pressed() -> void:
	_set_log_drawer_open(not _log_drawer_open)


func _on_clear_log_pressed() -> void:
	if _result_output != null:
		_result_output.text = ""


func _write_build_output(text: String, status_summary: String = "") -> void:
	_set_log_drawer_open(true)
	if _result_output != null:
		_result_output.text = text
	if not status_summary.is_empty() and _footer_status_label != null:
		_footer_status_label.text = status_summary


func build_export_profiles_dictionary() -> Dictionary:
	_flush_active_minigame_form_to_memory()
	var mg_copy := {}
	for pid in _minigame_profiles.keys():
		mg_copy[pid] = (_minigame_profiles[pid] as Dictionary).duplicate(true)
	return {
		"schema": EXPORT_PROFILES_SCHEMA,
		"selectedTargetId": _selected_target_id,
		"bindingProfile": _get_active_binding_profile(),
		"batchScope": "domestic-extended" if (_mg_batch_scope_option != null and _mg_batch_scope_option.selected == 1) else "all",
		"windows": {
			"outDir": _win_out_edit.text.strip_edges() if _win_out_edit != null else "",
			"protectRelease": _protect_win_check.button_pressed if _protect_win_check != null else true,
			"gdclassAot": _win_gdclass_aot_check.button_pressed if _win_gdclass_aot_check != null else false,
			"trimBindings": _win_trim_bindings_check.button_pressed if _win_trim_bindings_check != null else false
		},
		"macos": {
			"outDir": _macos_out_edit.text.strip_edges() if _macos_out_edit != null else "",
			"arch": "arm64" if (_macos_arch_option != null and _macos_arch_option.selected == 1) else ("x86_64" if (_macos_arch_option != null and _macos_arch_option.selected == 2) else "universal"),
			"appName": _macos_app_name_edit.text.strip_edges() if _macos_app_name_edit != null else ""
		},
		"linux": {
			"outDir": _linux_out_edit.text.strip_edges() if _linux_out_edit != null else "",
			"arch": "arm64" if (_linux_arch_option != null and _linux_arch_option.selected == 1) else "x86_64",
			"appName": _linux_app_name_edit.text.strip_edges() if _linux_app_name_edit != null else ""
		},
		"android": {
			"outDir": _android_out_edit.text.strip_edges() if _android_out_edit != null else "",
			"archs": "arm64,x86_64" if (_android_archs_option != null and _android_archs_option.selected == 1) else "arm64",
			"gdclassAot": _android_gdclass_aot_check.button_pressed if _android_gdclass_aot_check != null else false,
			"trimBindings": _android_trim_bindings_check.button_pressed if _android_trim_bindings_check != null else false
		},
		"ios": {
			"outDir": _ios_out_edit.text.strip_edges() if _ios_out_edit != null else ""
		},
		"ohos": {
			"bundleName": _ohos_bundle_edit.text.strip_edges() if _ohos_bundle_edit != null else "com.godottsx.game",
			"archs": "arm64-v8a,x86_64" if (_ohos_archs_option != null and _ohos_archs_option.selected == 1) else "arm64-v8a",
			"outDir": _ohos_out_edit.text.strip_edges() if _ohos_out_edit != null else "",
			"appGalleryStrict": _ohos_strict_check.button_pressed if _ohos_strict_check != null else true,
			"devtoolsPath": _ohos_devtools_edit.text.strip_edges() if _ohos_devtools_edit != null else ""
		},
		"webH5": {
			"channel": _web_h5_channel_id_from_index(_web_h5_channel_option.selected) if _web_h5_channel_option != null else "standard",
			"compression": _web_h5_compression_from_index(_web_h5_compression_option.selected) if _web_h5_compression_option != null else "br-gz",
			"scaleMode": _web_h5_scale_mode_from_index(_web_h5_scale_mode_option.selected) if _web_h5_scale_mode_option != null else "responsive",
			"orientation": _web_h5_orientation_from_index(_web_h5_orientation_option.selected) if _web_h5_orientation_option != null else "auto",
			"maxDpr": _web_h5_max_dpr_from_index(_web_h5_max_dpr_option.selected) if _web_h5_max_dpr_option != null else 2.0,
			"outDir": _web_h5_out_edit.text.strip_edges() if _web_h5_out_edit != null else "",
			"buildZip": _web_h5_zip_check.button_pressed if _web_h5_zip_check != null else false,
			"title": _web_h5_title_edit.text.strip_edges() if _web_h5_title_edit != null else ""
		},
		"hotupdate": {
			"version": _hotupdate_version_edit.text.strip_edges() if _hotupdate_version_edit != null else "1.0.1",
			"target": "windows" if (_hotupdate_target_option != null and _hotupdate_target_option.selected == 1) else ("all" if (_hotupdate_target_option != null and _hotupdate_target_option.selected == 2) else "minigame")
		},
		"minigames": mg_copy
	}


func save_export_profiles() -> Dictionary:
	if _export_profiles_path.is_empty():
		return {"ok": false, "error": "empty_export_profiles_path"}
	var doc := build_export_profiles_dictionary()
	var abs_path := ProjectSettings.globalize_path(_export_profiles_path) if _export_profiles_path.begins_with("res://") or _export_profiles_path.begins_with("user://") else _export_profiles_path
	DirAccess.make_dir_recursive_absolute(abs_path.get_base_dir())
	var f := FileAccess.open(_export_profiles_path, FileAccess.WRITE)
	if f == null:
		return {"ok": false, "error": "export_profiles_write_failed", "path": _export_profiles_path}
	f.store_string(JSON.stringify(doc, "\t") + "\n")
	return {"ok": true, "path": _export_profiles_path, "profiles": doc}


func load_export_profiles() -> bool:
	var restored := _load_export_profiles_if_exists()
	if restored.is_empty():
		return false
	select_target(restored)
	return true


func _load_export_profiles_if_exists() -> String:
	if _export_profiles_path.is_empty() or not FileAccess.file_exists(_export_profiles_path):
		return ""
	var f := FileAccess.open(_export_profiles_path, FileAccess.READ)
	if f == null:
		return ""
	var parsed: Variant = JSON.parse_string(f.get_as_text())
	if not (parsed is Dictionary):
		return ""
	var doc: Dictionary = parsed

	_sync_binding_profile_controls(1 if String(doc.get("bindingProfile", "compact")) == "speed" else 0)
	if _mg_batch_scope_option != null:
		_mg_batch_scope_option.select(1 if String(doc.get("batchScope", "all")) == "domestic-extended" else 0)

	if doc.get("windows") is Dictionary:
		var w: Dictionary = doc["windows"]
		if _win_out_edit != null:
			_win_out_edit.text = String(w.get("outDir", ""))
		if _protect_win_check != null and w.has("protectRelease"):
			_protect_win_check.set_pressed_no_signal(bool(w["protectRelease"]))
		if _win_gdclass_aot_check != null:
			_win_gdclass_aot_check.button_pressed = bool(w.get("gdclassAot", false))
		if _win_trim_bindings_check != null:
			_win_trim_bindings_check.button_pressed = bool(w.get("trimBindings", false))

	if doc.get("macos") is Dictionary:
		var mc: Dictionary = doc["macos"]
		if _macos_out_edit != null:
			_macos_out_edit.text = String(mc.get("outDir", ""))
		if _macos_app_name_edit != null:
			_macos_app_name_edit.text = String(mc.get("appName", ""))
		if _macos_arch_option != null:
			var ma := String(mc.get("arch", "universal"))
			_macos_arch_option.select(1 if ma == "arm64" else (2 if ma == "x86_64" else 0))

	if doc.get("linux") is Dictionary:
		var lx: Dictionary = doc["linux"]
		if _linux_out_edit != null:
			_linux_out_edit.text = String(lx.get("outDir", ""))
		if _linux_app_name_edit != null:
			_linux_app_name_edit.text = String(lx.get("appName", ""))
		if _linux_arch_option != null:
			var la := String(lx.get("arch", "x86_64"))
			_linux_arch_option.select(1 if la == "arm64" else 0)

	if doc.get("android") is Dictionary:
		var a: Dictionary = doc["android"]
		if _android_out_edit != null:
			_android_out_edit.text = String(a.get("outDir", ""))
		if _android_archs_option != null:
			_android_archs_option.select(1 if String(a.get("archs", "arm64")).contains("x86_64") else 0)
		if _android_gdclass_aot_check != null:
			_android_gdclass_aot_check.button_pressed = bool(a.get("gdclassAot", false))
		if _android_trim_bindings_check != null:
			_android_trim_bindings_check.button_pressed = bool(a.get("trimBindings", false))

	if doc.get("ios") is Dictionary:
		var io: Dictionary = doc["ios"]
		if _ios_out_edit != null:
			_ios_out_edit.text = String(io.get("outDir", ""))

	if doc.get("ohos") is Dictionary:
		var oh: Dictionary = doc["ohos"]
		if _ohos_bundle_edit != null and not String(oh.get("bundleName", "")).is_empty():
			_ohos_bundle_edit.text = String(oh["bundleName"])
		if _ohos_archs_option != null:
			_ohos_archs_option.select(1 if String(oh.get("archs", "arm64-v8a")).contains("x86_64") else 0)
		if _ohos_out_edit != null:
			_ohos_out_edit.text = String(oh.get("outDir", ""))
		if _ohos_strict_check != null:
			_ohos_strict_check.button_pressed = bool(oh.get("appGalleryStrict", true))
		if _ohos_devtools_edit != null:
			_ohos_devtools_edit.text = String(oh.get("devtoolsPath", ""))

	if doc.get("webH5") is Dictionary:
		var wh: Dictionary = doc["webH5"]
		if _web_h5_channel_option != null:
			var ch := String(wh.get("channel", "standard"))
			_web_h5_channel_option.select(1 if ch == "itch" else (2 if ch == "poki" else (3 if ch == "discord" else (4 if ch == "telegram" else 0))))
		if _web_h5_compression_option != null:
			var comp := String(wh.get("compression", "br-gz"))
			_web_h5_compression_option.select(1 if comp == "gz" else (2 if comp == "br" else (3 if comp == "none" else 0)))
		if _web_h5_max_dpr_option != null:
			var mdpr := float(wh.get("maxDpr", 2.0))
			_web_h5_max_dpr_option.select(1 if absf(mdpr - 1.5) < 0.05 else (2 if mdpr <= 1.05 else (3 if mdpr >= 2.8 else 0)))
		if _web_h5_scale_mode_option != null:
			var sm := String(wh.get("scaleMode", "responsive"))
			_web_h5_scale_mode_option.select(1 if sm == "fit-landscape" else (2 if sm == "fit-portrait" else 0))
		if _web_h5_orientation_option != null:
			var ori := String(wh.get("orientation", "auto"))
			_web_h5_orientation_option.select(1 if ori == "landscape" else (2 if ori == "portrait" else 0))
		if _web_h5_title_edit != null:
			_web_h5_title_edit.text = String(wh.get("title", ""))
		if _web_h5_out_edit != null:
			_web_h5_out_edit.text = String(wh.get("outDir", ""))
		if _web_h5_zip_check != null:
			_web_h5_zip_check.button_pressed = bool(wh.get("buildZip", false))

	if doc.get("hotupdate") is Dictionary:
		var hu: Dictionary = doc["hotupdate"]
		if _hotupdate_version_edit != null and not String(hu.get("version", "")).is_empty():
			_hotupdate_version_edit.text = String(hu["version"])
		if _hotupdate_target_option != null:
			var hut := String(hu.get("target", "minigame"))
			_hotupdate_target_option.select(1 if hut == "windows" else (2 if hut == "all" else 0))

	if doc.get("minigames") is Dictionary:
		var mgs: Dictionary = doc["minigames"]
		for pid in _minigame_profiles.keys():
			if mgs.get(pid) is Dictionary:
				var base_p: Dictionary = _create_empty_minigame_profile()
				var loaded_p: Dictionary = mgs[pid]
				for k in base_p.keys():
					if loaded_p.has(k):
						base_p[k] = loaded_p[k]
				_minigame_profiles[pid] = base_p

	var saved_tid := String(doc.get("selectedTargetId", "windows"))
	return saved_tid if _target_specs_by_id.has(saved_tid) else "windows"


func _on_save_profiles_pressed() -> void:
	var res := save_export_profiles()
	_write_build_output(JSON.stringify(res, "\t"), "已保存全平台导出配置 (.godottsx/export-profiles.json)")


func _resolve_active_output_directory() -> String:
	_flush_active_minigame_form_to_memory()
	var project_dir := ProjectSettings.globalize_path("res://").strip_edges().trim_suffix("/").trim_suffix("\\")
	var custom_rel := ""
	match _selected_target_id:
		"windows":
			if _win_out_edit != null:
				custom_rel = _win_out_edit.text.strip_edges()
		"android":
			if _android_out_edit != null:
				custom_rel = _android_out_edit.text.strip_edges()
		"ios":
			if _ios_out_edit != null:
				custom_rel = _ios_out_edit.text.strip_edges()
		"ohos":
			if _ohos_out_edit != null:
				custom_rel = _ohos_out_edit.text.strip_edges()
		"web-h5":
			if _web_h5_out_edit != null:
				custom_rel = _web_h5_out_edit.text.strip_edges()
		"asset-bundles":
			if _bundle_out_edit != null:
				custom_rel = _bundle_out_edit.text.strip_edges()
		"batch-minigames", "hotupdate", "engine-trim":
			custom_rel = ""
		_:
			if _mg_out_edit != null:
				custom_rel = _mg_out_edit.text.strip_edges()
	if not custom_rel.is_empty():
		if custom_rel.is_absolute_path():
			return custom_rel
		return project_dir.path_join(custom_rel)
	var spec: Dictionary = _target_specs_by_id.get(_selected_target_id, {})
	var def_rel := String(spec.get("default_out", "build"))
	if def_rel == "." or def_rel.is_empty():
		return project_dir
	return project_dir.path_join(def_rel)


func _on_open_output_dir_pressed() -> void:
	var target_dir := _resolve_active_output_directory()
	var project_dir := ProjectSettings.globalize_path("res://").strip_edges().trim_suffix("/").trim_suffix("\\")
	var open_dir := target_dir
	if not DirAccess.dir_exists_absolute(open_dir):
		var parent_dir := open_dir.get_base_dir()
		if DirAccess.dir_exists_absolute(parent_dir):
			open_dir = parent_dir
		else:
			open_dir = project_dir
	OS.shell_open(open_dir)


func _on_popout_window_pressed() -> void:
	if _popout_callback.is_valid():
		_popout_callback.call(_selected_target_id)


func resolve_required_runtime_module_for_target(target_id: String) -> Dictionary:
	var tid := target_id.strip_edges().to_lower()
	if tid == "windows":
		return {
			"id": "windows",
			"label": "Windows x64 V8",
			"sentinel": "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"
		}
	if tid == "macos":
		return {
			"id": "macos",
			"label": "macOS Universal JSC",
			"sentinel": "res://addons/godottsx_runtime/bin/macos/release/libgodottsx_runtime.dylib"
		}
	if tid == "linux":
		return {
			"id": "linux",
			"label": "Linux x64 QuickJS-ng",
			"sentinel": "res://addons/godottsx_runtime/bin/linux/release/libgodottsx_runtime.so"
		}
	if tid == "android":
		return {
			"id": "android",
			"label": "Android ARM64 / x64 V8",
			"sentinel": "res://addons/godottsx_runtime/bin/android/release/arm64/libgodottsx_runtime.so"
		}
	if tid == "web-h5" or tid == "batch-minigames" or tid == "all" or tid == "domestic-extended" or get_supported_minigame_platform_ids().has(tid):
		return {
			"id": "web",
			"label": "Web / 小游戏 Wasm",
			"sentinel": "res://addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm"
		}
	return {}


func refresh_runtime_module_banner() -> void:
	if _runtime_module_banner == null:
		return
	var req := resolve_required_runtime_module_for_target(_selected_target_id)
	if req.is_empty():
		_missing_runtime_module_id = ""
		_runtime_module_banner.visible = false
		return
	var sentinel := String(req.get("sentinel", ""))
	var abs_sentinel := ProjectSettings.globalize_path(sentinel)
	if (not abs_sentinel.is_empty() and FileAccess.file_exists(abs_sentinel)) or FileAccess.file_exists(sentinel):
		_missing_runtime_module_id = ""
		_runtime_module_banner.visible = false
		return
	_missing_runtime_module_id = String(req.get("id", ""))
	if _runtime_module_banner_lbl != null:
		_runtime_module_banner_lbl.text = I18n.t(
			"当前工程尚未安装 %s 导出运行库模块（按需下载并自动缓存，装完即可导出）。",
			"Export runtime module '%s' is not installed in this project yet (downloads on demand and caches locally)."
		) % String(req.get("label", _missing_runtime_module_id))
	if _runtime_module_install_btn != null:
		_runtime_module_install_btn.text = I18n.t("一键安装 %s 模块", "Install %s Module") % _missing_runtime_module_id
		_runtime_module_install_btn.disabled = false
	_runtime_module_banner.visible = true


func _on_open_installer_from_export_pressed() -> void:
	if _installer_callback.is_valid():
		_installer_callback.call()


func _on_install_missing_runtime_module_pressed() -> void:
	if _missing_runtime_module_id.is_empty():
		return
	var mod_id := _missing_runtime_module_id
	if _runtime_module_install_btn != null:
		_runtime_module_install_btn.disabled = true
		_runtime_module_install_btn.text = "正在安装 %s..." % mod_id
	_write_build_output("正在按需安装 %s 平台运行时模块..." % mod_id, "正在安装 %s 模块..." % mod_id)
	var args := ["install-runtime", "--from-editor", "--platforms", mod_id, "--binaries-only"]
	if _async_cli_runner_callback.is_valid():
		_async_cli_runner_callback.call(args, Callable(self, "_on_missing_runtime_module_installed").bind(mod_id))
	elif _cli_runner_callback.is_valid():
		var res: Dictionary = _cli_runner_callback.call(args)
		_on_missing_runtime_module_installed(res, mod_id)
	else:
		_write_build_output("当前未找到本地 CLI，正在打开 GodotTSX 安装向导...", "请通过安装向导完成安装")
		refresh_runtime_module_banner()
		_on_open_installer_from_export_pressed()


func _on_missing_runtime_module_installed(res: Dictionary, mod_id: String) -> void:
	if bool(res.get("ok", false)):
		_write_build_output("平台运行时模块 %s 安装完成！\n%s" % [mod_id, JSON.stringify(res, "\t")], "%s 运行库已就绪" % mod_id)
	else:
		_write_build_output("平台运行时模块 %s 安装失败：\n%s" % [mod_id, JSON.stringify(res, "\t")], "%s 运行库安装失败" % mod_id)
	refresh_runtime_module_banner()


func build_open_devtools_cli_args(platform_override: String = "") -> Array:
	_flush_active_minigame_form_to_memory()
	var target := platform_override.strip_edges()
	if target.is_empty():
		target = "ohos" if _selected_target_id == "ohos" else get_selected_minigame_platform_id()
	var cli_args: Array = ["open-devtools", "--platform", target]
	if target == "ohos":
		if _ohos_out_edit != null and not _ohos_out_edit.text.strip_edges().is_empty():
			cli_args.append("--target-dir")
			cli_args.append(_ohos_out_edit.text.strip_edges())
		if _ohos_devtools_edit != null and not _ohos_devtools_edit.text.strip_edges().is_empty():
			cli_args.append("--ide")
			cli_args.append(_ohos_devtools_edit.text.strip_edges())
	elif _minigame_profiles.has(target):
		var prof: Dictionary = _minigame_profiles[target]
		var custom_out := String(prof.get("outDir", "")).strip_edges()
		var custom_ide := String(prof.get("devtoolsPath", "")).strip_edges()
		if not custom_out.is_empty():
			cli_args.append("--target-dir")
			cli_args.append(custom_out)
		if not custom_ide.is_empty():
			cli_args.append("--ide")
			cli_args.append(custom_ide)
	return cli_args


func build_audit_minigame_cli_args(platform_override: String = "") -> Array:
	_flush_active_minigame_form_to_memory()
	var target := platform_override.strip_edges()
	if target.is_empty():
		target = _selected_minigame_id if _selected_target_id == "batch-minigames" else get_selected_minigame_platform_id()
	if target == "all" or target == "domestic-extended" or target.is_empty():
		target = "wechat"
	var cli_args: Array = ["audit-minigame", "--platform", target]
	if _minigame_profiles.has(target):
		var custom_out := String((_minigame_profiles[target] as Dictionary).get("outDir", "")).strip_edges()
		if not custom_out.is_empty():
			cli_args.append("--out")
			cli_args.append(custom_out)
	return cli_args


func _on_open_devtools_pressed() -> void:
	save_export_profiles()
	var cli_args := build_open_devtools_cli_args()
	_dispatch_export_cli(
		cli_args,
		"正在寻址并拉起官方开发者工具...",
		"npm run godottsx -- " + " ".join(PackedStringArray(cli_args)) + " --project ."
	)


func _on_audit_minigame_pressed() -> void:
	var cli_args := build_audit_minigame_cli_args()
	_dispatch_export_cli(
		cli_args,
		"正在扫描 4MB/30MB 包体配额、解包分析 .pck 大文件并校验移动端 ETC2/ASTC 贴图防黑块合规性...",
		"npm run godottsx -- " + " ".join(PackedStringArray(cli_args)) + " --project ."
	)


func _on_generate_quickgame_cert_pressed() -> void:
	_flush_active_minigame_form_to_memory()
	var cn := "GodotTSX QuickGame Release"
	if _mg_package_edit != null and not _mg_package_edit.text.strip_edges().is_empty():
		cn = _mg_package_edit.text.strip_edges()
	var cli_args: Array = ["quickgame-cert", "--cn", cn]
	_dispatch_export_cli(
		cli_args,
		"正在生成 25 年期 RSA-2048 X.509 快游戏正式版签名证书 (.godottsx/quickgame-sign/release/)...",
		"npm run godottsx -- quickgame-cert --project ."
	)


func _on_secondary_action_pressed() -> void:
	if _selected_target_id == "engine-trim":
		_on_scan_conflicts_pressed()
	elif _selected_target_id == "asset-bundles":
		_on_audit_asset_bundles_pressed()
	else:
		_on_export_all_minigames_pressed()


func _on_primary_action_pressed() -> void:
	if Engine.is_editor_hint():
		save_export_profiles()
	match _selected_target_id:
		"windows":
			_on_export_protected_windows_pressed()
		"macos":
			_on_export_macos_pressed()
		"linux":
			_on_export_linux_pressed()
		"android":
			_on_export_android_pressed()
		"ios":
			_on_prepare_ios_pressed()
		"ohos":
			_on_prepare_ohos_pressed()
		"web-h5":
			_on_export_web_h5_pressed()
		"batch-minigames":
			save_export_profiles()
			var batch_target := "domestic-extended" if (_mg_batch_scope_option != null and _mg_batch_scope_option.selected == 1) else "all"
			var cli_args := build_minigame_export_cli_args(batch_target)
			if not cli_args.has("--use-saved-profile"):
				cli_args.append("--use-saved-profile")
			_dispatch_export_cli(
				cli_args,
				"正在后台一键批量构建小游戏与快游戏矩阵 (" + batch_target + ")...",
				"npm run godottsx -- " + " ".join(PackedStringArray(cli_args)) + " --project ."
			)
		"hotupdate":
			_on_build_hotupdate_pressed()
		"asset-bundles":
			_on_build_asset_bundles_pressed()
		"engine-trim":
			_on_generate_custom_py_pressed()
		_:
			_selected_minigame_id = _selected_target_id
			_sync_hidden_minigame_option(_selected_minigame_id)
			_on_export_selected_minigame_pressed()


func _preset_id_from_index(idx: int) -> String:
	match idx:
		1:
			return "2d-standard"
		2:
			return "2d-ultra"
	return "full-3d"


func _on_preset_selected(index: int) -> void:
	var preset_id := _preset_id_from_index(index)
	var preset: Dictionary = TRIM_PRESET_MAP.get(preset_id, TRIM_PRESET_MAP["full-3d"])
	for mod_id in _module_checks.keys():
		var cb: CheckBox = _module_checks[mod_id]
		cb.set_pressed_no_signal(bool(preset.get(mod_id, false)))
	_update_estimate_label()


func _on_module_toggled(_pressed: bool) -> void:
	_update_estimate_label()


func build_trim_config_dictionary() -> Dictionary:
	var modules := {}
	for mod_id in _module_checks.keys():
		var cb: CheckBox = _module_checks[mod_id]
		modules[mod_id] = cb.button_pressed
	return {
		"schema": "godottsx-trim-config-v1",
		"preset": _preset_id_from_index(_preset_option.selected),
		"bindingProfile": _get_active_binding_profile(),
		"modules": modules
	}


func _update_estimate_label() -> void:
	var brotli_kb := 4960
	var full_mods: Dictionary = TRIM_PRESET_MAP["full-3d"]
	for mod_id in _module_checks.keys():
		var cb: CheckBox = _module_checks[mod_id]
		var enabled := cb.button_pressed
		var in_full := bool(full_mods.get(mod_id, false))
		var delta := int(TRIM_SAVINGS_BROTLI_KB.get(mod_id, 0))
		if in_full and not enabled:
			brotli_kb -= delta
		elif not in_full and enabled:
			brotli_kb += delta
	brotli_kb = max(1650, brotli_kb)
	if _estimate_label != null:
		_estimate_label.text = "预估 .wasm.br: ~%.2f MB (%d KB)" % [float(brotli_kb) / 1024.0, brotli_kb]


func _load_trim_config_if_exists() -> void:
	if not FileAccess.file_exists(_trim_config_path):
		return
	var f := FileAccess.open(_trim_config_path, FileAccess.READ)
	if f == null:
		return
	var parsed: Variant = JSON.parse_string(f.get_as_text())
	if not (parsed is Dictionary):
		return
	var cfg: Dictionary = parsed
	var preset := String(cfg.get("preset", "full-3d"))
	if preset == "2d-standard":
		_preset_option.select(1)
	elif preset == "2d-ultra":
		_preset_option.select(2)
	else:
		_preset_option.select(0)
	_sync_binding_profile_controls(1 if String(cfg.get("bindingProfile", "compact")) == "speed" else 0)
	if cfg.get("modules") is Dictionary:
		var mods: Dictionary = cfg["modules"]
		for mod_id in _module_checks.keys():
			if mods.has(mod_id):
				var cb: CheckBox = _module_checks[mod_id]
				cb.set_pressed_no_signal(bool(mods[mod_id]))


func save_trim_config() -> Dictionary:
	var cfg := build_trim_config_dictionary()
	var f := FileAccess.open(_trim_config_path, FileAccess.WRITE)
	if f == null:
		return {"ok": false, "error": "trim_config_write_failed"}
	f.store_string(JSON.stringify(cfg, "\t") + "\n")
	return {"ok": true, "path": _trim_config_path, "config": cfg}


func _on_save_trim_pressed() -> void:
	var res := save_trim_config()
	_write_build_output(JSON.stringify(res, "\t"), "已保存 godottsx.trim.json")


func _on_scan_conflicts_pressed() -> void:
	save_trim_config()
	_dispatch_export_cli(
		["trim-scan"],
		"正在后台执行静态防裁坏体检...",
		"npm run godottsx -- trim-scan --project ."
	)


func _on_generate_custom_py_pressed() -> void:
	save_trim_config()
	_dispatch_export_cli(
		["trim-generate-custom-py"],
		"正在后台生成 SCons custom.py...",
		"npm run godottsx -- trim-generate-custom-py --project ."
	)


func _format_cli_result_diagnostics(res: Variant) -> String:
	if not (res is Dictionary):
		return JSON.stringify(res, "\t")
	var dict: Dictionary = res
	var cmd := String(dict.get("command", ""))

	if cmd == "audit-minigame" and dict.has("formattedSummary"):
		return String(dict["formattedSummary"]) + "\n\n" + JSON.stringify(res, "\t")

	if cmd == "quickgame-cert":
		_refresh_quickgame_cert_status_label()
		var header := "=== 快游戏正式版 RSA-2048 X.509 签名证书已就绪 ===\n证书路径: %s\n私钥路径: %s\nSHA-256 指纹: %s\n有效期至: %s\n\n" % [
			String(dict.get("certPath", "")),
			String(dict.get("keyPath", "")),
			String(dict.get("fingerprintSha256", "")),
			String(dict.get("validTo", ""))
		]
		return header + JSON.stringify(res, "\t")

	if cmd == "open-devtools" and dict.has("message"):
		return String(dict["message"]) + "\n\n" + JSON.stringify(res, "\t")

	if cmd != "hotupdate-build" or not (dict.get("outputs") is Dictionary):
		return JSON.stringify(res, "\t")
	var outputs: Dictionary = dict["outputs"]
	if not (outputs.get("minigame") is Dictionary):
		return JSON.stringify(res, "\t")
	var mg: Dictionary = outputs["minigame"]
	var lines := PackedStringArray()
	lines.append("=== 全量双核热更包 (.jse) 构建与性能悬崖体检报告 ===")
	lines.append("版本: %s | 全量包: %d B | 增量业务包 (logic.jse): %d B | 生态缓存包 (vendor.jse): %d B" % [
		String(dict.get("version", "")),
		int(mg.get("jseBytes", 0)),
		int(mg.get("logicBytes", 0)),
		int(mg.get("vendorBytes", 0)),
	])
	if mg.get("hotspotDiagnostics") is Dictionary:
		var diag: Dictionary = mg["hotspotDiagnostics"]
		var accel: Array = diag.get("acceleratedHotspots", []) if diag.get("acceleratedHotspots") is Array else []
		var warns: Array = diag.get("fallbackWarnings", []) if diag.get("fallbackWarnings") is Array else []
		lines.append("[Tier-2 寄存器/SIMD 已加速热点]: %d 项" % accel.size())
		for item in accel:
			if item is Dictionary:
				lines.append("  [FAST] %s (%s:%d, %d 条指令)" % [
					String(item.get("symbol", "")),
					String(item.get("file", "")),
					int(item.get("line", 1)),
					int(item.get("instCount", 0)),
				])
		if warns.size() > 0:
			lines.append("[性能悬崖回退预警]: %d 项 (已安全回退至 QuickJS 字节码)" % warns.size())
			for w in warns:
				if w is Dictionary:
					lines.append("  [WARN] %s (%s:%d:%d) -> %s" % [
						String(w.get("symbol", "")),
						String(w.get("file", "")),
						int(w.get("line", 1)),
						int(w.get("column", 1)),
						String(w.get("reason", "")),
					])
	lines.append("")
	lines.append(JSON.stringify(res, "\t"))
	return "\n".join(lines)


func _on_async_trim_result(res: Variant) -> void:
	var ok := true
	if res is Dictionary:
		ok = bool((res as Dictionary).get("ok", true))
	_write_build_output(
		_format_cli_result_diagnostics(res),
		"任务已完成" if ok else "任务结束（请查看日志详情）"
	)


func _on_protect_win_toggled(pressed: bool) -> void:
	ProjectSettings.set_setting("godottsx/security/protect_windows_release", pressed)
	if Engine.is_editor_hint():
		ProjectSettings.save()


func build_windows_export_cli_args() -> Array:
	var cli_args: Array = ["export-windows", "--profile", _get_active_binding_profile()]
	if _win_out_edit != null and not _win_out_edit.text.strip_edges().is_empty():
		cli_args.append("--out")
		cli_args.append(_win_out_edit.text.strip_edges())
	if _win_gdclass_aot_check != null and _win_gdclass_aot_check.button_pressed:
		cli_args.append("--gdclass-aot")
	if _win_trim_bindings_check != null and _win_trim_bindings_check.button_pressed:
		cli_args.append("--trim-bindings")
	return cli_args


func build_android_export_cli_args() -> Array:
	var cli_args: Array = ["export-android", "--profile", _get_active_binding_profile()]
	if _android_archs_option != null and _android_archs_option.selected == 1:
		cli_args.append("--archs")
		cli_args.append("arm64,x86_64")
	if _android_out_edit != null and not _android_out_edit.text.strip_edges().is_empty():
		cli_args.append("--out")
		cli_args.append(_android_out_edit.text.strip_edges())
	if _android_gdclass_aot_check != null and _android_gdclass_aot_check.button_pressed:
		cli_args.append("--gdclass-aot")
	if _android_trim_bindings_check != null and _android_trim_bindings_check.button_pressed:
		cli_args.append("--trim-bindings")
	return cli_args


func build_ios_export_cli_args() -> Array:
	var cli_args: Array = ["prepare-ios", "--profile", _get_active_binding_profile()]
	if _ios_out_edit != null and not _ios_out_edit.text.strip_edges().is_empty():
		cli_args.append("--out")
		cli_args.append(_ios_out_edit.text.strip_edges())
	return cli_args


func build_hotupdate_cli_args() -> Array:
	var target := "minigame"
	if _hotupdate_target_option != null:
		if _hotupdate_target_option.selected == 1:
			target = "windows"
		elif _hotupdate_target_option.selected == 2:
			target = "all"
	var cli_args: Array = ["hotupdate-build", "--target", target, "--profile", _get_active_binding_profile()]
	if _hotupdate_version_edit != null:
		var ver := _hotupdate_version_edit.text.strip_edges()
		if not ver.is_empty() and ver != "1.0.1":
			cli_args.append("--version")
			cli_args.append(ver)
	return cli_args


func build_asset_bundles_cli_args() -> Array:
	var platforms: PackedStringArray = PackedStringArray(["all", "minigame", "web-h5", "android", "ios", "windows"])
	var comps: PackedStringArray = PackedStringArray(["none", "br-gz", "br", "gz"])
	var plat_idx := _bundle_platform_option.selected if _bundle_platform_option != null else 0
	var comp_idx := _bundle_compression_option.selected if _bundle_compression_option != null else 0
	var platform: String = platforms[clampi(plat_idx, 0, platforms.size() - 1)]
	var compression: String = comps[clampi(comp_idx, 0, comps.size() - 1)]
	var cli_args: Array = ["bundles-build", "--platform", platform, "--compression", compression]
	if _bundle_version_edit != null and not _bundle_version_edit.text.strip_edges().is_empty():
		cli_args.append("--version")
		cli_args.append(_bundle_version_edit.text.strip_edges())
	if _bundle_out_edit != null and not _bundle_out_edit.text.strip_edges().is_empty():
		cli_args.append("--out")
		cli_args.append(_bundle_out_edit.text.strip_edges())
	if _bundle_sign_check != null and _bundle_sign_check.button_pressed:
		cli_args.append("--sign")
	return cli_args


func _on_init_asset_bundles_pressed() -> void:
	var cli_args: Array = ["bundles-init"]
	_dispatch_export_cli(
		cli_args,
		"正在生成默认资源分包配置 godottsx.bundles.json...",
		"npm run godottsx -- bundles-init --project ."
	)


func _on_build_asset_bundles_pressed() -> void:
	var cli_args := build_asset_bundles_cli_args()
	_dispatch_export_cli(
		cli_args,
		"正在扫描依赖图、自动抽取共享包并编译确定性 Godot 4 PCK v3 资源分包...",
		"npm run godottsx -- " + " ".join(PackedStringArray(cli_args)) + " --project ."
	)


func _on_audit_asset_bundles_pressed() -> void:
	var cli_args: Array = ["bundles-audit"]
	if _bundle_out_edit != null and not _bundle_out_edit.text.strip_edges().is_empty():
		cli_args.append("--catalog")
		cli_args.append(_bundle_out_edit.text.strip_edges().path_join("asset-bundles.catalog.json"))
	_dispatch_export_cli(
		cli_args,
		"正在校验资源分包目录的循环依赖、重复资源、uid_cache 隔离、SHA-256 与 Ed25519 签名...",
		"npm run godottsx -- " + " ".join(PackedStringArray(cli_args)) + " --project ."
	)


func _on_export_protected_windows_pressed() -> void:
	var cli_args := build_windows_export_cli_args()
	_dispatch_export_cli(
		cli_args,
		"正在后台编译 V8 字节码、加密 .jse 并导出加固版 Windows 游戏包...",
		"npm run godottsx -- " + " ".join(PackedStringArray(cli_args)) + " --project ."
	)


func _on_build_hotupdate_pressed() -> void:
	var cli_args := build_hotupdate_cli_args()
	if _async_cli_runner_callback.is_valid():
		_write_build_output("正在后台构建全量业务与小游戏双核加密热更包 (.jse)...", "构建进行中...")
		_async_cli_runner_callback.call(cli_args, Callable(self, "_on_async_trim_result"))
	elif _cli_runner_callback.is_valid():
		var res: Variant = _cli_runner_callback.call(cli_args)
		_write_build_output(_format_cli_result_diagnostics(res), "热更补丁包构建完成")
	else:
		_write_build_output(
			"CLI 未连接；请运行: npm run godottsx -- " + " ".join(PackedStringArray(cli_args)) + " --project .",
			"等待 CLI 执行"
		)


func get_supported_minigame_platform_ids() -> PackedStringArray:
	var ids := PackedStringArray()
	for entry in MINIGAME_PLATFORM_OPTIONS:
		var id := String((entry as Dictionary).get("id", ""))
		if id != "all" and id != "domestic-extended":
			ids.append(id)
	return ids


func get_selected_minigame_platform_id() -> String:
	if _selected_target_id == "batch-minigames":
		if _mg_batch_scope_option != null and _mg_batch_scope_option.selected == 1:
			return "domestic-extended"
		return "all"
	if not _selected_minigame_id.is_empty():
		return _selected_minigame_id
	return "qq"


func set_minigame_platform_profile_field(platform_id: String, field_name: String, value: Variant) -> bool:
	var pid := platform_id.strip_edges().to_lower()
	if not _minigame_profiles.has(pid):
		return false
	_flush_active_minigame_form_to_memory()
	var prof: Dictionary = _minigame_profiles[pid]
	prof[field_name] = value
	_minigame_profiles[pid] = prof
	if _active_minigame_form_id == pid:
		_load_minigame_profile_into_form(pid)
	return true


func get_minigame_platform_profile(platform_id: String) -> Dictionary:
	_flush_active_minigame_form_to_memory()
	var pid := platform_id.strip_edges().to_lower()
	if _minigame_profiles.has(pid):
		return (_minigame_profiles[pid] as Dictionary).duplicate(true)
	return {}


func get_minigame_remote_url() -> String:
	if _minigame_remote_url_edit == null:
		return ""
	if _mg_pck_mode_option != null and _mg_pck_mode_option.selected == 0:
		return ""
	return _minigame_remote_url_edit.text.strip_edges()


func set_minigame_remote_url(url: String) -> void:
	var clean := url.strip_edges()
	_shared_remote_url_override = clean
	_shared_remote_mode_active = not clean.is_empty()
	if _minigame_remote_url_edit != null:
		_minigame_remote_url_edit.text = clean
	if _mg_pck_mode_option != null:
		var next_mode := 0 if clean.is_empty() else 1
		_mg_pck_mode_option.select(next_mode)
		_set_form_row_visible(_mg_remote_url_row, next_mode == 1)
	for pid in _minigame_profiles.keys():
		var prof: Dictionary = _minigame_profiles[pid]
		prof["pckMode"] = "local" if clean.is_empty() else "remote"
		prof["remoteUrl"] = clean
		_minigame_profiles[pid] = prof


func build_minigame_export_cli_args(platform_override: String = "") -> Array:
	_flush_active_minigame_form_to_memory()
	var target := platform_override.strip_edges()
	if target.is_empty():
		target = get_selected_minigame_platform_id()
	var cli_args: Array = ["export-minigame", "--platform", target]

	var prof: Dictionary = _minigame_profiles.get(target, {}) if _minigame_profiles.has(target) else {}
	var remote_url := ""
	if not prof.is_empty():
		if String(prof.get("pckMode", "local")) == "remote":
			remote_url = String(prof.get("remoteUrl", "")).strip_edges()
	else:
		remote_url = get_minigame_remote_url()

	if not remote_url.is_empty():
		cli_args.append("--remote-url")
		cli_args.append(remote_url)

	if not prof.is_empty():
		var app_id := String(prof.get("appId", "")).strip_edges()
		if not app_id.is_empty():
			cli_args.append("--app-id")
			cli_args.append(app_id)
		var pkg_name := String(prof.get("packageName", "")).strip_edges()
		if QUICKGAME_RPK_IDS.has(target) and not pkg_name.is_empty():
			cli_args.append("--package-name")
			cli_args.append(pkg_name)
		var orient := String(prof.get("orientation", "landscape")).strip_edges()
		if orient == "portrait":
			cli_args.append("--orientation")
			cli_args.append("portrait")
		var ver_name := String(prof.get("versionName", "1.0.0")).strip_edges()
		if not ver_name.is_empty() and ver_name != "1.0.0":
			cli_args.append("--version-name")
			cli_args.append(ver_name)
		var ver_code := int(prof.get("versionCode", 1))
		if ver_code > 1:
			cli_args.append("--version-code")
			cli_args.append(str(ver_code))
		if QUICKGAME_RPK_IDS.has(target) and String(prof.get("signingMode", "debug")) == "release":
			cli_args.append("--rpk-sign")
			cli_args.append("release")
			var rcert := String(prof.get("releaseCertPath", "")).strip_edges()
			var rkey := String(prof.get("releaseKeyPath", "")).strip_edges()
			if not rcert.is_empty():
				cli_args.append("--rpk-cert")
				cli_args.append(rcert)
			if not rkey.is_empty():
				cli_args.append("--rpk-key")
				cli_args.append(rkey)
		var custom_out := String(prof.get("outDir", "")).strip_edges()
		if not custom_out.is_empty():
			cli_args.append("--out")
			cli_args.append(custom_out)

	return cli_args


func build_ohos_export_cli_args() -> Array:
	var bundle_name := "com.godottsx.game"
	if _ohos_bundle_edit != null and not _ohos_bundle_edit.text.strip_edges().is_empty():
		bundle_name = _ohos_bundle_edit.text.strip_edges()
	var cli_args: Array = ["prepare-ohos", "--bundle-name", bundle_name]
	if _ohos_archs_option != null and _ohos_archs_option.selected == 1:
		cli_args.append("--archs")
		cli_args.append("arm64-v8a,x86_64")
	if _ohos_out_edit != null and not _ohos_out_edit.text.strip_edges().is_empty():
		cli_args.append("--out")
		cli_args.append(_ohos_out_edit.text.strip_edges())
	if _ohos_strict_check != null and not _ohos_strict_check.button_pressed:
		cli_args.append("--no-appgallery-strict")
	return cli_args


func _dispatch_export_cli(cli_args: Array, progress_text: String, fallback_hint: String) -> void:
	if _async_cli_runner_callback.is_valid():
		_write_build_output(progress_text, "后台执行进行中...")
		_async_cli_runner_callback.call(cli_args, Callable(self, "_on_async_trim_result"))
	elif _cli_runner_callback.is_valid():
		var res: Variant = _cli_runner_callback.call(cli_args)
		_write_build_output(_format_cli_result_diagnostics(res), "任务已完成")
	else:
		_write_build_output("CLI 未连接；请运行: " + fallback_hint, "等待 CLI 执行")


func _on_export_selected_minigame_pressed() -> void:
	var target := get_selected_minigame_platform_id()
	var cli_args := build_minigame_export_cli_args(target)
	_dispatch_export_cli(
		cli_args,
		"正在后台构建国内小游戏 / 快游戏包 (" + target + ")...",
		"npm run godottsx -- " + " ".join(PackedStringArray(cli_args)) + " --project ."
	)


func _on_export_all_minigames_pressed() -> void:
	var cli_args := build_minigame_export_cli_args("all")
	_dispatch_export_cli(
		cli_args,
		"正在后台一键批量构建国内全部 13 大小游戏与快游戏 (.rpk) 包...",
		"npm run godottsx -- " + " ".join(PackedStringArray(cli_args)) + " --project ."
	)


func build_web_h5_export_cli_args() -> Array:
	var ch := _web_h5_channel_id_from_index(_web_h5_channel_option.selected) if _web_h5_channel_option != null else "standard"
	var comp := _web_h5_compression_from_index(_web_h5_compression_option.selected) if _web_h5_compression_option != null else "br-gz"
	var sm := _web_h5_scale_mode_from_index(_web_h5_scale_mode_option.selected) if _web_h5_scale_mode_option != null else "responsive"
	var ori := _web_h5_orientation_from_index(_web_h5_orientation_option.selected) if _web_h5_orientation_option != null else "auto"
	var mdpr := _web_h5_max_dpr_from_index(_web_h5_max_dpr_option.selected) if _web_h5_max_dpr_option != null else 2.0
	var mdpr_str := str(int(round(mdpr))) if is_equal_approx(mdpr, round(mdpr)) else str(mdpr)
	var cli_args: Array = [
		"export-web-h5",
		"--channel", ch,
		"--compression", comp,
		"--scale-mode", sm,
		"--orientation", ori,
		"--max-dpr", mdpr_str
	]
	if _web_h5_title_edit != null and not _web_h5_title_edit.text.strip_edges().is_empty():
		cli_args.append("--title")
		cli_args.append(_web_h5_title_edit.text.strip_edges())
	if _web_h5_out_edit != null and not _web_h5_out_edit.text.strip_edges().is_empty():
		cli_args.append("--out")
		cli_args.append(_web_h5_out_edit.text.strip_edges())
	if _web_h5_zip_check != null and _web_h5_zip_check.button_pressed:
		cli_args.append("--zip")
	return cli_args


func build_macos_export_cli_args() -> Array:
	var arch := "arm64" if (_macos_arch_option != null and _macos_arch_option.selected == 1) else ("x86_64" if (_macos_arch_option != null and _macos_arch_option.selected == 2) else "universal")
	var cli_args: Array = ["export-macos", "--arch", arch]
	if _macos_app_name_edit != null and not _macos_app_name_edit.text.strip_edges().is_empty():
		cli_args.append("--name")
		cli_args.append(_macos_app_name_edit.text.strip_edges())
	if _macos_out_edit != null and not _macos_out_edit.text.strip_edges().is_empty():
		cli_args.append("--out")
		cli_args.append(_macos_out_edit.text.strip_edges())
	return cli_args


func build_linux_export_cli_args() -> Array:
	var arch := "arm64" if (_linux_arch_option != null and _linux_arch_option.selected == 1) else "x86_64"
	var cli_args: Array = ["export-linux", "--arch", arch]
	if _linux_app_name_edit != null and not _linux_app_name_edit.text.strip_edges().is_empty():
		cli_args.append("--name")
		cli_args.append(_linux_app_name_edit.text.strip_edges())
	if _linux_out_edit != null and not _linux_out_edit.text.strip_edges().is_empty():
		cli_args.append("--out")
		cli_args.append(_linux_out_edit.text.strip_edges())
	return cli_args


func _on_export_macos_pressed() -> void:
	var cli_args := build_macos_export_cli_args()
	_dispatch_export_cli(
		cli_args,
		"正在后台构建 macOS 通用桌面发行包 (JavaScriptCore .dylib)...",
		"npm run godottsx -- " + " ".join(PackedStringArray(cli_args)) + " --project ."
	)


func _on_export_linux_pressed() -> void:
	var cli_args := build_linux_export_cli_args()
	_dispatch_export_cli(
		cli_args,
		"正在后台构建 Linux 桌面发行包 (.so)...",
		"npm run godottsx -- " + " ".join(PackedStringArray(cli_args)) + " --project ."
	)


func _on_export_web_h5_pressed() -> void:
	var cli_args := build_web_h5_export_cli_args()
	_dispatch_export_cli(
		cli_args,
		"正在后台构建海外 WebGL2 H5 流式压缩包（Brotli/Gzip + 首屏音频解锁 + 自适应 DPR）...",
		"npm run godottsx -- " + " ".join(PackedStringArray(cli_args)) + " --project ."
	)


func _on_prepare_ohos_pressed() -> void:
	var cli_args := build_ohos_export_cli_args()
	_dispatch_export_cli(
		cli_args,
		"正在后台生成华为 HarmonyOS NEXT 原生工程 (JSVM-API + TS2CPP + Ed25519 .pak)...",
		"npm run godottsx -- " + " ".join(PackedStringArray(cli_args)) + " --project ."
	)


func _on_export_android_pressed() -> void:
	var cli_args := build_android_export_cli_args()
	_dispatch_export_cli(
		cli_args,
		"正在后台编译 TS2CPP 单体机器码、加密 .jse 并导出加固版 Android APK...",
		"npm run godottsx -- " + " ".join(PackedStringArray(cli_args)) + " --project ."
	)


func _on_prepare_ios_pressed() -> void:
	var cli_args := build_ios_export_cli_args()
	_dispatch_export_cli(
		cli_args,
		"正在后台生成 iOS / macOS JavaScriptCore W^X 合规静态 AOT 构建包...",
		"npm run godottsx -- " + " ".join(PackedStringArray(cli_args)) + " --project ."
	)
