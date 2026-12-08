#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const languageSource = fs.readFileSync(path.join(root, "native/godottsx_runtime/godot/godottsx_script_language.cpp"), "utf8");

assert.match(languageSource, /make_completion_option/);
assert.match(languageSource, /"@gdclass"/);
assert.match(languageSource, /"@gdexport"/);
assert.match(languageSource, /"@gdtool"/);
assert.match(languageSource, /"@gdsignal"/);
assert.match(languageSource, /_physics_process/);
assert.match(languageSource, /LOOKUP_RESULT_CLASS/);
assert.match(languageSource, /LOOKUP_RESULT_CLASS_ANNOTATION/);
assert.match(languageSource, /LOOKUP_RESULT_CLASS_METHOD/);
assert.match(languageSource, /GodotTSX TypeScript decorator binding Godot class metadata/);
assert.match(languageSource, /_supports_documentation\(\) const \{ return true; \}/);
assert.doesNotMatch(languageSource, /_complete_code\([^)]*\) const \{\s*Dictionary result;\s*result\["result"\] = OK;\s*result\["options"\] = Array\(\);/s);
assert.doesNotMatch(languageSource, /_get_public_annotations\(\) const \{ return \{\}; \}/);

console.log("Native editor language services regression passed.");
