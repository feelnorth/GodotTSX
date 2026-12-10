"""Extract zero-argument scalar field queries from the selected Godot Git revision."""

import argparse
import json
import re
import subprocess
from collections import Counter, defaultdict
from pathlib import Path

from tree_sitter import Language, Parser
import tree_sitter_cpp


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SCALAR = r"(bool|int|int32_t|uint32_t|unsigned int)"
INLINE = re.compile(r"(?:inline\s+)?" + SCALAR + r"\s+(\w+)\(\s*\)\s*const\s*\{\s*return\s+([\w.]+)\s*;\s*\}")
OUTLINE = re.compile(r"(?:inline\s+)?" + SCALAR + r"\s+(\w+)::(\w+)\(\s*\)\s*const\s*\{\s*return\s+([\w.]+)\s*;\s*\}")
DECLARATION = re.compile(SCALAR + r"\s+(\w+)\(\s*\)\s*const\s*;")
MEMBER = re.compile(rb"\b(\w+)::(\w+)\s*\(\s*\)\s*const\s*(?:noexcept\s*)?\{")
BINDING = re.compile(rb'ClassDB::bind_method\(\s*D_METHOD\(\s*"(\w+)"')
DIRECT_BINDING = re.compile(rb'ClassDB::bind_method\(\s*D_METHOD\(\s*"(\w+)"\s*\)\s*,\s*&(\w+)::(\w+)\s*\)\s*;')


def spelling(node):
    return node.text.decode("ascii", errors="replace") if node else ""


def location(path, node):
    return [path, node.start_point.row + 1]


def enclosing(node, kind):
    while node and node.type != kind:
        node = node.parent
    return node


def in_single_definition(node, stop=None):
    while node and node != stop:
        if node.type.startswith("preproc_"):
            if stop or node.type not in {"preproc_if", "preproc_ifdef"}:
                return False
            if any(n.type in {"preproc_else", "preproc_elif"} for n in node.named_children):
                return False
        node = node.parent
    return True


def top_level_classes(node):
    for child in node.named_children:
        if child.type in {"class_specifier", "struct_specifier"}:
            yield child
        elif child.type in {"declaration_list", "namespace_definition", "linkage_specification",
                            "preproc_if", "preproc_ifdef", "preproc_else", "preproc_elif"}:
            yield from top_level_classes(child)


def member_layout(body, path):
    fields, nested = {}, {}
    for field in body.named_children:
        if field.type != "field_declaration" or field.has_error:
            continue
        target = field.child_by_field_name("type")
        names = field.children_by_field_name("declarator")
        if not target or any(n.type in {"type_qualifier", "storage_class_specifier"} and spelling(n) != "mutable"
                             for n in field.named_children):
            continue
        if target.type in {"struct_specifier", "union_specifier"}:
            members = target.child_by_field_name("body")
            if not members or any(n.type == "base_class_clause" for n in target.named_children):
                continue
            children = member_layout(members, path)
            tag = spelling(target.child_by_field_name("name"))
            if tag:
                nested[tag] = children
            if not names and not tag:
                fields.update(children)
            if len(names) == 1 and names[0].type == "field_identifier":
                fields[spelling(names[0])] = (tag or target.type.split("_")[0], location(path, field), children)
        elif len(names) == 1 and names[0].type == "field_identifier":
            fields[spelling(names[0])] = (spelling(target), location(path, field), None)
    for name, (kind, source, children) in list(fields.items()):
        if children is None and kind in nested:
            fields[name] = (kind, source, nested[kind])
    return fields


def api_candidates(api):
    singletons = {s[key] for s in api["singletons"] for key in ("name", "type")}
    candidates = {}
    for cls in api["classes"]:
        if cls["api_type"] == "editor" or cls["name"] in singletons:
            continue
        for method in cls.get("methods", []):
            result = method.get("return_value", {})
            kind = result.get("meta") if result.get("type") == "int" else result.get("type")
            if (kind in {"bool", "int32", "uint32"} and method["is_const"] and not method.get("arguments")
                    and not any(method[flag] for flag in ("is_virtual", "is_static", "is_vararg"))
                    and method.get("hash", 0) > 0):
                candidates[cls["name"], method["name"]] = (method["hash"], kind)
    return candidates


