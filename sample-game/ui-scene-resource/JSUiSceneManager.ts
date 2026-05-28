import { GodotJsBehaviour } from "./Base/base";
import {
  GodotBehaviourContext,
  GodotObjectRef,
  createDefaultGodotBehaviourContext,
  createGodotFacade,
} from "./Base/godot";

class JSUiSceneManager extends GodotJsBehaviour<GodotObjectRef> {
  private readonly context: GodotBehaviourContext;

  constructor(mb: GodotObjectRef, context?: GodotBehaviourContext) {
    super(mb);
    this.context = context ?? createDefaultGodotBehaviourContext(mb.bridge);
  }

  async Start(): Promise<void> {
    const godot = createGodotFacade(this.context.bridge);
    const startButton = await godot.node.get("/root/Main/Hud/StartButton", "start_button");
    await startButton.set("text", "Start");
    await startButton.signal("pressed").connect("ui_start_pressed");

    const panelScene = await godot.resource.load("res://ui/status_panel.tscn", "status_panel_scene");
    const panelInstance = await godot.scene.instantiate(panelScene, "status_panel_instance");
    const sceneTree = await this._mb.getTree("scene_tree");

    this.context.recordEvent?.("ui-scene-resource-started", {
      manager: this._mb.toVariant(),
      button: startButton.toVariant(),
      scene: panelScene.toVariant(),
      instance: panelInstance.toVariant(),
      tree: sceneTree.toVariant(),
    });
  }
}

export { JSUiSceneManager };
