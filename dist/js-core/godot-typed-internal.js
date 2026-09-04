const materializationStack = [];
export function materializeTypedObject(ctor, nativeObject, classId) {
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
export function peekTypedObjectMaterialization(ctor) {
    for (let index = materializationStack.length - 1; index >= 0; index -= 1) {
        const frame = materializationStack[index];
        if (frame.ctor === ctor)
            return frame;
    }
    return undefined;
}
export function beginTypedObjectInheritanceMaterialization(ctor, nativeObject, classId) {
    materializationStack.push({ ctor, nativeObject, classId });
}
export function finishTypedObjectMaterialization(ctor) {
    for (let index = materializationStack.length - 1; index >= 0; index -= 1) {
        if (materializationStack[index].ctor === ctor) {
            materializationStack.splice(index, 1);
            return;
        }
    }
}
