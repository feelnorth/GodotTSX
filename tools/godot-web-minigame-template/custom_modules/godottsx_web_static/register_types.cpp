#include "register_types.h"
#include "godottsx_host_disk_pack.h"

#include "core/extension/gdextension.h"
#include "core/extension/gdextension_loader.h"
#include "core/extension/gdextension_manager.h"
#include "core/io/file_access.h"
#include "core/object/ref_counted.h"
#include "core/string/ustring.h"

#include <cstdint>

extern "C" {
GDExtensionBool godottsx_runtime_library_init(
		GDExtensionInterfaceGetProcAddress p_get_proc_address,
		GDExtensionClassLibraryPtr p_library,
		GDExtensionInitialization *r_initialization);

uint32_t godottsx_typed_abi_version();
uint32_t godottsx_typed_abi_capabilities();
uint32_t godottsx_typed_abi_runtime_id();
uintptr_t godottsx_typed_abi_alloc(uint32_t size);
void godottsx_typed_abi_free(uintptr_t pointer);
int32_t godottsx_typed_abi_dispatch_v2(
		uint32_t runtime_id,
		const uint8_t *request,
		uint32_t request_size,
		uint8_t *response,
		uint32_t response_size);
int32_t godottsx_typed_abi_resume_v2(
		uint32_t runtime_id,
		uint32_t continuation_id,
		uint8_t *response,
		uint32_t response_size);
int32_t godottsx_typed_abi_discard_v2(uint32_t runtime_id, uint32_t continuation_id);
int32_t godottsx_typed_container_batch_read(
		uint32_t runtime_id,
		const uint8_t *request,
		uint32_t request_size,
		uint8_t *response,
		uint32_t response_size);
int32_t godottsx_typed_container_batch_write(
		uint32_t runtime_id,
		const uint8_t *request,
		uint32_t request_size,
		uint8_t *response,
		uint32_t response_size);
int32_t godottsx_web_fast_call_0(
		uint32_t runtime_id,
		uint32_t class_id,
		uint32_t method_id,
		uint32_t handle_lo,
		uint32_t handle_hi,
		double *out_f64,
		uint8_t *fallback_res,
		uint32_t fallback_res_size);
int32_t godottsx_web_fast_call_obj1(
		uint32_t runtime_id,
		uint32_t class_id,
		uint32_t method_id,
		uint32_t handle_lo,
		uint32_t handle_hi,
		uint32_t arg_class_id,
		uint32_t arg_lo,
		uint32_t arg_hi,
		double *out_f64,
		uint8_t *fallback_res,
		uint32_t fallback_res_size);
int32_t godottsx_web_fast_call_vec3(
		uint32_t runtime_id,
		uint32_t class_id,
		uint32_t method_id,
		uint32_t handle_lo,
		uint32_t handle_hi,
		double x,
		double y,
		double z,
		double *out_f64,
		uint8_t *fallback_res,
		uint32_t fallback_res_size);
int32_t godottsx_web_fast_get_prop(
		uint32_t runtime_id,
		uint32_t class_id,
		uint32_t prop_id,
		uint32_t handle_lo,
		uint32_t handle_hi,
		double *out_f64,
		uint8_t *fallback_res,
		uint32_t fallback_res_size);
int32_t godottsx_web_fast_set_bool(
		uint32_t runtime_id,
		uint32_t class_id,
		uint32_t prop_id,
		uint32_t handle_lo,
		uint32_t handle_hi,
		int32_t value);
int32_t godottsx_web_fast_set_number(
		uint32_t runtime_id,
		uint32_t class_id,
		uint32_t prop_id,
		uint32_t handle_lo,
		uint32_t handle_hi,
		double value,
		int32_t is_int);
int32_t godottsx_web_fast_set_vec3(
		uint32_t runtime_id,
		uint32_t class_id,
		uint32_t prop_id,
		uint32_t handle_lo,
		uint32_t handle_hi,
		double x,
		double y,
		double z);
int32_t godottsx_web_fast_singleton_int1(
		uint32_t runtime_id,
		uint32_t class_id,
		uint32_t method_id,
		int32_t arg0,
		double *out_f64,
		uint8_t *fallback_res,
		uint32_t fallback_res_size);
int32_t godottsx_web_fast_free_object(
		uint32_t runtime_id,
		uint32_t handle_lo,
		uint32_t handle_hi);
int32_t godottsx_web_fast_call_bool1(
		uint32_t runtime_id,
		uint32_t class_id,
		uint32_t method_id,
		uint32_t handle_lo,
		uint32_t handle_hi,
		int32_t arg0,
		double *out_f64,
		uint8_t *fallback_res,
		uint32_t fallback_res_size);
int32_t godottsx_web_fast_call_num1(
		uint32_t runtime_id,
		uint32_t class_id,
		uint32_t method_id,
		uint32_t handle_lo,
		uint32_t handle_hi,
		double arg0,
		int32_t is_int,
		double *out_f64,
		uint8_t *fallback_res,
		uint32_t fallback_res_size);
int32_t godottsx_web_fast_call_str1(
		uint32_t runtime_id,
		uint32_t class_id,
		uint32_t method_id,
		uint32_t handle_lo,
		uint32_t handle_hi,
		const uint8_t *str_ptr,
		uint32_t str_len,
		double *out_f64,
		uint8_t *fallback_res,
		uint32_t fallback_res_size);
int32_t godottsx_web_fast_call_vec2(
		uint32_t runtime_id,
		uint32_t class_id,
		uint32_t method_id,
		uint32_t handle_lo,
		uint32_t handle_hi,
		double x,
		double y,
		double *out_f64,
		uint8_t *fallback_res,
		uint32_t fallback_res_size);
int32_t godottsx_web_fast_call_num2(
		uint32_t runtime_id,
		uint32_t class_id,
		uint32_t method_id,
		uint32_t handle_lo,
		uint32_t handle_hi,
		double a0,
		int32_t a0_is_int,
		double a1,
		int32_t a1_is_int,
		double *out_f64,
		uint8_t *fallback_res,
		uint32_t fallback_res_size);
int32_t godottsx_web_fast_call_str_obj(
		uint32_t runtime_id,
		uint32_t class_id,
		uint32_t method_id,
		uint32_t handle_lo,
		uint32_t handle_hi,
		const uint8_t *str_ptr,
		uint32_t str_len,
		uint32_t arg_class_id,
		uint32_t arg_lo,
		uint32_t arg_hi,
		double *out_f64,
		uint8_t *fallback_res,
		uint32_t fallback_res_size);
int32_t godottsx_web_fast_call_vec3_2(
		uint32_t runtime_id,
		uint32_t class_id,
		uint32_t method_id,
		uint32_t handle_lo,
		uint32_t handle_hi,
		double x0,
		double y0,
		double z0,
		double x1,
		double y1,
		double z1,
		double *out_f64,
		uint8_t *fallback_res,
		uint32_t fallback_res_size);
int32_t godottsx_web_fast_set_str(
		uint32_t runtime_id,
		uint32_t class_id,
		uint32_t prop_id,
		uint32_t handle_lo,
		uint32_t handle_hi,
		const uint8_t *str_ptr,
		uint32_t str_len);
int32_t godottsx_web_fast_set_vec2(
		uint32_t runtime_id,
		uint32_t class_id,
		uint32_t prop_id,
		uint32_t handle_lo,
		uint32_t handle_hi,
		double x,
		double y);
int32_t godottsx_web_fast_set_vec4(
		uint32_t runtime_id,
		uint32_t class_id,
		uint32_t prop_id,
		uint32_t handle_lo,
		uint32_t handle_hi,
		double a,
		double b,
		double c,
		double d,
		int32_t kind);
int32_t godottsx_web_fast_set_obj(
		uint32_t runtime_id,
		uint32_t class_id,
		uint32_t prop_id,
		uint32_t handle_lo,
		uint32_t handle_hi,
		uint32_t arg_class_id,
		uint32_t arg_lo,
		uint32_t arg_hi);
int32_t godottsx_web_fast_construct(
		uint32_t runtime_id,
		uint32_t class_id,
		double *out_f64);
int32_t godottsx_web_fast_singleton_0(
		uint32_t runtime_id,
		uint32_t class_id,
		uint32_t method_id,
		double *out_f64,
		uint8_t *fallback_res,
		uint32_t fallback_res_size);
int32_t godottsx_web_fast_singleton_str1(
		uint32_t runtime_id,
		uint32_t class_id,
		uint32_t method_id,
		const uint8_t *str_ptr,
		uint32_t str_len,
		double *out_f64,
		uint8_t *fallback_res,
		uint32_t fallback_res_size);
int32_t godottsx_hotupdate_tvm_reset();
int32_t godottsx_hotupdate_tvm_load_raw(const uint8_t *tvm_bytes, uint32_t tvm_len);
uintptr_t godottsx_hotupdate_tvm_bind_instance(
		int32_t inst_id,
		uint32_t runtime_id,
		uint32_t handle_lo,
		uint32_t handle_hi,
		uint32_t field_count);
uintptr_t godottsx_hotupdate_tvm_fields_ptr(int32_t inst_id);
double godottsx_hotupdate_tvm_call_f64(
		uint32_t func_id,
		int32_t self_inst_id,
		double a0,
		double a1,
		double a2,
		double a3,
		uint32_t argc);
int32_t godottsx_hotupdate_tvm_call_buf(
		uint32_t func_id,
		int32_t self_inst_id,
		uint8_t *buf_ptr,
		uint32_t buf_byte_len,
		int32_t i_arg,
		double f_arg0,
		double f_arg1,
		double *out_f64);
int32_t godottsx_hotupdate_tvm_tick_batch(
		const int32_t *inst_ids_ptr,
		uint32_t count,
		uint32_t func_id,
		double delta);
int32_t godottsx_hotupdate_tvm_last_trap(uint32_t *out_u32_4);
int32_t jb_hu_init(uint32_t node_table_capacity);
void jb_hu_dispose();
uint8_t *jb_hu_alloc(uint32_t size);
void jb_hu_free(void *ptr);
float *jb_hu_get_node_pos3d_buffer();
int32_t jb_hu_set_master_key(const uint8_t *key32, uint32_t len);
const char *jb_hu_get_last_error();
const char *jb_hu_get_last_trap_json();
const char *jb_hu_get_script_meta_json();
int32_t jb_hu_load_vendor_jse(const uint8_t *jse_bytes, uint32_t jse_len);
int32_t jb_hu_load_jse(const uint8_t *jse_bytes, uint32_t jse_len, const char *entry_module_hint);
int32_t jb_hu_load_tvm_jse(const uint8_t *jse_bytes, uint32_t jse_len);
int32_t jb_hu_bind_godot_runtime(uint32_t runtime_id);
int32_t jb_hu_bind_godot_node_handle(int32_t slot, uint32_t class_id, uint32_t handle_lo, uint32_t handle_hi);
int32_t jb_hu_clear_godot_node_handles();
uint32_t jb_hu_get_colocated_capabilities();
double jb_hu_call_tvm_f64(uint32_t func_id, double a0, double a1, double a2, double a3, uint32_t argc);
int32_t jb_hu_call_tvm_buf_step(
		uint32_t func_id,
		uint8_t *buf_ptr,
		uint32_t byte_len,
		int32_t count_arg,
		double dt_arg,
		double extra_arg);
int32_t jb_hu_instantiate_gdclass(const char *class_name, int32_t node_handle, const char *props_json);
int32_t jb_hu_tick_instance(int32_t instance_id, double delta);
int32_t jb_hu_tick_instance_n(int32_t instance_id, double delta, int32_t ticks);
const char *jb_hu_call_instance_json(int32_t instance_id, const char *method_name, const char *args_json);
const char *jb_hu_call_module_export_json(const char *module_id, const char *export_name, const char *args_json);
}

