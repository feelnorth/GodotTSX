extends Node

signal nested_read
var value_Vector2 := Vector2(1.25, 2.5)
var value_Vector2i := Vector2i(-3, 4)
var value_Vector3 := Vector3(1.25, 2.5, 3.75)
var value_Vector3i := Vector3i(5, -6, 7)
var value_Vector4 := Vector4(1, 2, 3, 4)
var value_Vector4i := Vector4i(-8, 9, 10, 11)
var value_Color := Color(0.25, 0.5, 0.75, 1)
var value_Rect2 := Rect2(1, 2, 3, 4)
var value_Rect2i := Rect2i(2, 3, 4, 5)
var value_Transform2D := Transform2D(Vector2(1, 2), Vector2(3, 4), Vector2(5, 6))
var value_Transform3D := Transform3D(Basis(Vector3(1, 2, 3), Vector3(4, 5, 6), Vector3(7, 8, 9)), Vector3(10, 11, 12))
var value_Basis := Basis(Vector3(1, 2, 3), Vector3(4, 5, 6), Vector3(7, 8, 9))
var value_Quaternion := Quaternion(0.1, 0.2, 0.3, 0.4)
var value_AABB := AABB(Vector3(1, 2, 3), Vector3(4, 5, 6))
var value_Plane := Plane(Vector3(0, 1, 0), 2)
var value_Projection := Projection(Vector4(1, 2, 3, 4), Vector4(5, 6, 7, 8), Vector4(9, 10, 11, 12), Vector4(13, 14, 15, 16))

var nested_value: Transform3D:
	get:
		nested_read.emit()
		return value_Transform3D

func read_value(key: StringName) -> Variant:
	return get(key)

func _process(_delta):
	if FileAccess.file_exists("res://finished.tmp"):
		get_tree().quit()
