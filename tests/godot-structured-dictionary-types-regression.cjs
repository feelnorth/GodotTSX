#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/^\uFEFF/, "");

const variantTypes = read("js-core/godot-variant-types.ts");
const fullTs = read("js-core/generated/godot.full.generated.ts");
const fullDts = read("js-core/generated/godot.full.generated.d.ts");
const typedTs = read("js-core/generated/godot.typed.generated.ts");
const typedDts = read("js-core/generated/godot.typed.generated.d.ts");
const propertyTypePattern = (name, type) => new RegExp(`(?:get\\s+)?${name}(?:\\(\\))?: ${type}`);

for (const source of [variantTypes]) {
  assert.match(source, /export type GodotGraphEditConnectionDictionary\b/);
  assert.match(source, /from_node\?: string/);
  assert.match(source, /to_port\?: number/);
  assert.match(source, /export type GodotNavigationWaypointDetails3D\b/);
  assert.match(source, /export type GodotNavigationLinkDetails2D\b/);
  assert.match(source, /export type GodotJsonRpcRequestDictionary\b/);
  assert.match(source, /export type GodotDateTimeDictionary\b/);
  assert.match(source, /export type GodotPropertyInfoDictionary\b/);
  assert.match(source, /name: string/);
  assert.match(source, /usage\?: number/);
  assert.match(source, /export type GodotMethodInfoDictionary\b/);
  assert.match(source, /args\?: GodotArray<GodotMethodArgumentInfoDictionary>/);
  assert.match(source, /export type GodotSignalInfoDictionary\b/);
  assert.match(source, /export type GodotSignalConnectionInfoDictionary\b/);
  assert.match(source, /callable\?: CallableVariant \| GodotVariant/);
  assert.match(source, /export type GodotHttpHeadersDictionary = GodotDictionary<string, string>/);
  assert.match(source, /export type GodotAudioTagsDictionary = GodotDictionary<string, string>/);
  assert.match(source, /export type GodotPhysicsIntersection2D\b/);
  assert.match(source, /collider_id\?: number/);
  assert.match(source, /export type GodotPhysicsRayResult3D\b/);
  assert.match(source, /face_index\?: number/);
  assert.match(source, /export type GodotPhysicsRestInfo2D\b/);
  assert.match(source, /linear_velocity\?: Vector2/);
  assert.match(source, /export type GodotNetworkInterfaceDictionary\b/);
  assert.match(source, /addresses\?: PackedStringArray/);
  assert.match(source, /export type GodotTextToSpeechVoiceDictionary\b/);
  assert.match(source, /language\?: string/);
  assert.match(source, /export type GodotVisualShaderNodeConnectionDictionary\b/);
  assert.match(source, /from_node\?: number/);
  assert.match(source, /export type GodotNamedInterfaceDictionary\b/);
  assert.match(source, /id: number/);
  assert.match(source, /export type GodotTextServerGlyphDictionary\b/);
  assert.match(source, /font_rid\?: RidVariant/);
  assert.match(source, /export type GodotTextServerFontSizeCacheInfoDictionary\b/);
  assert.match(source, /viewport_oversampling\?: number/);
  assert.match(source, /export type GodotAStarGridPointDataDictionary\b/);
  assert.match(source, /weight_scale\?: number/);
  assert.match(source, /export type GodotEngineCopyrightInfoDictionary\b/);
  assert.match(source, /parts\?: GodotArray<GodotEngineCopyrightPartDictionary>/);
  assert.match(source, /export type GodotProjectGlobalClassDictionary\b/);
  assert.match(source, /base\?: string/);
  assert.match(source, /export type GodotDisplayServerFileDialogOptionDictionary\b/);
  assert.match(source, /values\?: PackedStringArray/);
  assert.match(source, /export type GodotCodeCompletionOptionDictionary\b/);
  assert.match(source, /display_text\?: string/);
}