namespace {

volatile uintptr_t godottsx_typed_abi_anchor_sink = 0;

class GodotTSXStaticGDExtensionLoader : public GDExtensionLoader {
	GDSOFTCLASS(GodotTSXStaticGDExtensionLoader, GDExtensionLoader);

	String library_path;
	bool opened = false;

public:
	Error open_library(const String &p_path) override {
		library_path = p_path;
		opened = true;
		return OK;
	}

	Error initialize(GDExtensionInterfaceGetProcAddress p_get_proc_address, const Ref<GDExtension> &p_extension, GDExtensionInitialization *r_initialization) override {
		ERR_FAIL_COND_V_MSG(!opened || p_extension.is_null() || r_initialization == nullptr, ERR_UNCONFIGURED, "GodotTSX static GDExtension loader is not opened.");
		GDExtensionBool ok = godottsx_runtime_library_init(p_get_proc_address, p_extension.ptr(), r_initialization);
		ERR_FAIL_COND_V_MSG(!ok, FAILED, "GodotTSX static GDExtension initialization returned false.");
		return OK;
	}

	void close_library() override {
		opened = false;
		library_path.clear();
	}

	bool is_library_open() const override {
		return opened;
	}

	bool has_library_changed() const override {
		return false;
	}

	bool library_exists() const override {
		return true;
	}
};

String resolve_godottsx_gdextension_path() {
	const String fallback = "res://addons/godottsx_runtime/godottsx_runtime.gdextension";
	const String list_path = GDExtension::get_extension_list_config_file();
	Ref<FileAccess> f = FileAccess::open(list_path, FileAccess::READ);
	if (f.is_valid()) {
		while (!f->eof_reached()) {
			const String line = f->get_line().strip_edges();
			if (line.ends_with("godottsx_runtime.gdextension")) {
				return line;
			}
		}
	}
	return fallback;
}

void anchor_typed_abi_exports() {
	uintptr_t acc = 0;
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_typed_abi_version);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_typed_abi_capabilities);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_typed_abi_runtime_id);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_typed_abi_alloc);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_typed_abi_free);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_typed_abi_dispatch_v2);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_typed_abi_resume_v2);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_typed_abi_discard_v2);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_typed_container_batch_read);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_typed_container_batch_write);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_call_0);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_call_obj1);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_call_vec3);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_get_prop);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_set_bool);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_set_number);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_set_vec3);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_singleton_int1);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_free_object);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_call_bool1);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_call_num1);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_call_str1);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_call_vec2);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_call_num2);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_call_str_obj);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_call_vec3_2);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_set_str);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_set_vec2);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_set_vec4);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_set_obj);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_construct);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_singleton_0);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_web_fast_singleton_str1);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_hotupdate_tvm_reset);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_hotupdate_tvm_load_raw);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_hotupdate_tvm_bind_instance);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_hotupdate_tvm_fields_ptr);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_hotupdate_tvm_call_f64);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_hotupdate_tvm_call_buf);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_hotupdate_tvm_tick_batch);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_hotupdate_tvm_last_trap);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_init);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_dispose);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_alloc);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_free);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_get_node_pos3d_buffer);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_set_master_key);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_get_last_error);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_get_last_trap_json);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_get_script_meta_json);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_load_vendor_jse);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_load_jse);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_load_tvm_jse);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_bind_godot_runtime);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_bind_godot_node_handle);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_clear_godot_node_handles);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_get_colocated_capabilities);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_call_tvm_f64);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_call_tvm_buf_step);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_instantiate_gdclass);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_tick_instance);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_tick_instance_n);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_call_instance_json);
	acc ^= reinterpret_cast<uintptr_t>(&jb_hu_call_module_export_json);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_pack_capabilities);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_pack_mount_layered);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_pack_mount_host_disk);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_pack_unmount);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_pack_active_open_files);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_pack_mounted_count);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_pack_has_res_path);
	acc ^= reinterpret_cast<uintptr_t>(&godottsx_pack_read_res_bytes);
	godottsx_typed_abi_anchor_sink = acc;
}

} // namespace

