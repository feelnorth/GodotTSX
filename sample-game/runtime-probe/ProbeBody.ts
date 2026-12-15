import { GodotBehaviour, GodotObjectRef } from "godottsx/godot";

// 被 ProbeController 生成和发射的刚体。只用于验证脚本实例的挂载和销毁。
class ProbeBody extends GodotBehaviour<GodotObjectRef> {}

export { ProbeBody };
