"use strict";

(function runNativeContainerWrapperFixture() {
  const typed = globalThis.__godottsxTypedGodot;
  const manifest = globalThis.__godottsxNativeBundleManifest || {};
  const host = typed.wrap(1000, manifest.fixtureHandle);
  const GET_META = 215611;
  const SET_META = 215609;
  const GET_NODE = 3002;
  const GET_INSTANCE_ID = 3000;
  const APPLY_CENTRAL_IMPULSE = 3001;
  const NODE_CLASS = 1001;
  const RIGID_BODY_3D_CLASS = 1003;
  const RESOURCE_LOADER_CLASS = 1006;
  const OS_CLASS = 100779;
  const OS_EXECUTE = 212224;
  const TWEEN_CLASS = 100009;
  const TWEEN_INTERPOLATE_VALUE = 200086;

  function inout(value) {
    return Object.freeze({ mode: "inout", value });
  }

  function mark(stage) {
    host.call(SET_META, "mutation_fixture_stage", stage);
  }

  function assert(condition, code) {
    if (!condition) throw new Error(code);
  }

  function expectDisposed(operation, code) {
    let message = "";
    try {
      operation();
    } catch (error) {
      message = String(error && error.message ? error.message : error);
    }
    assert(message.includes("JSB_OBJECT_DISPOSED"), code + ":" + message);
  }

  function handleKey(wrapper) {
    const handle = wrapper.handle;
    return handle.runtimeId + ":" + handle.slot + ":" + handle.generation + ":" + handle.kind;
  }

  const array = host.call(GET_META, "array");
  const independentArray = host.call(GET_META, "array");
  assert(array !== independentArray, "independent_array_object_identity");
  assert(handleKey(array) !== handleKey(independentArray), "independent_array_handle_identity");
  assert(array.length === 2 && array.get(0) === 1, "array_get_length");
  array.set(0, 7);
  assert(array.get(0) === 7, "array_set");
  assert(independentArray.get(0) === 7, "independent_materialization_mutation_visible");
  independentArray.dispose();
  assert(array.push(9) === 3 && array.get(2) === 9, "array_push");
  const arrayCopy = array.duplicate(true);
  assert(arrayCopy !== array && arrayCopy.snapshot().join(",") === "7,2,9", "array_duplicate_snapshot");

  const dictionary = host.call(GET_META, "dictionary");
  const independentDictionary = host.call(GET_META, "dictionary");
  assert(dictionary !== independentDictionary, "independent_dictionary_object_identity");
  assert(handleKey(dictionary) !== handleKey(independentDictionary), "independent_dictionary_handle_identity");
  assert(dictionary.get("name") === "fixture", "dictionary_get");
  dictionary.set("added", 42);
  assert(independentDictionary.get("added") === 42, "independent_dictionary_mutation_visible");
  independentDictionary.dispose();
  assert(dictionary.has("added") && dictionary.get("added") === 42, "dictionary_set_has");
  assert(dictionary.erase("added") && !dictionary.has("added"), "dictionary_erase");
  const entries = Array.from(dictionary.entries());
  assert(entries.some(([key, value]) => key === "name" && value === "fixture"), "dictionary_entries");
  const dictionaryCopy = dictionary.duplicate(true);
  assert(dictionaryCopy !== dictionary && dictionaryCopy.get("name") === "fixture", "dictionary_duplicate");
  const dictionarySnapshot = dictionary.snapshot();
  assert(Array.isArray(dictionarySnapshot), "dictionary_snapshot_shape");
  assert(dictionarySnapshot.some(([key, value]) => key === 1 && value === "integer"), "dictionary_integer_key");
  assert(dictionarySnapshot.some(([key, value]) => key === "1" && value === "string"), "dictionary_string_key");
  assert(dictionarySnapshot.some(([key, value]) => typeof key === "bigint" && key === 9007199254740993n && value === "large"), "dictionary_large_integer_key");

  mark("int64-bigint-roundtrip");
  const largeInteger = 9007199254740993n;
  host.call(SET_META, "int64_bigint_roundtrip", largeInteger);
  const largeIntegerRoundtrip = host.call(GET_META, "int64_bigint_roundtrip");
  assert(typeof largeIntegerRoundtrip === "bigint", "int64_return_must_use_bigint");
  assert(largeIntegerRoundtrip === largeInteger, "int64_bigint_roundtrip");
  host.call(SET_META, "unsafe_int64_number", "unchanged");
  let unsafeNumberMessage = "";
  try {
    host.call(SET_META, "unsafe_int64_number", Number.MAX_SAFE_INTEGER + 1);
  } catch (error) {
    unsafeNumberMessage = String(error && error.message ? error.message : error);
  }
  assert(unsafeNumberMessage.includes("unsafe integer Number input must be passed as bigint"), "unsafe_int64_number_rejected:" + unsafeNumberMessage);
  assert(host.call(GET_META, "unsafe_int64_number") === "unchanged", "unsafe_int64_number_zero_side_effect");

  const progress = host.call(GET_META, "progress");

  const output = host.call(GET_META, "output");
  const executeArguments = host.call(GET_META, "execute_arguments");
  mark("os-execute");
  let executeOutcome;
  try {
    executeOutcome = typed.callSingletonTypedMethod(
      OS_CLASS,
      OS_EXECUTE,
      ["cmd.exe", executeArguments, inout(output), true, false]
    );
  } catch (error) {
    mark("os-execute-error:" + String(error && error.message ? error.message : error));
    throw error;
  }
  assert(executeOutcome.__godottsxType === "CallOutcome", "execute_outcome_type");
  assert(executeOutcome.value === 0, "execute_exit_code:" + executeOutcome.value);
  assert(executeOutcome.mutationCount === 1, "execute_mutation_count:" + executeOutcome.mutationCount);
  assert(executeOutcome.args[2] === output, "execute_outcome_identity");
  assert(output.length >= 1 && String(output.get(0)).includes("godottsx_mutation"), "execute_output_writeback");

  const progressBeforeFailedCall = progress.snapshot().join(",");
  mark("failed-call-zero-commit");
  let failedCallMessage = "";
  try {
    typed.callSingletonTypedMethod(RESOURCE_LOADER_CLASS, OS_EXECUTE, ["res://icon.svg", inout(progress)]);
  } catch (error) {
    failedCallMessage = String(error && error.message ? error.message : error);
  }
  assert(failedCallMessage.includes("JSB_METHOD_NOT_BOUND"), "failed_call_code:" + failedCallMessage);
  assert(progress.snapshot().join(",") === progressBeforeFailedCall, "failed_call_zero_commit");

  let kindMismatchMessage = "";
  mark("kind-mismatch");
  try {
    typed.callSingletonTypedMethod(
      OS_CLASS,
      OS_EXECUTE,
      ["cmd.exe", executeArguments, inout(dictionary), true, false]
    );
  } catch (error) {
    kindMismatchMessage = String(error && error.message ? error.message : error);
  }
  assert(kindMismatchMessage.includes("JSB_TYPE_MISMATCH"), "kind_mismatch_code:" + kindMismatchMessage);
  assert(dictionary.get("name") === "fixture", "kind_mismatch_zero_commit");

  const duplicateForStale = output.duplicate(true);
  const exitArguments = host.call(GET_META, "exit_arguments");
  mark("stale-handle");
  duplicateForStale.dispose();
  let staleMessage = "";
  try {
    typed.callSingletonTypedMethod(OS_CLASS, OS_EXECUTE, ["cmd.exe", exitArguments, inout(duplicateForStale)]);
  } catch (error) {
    staleMessage = String(error && error.message ? error.message : error);
  }
  mark("stale-result:" + staleMessage);
  assert(staleMessage.includes("JSB_OBJECT_DISPOSED"), "stale_handle_code:" + staleMessage);

  const tween = typed.wrap(TWEEN_CLASS, manifest.fixtureTweenHandle);
  mark("shared-handle");
  const sharedOutcome = tween.call(
    TWEEN_INTERPOLATE_VALUE,
    inout(progress),
    inout(progress),
    0,
    1,
    0,
    0
  );
  assert(sharedOutcome.__godottsxType === "CallOutcome", "shared_outcome_type");
  assert(sharedOutcome.mutationCount === 2, "shared_mutation_record_count:" + sharedOutcome.mutationCount);
  assert(sharedOutcome.args[0] === progress && sharedOutcome.args[1] === progress, "shared_single_cell_identity");
  mark("mutation-complete");

  mark("object-lease-node-host");
  const nodeHost = typed.wrap(NODE_CLASS, manifest.fixtureHandle);
  const dynamicBodyOwner = nodeHost.call(GET_NODE, "DynamicRigidBodyProbe");
  assert(dynamicBodyOwner.typedClassId === RIGID_BODY_3D_CLASS, "dynamic_object_return_class_id");
  globalThis.__godottsxRetainedDynamicBodyProbe = typed.wrap(
    RIGID_BODY_3D_CLASS,
    dynamicBodyOwner.typedObjectHandle
  );
  mark("object-lease-get-node");
  const leaseOwner = nodeHost.call(GET_NODE, "LeaseProbe");
  mark("object-lease-wrap-retained");
  globalThis.__godottsxRetainedObjectLeaseProbe = typed.wrap(
    leaseOwner.typedClassId,
    leaseOwner.typedObjectHandle
  );
  mark("object-lease-ready");

  const disposeOwner = nodeHost.call(GET_NODE, "DisposeProbe");
  const disposeAlias = typed.wrap(disposeOwner.typedClassId, disposeOwner.typedObjectHandle);
  typed.freeObject(disposeOwner.typedObjectHandle);
  expectDisposed(() => disposeOwner.call(GET_INSTANCE_ID), "disposed_owner_must_fail");
  expectDisposed(() => disposeAlias.call(GET_INSTANCE_ID), "disposed_alias_must_fail");

  const selfArray = host.call(GET_META, "self_array");
  assert(selfArray.get(0) === selfArray, "self_array_identity");
  host.call(SET_META, "roundtrip", selfArray);
  const roundtripArray = host.call(GET_META, "roundtrip");
  assert(roundtripArray !== selfArray, "roundtrip_independent_materialization_object_identity");
  assert(handleKey(roundtripArray) !== handleKey(selfArray), "roundtrip_independent_materialization_handle_identity");
  assert(roundtripArray.get(0) === roundtripArray, "roundtrip_self_identity");
  let cycleMessage = "";
  try {
    selfArray.snapshot();
  } catch (error) {
    cycleMessage = String(error && error.message ? error.message : error);
  }
  assert(cycleMessage.includes("JSB_VARIANT_CELL_SNAPSHOT_CYCLE"), "array_cycle_snapshot:" + cycleMessage);

  const selfDictionary = host.call(GET_META, "self_dictionary");
  assert(selfDictionary.get("self") === selfDictionary, "self_dictionary_identity");
  cycleMessage = "";
  try {
    selfDictionary.snapshot();
  } catch (error) {
    cycleMessage = String(error && error.message ? error.message : error);
  }
  assert(cycleMessage.includes("JSB_VARIANT_CELL_SNAPSHOT_CYCLE"), "dictionary_cycle_snapshot:" + cycleMessage);

  roundtripArray.dispose();

  const originalHandle = array.handle;
  try { array.handle = null; } catch (_) {}
  assert(array.handle === originalHandle, "handle_readonly");
  try { originalHandle.slot = 999; } catch (_) {}
  assert(array.handle.slot !== 999, "handle_fields_readonly");

  arrayCopy.dispose();
  expectDisposed(() => arrayCopy.get(0), "disposed_access");
  expectDisposed(() => arrayCopy.dispose(), "disposed_twice");

  const previousPassCount = host.call(GET_META, "fixture_pass_count", 0);
  host.call(SET_META, "fixture_pass_count", previousPassCount + 1);
  host.call(SET_META, "retained_callable_invocation_count", 0);
  host.call(SET_META, "retained_callable", () => {
    const count = host.call(GET_META, "retained_callable_invocation_count", 0);
    host.call(SET_META, "retained_callable_invocation_count", count + 1);
    return count + 1;
  });
  globalThis.NativeContainerWrapperProbe = class NativeContainerWrapperProbe {
    start() {
      const retainedObject = globalThis.__godottsxRetainedObjectLeaseProbe;
      const instanceId = typeof retainedObject?.getInstanceId === "function"
        ? retainedObject.getInstanceId()
        : retainedObject?.call(GET_INSTANCE_ID);
      assert(instanceId > 0, "retained_object_lease_invalid");
      globalThis.__godottsxRetainedDynamicBodyProbe.call(
        APPLY_CENTRAL_IMPULSE,
        { __godotType: "Vector3", x: 0, y: 0, z: 0 }
      );
      const count = host.call(GET_META, "post_teardown_probe_count", 0);
      host.call(SET_META, "post_teardown_probe_count", count + 1);
      return true;
    }
  };
  globalThis.__nativeContainerScaleWrappers = [];
  globalThis.NativeContainerScaleProbe = class NativeContainerScaleProbe {
    start() {
      const scale = Number(host.call(GET_META, "scale_target", 0));
      const wrappers = [];
      const handles = new Set();
      for (let index = 0; index < scale; index += 1) {
        const wrapper = host.call(GET_META, "scale_source_container");
        assert(wrapper.length === 2, "scale_wrapper_length_" + index);
        wrappers.push(wrapper);
        handles.add(handleKey(wrapper));
      }
      globalThis.__nativeContainerScaleWrappers = wrappers;
      host.call(SET_META, "scale_handle_count", handles.size);
      return true;
    }
  };
  console.log("native_container_wrapper_fixture_passed:" + manifest.fixtureRun);
})();
