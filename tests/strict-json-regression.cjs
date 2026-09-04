#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const { parseStrictJson } = require("../tools/windows-v8-benchmark-core/strict-json.cjs");

assert.deepEqual(
  parseStrictJson('{"nested":[{"value":1},{"value":2}],"enabled":true}', "valid fixture"),
  { nested: [{ value: 1 }, { value: 2 }], enabled: true },
);
assert.doesNotThrow(() => parseStrictJson('{"left":{"id":1},"right":{"id":2}}'));
assert.throws(
  () => parseStrictJson('{"engine":"jsbradge","engine":"godotjs"}', "duplicate fixture"),
  /duplicate JSON object key.*engine/i,
);
assert.throws(
  () => parseStrictJson('{"engine":"jsbradge","\\u0065ngine":"godotjs"}', "escaped duplicate fixture"),
  /duplicate JSON object key.*engine/i,
);
assert.throws(() => parseStrictJson('{"value":01}'), /JSON|number|object/i);
assert.throws(() => parseStrictJson('[1,]'), /JSON|number|array/i);

console.log("Strict JSON regression passed.");
