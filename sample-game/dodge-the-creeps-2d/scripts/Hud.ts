import {
  Button,
  CanvasLayer,
  GodotBehaviour,
  InputEvent,
  Label,
  Timer,
  gdclass,
  gdnode,
  gdsignal,
} from "godottsx/godot";

@gdclass({ name: "Hud", base: "CanvasLayer" })
@gdsignal("start_game")
export class Hud extends GodotBehaviour<CanvasLayer> {
  @gdnode("ScoreLabel")
  scoreLabel!: Label;

  @gdnode("Message")
  messageLabel!: Label;

  @gdnode("StartButton")
  startButton!: Button;

  @gdnode("MessageTimer")
  messageTimer!: Timer;

  _ready(): void {
    this.listenSignal(this.startButton, "pressed", () => {
      this.triggerStart();
    });
    this.listenSignal(this.messageTimer, "timeout", () => {
      this.messageLabel.hide();
    });
  }

  _input(event: InputEvent): void {
    if (!this.startButton.visible) {
      return;
    }
    const startPressed = typeof event.isActionPressed === "function" && event.isActionPressed("start_game");
    if (startPressed) {
      this.triggerStart();
    }
  }

  triggerStart(): void {
    if (!this.startButton.visible) {
      return;
    }
    this.startButton.hide();
    this.emitSignal("start_game");
  }

  showMessage(text: string): void {
    this.messageLabel.text = text;
    this.messageLabel.show();
    this.messageTimer.start();
  }

  async showGameOver(): Promise<void> {
    this.showMessage("Game Over");
    await this.wait(1.2);
    this.messageLabel.text = "Dodge the Creeps!";
    this.messageLabel.show();
    await this.wait(0.3);
    this.startButton.show();
  }

  showGameOverImmediate(): void {
    this.messageTimer.stop();
    this.messageLabel.text = "Game Over";
    this.messageLabel.show();
    this.startButton.show();
  }

  updateScore(score: number): void {
    this.scoreLabel.text = String(score);
  }
}
