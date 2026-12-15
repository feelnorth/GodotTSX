import { GodotBehaviour, Label, gdclass } from "godottsx/godot";

@gdclass({ name: "ScoreLabel", base: "Label" })
export class ScoreLabel extends GodotBehaviour<Label> {
  private score = 0;

  onMobSquashed(): void {
    this.score += 1;
    this.owner.text = `Score: ${this.score}`;
  }

  getScore(): number {
    return this.score;
  }

  resetScore(): void {
    this.score = 0;
    this.owner.text = "Score: 0";
  }
}