void initialize_godottsx_web_static_module(ModuleInitializationLevel p_level) {
	if (p_level != MODULE_INITIALIZATION_LEVEL_CORE) {
		return;
	}
	static bool registered = false;
	if (registered) {
		return;
	}
	registered = true;

	anchor_typed_abi_exports();

	GDExtensionManager *manager = GDExtensionManager::get_singleton();
	ERR_FAIL_NULL_MSG(manager, "GDExtensionManager singleton is unavailable during CORE initialization.");

	const String ext_path = resolve_godottsx_gdextension_path();
	if (manager->is_extension_loaded(ext_path)) {
		return;
	}

	// Populate the GDExtension C interface table temporarily for static init, then clear it
	// so register_core_extensions() immediately afterward runs cleanly without duplicate-key errors.
	GDExtension::initialize_gdextensions();
	Ref<GodotTSXStaticGDExtensionLoader> loader;
	loader.instantiate();
	const GDExtensionManager::LoadStatus status = manager->load_extension_with_loader(ext_path, loader);
	GDExtension::finalize_gdextensions();

	ERR_FAIL_COND_MSG(status == GDExtensionManager::LOAD_STATUS_FAILED, vformat("Failed to register static GodotTSX GDExtension: '%s'.", ext_path));
}

void uninitialize_godottsx_web_static_module(ModuleInitializationLevel p_level) {
	(void)p_level;
}
