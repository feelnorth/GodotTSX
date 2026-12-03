import { InputEventScreenTouch, Node3D } from "godot";
import { JSGameManager } from "./JSGameManager";
import { mouseEdge } from "./court-bindings";

let mountOrdinal = 0;
let liveManagers = 0;

export default class CourtManager extends Node3D {
  private game?: JSGameManager;
  private readonly touches = new Set<number>();
  private readonly mouseDown = new Map<number, boolean>();
  private readonly mouseUp = new Map<number, boolean>();
  private readonly events = { shot: 0, spawn: 0, score: 0 };
  private pending = 0;
  private ordinal = 0;
  private callbackErrors: string[] = [];

  _input(event: unknown): void {
    if (!(event instanceof InputEventScreenTouch)) return;
    if (event.pressed) this.touches.add(event.index);
    else this.touches.delete(event.index);
  }

  _ready(): void {
    this.ordinal = ++mountOrdinal;
    liveManagers++;
    this.game = new JSGameManager({ nativeObject: this }, {
      CS: { Input: {
        getTouchCount: async () => this.touches.size,
        GetMouseButtonDown: async (button: number) => mouseEdge(this.mouseDown, button, true),
        GetMouseButtonUp: async (button: number) => mouseEdge(this.mouseUp, button, false),
      } },
      now: Date.now,
      setTimeout: (callback: () => void, delay: number) => {
        this.pending++;
        return setTimeout(() => {
          this.pending--;
          callback();
        }, delay);
      },
      recordEvent: (event: string) => {
        if (event === "basketball-ts-shot") this.events.shot++;
        if (event === "basketball-ts-ball-spawned") this.events.spawn++;
        if (event === "basketball-ts-score-recorded") this.events.score++;
      },
    });
    void this.game.Start().catch(error => this.callbackErrors.push(String(error)));
  }

  _process(_delta: number): void {
    void this.game?.Update().catch(error => this.callbackErrors.push(String(error)));
  }

  _exit_tree(): void {
    if (!this.game) return;
    this.game.OnExitTree();
    this.game.OnDestroy();
    this.game = undefined;
    liveManagers--;
  }

  court_observation(): string {
    return JSON.stringify({ events: this.events, pending: this.pending, mountOrdinal: this.ordinal, liveManagers,
      diagnostics: this.callbackErrors, v8: require("godot-jsb").impl });
  }
}
