"use strict";

const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { createTsProgramForProject } = require("./project-typescript.cjs");

// 旧名只用于源码迁移和构建诊断。运行时派发由 gdclass-lifecycle.json 定义。
const replacements = Object.freeze({
  Awake: "_ready", Start: "_ready", Update: "_process", PhysicsUpdate: "_physics_process",
  OnInput: "_input", OnExitTree: "_exit_tree", OnDestroy: "_notification",
});

function visit(node, fn) {
  fn(node);
  ts.forEachChild(node, child => visit(child, fn));
}

function modernClasses(sf) {
  const names = new Set(["gdclass"]);
  for (const stmt of sf.statements) {
    if (!ts.isImportDeclaration(stmt)) continue;
    const bindings = stmt.importClause?.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) {
      for (const entry of bindings.elements) if (entry.propertyName?.text === "gdclass") names.add(entry.name.text);
    }
  }
  return sf.statements.filter(c => ts.isClassDeclaration(c) && ts.getDecorators(c)?.some(dec => {
    const expr = dec.expression;
    if (!ts.isCallExpression(expr)) return false;
    const name = ts.isPropertyAccessExpression(expr.expression) ? expr.expression.name.text : expr.expression.text;
    if (!names.has(name)) return false;
    const options = expr.arguments[0];
    return !options || !ts.isObjectLiteralExpression(options) || !options.properties.some(p => p.name?.text === "manifest" &&
      (!p.initializer || !ts.isStringLiteralLike(p.initializer) || !!p.initializer.text));
  }));
}

function oldMembers(cls) {
  return cls.members.filter(m => Object.hasOwn(replacements, m.name?.text) &&
    (ts.isMethodDeclaration(m) || ts.isPropertyDeclaration(m)) &&
    !m.modifiers?.some(mod => mod.kind === ts.SyntaxKind.StaticKeyword));
}

function location(file, sf, node) {
  return { file, line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 };
}

function validateProjectHooks(files) {
  const diagnostics = [];
  for (const file of files) {
    const source = file.sourceText ?? fs.readFileSync(file.absPath, "utf8");
    if (!source.includes("gdclass")) continue;
    const sf = ts.createSourceFile(file.relPath, source, ts.ScriptTarget.Latest, true);
    for (const cls of modernClasses(sf)) {
      for (const member of oldMembers(cls)) {
        const name = member.name.text;
        const loc = location(file.relPath, sf, member.name);
        diagnostics.push(`${loc.file}:${loc.line}: ${name} 已删除，请使用 ${replacements[name]}。`);
      }
    }
  }
  if (diagnostics.length) throw new Error(diagnostics.join("\n"));
}

