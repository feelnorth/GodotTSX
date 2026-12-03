"use strict";
const { Node, Node3D, Resource, Vector3, Callable, GArray, GDictionary, PackedByteArray } = require("godot");
class SharedDependencySmoke extends Node {
  _ready() {
    const checks = [];
    const failures = [];
    let parent = null;
    let resource = null;
    const expect = (condition, name) => {
      if (!condition) throw new Error(name);
      checks.push(name);
    };
    try {
      parent = new Node3D();
      const child = new Node3D();
      parent.add_child(child);
      expect(parent.get_child_count() === 1, "ordinary-method");
      expect(parent.get_child(0) === child && child.get_parent() === parent, "object-identity");
      child.position = new Vector3(2, 3, 6);
      expect(child.position.length() === 7, "value-property-and-method");
      let callbacks = 0;
      const callable = Callable.create(() => { ++callbacks; });
      parent.connect("tree_exited", callable);
      parent.emit_signal("tree_exited");
      parent.disconnect("tree_exited", callable);
      expect(callbacks === 1, "native-signal-callback");
      resource = new Resource();
      parent.set_meta("shared_dependency_ref", resource);
      expect(parent.get_meta("shared_dependency_ref") === resource, "ref-return-identity");
      parent.remove_meta("shared_dependency_ref");
      expect(resource.get_reference_count() >= 1, "ref-still-valid-after-native-release");
      const array = new GArray();
      const dictionary = new GDictionary();
      const packed = new PackedByteArray();
      array.push_back(3);
      array.set(0, 8);
      dictionary.set("value", array.get(0));
      packed.push_back(dictionary.get("value"));
      packed.set(0, packed.get(0) + 1);
      expect(packed.get(0) === 9, "variant-and-packed-containers");
      array.clear();
      dictionary.clear();
      packed.clear();
      parent.free();
      parent = null;
      let invalidRejected = false;
      try { child.get_child_count(); } catch (_) { invalidRejected = true; }
      expect(invalidRejected, "parent-destroy-invalidates-child");
      const bytes = new Uint8Array(4);
      bytes.set([1, 2, 3, 4]);
      expect(bytes.reduce((a, b) => a + b, 0) === 10, "v8-array-buffer");
    } catch (error) {
      failures.push(error && error.stack ? error.stack : String(error));
    } finally {
      if (parent) parent.free();
      resource = null;
    }
    // Fixed template_release builds compile informational console output out.
    console.warn("shared_v8_godotjs_report:" + JSON.stringify({
      ok: failures.length === 0, runtimeVersion: String(require("godot-jsb").impl),
      checks, failures, timingCollected: false,
    }));
    this.get_tree().quit(failures.length === 0 ? 0 : 1);
  }
}
exports.default = SharedDependencySmoke;
