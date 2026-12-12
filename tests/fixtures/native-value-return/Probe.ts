import { GodotBehaviour, Node3D, Time, gdclass } from "godottsx/godot";
import {
  GodotArray, GodotDictionary, PackedColorArray, PackedVector2Array, PackedVector3Array, PackedVector4Array,
} from "godottsx/godot-native-containers.js";

const expected: Record<string, number[]> = {
  Vector2: [1.25, 2.5], Vector2i: [-3, 4], Vector3: [1.25, 2.5, 3.75], Vector3i: [5, -6, 7],
  Vector4: [1, 2, 3, 4], Vector4i: [-8, 9, 10, 11], Color: [0.25, 0.5, 0.75, 1],
  Rect2: [1, 2, 3, 4], Rect2i: [2, 3, 4, 5], Transform2D: [1, 2, 3, 4, 5, 6],
  Transform3D: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], Basis: [1, 2, 3, 4, 5, 6, 7, 8, 9],
  Quaternion: [0.1, 0.2, 0.3, 0.4], AABB: [1, 2, 3, 4, 5, 6], Plane: [0, 1, 0, 2],
  Projection: Array.from({ length: 16 }, (_, i) => i + 1),
};

function checkCopies(a: any, b: any, prototypes: Record<string, object>, values: number[]): void {
  const type = a.__godotType;
  if (a === b || !type || b.__godotType !== type || Object.getPrototypeOf(a) !== prototypes[type] ||
      Object.getPrototypeOf(b) !== prototypes[type]) throw Error("Shared object or incorrect prototype of " + type);
  for (const field of Object.keys(a)) {
    if (field === "__godotType") continue;
    if (typeof a[field] === "object") {
      checkCopies(a[field], b[field], prototypes, values);
    } else {
      const original = b[field];
      if (typeof original !== "number" || a[field] !== original) throw Error(type + "." + field);
      values.push(original);
      a[field] = original + 7;
      if (b[field] !== original) throw Error("Shared scalar " + type + "." + field);
    }
  }
}

function describeValue(value: any, prototypes: Record<string, object>): object {
  const type = value.__godotType;
  if (Object.getPrototypeOf(value) !== prototypes[type]) throw Error("Unexpected prototype for " + type);
  const fields = Reflect.ownKeys(value).map(key => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
    if (typeof key !== "string" || !("value" in descriptor)) throw Error("Unexpected field on " + type);
    const { writable, enumerable, configurable, value: field } = descriptor;
    return { key, writable, enumerable, configurable,
      value: typeof field === "object" ? describeValue(field, prototypes) : field };
  });
  return { prototype: type, fields, json: JSON.stringify(value) };
}

@gdclass({ name: "NativeValueProbe", base: "Node3D" })
export class NativeValueProbe extends GodotBehaviour<Node3D> {
  _ready(): void {
    const node = this.getNativeNode<Node3D>();
    const source = node.getParent()!;
    const scope = globalThis as any;
    const types = Object.keys(expected);
    const keys = types.map(type => "value_" + type);
    const cache = keys.map(key => source.get(key));
    const array = new GodotArray(cache);
    const dictionary = new GodotDictionary();
    keys.forEach((key, i) => dictionary.set(key, cache[i]));
    const packed = new Map<string, PackedVector2Array | PackedVector3Array | PackedVector4Array | PackedColorArray>([
      ["Vector2", new PackedVector2Array()], ["Vector3", new PackedVector3Array()],
      ["Vector4", new PackedVector4Array()], ["Color", new PackedColorArray()],
    ]);
    const packedByType = types.map((type, i) => {
      const container = packed.get(type);
      if (container) container.push(cache[i] as any);
      return container;
    });
    const read = (route: string, i: number): any => {
      switch (route) {
        case "get": return source.get(keys[i]);
        case "call": return source.call("read_value", keys[i]);
        case "array": return array.get(i);
        case "dictionary": return dictionary.get(keys[i]);
        case "packed": return packedByType[i]!.get(0);
        case "cached": return cache[i];
        case "position": return node.position;
        case "getPosition": return node.getPosition();
        case "transform": return node.transform;
        case "getTransform": return node.getTransform();
        default: throw Error("Unknown measurement route " + route);
      }
    };
    const held = new Array(1024);
    const batch = (route: string, i: number, count: number) => {
      for (let j = 0; j < count; ++j) held[j & 1023] = read(route, i);
      return held[(count - 1) & 1023].__godotType;
    };
    const cases = types.flatMap((type, i) => {
      const routes = ["get", "call", "array", "dictionary", "cached"];
      if (packedByType[i]) routes.push("packed");
      if (type === "Vector3") routes.push("position", "getPosition");
      if (type === "Transform3D") routes.push("transform", "getTransform");
      return routes.map(route => ({ type, i, route }));
    });
    let signals = 0;
    this.listenSignal(source as any, "nested_read", function observeNativeSignal() {
      signals++;
      if (read("get", types.indexOf("Projection")).w.w !== 16) throw Error("Nested projection");
    });
    scope.valueReturnBench = {
      types, cases, batch,
      shapes() {
        return cases.map(({ route, i }) => describeValue(read(route, i), scope.__godottsxNativeValuePrototypesV1));
      },
      time(route: string, i: number, count: number, warmup: number, rounds: number) {
        const elapsed: number[] = [];
        for (let round = -warmup; round < rounds; ++round) {
          const start = Number(Time.getTicksUsec());
          const result = batch(route, i, count);
          const us = Number(Time.getTicksUsec()) - start;
          if (result !== types[i]) throw Error("Wrong result on " + route);
          if (round >= 0) elapsed.push(us);
        }
        return elapsed;
      },
      dispose() {
        array.dispose();
        dictionary.dispose();
        for (const container of packed.values()) container.dispose();
      },
      signalControl(count: number) {
        const before = signals;
        for (let j = 0; j < count; ++j) source.get("nested_value");
        return signals - before;
      },
      validate() {
        const nested = source.get("nested_value");
        if (signals !== 1 || JSON.stringify(nested) !== JSON.stringify(read("get", types.indexOf("Transform3D")))) {
          throw Error("Outer transform changed during signal");
        }
        const prototypes = scope.__godottsxNativeValuePrototypesV1;
        if (!Object.isFrozen(prototypes)) throw Error("Prototype registry must be frozen");
        const position = [0, 0, 0];
        const transform = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
        const direct: Record<string, number[]> = { position, getPosition: position, transform, getTransform: transform };
        for (const { route, i } of cases) {
          if (route === "cached") continue;
          const a = read(route, i), b = read(route, i), values: number[] = [];
          if (a.__godotType !== types[i]) throw Error("Unexpected " + types[i] + " on " + route);
          checkCopies(a, b, prototypes, values);
          const wanted = direct[route] ?? expected[types[i]];
          if (values.length !== wanted.length || !wanted.every((v, j) => Math.abs(values[j] - v) < 0.000001)) {
            throw Error(types[i] + " components on " + route + ": " + JSON.stringify(values));
          }
          if (JSON.stringify(b) !== JSON.stringify(read(route, i))) throw Error("Native value changed");
        }
        return types.length;
      },
    };
  }
}
