import { createGlobalTypedBindingBridge } from "jsbradge/godot";
import { setGodotRuntimeBridge } from "jsbradge/godot";

setGodotRuntimeBridge(createGlobalTypedBindingBridge());
