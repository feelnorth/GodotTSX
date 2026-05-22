let nextCommandId = 1;
export function createBridgeCommand(type, payload) {
    const id = `cmd_${nextCommandId}`;
    nextCommandId += 1;
    return { id, type, payload };
}
export function createBridgeEvent(type, payload, timestamp = Date.now()) {
    return { type, payload, timestamp };
}
export function bridgeOk(commandId, value) {
    return { ok: true, commandId, value };
}
export function bridgeFail(commandId, error, errorCode = "bridge_error") {
    return { ok: false, commandId, error, errorCode };
}
export function createBridgeBatch(commands) {
    return createBridgeCommand("api_batch", { commands });
}
export function validateBridgeCommand(command) {
    const errors = [];
    if (!command.id) {
        errors.push("command.id is required");
    }
    if (!command.type) {
        errors.push("command.type is required");
    }
    if (!command.payload || typeof command.payload !== "object") {
        errors.push("command.payload must be an object");
    }
    return errors;
}
