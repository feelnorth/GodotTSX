export type CommercialDiagnosticsLogLevel = "debug" | "info" | "warn" | "error" | "fatal";
export type DiagnosticLevel = CommercialDiagnosticsLogLevel;
export type CommercialDiagnosticsApiOperation = string;
export interface CommercialDiagnosticsOptions {
    readonly sessionId?: string;
    readonly now?: () => number;
}
export interface CommercialDiagnosticsLogEntry {
    readonly level: CommercialDiagnosticsLogLevel;
    readonly source: string;
    readonly event: string;
    readonly message?: string;
    readonly details?: unknown;
    readonly timestamp: number;
    readonly sessionId: string;
}
export type RuntimeLogEntry = CommercialDiagnosticsLogEntry;
export interface CommercialDiagnosticsApiTrace {
    readonly op: CommercialDiagnosticsApiOperation;
    readonly target?: string;
    readonly method?: string;
    readonly property?: string;
    readonly durationMs: number;
    readonly ok: boolean;
    readonly errorCode?: string;
    readonly timestamp: number;
}
export type ApiTraceEntry = CommercialDiagnosticsApiTrace;
export interface CommercialDiagnosticsErrorEntry {
    readonly name: string;
    readonly message: string;
    readonly errorCode?: string;
    readonly details?: unknown;
    readonly phase?: string;
    readonly timestamp: number;
    readonly sessionId: string;
    readonly [key: string]: unknown;
}
export type DiagnosticErrorEntry = CommercialDiagnosticsErrorEntry;
export interface CommercialDiagnosticsReport {
    readonly name: string;
    readonly sessionId: string;
    readonly createdAt: number;
    readonly logs: readonly CommercialDiagnosticsLogEntry[];
    readonly apiTraces: readonly CommercialDiagnosticsApiTrace[];
    readonly errors: readonly CommercialDiagnosticsErrorEntry[];
}
export declare class CommercialDiagnostics {
    readonly sessionId: string;
    private readonly now;
    private readonly logs;
    private readonly apiTraces;
    private readonly errors;
    constructor(options?: CommercialDiagnosticsOptions);
    log(level: CommercialDiagnosticsLogLevel, source: string, event: string, details?: unknown, message?: string): CommercialDiagnosticsLogEntry;
    traceApi(trace: Omit<CommercialDiagnosticsApiTrace, "timestamp"> & {
        readonly timestamp?: number;
    }): CommercialDiagnosticsApiTrace;
    captureError(error: unknown, context?: Record<string, unknown>): CommercialDiagnosticsErrorEntry;
    createReport(name: string): CommercialDiagnosticsReport;
    toMarkdown(report?: CommercialDiagnosticsReport): string;
}
export declare function createCommercialDiagnostics(options?: CommercialDiagnosticsOptions): CommercialDiagnostics;
