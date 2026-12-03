"use strict";
globalThis.Object.defineProperty(exports, "__esModule", { value: true });
exports.materializeTypedObject = materializeTypedObject;
exports.peekTypedObjectMaterialization = peekTypedObjectMaterialization;
exports.beginTypedObjectInheritanceMaterialization = beginTypedObjectInheritanceMaterialization;
exports.finishTypedObjectMaterialization = finishTypedObjectMaterialization;
const materializationStack = [];
function materializeTypedObject(ctor, nativeObject, classId) {
    const frame = { ctor, nativeObject, classId };
    materializationStack.push(frame);
    try {
        return Reflect.construct(ctor, []);
    }
    finally {
        const index = materializationStack.lastIndexOf(frame);
        if (index >= 0)
            materializationStack.splice(index, 1);
    }
}
function peekTypedObjectMaterialization(ctor) {
    for (let index = materializationStack.length - 1; index >= 0; index -= 1) {
        const frame = materializationStack[index];
        if (frame.ctor === ctor)
            return frame;
    }
    return undefined;
}
function beginTypedObjectInheritanceMaterialization(ctor, nativeObject, classId) {
    materializationStack.push({ ctor, nativeObject, classId });
}
function finishTypedObjectMaterialization(ctor) {
    for (let index = materializationStack.length - 1; index >= 0; index -= 1) {
        if (materializationStack[index].ctor === ctor) {
            materializationStack.splice(index, 1);
            return;
        }
    }
}
