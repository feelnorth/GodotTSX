"use strict";

const ts = require("typescript");
const { lifecycle: hooks, events } = require("./gdclass-lifecycle.json");

function implementedHook(member, checker) {
  if (!member || member.getSourceFile().isDeclarationFile || member.modifiers?.some(m =>
    [ts.SyntaxKind.StaticKeyword, ts.SyntaxKind.AbstractKeyword, ts.SyntaxKind.DeclareKeyword].includes(m.kind))) return false;
  if (ts.isMethodDeclaration(member)) return !!member.body;
  if (!ts.isPropertyDeclaration(member) || !member.initializer) return false;
  if (ts.isArrowFunction(member.initializer) || ts.isFunctionExpression(member.initializer)) return true;
  return !!checker?.getTypeAtLocation(member.initializer).getCallSignatures().length;
}

function inferGdClassLifecycle(sourceFile, checker, className, sources, eventCallbacks) {
  const classes = sourceFile.statements.filter(ts.isClassDeclaration);
  const candidate = classes.find(c => ts.getDecorators(c)?.some(dec => {
    const expr = ts.isCallExpression(dec.expression) ? dec.expression.expression : dec.expression;
    return expr.getText(sourceFile) === "gdclass";
  })) || classes.find(c => c.name?.text === className);
  if (!candidate) return [];
  const type = checker?.getTypeAtLocation(candidate);
  if (sources && type) {
    const seen = new Set();
    function visit(base) {
      if (seen.has(base)) return;
      seen.add(base);
      for (const decl of base.symbol?.declarations || []) {
        const file = decl.getSourceFile();
        if (!file.isDeclarationFile) sources.add(file.fileName);
      }
      for (const parent of base.getBaseTypes?.() || []) visit(parent);
    }
    visit(type);
  }
  function implemented(name) {
    if (type) {
      const symbol = checker.getPropertyOfType(type, name);
      return !!symbol?.declarations?.some(member => implementedHook(member, checker));
    }
    return candidate.members.some(m => m.name?.text === name && implementedHook(m));
  }
  if (eventCallbacks) eventCallbacks.push(...Object.values(events).filter(implemented));
  const result = new Set();
  for (const [phase, names] of Object.entries(hooks)) {
    const found = names.some(implemented);
    if (found) result.add(phase === "exit_tree" ? "dispose" : phase);
  }
  return [...result];
}

module.exports = { hooks, inferGdClassLifecycle };