for (const source of [fullTs, fullDts]) {
  assert.match(source, /GodotGraphEditConnectionDictionary/);
  assert.match(source, /getClosestConnectionAtPoint\(point: Vector2, maxDistance: number\): GodotGraphEditConnectionDictionary/);
  assert.match(source, /setTypeNames\(typeNames: GodotDictionary<number, string>\): void/);
  assert.match(source, /getTypeNames\(\): GodotDictionary<number, string>/);
  assert.match(source, /export type NavigationAgent3DWaypointReachedHandler = \(details: GodotNavigationWaypointDetails3D\) => void;/);
  assert.match(source, /export type NavigationAgent2DLinkReachedHandler = \(details: GodotNavigationLinkDetails2D\) => void;/);
  assert.match(source, propertyTypePattern("keywordColors", "GodotDictionary<string, Color>"));
  assert.match(source, propertyTypePattern("names", "GodotDictionary<string, number>"));
  assert.match(source, /static getDatetimeDictFromUnixTime\(unixTimeVal: number\): GodotDateTimeDictionary/);
  assert.match(source, /makeRequest\(method: string, params: GodotVariant, id: GodotVariant\): GodotJsonRpcRequestDictionary/);
  assert.match(source, /getPropertyList\(\): GodotArray<GodotPropertyInfoDictionary>/);
  assert.match(source, /getMethodList\(\): GodotArray<GodotMethodInfoDictionary>/);
  assert.match(source, /getSignalList\(\): GodotArray<GodotSignalInfoDictionary>/);
  assert.match(source, /getSignalConnectionList\(signal: string\): GodotArray<GodotSignalConnectionInfoDictionary>/);
  assert.match(source, /getIncomingConnections\(\): GodotArray<GodotSignalConnectionInfoDictionary>/);
  assert.match(source, /getScriptPropertyList\(\): GodotArray<GodotPropertyInfoDictionary>/);
  assert.match(source, /getScriptMethodList\(\): GodotArray<GodotMethodInfoDictionary>/);
  assert.match(source, /getScriptSignalList\(\): GodotArray<GodotSignalInfoDictionary>/);
  assert.match(source, /getMethodInfo\(method: string\): GodotMethodInfoDictionary/);
  assert.match(source, /static classGetSignal\(class_: string, signal: string\): GodotSignalInfoDictionary/);
  assert.match(source, /static classGetSignalList\(class_: string, noInheritance: boolean\): GodotArray<GodotSignalInfoDictionary>/);
  assert.match(source, /static classGetPropertyList\(class_: string, noInheritance: boolean\): GodotArray<GodotPropertyInfoDictionary>/);
  assert.match(source, /static classGetMethodList\(class_: string, noInheritance: boolean\): GodotArray<GodotMethodInfoDictionary>/);
  assert.match(source, /getResponseHeadersAsDictionary\(\): GodotHttpHeadersDictionary/);
  assert.match(source, propertyTypePattern("tags", "GodotAudioTagsDictionary"));
  assert.match(source, /setTags\(tags: GodotAudioTagsDictionary\): void/);
  assert.match(source, /getTags\(\): GodotAudioTagsDictionary/);
  assert.match(source, /intersectPoint\(parameters: PhysicsPointQueryParameters3D, maxResults: number\): GodotArray<GodotPhysicsIntersection3D>/);
  assert.match(source, /intersectRay\(parameters: PhysicsRayQueryParameters3D\): GodotPhysicsRayResult3D/);
  assert.match(source, /intersectShape\(parameters: PhysicsShapeQueryParameters3D, maxResults: number\): GodotArray<GodotPhysicsIntersection3D>/);
  assert.match(source, /getRestInfo\(parameters: PhysicsShapeQueryParameters3D\): GodotPhysicsRestInfo3D/);
  assert.match(source, /intersectPoint\(parameters: PhysicsPointQueryParameters2D, maxResults: number\): GodotArray<GodotPhysicsIntersection2D>/);
  assert.match(source, /intersectRay\(parameters: PhysicsRayQueryParameters2D\): GodotPhysicsRayResult2D/);
  assert.match(source, /intersectShape\(parameters: PhysicsShapeQueryParameters2D, maxResults: number\): GodotArray<GodotPhysicsIntersection2D>/);
  assert.match(source, /getRestInfo\(parameters: PhysicsShapeQueryParameters2D\): GodotPhysicsRestInfo2D/);
  assert.match(source, /static getShaderParameterList\(shader: RidVariant\): GodotArray<GodotPropertyInfoDictionary>/);
  assert.match(source, /static instanceGeometryGetShaderParameterList\(instance: RidVariant\): GodotArray<GodotPropertyInfoDictionary>/);
  assert.match(source, /static canvasItemGetInstanceShaderParameterList\(instance: RidVariant\): GodotArray<GodotPropertyInfoDictionary>/);
  assert.match(source, /static getLocalInterfaces\(\): GodotArray<GodotNetworkInterfaceDictionary>/);
  assert.match(source, /static ttsGetVoices\(\): GodotArray<GodotTextToSpeechVoiceDictionary>/);
  assert.match(source, /getNodeConnections\(type: VisualShaderType\): GodotArray<GodotVisualShaderNodeConnectionDictionary>/);
  assert.match(source, /fontGetSizeCacheInfo\(fontRid: RidVariant\): GodotArray<GodotTextServerFontSizeCacheInfoDictionary>/);
  assert.match(source, /shapedTextGetGlyphs\(shaped: RidVariant\): GodotArray<GodotTextServerGlyphDictionary>/);
  assert.match(source, /shapedTextSortLogical\(shaped: RidVariant\): GodotArray<GodotTextServerGlyphDictionary>/);
  assert.match(source, /shapedTextGetEllipsisGlyphs\(shaped: RidVariant\): GodotArray<GodotTextServerGlyphDictionary>/);
  assert.match(source, /getPointDataInRegion\(region: Rect2i\): GodotArray<GodotAStarGridPointDataDictionary>/);
  assert.match(source, /static getInterfaces\(\): GodotArray<GodotNamedInterfaceDictionary>/);
  assert.match(source, /static getCopyrightInfo\(\): GodotArray<GodotEngineCopyrightInfoDictionary>/);
  assert.match(source, /static getGlobalClassList\(\): GodotArray<GodotProjectGlobalClassDictionary>/);
  assert.match(source, /options: GodotArray<GodotDisplayServerFileDialogOptionDictionary>/);
  assert.match(source, /getCodeCompletionOptions\(\): GodotArray<GodotCodeCompletionOptionDictionary>/);
  assert.match(source, /filterCodeCompletionCandidates\(candidates: GodotArray<GodotCodeCompletionOptionDictionary>\): GodotArray<GodotCodeCompletionOptionDictionary>/);
}

