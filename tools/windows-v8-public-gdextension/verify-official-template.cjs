"use strict";

const {defaultTemplate, generate, inspect, template} = require("./official-godot-receipts.cjs");

function inspectOfficialWindowsTemplate(selected = defaultTemplate()) {
  return inspect("template", selected);
}

module.exports = {inspectOfficialWindowsTemplate, officialWindowsTemplateSha256: template.sha256};

if (require.main === module) {
  generate("template", defaultTemplate()).then(file => {
    console.log(require("node:fs").readFileSync(file, "utf8").trimEnd());
  }).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
