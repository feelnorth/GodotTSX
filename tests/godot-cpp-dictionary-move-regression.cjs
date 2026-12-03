"use strict";
// 完整生成器精确逆向：不扩大到copy assignment或其他builtin。
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,".."),file=path.join(root,".tools/godot-cpp/binding_generator.py");
const added='        result.append("\\tif (this == &p_other) {\\n\\t\\treturn *this;\\n\\t}")\n        if builtin_api["has_destructor"]:\n            result.append("\\t_method_bindings.destructor(&opaque);")\n';
const anchor='    # Move assignment.\n    result.append(f"{class_name} &{class_name}::operator=({class_name} &&p_other) {{")\n    if needs_copy_instead_of_move(class_name) and copy_constructor_index >= 0:\n';
function verify(text){
  assert.equal(text.split(added).length,2,"唯一移动赋值修复");
  assert.ok(text.includes(anchor+added),"只在既有copy-instead-of-move分支接入");
  assert.equal(crypto.createHash("sha256").update(text.replace(added,"")).digest("hex"),"73ef00fe4a249468796362754790e4eeb3d8fc9c62f14b6f281918d729f77785","完整生成器逆向须等于锁定上游");
}
const source=fs.readFileSync(file,"utf8");verify(source);
const mutations=[source.replace(added,""),source.replace('this == &p_other','this != &p_other'),source.replace('return *this;\\n\\t}', 'return p_other;\\n\\t}'),source.replace(added,added.replace('        if builtin_api["has_destructor"]:', '        if False:')),source.replace(added,added.replace('            result.append("\\t_method_bindings.destructor(&opaque);")','            result.append("\\t/* omitted */")')),source.replace(added,added+added)];
for(const m of mutations){assert.notEqual(m,source);assert.throws(()=>verify(m));}
const lock=JSON.parse(fs.readFileSync(path.join(root,"third_party/godot-cpp-patches/godot-cpp-lock.json")));assert.equal(lock.patches[1].file,"0002-dictionary-move-assignment-release.patch");
console.log("Dictionary移动赋值完整生成器逆向和6个破坏反例通过；实际库所有权另由独立GDExtension验证。");
module.exports={verify};
