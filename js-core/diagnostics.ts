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

export class CommercialDiagnostics {
  readonly sessionId: string;
  private readonly now: () => number;
  private readonly logs: CommercialDiagnosticsLogEntry[] = [];
  private readonly apiTraces: CommercialDiagnosticsApiTrace[] = [];
  private readonly errors: CommercialDiagnosticsErrorEntry[] = [];

  constructor(options: CommercialDiagnosticsOptions = {}) {
    this.sessionId = options.sessionId ?? `session_${Date.now().toString(36)}`;
    this.now = options.now ?? Date.now;
  }

  log(
    level: CommercialDiagnosticsLogLevel,
    source: string,
    event: string,
    details?: unknown,
    message?: string,
  ): CommercialDiagnosticsLogEntry {
    const entry: CommercialDiagnosticsLogEntry = {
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

  traceApi(trace: Omit<CommercialDiagnosticsApiTrace, "timestamp"> & { readonly timestamp?: number }): CommercialDiagnosticsApiTrace {
    const entry: CommercialDiagnosticsApiTrace = {
      ...trace,
      timestamp: trace.timestamp ?? this.now(),
    };
    this.apiTraces.push(entry);
    return entry;
  }

  captureError(error: unknown, context: Record<string, unknown> = {}): CommercialDiagnosticsErrorEntry {
    const errorLike = error && typeof error === "object" ? error as Record<string, unknown> : undefined;
    const entry: CommercialDiagnosticsErrorEntry = {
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

  createReport(name: string): CommercialDiagnosticsReport {
    return {
      name,
      sessionId: this.sessionId,
      createdAt: this.now(),
      logs: [...this.logs],
      apiTraces: [...this.apiTraces],
      errors: [...this.errors],
    };
  }

  toMarkdown(report = this.createReport("commercial-diagnostics")): string {
    const lines = [
      `# ${report.name}`,
      "",
      `- sessionId: ${report.sessionId}`,
      `- logs: ${report.logs.length}`,
      `- apiTraces: ${report.apiTraces.length}`,
      `- errors: ${report.errors.length}`,
      "",
      "## Errors",
    ];
    if (report.errors.length === 0) {
      lines.push("- none");
    } else {
      for (const item of report.errors) {
        lines.push(`- [${item.errorCode ?? item.name}] ${item.message}`);
      }
    }
    lines.push("", "## API Trace");
    if (report.apiTraces.length === 0) {
      lines.push("- none");
    } else {
      for (const item of report.apiTraces) {
        const target = item.target === undefined ? "" : ` target=${String(item.target)}`;
        const member = item.method ? ` method=${item.method}` : item.property ? ` property=${item.property}` : "";
        const error = item.errorCode ? ` errorCode=${item.errorCode}` : "";
        lines.push(`- ${item.op}${target}${member} ok=${item.ok} durationMs=${item.durationMs}${error}`);
      }
    }
    return `${lines.join("\n")}\n`;
  }
}

export function createCommercialDiagnostics(options: CommercialDiagnosticsOptions = {}): CommercialDiagnostics {
  return new CommercialDiagnostics(options);
}