class Index:
    def __init__(self, api):
        self.api = {c["name"]: c for c in api["classes"]}
        self.candidates = api_candidates(api)
        self.parser = Parser(Language(tree_sitter_cpp.language()))
        self.declarations = defaultdict(list)
        self.definitions = defaultdict(list)
        self.bindings = defaultdict(list)
        self.classes = defaultdict(list)
        self.virtual_names = set()

    def header(self, path, data):
        if b"GDCLASS(" not in data and b"class Object " not in data:
            return
        # Remove known inlining attributes without changing source coordinates.
        tree = self.parser.parse(re.sub(rb"\b(?:_FORCE_INLINE_|_ALWAYS_INLINE_)\b", lambda m: b" " * len(m[0]), data))
        for cls in top_level_classes(tree.root_node):
            name = spelling(cls.child_by_field_name("name"))
            body = cls.child_by_field_name("body")
            if name not in self.api or not body:
                continue
            source = spelling(body)
            gd = re.search(r"\bGDCLASS\(\s*" + name + r"\s*,\s*(\w+)\s*\)", source)
            if not gd and self.api[name].get("inherits"):
                continue
            bases = [n for n in cls.named_children if n.type == "base_class_clause"]
            base = re.fullmatch(r":\s*(?:(?:public|protected|private)\s+)?(\w+)", spelling(bases[0])) if len(bases) == 1 else None
            parent = base[1] if base and gd and base[1] == gd[1] and in_single_definition(cls) else None
            self.classes[name].append((parent, source, member_layout(body, path), location(path, cls)))
            self.virtual_names.update(re.findall(r"\bvirtual\s+[^;{}(\n]*?\b(\w+)\s*\(", source))
            self.virtual_names.update(re.findall(r"\b(\w+)\s*\([^;{}()]*\)\s*(?:const\s*)?(?:final\s*)?override\b", source))
            for child in body.named_children:
                if child.type == "function_definition":
                    match = INLINE.fullmatch(spelling(child))
                    if match and (name, match[2]) in self.candidates:
                        self.declarations[name, match[2]].append(match[1])
                        self.definitions[name, match[2]].append((match[1], match[3], location(path, child)))
                elif child.type == "field_declaration":
                    match = DECLARATION.fullmatch(spelling(child))
                    if match and (name, match[2]) in self.candidates:
                        self.declarations[name, match[2]].append(match[1])

    def source(self, path, data):
        members = [(m, (m[1].decode(), m[2].decode())) for m in MEMBER.finditer(data)]
        members = [(m, key) for m, key in members if key in self.candidates]
        bindings = list(BINDING.finditer(data))
        if not members and not bindings:
            return
        tree = self.parser.parse(data).root_node
        for token, key in members:
            body = enclosing(tree.descendant_for_byte_range(token.start(), token.end() - 1), "function_definition")
            if body:
                match = OUTLINE.fullmatch(spelling(body)) if in_single_definition(body) else None
                self.definitions[key].append((match[1], match[4], location(path, body)) if match else None)
        for token in bindings:
            node = tree.descendant_for_byte_range(token.start(), token.end() - 1)
            statement = enclosing(node, "expression_statement")
            caller = enclosing(node, "function_definition")
            if not statement or not caller:
                continue
            owner = re.fullmatch(r"(\w+)::_bind_methods\(\s*\)", spelling(caller.child_by_field_name("declarator")))
            name = token[1].decode()
            if not owner or (owner[1], name) not in self.candidates:
                continue
            direct = DIRECT_BINDING.fullmatch(statement.text.strip())
            ok = (direct and direct[2].decode() == owner[1] and direct[3].decode() == name
                  and in_single_definition(caller) and in_single_definition(statement, caller))
            self.bindings[owner[1], name].append(location(path, statement) if ok else None)

    def ancestry(self, cls, method):
        chain = []
        while cls in self.api and cls not in chain and len(self.classes[cls]) == 1:
            chain.append(cls)
            parent = self.api[cls].get("inherits")
            if not parent:
                return chain
            if (self.classes[cls][0][0] != parent or len(self.classes[parent]) != 1
                    or re.search(r"\b" + method + r"\s*\(", self.classes[parent][0][1])):
                break
            cls = parent
        return []

    def prove(self, key):
        cls, name = key
        entries = self.definitions[key]
        if len(entries) != 1 or not entries[0] or self.declarations[key] != [entries[0][0]]:
            return "definition", None
        ctype, expression, implementation = entries[0]
        signature, kind = self.candidates[key]
        chain = self.ancestry(cls, name)
        if not chain or name in self.virtual_names:
            return "inheritance or virtual dispatch", None
        if len(self.bindings[key]) != 1 or not self.bindings[key][0]:
            return "binding", None
        layout = self.classes[cls][0][2]
        fields = []
        for field in expression.split("."):
            if not layout or field not in layout:
                return "field", None
            field_type, where, layout = layout[field]
            fields.append([field, field_type, *where])
        expected = {"bool": {"bool"}, "int32": {"int", "int32_t"}, "uint32": {"unsigned int", "uint32_t"}}
        if layout is not None or field_type != ctype or ctype not in expected[kind]:
            return "field type", None
        return None, dict(owner=cls, method=name, hash=signature, result=kind, returnExpression=expression,
                          fields=fields, ancestors=chain, declaration=self.classes[cls][0][3],
                          implementation=implementation, binding=self.bindings[key][0])


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--godot-source", type=Path, required=True)
    cli.add_argument("--revision", required=True)
    cli.add_argument("--output", type=Path, default=HERE / "fast-api-evidence.json")
    args = cli.parse_args()
    git = ["git", "-C", str(args.godot_source)]
    revision = subprocess.check_output([*git, "rev-parse", "--verify", args.revision + "^{commit}"], text=True).strip()
    api = json.loads((ROOT / "godot-js-bridge-demo/extension_api.json").read_text(encoding="utf8"))
    index = Index(api)
    sources = {}
    directories = ["scene", "core", "servers", "main", "modules", "drivers", "platform", "editor"]
    listing = subprocess.check_output([*git, "ls-tree", "-r", revision, "--", *directories]).decode().splitlines()
    with subprocess.Popen([*git, "cat-file", "--batch"], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as proc:
        try:
            for entry in listing:
                header, path = entry.split("\t", 1)
                if not path.endswith((".h", ".cpp")) or "/tests/" in path or "/thirdparty/" in path:
                    continue
                blob = header.split()[-1]
                sources[path] = blob
                proc.stdin.write((blob + "\n").encode())
                proc.stdin.flush()
                digest, kind, length = proc.stdout.readline().split()
                if digest.decode() != blob or kind != b"blob":
                    raise ValueError("Unexpected Git object for " + path)
                data = proc.stdout.read(int(length))
                if proc.stdout.read(1) != b"\n":
                    raise ValueError("Incomplete Git object for " + path)
                if path.endswith(".h"):
                    index.header(path, data)
                else:
                    index.source(path, data)
        finally:
            proc.stdin.close()
        if proc.wait() != 0:
            raise RuntimeError("git cat-file failed")
    queries, used, excluded = [], set(), Counter()
    for key in sorted(index.candidates):
        reason, query = index.prove(key)
        if reason:
            excluded[reason] += 1
            continue
        queries.append(query)
        used.update(query[field][0] for field in ("declaration", "implementation", "binding"))
        used.update(row[2] for row in query["fields"])
    # One row per query makes reviews and diffs independent of the other rows.
    with args.output.open("w", encoding="utf8", newline="\n") as out:
        out.write('{\n  "revision": ' + json.dumps(revision) + ',\n  "blobs": ')
        out.write(json.dumps({p: sources[p] for p in sorted(used)}, indent=2))
        out.write(',\n  "queries": [\n')
        out.write(",\n".join("    " + json.dumps(row, separators=(",", ":")) for row in queries))
        out.write("\n  ]\n}\n")
    print(f"{len(queries)} queries, {len(used)} source files, {len(index.candidates)} API candidates")
    print("Excluded:", dict(sorted(excluded.items())))


if __name__ == "__main__":
    main()
