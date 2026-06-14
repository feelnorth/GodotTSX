extends SceneTree


func _init() -> void:
	if not ClassDB.class_exists("JsBradgeScriptLanguage"):
		printerr("jsbradge_template_language_class_missing")
		quit(1)
		return

	var language: Object = ClassDB.instantiate("JsBradgeScriptLanguage")
	if language == null:
		printerr("jsbradge_template_language_instantiate_failed")
		quit(1)
		return

	if not language.has_method("make_editor_template"):
		printerr("jsbradge_template_make_editor_template_missing")
		quit(1)
		return

	var script_variant: Variant = language.call("make_editor_template", "ManualCreatedController", "Node")
	var script: Script = script_variant as Script
	if script == null:
		printerr("jsbradge_template_script_null")
		quit(1)
		return

	var source := script.get_source_code()
	_require_contains(source, "@jsbradge class ManualCreatedController", "jsbradge_template_class_metadata_missing")
	_require_contains(source, "@jsbradge manifest res://../sample-game/editor-commercial-flow/jsbradge.bundle.json", "jsbradge_template_manifest_missing")
	_require_contains(source, "@jsbradge runtime ../JsBradgeRuntime", "jsbradge_template_runtime_missing")
	_require_contains(source, "@jsbradge owner typescript", "jsbradge_template_owner_missing")
	_require_contains(source, "@jsbradge lifecycle start,update,input,dispose", "jsbradge_template_lifecycle_missing")
	_require_contains(source, "@jsbradge exports enabled:boolean=true", "jsbradge_template_exports_missing")
	_require_contains(source, "export class ManualCreatedController", "jsbradge_template_class_body_missing")

	if String(script.get_global_name()) != "ManualCreatedController":
		printerr("jsbradge_template_global_name_invalid")
		quit(1)
		return
	if String(script.get_instance_base_type()) != "Node":
		printerr("jsbradge_template_base_type_invalid")
		quit(1)
		return
	if not _has_property(script.get_script_property_list(), "enabled"):
		printerr("jsbradge_template_export_property_missing")
		quit(1)
		return
	var method_list := script.get_script_method_list()
	if not _has_member(method_list, "start"):
		printerr("jsbradge_template_start_member_missing")
		quit(1)
		return
	if not _has_member(method_list, "update"):
		printerr("jsbradge_template_update_member_missing")
		quit(1)
		return
	if not _has_member(method_list, "input"):
		printerr("jsbradge_template_input_member_missing")
		quit(1)
		return
	if not _has_member(method_list, "dispose"):
		printerr("jsbradge_template_dispose_member_missing")
		quit(1)
		return

	var output_path := OS.get_environment("JSBRADGE_SCRIPT_TEMPLATE_OUTPUT_PATH")
	if output_path == "":
		output_path = ProjectSettings.globalize_path("res://../.generated-checks/godot-script-template-validation/jsbradge_template_validation.ts")
	var output_dir := output_path.get_base_dir()
	var dir_error := DirAccess.make_dir_recursive_absolute(output_dir)
	if dir_error != OK:
		printerr("jsbradge_template_output_dir_failed:%s" % dir_error)
		quit(1)
		return
	var save_error := ResourceSaver.save(script, output_path)
	if save_error != OK:
		printerr("jsbradge_template_save_failed:%s" % save_error)
		quit(1)
		return
	var loaded_script: Script = ResourceLoader.load(output_path) as Script
	if loaded_script == null:
		printerr("jsbradge_template_reload_failed")
		quit(1)
		return
	_require_contains(loaded_script.get_source_code(), "@jsbradge class ManualCreatedController", "jsbradge_template_reload_class_missing")

	loaded_script = null
	script = null
	language.free()
	print("jsbradge_script_template_validation_passed")
	quit(0)


func _require_contains(source: String, needle: String, error_code: String) -> void:
	if not source.contains(needle):
		printerr(error_code)
		quit(1)


func _has_property(properties: Array, property_name: String) -> bool:
	for property in properties:
		if property is Dictionary and String(property.get("name", "")) == property_name:
			return true
	return false


func _has_member(methods: Array, member_name: String) -> bool:
	for method in methods:
		if method is Dictionary and String(method.get("name", "")) == member_name:
			return true
	return false
