extends Node

func _process(_delta: float) -> void:
	get_parent().end_frame()
