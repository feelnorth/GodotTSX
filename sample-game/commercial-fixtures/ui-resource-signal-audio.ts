import {
  AnimationPlayer,
  AudioStreamPlayer,
  Button,
  Label,
  Node,
  PackedScene,
  ResourceLoader,
  Timer,
} from "../../js-core/generated/godot.full.generated.js";
import type { GodotVariant } from "../../js-core/godot-typed-api.js";

export class UiResourceSignalAudioFixture {
  readonly root: Node;
  readonly button: Button;
  readonly label: Label;
  readonly animation: AnimationPlayer;
  readonly audio: AudioStreamPlayer;
  readonly timer: Timer;

  constructor(root: Node) {
    this.root = root;
    this.button = new Button();
    this.label = new Label();
    this.animation = new AnimationPlayer();
    this.audio = new AudioStreamPlayer();
    this.timer = new Timer();
  }

  mount(): void {
    this.button.text = "Start";
    this.label.text = "Ready";
    this.timer.oneShot = true;
    this.timer.waitTime = 1.0;
    this.button.connectPressed("onStartPressed");
    this.timer.connectTimeout("onTimerTimeout");
    this.root.addChild(this.button, true, null as GodotVariant);
    this.root.addChild(this.label, true, null as GodotVariant);
    this.root.addChild(this.animation, true, null as GodotVariant);
    this.root.addChild(this.audio, true, null as GodotVariant);
    this.root.addChild(this.timer, true, null as GodotVariant);
  }

  loadScene(path: string): PackedScene {
    return ResourceLoader.load(path, "PackedScene", 1) as PackedScene;
  }

  playFeedback(): void {
    this.label.text = "Running";
    this.timer.start(0);
  }
}
