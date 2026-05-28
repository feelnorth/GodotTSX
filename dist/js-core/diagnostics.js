export class CommercialDiagnostics {
    constructor(options = {}) {
        this.logs = [];
        this.papiTraces = [];
        this.errors = [];
        this.sessionId = options.sessionId ?? `session_${Date.now().toString(36)}`;
        this.now = options.now ?? Date.now;
    }
    log(level, source, event, details, message) {
        const entry = {
            level,
            source,
            event,
            message,
            details,
            timestamp: this.now(),
            sessionId: this.sessionId,
        };
        this.logs.push(entry);
        return entry;
    }
    tracePapi(trace) {
        const entry = {
            ...trace,
            timestamp: trace.timestamp ?? this.now(),
        };
        this.papiTraces.push(entry);
        return entry;
    }
    captureError(error, context = {}) {
        const errorLike = error && typeof error === "object" ? error : undefined;
        const entry = {
            ...context,
            name: typeof errorLike?.name === "string" ? errorLike.name : "Error",
            message: typeof errorLike?.message === "string" ? errorLike.message : String(error),
            errorCode: typeof errorLike?.errorCode === "string" ? errorLike.errorCode : undefined,
            details: "details" in (errorLike ?? {}) ? errorLike?.details : undefined,
            timestamp: this.now(),
            sessionId: this.sessionId,
        };
        this.errors.push(entry);
        return entry;
    }
    createReport(name) {
        return {
            name,
            sessionId: this.sessionId,
            createdAt: this.now(),
            logs: [...this.logs],
            papiTraces: [...this.papiTraces],
            errors: [...this.errors],
        };
    }
    toMarkdown(report = this.createReport("commercial-diagnostics")) {
        const lines = [
            `# ${report.name}`,
            "",
            `- sessionId: ${report.sessionId}`,
            `- logs: ${report.logs.length}`,
            `- papiTraces: ${report.papiTraces.length}`,
            `- errors: ${report.errors.length}`,
            "",
            "## Errors",
        ];
        if (report.errors.length === 0) {
            lines.push("- none");
        }
        else {
            for (const item of report.errors) {
                lines.push(`- [${item.errorCode ?? item.name}] ${item.message}`);
            }
        }
        lines.push("", "## PAPI Trace");
        if (report.papiTraces.length === 0) {
            lines.push("- none");
        }
        else {
            for (const item of report.papiTraces) {
                const target = item.target === undefined ? "" : ` target=${String(item.target)}`;
                const member = item.method ? ` method=${item.method}` : item.property ? ` property=${item.property}` : "";
                const error = item.errorCode ? ` errorCode=${item.errorCode}` : "";
                lines.push(`- ${item.op}${target}${member} ok=${item.ok} durationMs=${item.durationMs}${error}`);
            }
        }
        return `${lines.join("\n")}\n`;
    }
}
export function createCommercialDiagnostics(options = {}) {
    return new CommercialDiagnostics(options);
}
