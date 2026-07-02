let nextMessageId = 1;
export function createEditorTsHostMessage(type, payload) {
    const id = `editor-ts-host-${nextMessageId}`;
    nextMessageId += 1;
    return {
        id,
        type,
        payload,
        timestamp: Date.now(),
    };
}
export function isEditorTsHostMessage(value) {
    return validateEditorTsHostMessage(value).length === 0;
}
export function validateEditorTsHostMessage(value) {
    const errors = [];
    if (!value || typeof value !== "object") {
        return ["message must be an object"];
    }
    const message = value;
    if (typeof message.id !== "string" || message.id.length === 0) {
        errors.push("message.id is required");
    }
    if (!isMessageType(message.type)) {
        errors.push("message.type is invalid");
    }
    if (!message.payload || typeof message.payload !== "object" || Array.isArray(message.payload)) {
        errors.push("message.payload must be an object");
    }
    else if (isMessageType(message.type)) {
        validatePayload(message.type, message.payload, errors);
    }
    if (typeof message.timestamp !== "number" || !Number.isFinite(message.timestamp)) {
        errors.push("message.timestamp must be a finite number");
    }
    return errors;
}
function validatePayload(type, payload, errors) {
    if (type === "behaviour_event") {
        const event = payload.event;
        if (!event || typeof event !== "object" || Array.isArray(event)) {
            errors.push("payload.event must be an object");
            return;
        }
        if (typeof event.type !== "string" || event.type.length === 0) {
            errors.push("payload.event.type is required");
        }
        return;
    }
    if (type === "api_call") {
        validateApiCallPayload(payload, "payload", errors);
        return;
    }
    if (type === "api_batch") {
        if (!Array.isArray(payload.commands)) {
            errors.push("payload.commands must be an array");
            return;
        }
        payload.commands.forEach((command, index) => {
            if (!command || typeof command !== "object" || Array.isArray(command)) {
                errors.push(`payload.commands[${index}] must be an object`);
                return;
            }
            validateApiCallPayload(command, `payload.commands[${index}]`, errors);
        });
        return;
    }
    if (type === "api_result") {
        if (typeof payload.requestId !== "string" || payload.requestId.length === 0) {
            errors.push("payload.requestId is required");
        }
        if (typeof payload.ok !== "boolean") {
            errors.push("payload.ok is required");
        }
        if (payload.ok === false) {
            if (typeof payload.errorCode !== "string" || payload.errorCode.length === 0) {
                errors.push("payload.errorCode is required when ok is false");
            }
            if (typeof payload.error !== "string" || payload.error.length === 0) {
                errors.push("payload.error is required when ok is false");
            }
        }
        return;
    }
    if (type === "runtime_log") {
        if (typeof payload.level !== "string" || payload.level.length === 0) {
            errors.push("payload.level is required");
        }
        if (typeof payload.event !== "string" || payload.event.length === 0) {
            errors.push("payload.event is required");
        }
        return;
    }
    if (type === "fatal" && (typeof payload.message !== "string" || payload.message.length === 0)) {
        errors.push("payload.message is required");
    }
}
function validateApiCallPayload(payload, path, errors) {
    if (typeof payload.op !== "string" || payload.op.length === 0) {
        errors.push(`${path}.op is required`);
    }
    if (!payload.params || typeof payload.params !== "object" || Array.isArray(payload.params)) {
        errors.push(`${path}.params must be an object`);
    }
}
function isMessageType(value) {
    return (value === "behaviour_event" ||
        value === "api_call" ||
        value === "api_batch" ||
        value === "api_result" ||
        value === "godot.signal" ||
        value === "godot.callable" ||
        value === "runtime_log" ||
        value === "fatal");
}
