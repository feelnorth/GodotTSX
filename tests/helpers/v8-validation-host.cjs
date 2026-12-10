"use strict";

const {defaultEditor, inspect} = require("../../tools/windows-v8-public-gdextension/official-godot-receipts.cjs");

function inspectCurrentValidationHost(selected = defaultEditor()) {
  return inspect("editor", selected);
}

module.exports = {inspectCurrentValidationHost};
