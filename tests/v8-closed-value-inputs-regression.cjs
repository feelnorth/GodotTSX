"use strict";
const assert = require("node:assert/strict");
const { read } = require("./helpers/current-v8-files.cjs");
const { definition } = require("./helpers/current-cpp-definition.cjs");
const current = () => read("v8_typed_bindings.cpp");
function order(text,parts){let at=-1;for(const part of parts){at=text.indexOf(part,at+1);assert.ok(at>=0,"保留阶段顺序："+part);}}
function verifyStructure(source){
 const signature=definition(source,"constexpr bool v8_closed_value_input_signature(");
 for(const part of ["sizeof...(ArgumentKinds) > 0","v8_owned_native_value_completion(ReturnKind, ReturnOwnership)","ArgumentKinds != GODOTTSX_ENGINE_TYPED_VALUE_OBJECT","!((ArgumentKinds == GODOTTSX_ENGINE_TYPED_VALUE_BOOL","ArgumentKinds == GODOTTSX_ENGINE_TYPED_VALUE_INT","ArgumentKinds == GODOTTSX_ENGINE_TYPED_VALUE_FLOAT) && ...)"])assert.ok(signature.includes(part),part);
 const shape=definition(source,"bool v8_closed_value_inputs_shape(");
 assert.ok(shape.includes("args.Length() <= 0 || size_t(args.Length()) > Capacity"));
 assert.ok(shape.includes("value->IsObject() && !is_v8_native_variant_wrapper(value.As<v8::Object>())"));
 assert.doesNotMatch(shape,/->Get\(|require_|record->|native_ptr|Set|New\(/u);
 const frame=definition(source,"struct V8NativeSharedArgumentsFrame"),sidecars=definition(source,"struct V8NativeObjectSidecars");
 assert.ok(frame.includes("  V8NativeSharedArgumentsFrame() {}"));assert.ok(sidecars.includes("  V8NativeObjectSidecars() {}"));
 assert.ok(frame.includes("GodotTSXCallLocalArray<Argument, GODOTTSX_TYPED_MAX_ARGS> arguments;"));
 assert.doesNotMatch(frame, /V8NativeObjectSidecars/);
 assert.ok(frame.includes("if (!arguments.initialize(args.Length())) return false;"));
 assert.ok(frame.includes("if (!closed_value_inputs) {\n      for (int index"));
 assert.ok(frame.includes("for (int index = 0; index < args.Length(); ++index)"));
 assert.ok(sidecars.includes("return validated_objects.initialize(count) && refresh_tokens.initialize(count);"));
 assert.ok(sidecars.indexOf(" validated_objects;")<sidecars.indexOf(" refresh_tokens;"));
 const wrapper=definition(source,"void v8_signature_native_method_call(");
 order(wrapper,["bool closed_value_inputs = false;","#if GODOTTSX_V8_PUBLIC_TARGET","v8_closed_value_input_signature<","v8_closed_value_inputs_shape<","#endif","if constexpr (sizeof...(ArgumentKinds) == 0)","v8_signature_native_method_call_impl<false, ReturnKind,","v8_signature_native_method_call_impl<true, ReturnKind,"]);
 assert.equal((wrapper.match(/v8_closed_value_inputs_shape<sizeof\.\.\.\(ArgumentKinds\)>\(args\)/gu)||[]).length,1);
 assert.ok(wrapper.includes("ArgumentKinds...>(args, closed_value_inputs)"));
 assert.doesNotMatch(wrapper,/method_id|class_id|\.Data\(|GetCurrentContext|throw_typed_error/u);
 const callback=definition(source,"_NO_INLINE_ void v8_signature_native_method_call_impl(");
 assert.equal(source.includes("ClosedValueInputs"),false);assert.equal((source.match(/_NO_INLINE_ void v8_signature_native_method_call_impl\(/gu)||[]).length,1);
 assert.ok(source.includes("template <bool FrameMayBeSupplied, uint32_t ReturnKind, GodotTSXNativeReturnOwnership ReturnOwnership, uint32_t... ArgumentKinds>\n_NO_INLINE_ void v8_signature_native_method_call_impl("));
 assert.ok(callback.includes("bool closed_value_inputs = false"));
 assert.ok(callback.includes("#if GODOTTSX_V8_PUBLIC_TARGET\n  constexpr bool adaptive_frame = v8_closed_value_input_signature<ReturnKind, ReturnOwnership, ArgumentKinds...>();\n#else\n  constexpr bool adaptive_frame = false;\n#endif"));
 assert.ok(callback.includes("using ArrayFrame = std::conditional_t<adaptive_frame, V8NativeSharedArgumentsFrame<Argument>, SuppliedFrame>"));
 assert.ok(callback.includes("using ObjectInputs = std::conditional_t<adaptive_frame, V8NativeObjectSidecars, SuppliedFrame>"));
 assert.ok(callback.includes("using SuppliedFrameStorage = std::conditional_t<FrameMayBeSupplied, ArrayFrame, uint8_t>"));
 order(callback,["if constexpr (adaptive_frame)","frame->initialize(args, closed_value_inputs)","frame->initialize(args)","snapshot_v8_signature_arguments<"]);
 assert.equal((callback.match(/if \(object_sidecars != nullptr\)/gu)||[]).length,1);
 assert.ok(callback.includes("if (!invocation_lease->held())"));
 order(callback,["try_v8_native_direct_primitive_method_call<","snapshot_v8_typed_object_receiver(","snapshot_v8_native_method_entry(","frame->initialize(args)","snapshot_v8_signature_arguments<","if (frame && frame->reentered)","resolve_record_pointer_after_callback_validation(","if (!invocation_lease->held())","GodotTSXNativeArgumentObjects validated","validated.arguments = object_sidecars->validated_objects.span();","!v8_direct_method_accepts_argument_count","GODOTTSX_TYPED_ARG_OUTPUT","prepare_v8_signature_arguments<","object_sidecars ? object_sidecars->refresh_tokens.data() : nullptr","godottsx_invoke_prepared_native_method(","refresh_v8_typed_node_tokens_after_native_call<true, true>("]);
 order(callback, ["if (has_object_tokens)", "dispatch_v8_native_object_sidecars(", "invoke(nullptr);", "invoke(frame);"]);
 const dispatch = definition(source, "_NO_INLINE_ void dispatch_v8_native_object_sidecars(");
 order(dispatch, ["V8NativeObjectSidecars sidecars;", "if (sidecars.initialize(count)) body(context, &sidecars);"]);
 return{sameCallbackAlgorithm:true,singleImplementationTemplate:true,publicTargetSelectionOnly:true,allPrimitiveExcluded:true,ineligibleUsesOriginalFrame:true,closedObjectSidecarsNotConstructed:true,userProvidedEmptyConstructors:true};
}
function verify(source = current()) { return verifyStructure(source); }
function negativeControls(){const source=current();const changes=[
 ["ArgumentKinds != GODOTTSX_ENGINE_TYPED_VALUE_OBJECT","true"],
 ["!((ArgumentKinds == GODOTTSX_ENGINE_TYPED_VALUE_BOOL","((ArgumentKinds == GODOTTSX_ENGINE_TYPED_VALUE_BOOL"],
 ["args.Length() <= 0 || size_t(args.Length()) > Capacity","false"],
 ["#if GODOTTSX_V8_PUBLIC_TARGET\n  if constexpr (v8_closed_value_input_signature","#if 1\n  if constexpr (v8_closed_value_input_signature"],
 ["if (frame && frame->reentered)","if (false)"],
 ["if (!invocation_lease->held())","false"],
 ["  V8NativeSharedArgumentsFrame() {}\n",""],
 ["  V8NativeObjectSidecars() {}\n",""],
 ["if (!closed_value_inputs) {","if (true) {"],
 ["if (object_sidecars != nullptr) {","if (frame != nullptr) {"],
 ];for(const[from,to]of changes){assert.ok(source.includes(from),from);const next=source.replaceAll(from,to);assert.throws(()=>verifyStructure(next),{name:"AssertionError"});}
 return changes.length;}
module.exports={verify,verifyStructure,negativeControls};
if(require.main===module)console.log(JSON.stringify({passed:true,...verify(),newSourceNegativeControls:negativeControls()}));
