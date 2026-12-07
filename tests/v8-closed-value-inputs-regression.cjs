"use strict";
// 新门直接读取真实生产全文；不重跑C++/V8、Runtime、Godot或任何计时。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),s=require("./helpers/v8-closed-value-inputs-source.cjs"),{profile}=require("./helpers/v8-native-callback-data-source.cjs");
const dir="artifacts/windows-v8-closed-value-inputs/20261028-01",read=file=>fs.readFileSync(path.join(s.root,file)),json=file=>JSON.parse(read(file));
function verifyLegacyFixtureReader(){
 const reader=require("./helpers/v8-closed-value-inputs-legacy-fixture-reader.cjs");
 assert.equal(reader.fixtureSha256,"c1f4aedd9eb3116a94b7fbd50176f25bdafb904e073f53c580f37c0c90c8ab2d");
 assert.equal(reader.before,'const binding=read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),arena=');
 assert.equal(reader.after,'const binding=require("./v8-closed-value-inputs-source.cjs").restore(read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),"v8_typed_bindings.cpp"),arena=');
 const observation=reader.inspectExport();assert.equal(observation.inverseSha256,reader.fixtureSha256);assert.equal(observation.exportType,"function");assert.equal(observation.onlyBindingReadChanged,true);assert.equal(observation.cppInvoked,false);
 assert.throws(()=>reader.adapt(reader.before+reader.before),{name:"AssertionError"});assert.throws(()=>reader.adapt(reader.after),{name:"AssertionError"});
 const filter=reader.install();try{assert.equal(path.resolve(filter.fixturePath),path.resolve(reader.fixturePath));assert.equal(filter.reads,0);const m=new (require("node:module"))(reader.fixturePath,module);m.filename=reader.fixturePath;m.paths=module.paths;m._compile(fs.readFileSync(reader.fixturePath,"utf8"),reader.fixturePath);assert.equal(filter.reads,1);assert.equal(typeof m.exports,"function");}finally{filter.restore();}
 return{oldFixtureSha256:reader.fixtureSha256,onlyOneModuleFilename:true,onlyBindingReadChanged:true,exportType:observation.exportType,cppInvoked:false};
}
function order(text,parts){let at=-1;for(const part of parts){at=text.indexOf(part,at+1);assert.ok(at>=0,"保留阶段顺序："+part);}}
function verifyStructure(source){
 const signature=s.take(source,"constexpr bool v8_closed_value_input_signature(");
 for(const part of ["sizeof...(ArgumentKinds) > 0","v8_owned_native_value_completion(ReturnKind, ReturnOwnership)","ArgumentKinds != GODOTTSX_ENGINE_TYPED_VALUE_OBJECT","!((ArgumentKinds == GODOTTSX_ENGINE_TYPED_VALUE_BOOL","ArgumentKinds == GODOTTSX_ENGINE_TYPED_VALUE_INT","ArgumentKinds == GODOTTSX_ENGINE_TYPED_VALUE_FLOAT) && ...)"])assert.ok(signature.includes(part),part);
 const shape=s.take(source,"bool v8_closed_value_inputs_shape(");
 assert.ok(shape.includes("args.Length() <= 0 || size_t(args.Length()) > Capacity"));
 assert.ok(shape.includes("value->IsObject() && !is_v8_native_variant_wrapper(value.As<v8::Object>())"));
 assert.doesNotMatch(shape,/->Get\(|require_|record->|native_ptr|Set|New\(/u);
 const frame=s.take(source,"struct V8NativeSharedArgumentsFrame"),sidecars=s.take(source,"struct V8NativeObjectSidecars");
 assert.ok(frame.includes("  V8NativeSharedArgumentsFrame() {}"));assert.ok(sidecars.includes("  V8NativeObjectSidecars() {}"));
 assert.ok(frame.includes("GodotTSXCallLocalArray<V8NativeSuppliedArgument, GODOTTSX_TYPED_MAX_ARGS> arguments;"));
 assert.ok(frame.includes("std::optional<V8NativeObjectSidecars> object_sidecars;"));
 assert.ok(frame.includes("if (!arguments.initialize(args.Length())) return false;"));
 assert.ok(frame.includes("if (!closed_value_inputs) {\n      if (!object_sidecars.emplace().initialize(args.Length())) return false;"));
 assert.ok(frame.includes("for (int index = 0; index < args.Length(); ++index)"));
 assert.ok(sidecars.includes("return validated_objects.initialize(count) && refresh_tokens.initialize(count);"));
 assert.ok(frame.indexOf(" arguments;")<frame.indexOf(" object_sidecars;"));assert.ok(sidecars.indexOf(" validated_objects;")<sidecars.indexOf(" refresh_tokens;"));
 const wrapper=s.take(source,"void v8_signature_native_method_call(");
 order(wrapper,["bool closed_value_inputs = false;","#if defined(_WIN32)","v8_closed_value_input_signature<","v8_closed_value_inputs_shape<","#endif","if constexpr (sizeof...(ArgumentKinds) == 0)","v8_signature_native_method_call_impl<false, ReturnKind,","v8_signature_native_method_call_impl<true, ReturnKind,"]);
 assert.equal((wrapper.match(/v8_closed_value_inputs_shape<sizeof\.\.\.\(ArgumentKinds\)>\(args\)/gu)||[]).length,1);
 assert.ok(wrapper.includes("ArgumentKinds...>(args, closed_value_inputs)"));
 assert.doesNotMatch(wrapper,/method_id|class_id|\.Data\(|GetCurrentContext|throw_typed_error/u);
 const callback=s.take(source,"_NO_INLINE_ void v8_signature_native_method_call_impl(");
 assert.equal(source.includes("ClosedValueInputs"),false);assert.equal((source.match(/_NO_INLINE_ void v8_signature_native_method_call_impl\(/gu)||[]).length,1);
 assert.ok(source.includes("template <bool FrameMayBeSupplied, uint32_t ReturnKind, GodotTSXNativeReturnOwnership ReturnOwnership, uint32_t... ArgumentKinds>\n_NO_INLINE_ void v8_signature_native_method_call_impl("));
 assert.ok(callback.includes("bool closed_value_inputs = false"));
 assert.ok(callback.includes("#if defined(_WIN32)\n  constexpr bool adaptive_frame = v8_closed_value_input_signature<ReturnKind, ReturnOwnership, ArgumentKinds...>();\n#else\n  constexpr bool adaptive_frame = false;\n#endif"));
 assert.ok(callback.includes("using ArrayFrame = std::conditional_t<adaptive_frame, V8NativeSharedArgumentsFrame, V8NativeSuppliedFrame>"));
 assert.ok(callback.includes("using ObjectInputs = std::conditional_t<adaptive_frame, V8NativeObjectSidecars, V8NativeSuppliedFrame>"));
 assert.ok(callback.includes("using SuppliedFrameStorage = std::conditional_t<FrameMayBeSupplied, ArrayFrame, uint8_t>"));
 order(callback,["if constexpr (adaptive_frame)","frame->initialize(args, closed_value_inputs)","object_sidecars = frame->object_sidecars ? &*frame->object_sidecars : nullptr;","frame->initialize(args)","object_sidecars = frame;","snapshot_v8_signature_arguments<"]);
 assert.equal((callback.match(/if \(object_sidecars != nullptr\)/gu)||[]).length,2);
 assert.ok(callback.includes("receiver.record->invocation_lease_count.load(std::memory_order_relaxed) == UINT32_MAX"));
 order(callback,["try_v8_native_direct_primitive_method_call<","snapshot_v8_typed_object_receiver(","snapshot_v8_native_method_entry(","frame->initialize(args)","snapshot_v8_signature_arguments<","if (frame && frame->reentered)","resolve_record_pointer_after_callback_validation(","receiver.record->invocation_lease_count.load(std::memory_order_relaxed) == UINT32_MAX","GodotTSXNativeArgumentObjects validated;","validated.arguments = object_sidecars->validated_objects.span();","!v8_direct_method_accepts_argument_count","GODOTTSX_TYPED_ARG_OUTPUT","prepare_v8_signature_arguments<","pin_receiver_for_js_turn(","object_sidecars ? object_sidecars->refresh_tokens.data() : nullptr","godottsx_invoke_prepared_native_method(","refresh_v8_typed_node_tokens_after_native_call<true, true>("]);
 return{sameCallbackAlgorithm:true,singleImplementationTemplate:true,win32SelectionOnly:true,allPrimitiveExcluded:true,ineligibleUsesOriginalFrame:true,closedObjectSidecarsNotConstructed:true,userProvidedEmptyConstructors:true};
}
function verify(source=s.load()){
 const text=source.replace(/\r/g,"");assert.equal(s.sha(text),s.baseline.afterNormalizedSha256,"直接读取新生产全文");assert.equal(s.sha(source),s.baseline.afterRawSha256,"生产落地原始字节");
 const old=s.restore(text,s.baseline.name),raw=s.restore(source,s.baseline.name,true);
 assert.equal(s.sha(old),s.baseline.beforeNormalizedSha256);assert.equal(s.sha(raw),s.baseline.beforeSha256);
 assert.equal(profile(text,false).source,profile(old,false).source,"compact整源投影完全不变");
 assert.equal(s.baseline.otherSources.length,108);for(const row of s.baseline.otherSources)assert.equal(s.sha(read(row.path)),row.sha256,"其他108份生产输入不变："+row.path);
 const canonical=["struct V8NativeSuppliedArgument","struct V8NativeSuppliedFrame","bool read_v8_typed_argument_envelope(","bool snapshot_v8_native_call_argument(","bool snapshot_v8_native_compatibility_argument(","bool snapshot_v8_signature_argument(","constexpr bool v8_owned_native_value_completion("];
 for(const marker of canonical)assert.equal(s.take(text,marker),s.take(old,marker),"新源canonical正文原样："+marker);
 const structure=verifyStructure(text);
 for(const [file,hash]of Object.entries(s.baseline.evidence))assert.equal(s.sha(read(file)),hash,"封存证明原件："+file);
 const r3=dir+"/revision-3",qualification=json(r3+"/qualification-r3.json"),good=json(r3+"/proof-r3/good-final/report.json"),sourceProof=json(r3+"/source-proof-r3.json"),proposal=json(r3+"/proposal-r3.json");
 assert.equal(s.baseline.proposalRevision,3);assert.equal(s.baseline.proposalSubrevision,3);
 assert.equal(qualification.passed,true);assert.equal(qualification.revision,3);assert.equal(qualification.subrevision,3);assert.equal(qualification.sourceAfterSha256,s.sha(text));assert.equal(qualification.sourceBeforeSha256,s.baseline.beforeSha256);
 assert.equal(qualification.manifestSha256,s.sha(read(r3+"/proposal-r3.json")));assert.equal(proposal.afterNormalizedSha256,s.sha(text));assert.deepEqual(proposal.chunks,s.baseline.chunks);
 assert.equal(s.sha(read(r3+"/candidate-r3-v8_typed_bindings.cpp")),s.sha(text));
 assert.equal(qualification.sourceProof.sha256,s.sha(read(r3+"/source-proof-r3.json")));assert.equal(sourceProof.sourceAfterSha256,s.sha(text));assert.equal(sourceProof.passed,true);
 for(const key of ["inverseNormalized","inverseOriginalCRLfBytes","generatorReproducesEntireCandidate","oneImplementationTemplate","originalFrameMayBeSuppliedDimension","eligibleWin32OnlySharedFrame","ineligibleAndNonWindowsUseOriginalFrame","userProvidedEmptyConstructors"])assert.equal(sourceProof[key],true,key);
 assert.equal(sourceProof.reversibleChunks,9);assert.equal(sourceProof.compactFullSource.same,true);assert.equal(sourceProof.compactFullSource.sha256,s.sha(profile(text,false).source));
 assert.equal(sourceProof.constructorNegatives.length,2);assert.deepEqual(sourceProof.constructorNegatives.map(x=>x.removed),["V8NativeSharedArgumentsFrame","V8NativeObjectSidecars"]);for(const row of sourceProof.constructorNegatives)assert.equal(row.rejected,true);
 for(const marker of canonical)assert.equal(sourceProof.canonicalBodiesUnchanged[marker],s.sha(s.take(text,marker)));
 assert.deepEqual(sourceProof.other108NativeSources,s.baseline.otherSources);assert.deepEqual(qualification.sourceProof.reusedShapeEvidence,sourceProof.reusedShapeEvidence);
 for(const [file,hash]of Object.entries(qualification.toolingSha256))assert.equal(s.sha(read(r3+"/"+file)),hash,"新算法证明工具冻结："+file);
 for(const [file,hash]of Object.entries(qualification.independentOracleUnchanged)){assert.equal(s.sha(read(r3+"/"+file)),hash);assert.equal(s.sha(read(dir+"/revision-2/tooling-final/"+file)),hash);}
 assert.equal(good.passed,true);assert.equal(good.cases,1137);assert.equal(good.checks,18532);assert.equal(good.closedCases,446);assert.equal(good.fallbackCases,691);assert.equal(good.sourceAfterSha256,s.sha(text));
 assert.equal(qualification.good.programSha256,good.programSha256);assert.equal(s.sha(read(r3+"/proof-r3/good-final/contract.cpp")),good.programSha256);
 assert.equal(json(r3+"/proof-r3/good-final/compile.json").status,0);const execution=json(r3+"/proof-r3/good-final/execution.json");assert.equal(execution.status,0);assert.equal(JSON.parse(execution.stdout).checks,good.checks);
 for(const [file,hash]of Object.entries(good.frozen))assert.equal(s.sha(read(file)),hash,"原oracle不变："+file);
 assert.equal(qualification.negativeAlgorithms.length,7);for(const control of qualification.negativeAlgorithms){const prefix=r3+"/proof-r3/"+control.name;assert.equal(control.compilationStatus,0);assert.equal(control.executionStatus,41);assert.equal(json(prefix+"/compile.json").status,0);assert.equal(json(prefix+"/execution.json").status,41);assert.equal(s.sha(read(prefix+"/contract.cpp")),control.programSha256);assert.equal(json(prefix+"/report.json").rejected,true);assert.equal(json(prefix+"/report.json").sourceAfterSha256,s.sha(text));}
 const shape=json(dir+"/shape-v8-r1-report.json"),reused=sourceProof.reusedShapeEvidence;
 assert.equal(shape.passed,true);assert.equal(shape.proposalRevision,2);assert.equal(shape.proposalSha256,s.sha(read(dir+"/revision-2/proposal.json")));
 assert.equal(shape.candidateSha256,s.sha(read(dir+"/revision-2/candidate-v8_typed_bindings.cpp")));assert.notEqual(shape.candidateSha256,s.sha(text));
 assert.equal(reused.reportSha256,s.sha(read(dir+"/shape-v8-r1-report.json")));assert.equal(reused.evidenceCandidateSha256,shape.candidateSha256);assert.equal(reused.newCandidateSha256,s.sha(text));assert.equal(reused.newRealV8Runs,0);
 assert.equal(reused.identicalShapeBody,true);assert.equal(reused.identicalBrandBody,true);assert.equal(reused.shapeFunctionSha256,shape.shapeFunctionSha256);assert.equal(reused.brandFunctionSha256,shape.brandFunctionSha256);
 assert.equal(shape.realFunctionCallbackInfo,true);assert.equal(shape.exactCandidateShapeCompiled,true);assert.equal(shape.exactExistingBrandCompiled,true);assert.equal(shape.zeroAllocationClaim,false);
 assert.equal(s.sha(s.take(text,"template <size_t Capacity>\nbool v8_closed_value_inputs_shape(")),shape.shapeFunctionSha256);
 assert.equal(s.sha(read("native/godottsx_runtime/backends/v8/v8_native_variant_wrapper.cpp")),shape.brandFileSha256);
 assert.equal(s.sha(s.take(read("native/godottsx_runtime/backends/v8/v8_native_variant_wrapper.cpp").toString("utf8"),"bool is_v8_native_variant_wrapper(")),shape.brandFunctionSha256);
 assert.equal(s.sha(read(dir+"/shape-v8-r1-production.cpp")),shape.programSha256);assert.deepEqual(shape.modes.map(x=>x.mode),["default","jitless"]);
 for(const mode of shape.modes){const file=dir+"/shape-v8-r1-"+mode.mode+".json";assert.equal(s.sha(read(file)),mode.receiptSha256);const receipt=json(file);assert.equal(receipt.status,0);const rows=receipt.stdout.trim().split(/\r?\n/u).map(line=>JSON.parse(line)),summary=rows.find(row=>row.summary);assert.equal(summary.checks,20);assert.equal(summary.failures,0);assert.equal(rows.filter(row=>row.ok===true).length,20);assert.equal(mode.handles.callbacks,8192);assert.equal(mode.handles.zeroAllocationClaim,false);}
 for(const flag of ["runtimeLaunched","godotLaunched","timingCollected"])assert.equal(shape[flag],false);
 assert.deepEqual(s.baseline.historicalReaderOrder,["v8-closed-value-inputs-source.restore -> 7449","v8-callback-scope-completion-source.restore -> 0610","v8-static-required-object-source.restore -> 95ed","earlier existing source readers unchanged"]);
 return{...structure,legacyFixtureReadBoundary:verifyLegacyFixtureReader(),actualRawSha256:s.sha(source),actualNormalizedSha256:s.sha(text),otherProductionSources:108,compactUnchanged:true,canonicalBodies:canonical.length,differentialCases:good.cases,differentialChecks:good.checks,badAlgorithmsRejected:qualification.negativeAlgorithms.length,reusedRealV8ShapeChecks:40,reusedShapeEvidenceCandidateSha256:shape.candidateSha256,newCandidateSha256:s.sha(text),evidenceFiles:Object.keys(s.baseline.evidence).length,newRuntimeBuilds:0,newFormalRuns:0,newCaptures:0};
}
function negativeControls(){const source=s.load().replace(/\r/g,"");const changes=[
 ["ArgumentKinds != GODOTTSX_ENGINE_TYPED_VALUE_OBJECT","true"],
 ["!((ArgumentKinds == GODOTTSX_ENGINE_TYPED_VALUE_BOOL","((ArgumentKinds == GODOTTSX_ENGINE_TYPED_VALUE_BOOL"],
 ["args.Length() <= 0 || size_t(args.Length()) > Capacity","false"],
 ["#if defined(_WIN32)\n  if constexpr (v8_closed_value_input_signature","#if 1\n  if constexpr (v8_closed_value_input_signature"],
 ["if (frame && frame->reentered)","if (false)"],
 ["receiver.record->invocation_lease_count.load(std::memory_order_relaxed) == UINT32_MAX","false"],
 ["  V8NativeSharedArgumentsFrame() {}\n",""],
 ["  V8NativeObjectSidecars() {}\n",""],
 ["if (!closed_value_inputs) {","if (true) {"],
 ["if (object_sidecars != nullptr) for (int index","if (frame != nullptr) for (int index"],
 ];for(const[from,to]of changes){assert.ok(source.includes(from),from);const next=source.replace(from,to);assert.throws(()=>verifyStructure(next),{name:"AssertionError"});assert.throws(()=>s.restore(next,s.baseline.name),{name:"AssertionError"});}
 for(const marker of ["V8NativeSharedArgumentsFrame","V8NativeObjectSidecars"])assert.throws(()=>s.restore("struct "+marker+" {};",s.baseline.name),{name:"AssertionError"});return changes.length;}
module.exports={verify,verifyStructure,negativeControls,verifyLegacyFixtureReader};
if(require.main===module)console.log(JSON.stringify({passed:true,...verify(),newSourceNegativeControls:negativeControls()}));
