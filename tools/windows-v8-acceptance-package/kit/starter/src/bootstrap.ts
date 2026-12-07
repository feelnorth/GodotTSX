import { createGlobalTypedBindingBridge } from "godottsx/godot";
import { setGodotRuntimeBridge } from "godottsx/godot";

setGodotRuntimeBridge(createGlobalTypedBindingBridge());
