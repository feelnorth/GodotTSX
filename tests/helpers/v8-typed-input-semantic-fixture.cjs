"use strict";

// Bounded, non-timing semantic oracle. Both routes invoke the same engine setter;
// it compares observable results, not elapsed time or aggregate benchmark ratios.
module.exports = function typedInputSemanticFixtureSource() {
  return String.raw`
function checkTypedInputSemantics() {
  const cases = [];
  function normal(value, depth = 0) {
    ensure(depth < 8, "bounded nested input");
    if (value == null || typeof value === "boolean" || typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "bigint") return { number: String(value) };
    if (typeof value.isTyped === "function" && typeof value.getTypedBuiltin === "function") {
      const content = [];
      for (let i = 0; i < value.length; i++) content.push(normal(value.get(i), depth + 1));
      return { builtin: Number(value.getTypedBuiltin()), className: textValue(value.getTypedClassName()),
        typed: value.isTyped(), readOnly: value.isReadOnly(), content };
    }
    if (typeof value.getMeta === "function") return { object: Number(value.getMeta("typed_input_marker", -1)) };
    if (typeof value.snapshot === "function") return { packed: value.snapshot().map(v => normal(v, depth + 1)) };
    if (value.type === "NodePath" || value.type === "StringName" || typeof value.value === "string") return { taggedText: textValue(value) };
    if (typeof value.get === "function") return { dictionary: normal(value.get("probe"), depth + 1) };
    throw new Error("Unknown input value shape");
  }
  const material = new sdk.ShaderMaterial(), wrongRef = new sdk.Shader();
  material.setMeta("typed_input_marker", 17); wrongRef.setMeta("typed_input_marker", 31);
  const packet = new sdk.PackedByteArray(); packet.push(43, 44);
  const page = new sdk.GodotArray(); page.push(packet);
  const groups = [
    { name: "int", create: () => new sdk.PhysicsTestMotionParameters3D(), property: "excludeObjects", method: "setExcludeObjects2", seed: [7, 11], bad: ["not-an-int"], convertible: [7.9, 11.2] },
    { name: "string", create: () => new sdk.GLTFState(), property: "uniqueNames", method: "setUniqueNames2", seed: ["one", "two"], bad: [material] },
    { name: "nodePath", create: () => new sdk.Control(), property: "accessibilityControlsNodes", method: "setAccessibilityControlsNodes2", seed: ["../One", "../Two"], bad: [material] },
    { name: "nestedArrayPacked", create: () => new sdk.OggPacketSequence(), property: "packetData", method: "setPacketData2", seed: [page], bad: ["not-an-array"] },
    { name: "ref", create: () => new sdk.GLTFMesh(), property: "instanceMaterials", method: "setInstanceMaterials2", seed: [material, null], bad: [wrongRef] },
    // Valid nonempty GraphEdit dictionaries are covered by the original fixture;
    // this group isolates empty/error conversion with no connection side effects.
    { name: "dictionary", create: () => new sdk.GraphEdit(), property: "connections", method: "setConnections2", seed: [], bad: [17] }
  ];
  function array(items) { const a = new sdk.GodotArray(); for (const item of items) a.push(item); return a; }
  for (const group of groups) {
    const propertyOwner = group.create(), methodOwner = group.create();
    ensure(typeof methodOwner[group.method] === "function", "native method oracle " + group.method);
    function pair(label, input, expectError = false) {
      // Seed each owner so invalid/empty conversion cannot accidentally pass by
      // leaving a previous empty value untouched.
      // Control's business setter ignores equal contents even when read-only state
      // differs. Clear first so cases cannot inherit different owner histories.
      const cleared = array([]);
      propertyOwner[group.property] = cleared; methodOwner[group.method](cleared); cleared.dispose();
      const seed = array(group.seed);
      propertyOwner[group.property] = seed; methodOwner[group.method](seed); seed.dispose();
      const before = normal(input), outcomes = [];
      for (const route of ["property", "method"]) {
        const owner = route === "property" ? propertyOwner : methodOwner;
        let error = null;
        try { if (route === "property") owner[group.property] = input; else owner[group.method](input); }
        catch (e) { error = { name: e.name, message: String(e.message) }; }
        const output = owner[group.property];
        outcomes.push({ route, error, output: normal(output) }); output.dispose();
      }
      const after = normal(input);
      ensure(JSON.stringify(before) === JSON.stringify(after), group.name + "/" + label + " source mutated");
      ensure(JSON.stringify(outcomes[0].output) === JSON.stringify(outcomes[1].output), group.name + "/" + label + " output differs: " + JSON.stringify(outcomes));
      ensure(Boolean(outcomes[0].error) === Boolean(outcomes[1].error), group.name + "/" + label + " rejection differs");
      ensure(Boolean(outcomes[0].error) === expectError, group.name + "/" + label + " rejection expectation");
      cases.push({ group: group.name, label, sourceBefore: before, sourceAfter: after, outcomes });
      if (typeof input.dispose === "function") input.dispose();
    }
    pair("untypedEmpty", array([]));
    pair("untypedValid", array(group.seed));
    const typedSeed = array(group.seed); methodOwner[group.method](typedSeed); typedSeed.dispose();
    pair("exactTyped", methodOwner[group.property]);
    const readOnly = array(group.seed); readOnly.makeReadOnly(); pair("readOnlyUntyped", readOnly);
    const exactReadOnly = methodOwner[group.property]; exactReadOnly.makeReadOnly(); pair("readOnlyExact", exactReadOnly);
    pair("badElement", array(group.bad));
    pair("mixedBadElement", array([...group.seed, ...group.bad]));
    // Wrong typed metadata, including an empty typed input, exercises assign's
    // metadata-based acceptance/rejection rather than only scanning values.
    const other = group.name === "int" ? new sdk.GLTFState() : new sdk.PhysicsTestMotionParameters3D();
    pair("wrongTypedEmpty", group.name === "int" ? other.uniqueNames : other.excludeObjects);
    const mismatched = array(group.name === "int" ? ["bad"] : [23]);
    if (group.name === "int") other.setUniqueNames2(mismatched); else other.setExcludeObjects2(mismatched);
    mismatched.dispose(); pair("wrongTypedNonempty", group.name === "int" ? other.uniqueNames : other.excludeObjects);
    if (group.convertible) pair("numericConversion", array(group.convertible));
    pair("nonArrayWrapper", new sdk.GodotDictionary(), true);
    if (group.name === "nodePath" || group.name === "dictionary") { propertyOwner.free(); methodOwner.free(); }
  }
  page.dispose(); packet.dispose();
  return cases;
}
`;
};
