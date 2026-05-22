extends Control

@onready var bridge_runtime: Node = $BridgeRuntime
@onready var status_label: Label = $StatusLabel
@onready var log_label: Label = $LogLabel


func _ready() -> void:
	bridge_runtime.bridge_ready.connect(_on_bridge_ready)
	bridge_runtime.command_applied.connect(_on_command_applied)
	bridge_runtime.command_failed.connect(_on_command_failed)
	bridge_runtime.initialize()


func _on_bridge_ready(snapshot: Dictionary) -> void:
	status_label.text = "Bridge ready: %s" % snapshot.get("screen", "boot")


func _on_command_applied(command_name: String, snapshot: Dictionary) -> void:
	status_label.text = "Applied: %s" % command_name
	log_label.text = JSON.stringify(snapshot)


func _on_command_failed(command_name: String, message: String) -> void:
	status_label.text = "Command failed: %s" % command_name
	log_label.text = message
