import { GodotBehaviour, Label, gdclass, gdexport } from "godottsx/godot";

@gdclass({ name: "score_hud", base: "Label" })
export class score_hud extends GodotBehaviour {
  @gdexport("string")
  hudTitle = "🏀 街头篮球挑战赛";

  private lastScore = 0;
  private lastStreak = 0;
  private lastShots = 0;
  private lastSig = "00000000";
  private lastPlayer = "1号球员";

  _ready(): void {
    this.renderHud();
  }

  onScoreChanged(
    score: number,
    streak: number,
    shots: number,
    sigHex: string,
    player: string
  ): void {
    this.lastScore = Number(score) || 0;
    this.lastStreak = Number(streak) || 0;
    this.lastShots = Number(shots) || 0;
    this.lastSig = String(sigHex || "00000000");
    this.lastPlayer = String(player || "1号球员");
    this.renderHud();
  }

  private renderHud(): void {
    const label = this.getNativeNode<Label>();
    const streakBadge = this.lastStreak >= 3 ? `x${this.lastStreak} (FEVER +5)` : `x${this.lastStreak}`;
    label.setText(
      `${this.hudTitle}\n` +
        `球员：${this.lastPlayer}   |   得分：${this.lastScore}   |   连击：${streakBadge}   |   投篮：${this.lastShots}\n` +
        `校验签名：#${this.lastSig}   |   按住鼠标左键蓄力松开投篮（闲置自动演示投篮）`,
    );
  }
}