assert.match(
  typedTs,
  /getClosestConnectionAtPoint\(point: Vector2, maxDistance: number = 4.0\): GodotGraphEditConnectionDictionary/,
);
assert.match(
  typedDts,
  /getClosestConnectionAtPoint\(point: Vector2, maxDistance\?: number\): GodotGraphEditConnectionDictionary/,
);

for (const source of [typedTs, typedDts]) {
  assert.match(source, /GodotGraphEditConnectionDictionary/);
  assert.match(source, /setTypeNames\(value: GodotDictionary<number, string>\): void/);
  assert.match(source, /setTypeNames2\(typeNames: GodotDictionary<number, string>\): void/);
  assert.match(source, /getTypeNames\(\): GodotDictionary<number, string>/);
  assert.match(source, propertyTypePattern("keywordColors", "GodotDictionary<string, Color>"));
  assert.match(source, propertyTypePattern("names", "GodotDictionary<string, number>"));
  assert.match(source, /static getDatetimeDictFromUnixTime\(unixTimeVal: number\): GodotDateTimeDictionary/);
  assert.match(source, /makeRequest\(method: string, params: GodotVariant, id: GodotVariant\): GodotJsonRpcRequestDictionary/);
  assert.match(source, /getPropertyList\(\): GodotArray<GodotPropertyInfoDictionary>/);
  assert.match(source, /getMethodList\(\): GodotArray<GodotMethodInfoDictionary>/);
  assert.match(source, /getSignalList\(\): GodotArray<GodotSignalInfoDictionary>/);
  assert.match(source, /getSignalConnectionList\(signal: string\): GodotArray<GodotSignalConnectionInfoDictionary>/);
  assert.match(source, /getIncomingConnections\(\): GodotArray<GodotSignalConnectionInfoDictionary>/);
  assert.match(source, /getScriptPropertyList\(\): GodotArray<GodotPropertyInfoDictionary>/);
  assert.match(source, /getScriptMethodList\(\): GodotArray<GodotMethodInfoDictionary>/);
  assert.match(source, /getScriptSignalList\(\): GodotArray<GodotSignalInfoDictionary>/);
  assert.match(source, /getMethodInfo\(method: string\): GodotMethodInfoDictionary/);
  assert.match(source, /static classGetSignal\(class_: string, signal: string\): GodotSignalInfoDictionary/);
  assert.match(source, /getResponseHeadersAsDictionary\(\): GodotHttpHeadersDictionary/);
  assert.match(source, propertyTypePattern("tags", "GodotAudioTagsDictionary"));
  assert.match(source, /setTags2\(tags: GodotAudioTagsDictionary\): void/);
  assert.match(source, /getTags2\(\): GodotAudioTagsDictionary/);
  assert.match(source, /intersectPoint\(parameters: PhysicsPointQueryParameters3D, maxResults\??: number(?: = 32)?\): GodotArray<GodotPhysicsIntersection3D>/);
  assert.match(source, /intersectRay\(parameters: PhysicsRayQueryParameters3D\): GodotPhysicsRayResult3D/);
  assert.match(source, /intersectShape\(parameters: PhysicsShapeQueryParameters3D, maxResults\??: number(?: = 32)?\): GodotArray<GodotPhysicsIntersection3D>/);
  assert.match(source, /getRestInfo\(parameters: PhysicsShapeQueryParameters3D\): GodotPhysicsRestInfo3D/);
  assert.match(source, /intersectPoint\(parameters: PhysicsPointQueryParameters2D, maxResults\??: number(?: = 32)?\): GodotArray<GodotPhysicsIntersection2D>/);
  assert.match(source, /intersectRay\(parameters: PhysicsRayQueryParameters2D\): GodotPhysicsRayResult2D/);
  assert.match(source, /intersectShape\(parameters: PhysicsShapeQueryParameters2D, maxResults\??: number(?: = 32)?\): GodotArray<GodotPhysicsIntersection2D>/);
  assert.match(source, /getRestInfo\(parameters: PhysicsShapeQueryParameters2D\): GodotPhysicsRestInfo2D/);
  assert.match(source, /static getShaderParameterList\(shader: RidVariant\): GodotArray<GodotPropertyInfoDictionary>/);
  assert.match(source, /static instanceGeometryGetShaderParameterList\(instance: RidVariant\): GodotArray<GodotPropertyInfoDictionary>/);
  assert.match(source, /static canvasItemGetInstanceShaderParameterList\(instance: RidVariant\): GodotArray<GodotPropertyInfoDictionary>/);
  assert.match(source, /static getLocalInterfaces\(\): GodotArray<GodotNetworkInterfaceDictionary>/);
  assert.match(source, /static ttsGetVoices\(\): GodotArray<GodotTextToSpeechVoiceDictionary>/);
  assert.match(source, /getNodeConnections\(type: number\): GodotArray<GodotVisualShaderNodeConnectionDictionary>/);
  assert.match(source, /fontGetSizeCacheInfo\(fontRid: RidVariant\): GodotArray<GodotTextServerFontSizeCacheInfoDictionary>/);
  assert.match(source, /shapedTextGetGlyphs\(shaped: RidVariant\): GodotArray<GodotTextServerGlyphDictionary>/);
  assert.match(source, /shapedTextSortLogical\(shaped: RidVariant\): GodotArray<GodotTextServerGlyphDictionary>/);
  assert.match(source, /shapedTextGetEllipsisGlyphs\(shaped: RidVariant\): GodotArray<GodotTextServerGlyphDictionary>/);
  assert.match(source, /getPointDataInRegion\(region: Rect2i\): GodotArray<GodotAStarGridPointDataDictionary>/);
  assert.match(source, /static getInterfaces\(\): GodotArray<GodotNamedInterfaceDictionary>/);
  assert.match(source, /static getCopyrightInfo\(\): GodotArray<GodotEngineCopyrightInfoDictionary>/);
  assert.match(source, /static getGlobalClassList\(\): GodotArray<GodotProjectGlobalClassDictionary>/);
  assert.match(source, /options: GodotArray<GodotDisplayServerFileDialogOptionDictionary>/);
  assert.match(source, /getCodeCompletionOptions\(\): GodotArray<GodotCodeCompletionOptionDictionary>/);
  assert.match(source, /filterCodeCompletionCandidates\(candidates: GodotArray<GodotCodeCompletionOptionDictionary>\): GodotArray<GodotCodeCompletionOptionDictionary>/);
}
assert.match(typedTs, /static classGetSignalList\(class_: string, noInheritance: boolean = false\): GodotArray<GodotSignalInfoDictionary>/);
assert.match(typedTs, /static classGetPropertyList\(class_: string, noInheritance: boolean = false\): GodotArray<GodotPropertyInfoDictionary>/);
assert.match(typedTs, /static classGetMethodList\(class_: string, noInheritance: boolean = false\): GodotArray<GodotMethodInfoDictionary>/);
assert.match(typedDts, /static classGetSignalList\(class_: string, noInheritance\?: boolean\): GodotArray<GodotSignalInfoDictionary>/);
assert.match(typedDts, /static classGetPropertyList\(class_: string, noInheritance\?: boolean\): GodotArray<GodotPropertyInfoDictionary>/);
assert.match(typedDts, /static classGetMethodList\(class_: string, noInheritance\?: boolean\): GodotArray<GodotMethodInfoDictionary>/);