function migrateProjectHooks(files, projectDir = process.cwd()) {
  const project = { ts, repoRoot: path.resolve(__dirname, "../.."), projectDir, allTsFiles: files, lifecycleOnly: true };
  const { program, checker } = createTsProgramForProject(project);
  const manual = [], changes = [], classes = [], byName = new Map();
  const units = files.map(file => ({ ...file, sf: program.getSourceFile(path.resolve(file.absPath || path.join(projectDir, file.relPath))),
    edits: [], needsConstant: false }));
  function issue(record, unit, node, reason) {
    record.blocked = true;
    manual.push({ ...location(unit.relPath, unit.sf, node), reason });
  }
  for (const unit of units) {
    for (const cls of modernClasses(unit.sf)) {
      const members = oldMembers(cls);
      if (!members.length) continue;
      const record = { unit, cls, members, refs: [], blocked: false };
      classes.push(record);
      for (const m of members) {
        const name = m.name.text;
        if (!byName.has(name)) byName.set(name, []);
        byName.get(name).push({ record, member: m, symbol: checker.getSymbolAtLocation(m.name) });
        if (cls.members.some(other => other.name?.text === replacements[name])) issue(record, unit, m.name, `${name} 与 ${replacements[name]} 同时存在`);
        if (!(ts.isMethodDeclaration(m) && m.body) && !(ts.isPropertyDeclaration(m) && ts.isArrowFunction(m.initializer || m))) {
          issue(record, unit, m.name, `${name} 的声明需手工迁移`);
        }
      }
    }
  }
  for (const unit of units) {
    visit(unit.sf, node => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
          ["call", "callDeferred", "call_deferred"].includes(node.expression.name.text) &&
          node.arguments.length && ts.isStringLiteralLike(node.arguments[0])) {
        const key = node.arguments[0];
        const type = checker.getTypeAtLocation(node.expression.expression);
        const target = checker.getPropertyOfType(type, key.text);
        for (const candidate of byName.get(key.text) || []) {
          if (!target || target === candidate.symbol) issue(candidate.record, unit, key, `手工检查按名字调用 ${key.text}`);
        }
      }
      const property = ts.isPropertyAccessExpression(node) ? node.name : ts.isElementAccessExpression(node) ? node.argumentExpression : null;
      const name = property?.text;
      if (!byName.has(name)) return;
      const obj = node.expression;
      const symbol = checker.getPropertyOfType(checker.getTypeAtLocation(obj), name);
      for (const candidate of byName.get(name)) {
        const { record } = candidate;
        if (symbol && candidate.symbol !== symbol && symbol.valueDeclaration !== candidate.member) continue;
        const sameClass = unit === record.unit && ts.findAncestor(node, n => ts.isClassLike(n)) === record.cls;
        if (sameClass && (obj.kind === ts.SyntaxKind.ThisKeyword || obj.kind === ts.SyntaxKind.SuperKeyword) &&
            ts.isPropertyAccessExpression(node) && ts.isCallExpression(node.parent) && node.parent.expression === node) {
          const combined = record.members.some(m => m.name.text === "Awake") && record.members.some(m => m.name.text === "Start");
          if (combined && (name === "Awake" || name === "Start")) issue(record, unit, property, "合并就绪方法后，原来的单独调用需手工处理");
          else if (name === "OnDestroy" && node.parent.arguments.length) issue(record, unit, property, "销毁方法调用含参数");
          else record.refs.push({ node, property, name });
        } else {
          issue(record, unit, property, `手工检查类外调用或间接引用 ${name}`);
        }
      }
    });
  }
  for (const record of classes) {
    if (record.blocked) continue;
    const { members, unit } = record;
    const { sf } = unit;
    const edits = [];
    const replace = (start, end, value) => edits.push({ start, end, value });
    const refs = record.refs.map(({ node, property, name }) => ({
      start: property.getStart(sf), end: name === "OnDestroy" ? node.parent.end : property.end,
      value: name === "OnDestroy" ? "_notification(NOTIFICATION_PREDELETE)" : replacements[name],
    }));
    const awake = members.find(m => m.name.text === "Awake");
    const start = members.find(m => m.name.text === "Start");
    const destroy = members.find(m => m.name.text === "OnDestroy");
    if (destroy && (!ts.isMethodDeclaration(destroy) || destroy.parameters.length || destroy.asteriskToken)) {
      issue(record, unit, destroy.name, "销毁方法签名需手工迁移"); continue;
    }
    if (awake && start && (!ts.isMethodDeclaration(awake) || !ts.isMethodDeclaration(start) || awake.parameters.length ||
        start.parameters.length || awake.asteriskToken || start.asteriskToken)) {
      issue(record, unit, awake.name, "不同签名的就绪方法需手工合并"); continue;
    }
    const remainingRefs = refs.slice();
    function bodyText(body) {
      const begin = body.getStart(sf) + 1;
      let source = sf.text.slice(begin, body.end - 1);
      for (const ref of refs.filter(r => r.start >= begin && r.end < body.end).sort((a,b) => b.start - a.start)) {
        source = source.slice(0, ref.start - begin) + ref.value + source.slice(ref.end - begin);
        remainingRefs.splice(remainingRefs.indexOf(ref), 1);
      }
      return source;
    }
    for (const m of members) {
      const name = m.name.text;
      if (awake && start && m === awake) {
        replace(m.getStart(sf), m.end, "");
        continue;
      }
      replace(m.name.getStart(sf), m.name.end, replacements[name]);
      if (m === start && awake) {
        // 独立作用域保留同名局部变量和前一方法中的提前 return。
        const asyncAwake = awake.modifiers?.some(mod => mod.kind === ts.SyntaxKind.AsyncKeyword);
        if (asyncAwake && !start.modifiers?.some(mod => mod.kind === ts.SyntaxKind.AsyncKeyword)) {
          if (start.type && start.type.kind !== ts.SyntaxKind.VoidKeyword) {
            issue(record, unit, start.name, "异步就绪方法合并后的返回类型需手工确认"); break;
          }
          replace(m.name.getStart(sf), m.name.getStart(sf), "async ");
          if (start.type) replace(start.type.getStart(sf), start.type.end, "Promise<void>");
        }
        replace(m.body.getStart(sf) + 1, m.body.end - 1,
          `\n    ${asyncAwake ? "await (async" : "("}() => {${bodyText(awake.body)}})();\n    {${bodyText(m.body)}}\n  `);
      }
      if (m === destroy) {
        let usesWhat = false;
        visit(m.body, n => { if (ts.isIdentifier(n) && n.text === "what") usesWhat = true; });
        if (checker.resolveName("NOTIFICATION_PREDELETE", m, ts.SymbolFlags.Value, false) || usesWhat) {
          issue(record, unit, m.name, "通知参数或常量可能与原作用域冲突"); break;
        }
        replace(m.parameters.pos, m.parameters.end, "what: number");
        replace(m.body.getStart(sf) + 1, m.body.end - 1, `\n    if (what === NOTIFICATION_PREDELETE) {${bodyText(m.body)}}\n  `);
      }
    }
    if (record.blocked) continue;
    unit.edits.push(...edits, ...remainingRefs);
    if (destroy) unit.needsConstant = true;
  }
  for (const unit of units) {
    if (!unit.edits.length) continue;
    let source = unit.sf.text;
    for (const edit of unit.edits.sort((a,b) => b.start - a.start)) {
      source = source.slice(0, edit.start) + edit.value + source.slice(edit.end);
    }
    if (unit.needsConstant) source = 'import { NOTIFICATION_PREDELETE } from "godottsx/godot";\n' + source;
    changes.push({ relPath: unit.relPath, absPath: unit.absPath, sourceText: source });
  }
  return { changes, manual };
}

module.exports = { migrateProjectHooks, validateProjectHooks, replacements };
