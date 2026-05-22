export interface GodotColorSpec {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

export interface GodotBasketballVisualSpec {
  readonly name: string;
  readonly source: string;
  readonly title: string;
  readonly courtColor: GodotColorSpec;
  readonly hoopColor: GodotColorSpec;
  readonly ballColor: GodotColorSpec;
  readonly powerColor: GodotColorSpec;
}

export function createGodotBasketballVisualSpec(): GodotBasketballVisualSpec {
  return {
    name: "godot-basketball-visual-demo",
    source: "puerts-basketball-style-godot-visual",
    title: "Puerts-style Godot WX visual bridge",
    courtColor: { r: 0.06, g: 0.37, b: 0.32, a: 1.0 },
    hoopColor: { r: 0.18, g: 0.77, b: 0.71, a: 1.0 },
    ballColor: { r: 1.0, g: 0.55, b: 0.08, a: 1.0 },
    powerColor: { r: 0.98, g: 0.86, b: 0.24, a: 1.0 },
  };
}
