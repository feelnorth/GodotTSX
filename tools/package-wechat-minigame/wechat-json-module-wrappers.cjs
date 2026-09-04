"use strict";

const fs = require("node:fs");
const path = require("node:path");

function installJsonModuleWrappers(rootDir) {
  const resolvedRoot = path.resolve(rootDir);
  const wrappers = [];
  visit(resolvedRoot);
  return wrappers.sort();

  function visit(currentDir) {
    const entries = fs.readdirSync(currentDir, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const filePath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        visit(filePath);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith(".json")) {
        continue;
      }
      const value = JSON.parse(fs.readFileSync(filePath, "utf8"));
      const serialized = JSON.stringify(value)
        .replace(/\u2028/g, "\\u2028")
        .replace(/\u2029/g, "\\u2029");
      const wrapperPath = `${filePath}.js`;
      fs.writeFileSync(wrapperPath, `"use strict";\nmodule.exports = ${serialized};\n`, "utf8");
      wrappers.push(path.relative(resolvedRoot, wrapperPath).replace(/\\/g, "/"));
    }
  }
}

module.exports = {
  installJsonModuleWrappers,
};