assert.doesNotMatch(fullTs, /getClosestConnectionAtPoint\(point: Vector2, maxDistance: number\): GodotDictionary \{/);
assert.doesNotMatch(typedTs, /getClosestConnectionAtPoint\(point: Vector2, maxDistance: number = 4.0\): GodotVariant \{/);
assert.doesNotMatch(fullTs, /getPropertyList\(\): GodotArray<GodotDictionary<string, GodotVariant>>/);
assert.doesNotMatch(typedTs, /getPropertyList\(\): GodotVariant/);
assert.doesNotMatch(fullTs, /getResponseHeadersAsDictionary\(\): GodotDictionary \{/);
assert.doesNotMatch(typedTs, /getResponseHeadersAsDictionary\(\): GodotDictionary \{/);
assert.doesNotMatch(fullTs, /tags\(\): GodotDictionary \{/);
assert.doesNotMatch(typedTs, /tags\(\): GodotDictionary \{/);
assert.doesNotMatch(fullTs, /intersectRay\(parameters: PhysicsRayQueryParameters3D\): GodotDictionary \{/);
assert.doesNotMatch(typedTs, /intersectPoint\(parameters: PhysicsPointQueryParameters3D, maxResults: number = 32\): GodotVariant \{/);
assert.doesNotMatch(fullTs, /getLocalInterfaces\(\): GodotArray<GodotDictionary<string, GodotVariant>>/);
assert.doesNotMatch(typedTs, /getLocalInterfaces\(\): GodotVariant/);
assert.doesNotMatch(fullTs, /getNodeConnections\(type: VisualShaderType\): GodotArray<GodotDictionary<string, GodotVariant>>/);
assert.doesNotMatch(typedTs, /shapedTextGetGlyphs\(shaped: RidVariant\): GodotVariant/);
assert.doesNotMatch(typedTs, /getPointDataInRegion\(region: Rect2i\): GodotVariant/);
assert.doesNotMatch(fullTs, /getGlobalClassList\(\): GodotArray<GodotDictionary<string, GodotVariant>>/);
assert.doesNotMatch(fullTs, /options: GodotArray<GodotDictionary<string, GodotVariant>>/);
assert.doesNotMatch(fullTs, /getCodeCompletionOptions\(\): GodotArray<GodotDictionary<string, GodotVariant>>/);

console.log("Godot structured dictionary type regression passed.");
