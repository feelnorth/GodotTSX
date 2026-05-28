import type { GodotApiOperation } from "./godot-api.js";
export declare type CommercialDiagnosticsLogLevel = "debug" | "info" | "warn" | "error" | "fatal";
export declare type DiagnosticLevel = CommercialDiagnosticsLogLevel;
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
export declare type RuntimeLogEntry = CommercialDiagnosticsLogEntry;
export interface CommercialDiagnosticsPapiTrace {
    readonly op: GodotApiOperation;
    readonly target?: string;
    readonly method?: string;
    readonly property?: string;
    readonly durationMs: number;
    readonly ok: boolean;
    readonly errorCode?: string;
    readonly timestamp: number;
}
export declare type PapiTraceEntry = CommercialDiagnosticsPapiTrace;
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
export declare type DiagnosticErrorEntry = CommercialDiagnosticsErrorEntry;
export interface CommercialDiagnosticsReport {
    readonly name: string;
    readonly sessionId: string;
    readonly createdAt: number;
    readonly logs: readonly CommercialDiagnosticsLogEntry[];
    readonly papiTraces: readonly CommercialDiagnosticsPapiTrace[];
    readonly errors: readonly CommercialDiagnosticsErrorEntry[];
}
export declare class CommercialDiagnostics {
    readonly sessionId: string;
    private readonly now;
    private readonly logs;
    private readonly papiTraces;
    private readonly errors;
    constructor(options?: CommercialDiagnosticsOptions);
    log(level: CommercialDiagnosticsLogLevel, source: string, event: string, details?: unknown, message?: string): CommercialDiagnosticsLogEntry;
    tracePapi(trace: Omit<CommercialDiagnosticsPapiTrace, "timestamp"> & {
        readonly timestamp?: number;
    }): CommercialDiagnosticsPapiTrace;
    captureError(error: unknown, context?: Record<string, unknown>): CommercialDiagnosticsErrorEntry;
    createReport(name: string): CommercialDiagnosticsReport;
    toMarkdown(report?: CommercialDiagnosticsReport): string;
}
export declare function createCommercialDiagnostics(options?: CommercialDiagnosticsOptions): CommercialDiagnostics;
