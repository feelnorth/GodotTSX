"use strict";

const { verifiedQuery } = require("./verified-queries.cjs");

function emitScalarQueries(classes, scalarMethods, parents) {
  const classesByName = new Map(classes.map(cls => [cls.name, cls]));
  const queries = scalarMethods.map(({ cls, method }) => ({ cls, method, proof: verifiedQuery(cls, method, parents) }))
    .filter(entry => entry.proof)
    .sort((a, b) => a.cls.classId - b.cls.classId || a.method.methodId - b.method.methodId);
  const indices = new Map(queries.map(({ cls, method }, i) => [cls.name + "." + method.name, i]));
  const key = (cls, id) => "(" + cls.classId + "ull << 32 | " + id + "u)";
  const properties = [];
  for (const cls of classes) {
    for (const prop of cls.properties) {
      if (!prop.getter || prop.index != null && prop.index >= 0) continue;
      let owner = cls.name;
      while (owner) {
        const index = indices.get(owner + "." + prop.getter);
        if (index !== undefined) {
          properties.push({ cls, id: prop.propertyId, index });
          break;
        }
        if (classesByName.get(owner)?.methods.some(m => m.name === prop.getter)) break;
        owner = parents.get(owner);
      }
    }
  }
  properties.sort((a, b) => a.cls.classId - b.cls.classId || a.id - b.id);
  return [
    "namespace {",
    "const V8ScalarQuery kScalarQueries[] = {",
    ...queries.map(({ cls, method, proof }, i) =>
      "  {" + key(cls, method.methodId) + ", " + proof.hash + "u, " + i + ", V8ScalarQueryKind::" + proof.result.toUpperCase() + "},"),
    "  {UINT64_MAX, 0, 0, V8ScalarQueryKind::BOOL},",
    "};",
    "template <typename Entry, size_t N>",
    "const Entry *find_scalar_query(const Entry (&entries)[N], uint32_t owner, uint32_t member) {",
    "  const uint64_t key = (uint64_t(owner) << 32) | member;",
    "  const auto *end = entries + N - 1;",
    "  const auto *it = std::lower_bound(entries, end, key, [](const Entry &entry, uint64_t k) { return entry.key < k; });",
    "  return it != end && it->key == key ? it : nullptr;",
    "}",
    "} // namespace",
    "const V8ScalarQuery *generated_v8_scalar_query(uint32_t owner, uint32_t member) {",
    "  return find_scalar_query(kScalarQueries, owner, member);",
    "}",
    "#if GODOTTSX_ENABLE_TEST_PROBES",
    "struct QueryProperty { uint64_t key; uint32_t index; };",
    "static constexpr QueryProperty kQueryProperties[] = {",
    ...properties.map(({ cls, id, index }) => "  {" + key(cls, id) + ", " + index + "},"),
    "  {UINT64_MAX, 0},",
    "};",
    "const V8ScalarQuery *generated_v8_property_query(uint32_t owner, uint32_t member) {",
    "  const auto *property = find_scalar_query(kQueryProperties, owner, member);",
    "  return property ? &kScalarQueries[property->index] : nullptr;",
    "}",
    "size_t generated_v8_scalar_query_count() { return std::size(kScalarQueries) - 1; }",
    "const V8ScalarQuery &generated_v8_scalar_query_at(size_t index) { return kScalarQueries[index]; }",
    "#endif",
  ].join("\n");
}

module.exports = { emitScalarQueries };
