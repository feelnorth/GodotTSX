interface ConsoleEntry {
  level: string;
  message: string;
  values: Array<string | undefined>;
  timestamp: number;
}

type ConsoleEntryFactory = (
  level: string,
  message: string,
  values: Array<string | undefined>,
  timestamp: number,
) => ConsoleEntry;

type ConsoleGetVals = (entry: object) => Array<string | undefined> | null;

type FastPushFn = (
  level: string,
  count: number,
  a0: unknown,
  a1: unknown,
  argsObj: IArguments | null,
  ts: number,
  fbCreate: ConsoleEntryFactory,
) => boolean;

type FastLog2Fn = (
  a0: unknown,
  a1: unknown,
  ts: number,
  fbCreate: ConsoleEntryFactory,
) => boolean;

interface GlobalWithConsoleCapture {
  __godottsxConsoleEntries?: ConsoleEntry[];
  console?: {
    log?: (...args: unknown[]) => void;
    warn?: (...args: unknown[]) => void;
    error?: (...args: unknown[]) => void;
  };
}

(function installConsoleCapture(
  existingCreate: ConsoleEntryFactory | null,
  existingGetVals: ConsoleGetVals | null,
  existingProto: object | null,
  epochArr: Uint32Array | null,
) {
  const g = globalThis as unknown as GlobalWithConsoleCapture;
  if (!Array.isArray(g.__godottsxConsoleEntries)) {
    g.__godottsxConsoleEntries = [];
  }
  g.console = g.console || {};

  let createEntry: ConsoleEntryFactory | null = existingCreate;
  let getVals: ConsoleGetVals | null = existingGetVals;
  let entryProto: object | null = existingProto;
  let fastPush: FastPushFn | null = null;
  let fastLog2: FastLog2Fn | null = null;

  function setFastPush(fn: unknown, fnLog2: unknown): void {
    fastPush = typeof fn === "function" ? (fn as FastPushFn) : null;
    fastLog2 = typeof fnLog2 === "function" ? (fnLog2 as FastLog2Fn) : null;
  }

  if (typeof createEntry !== "function" || typeof getVals !== "function" || !entryProto) {
    const ringObj: Array<ConsoleEntry | null> = [null, null, null, null, null, null, null, null];
    const ringVals: Array<Array<string | undefined> | null> = [null, null, null, null, null, null, null, null];
    let ringIdx = 0;
    entryProto = Object.prototype;
    createEntry = function makeConsoleEntry(
      level: string,
      message: string,
      values: Array<string | undefined>,
      timestamp: number,
    ): ConsoleEntry {
      const e: ConsoleEntry = { level, message, values, timestamp };
      const slot = ringIdx;
      ringIdx = (slot + 1) & 7;
      ringObj[slot] = e;
      ringVals[slot] = values;
      return e;
    };
    getVals = function readTrustedVals(o: object): Array<string | undefined> | null {
      for (let i = 0; i < 8; i += 1) {
        if (ringObj[i] === o) return ringVals[i];
      }
      return null;
    };
  }

  const resolvedCreate: ConsoleEntryFactory = createEntry;
  const origDate = Date;
  const origDateNow = Date && Date.now;
  const origJson = JSON;
  const origStringify = JSON && JSON.stringify;

  function nowTs(): number {
    return Date === origDate && origDate.now === origDateNow
      ? origDateNow()
      : Date.now
        ? Date.now()
        : 0;
  }

  function fmt(value: unknown): string | undefined {
    if (typeof value === "string") return value;
    try {
      return JSON === origJson && origJson.stringify === origStringify
        ? origStringify(value)
        : JSON.stringify(value);
    } catch {
      return String(value);
    }
  }

  function capture1(level: string, a0: unknown): void {
    const ts = nowTs();
    if (fastPush !== null && fastPush(level, 1, a0, undefined, null, ts, resolvedCreate)) return;
    if (epochArr !== null) epochArr[7] = 0;
    const s0 = typeof a0 === "string" ? a0 : fmt(a0);
    const vals = [s0];
    g.__godottsxConsoleEntries!.push(resolvedCreate(level, s0 === undefined ? "" : s0, vals, ts));
  }

  function capture2(level: string, a0: unknown, a1: unknown): void {
    const ts = nowTs();
    if (fastPush !== null && fastPush(level, 2, a0, a1, null, ts, resolvedCreate)) return;
    if (epochArr !== null) epochArr[7] = 0;
    const s0 = typeof a0 === "string" ? a0 : fmt(a0);
    const s1 = typeof a1 === "string" ? a1 : fmt(a1);
    const vals = [s0, s1];
    g.__godottsxConsoleEntries!.push(
      resolvedCreate(level, (s0 === undefined ? "" : s0) + " " + (s1 === undefined ? "" : s1), vals, ts),
    );
  }

  function captureMany(level: string, args: IArguments): void {
    const len = args.length;
    const ts = nowTs();
    if (fastPush !== null && len >= 1 && len <= 8 && fastPush(level, len, undefined, undefined, args, ts, resolvedCreate)) {
      return;
    }
    if (epochArr !== null) epochArr[7] = 0;
    const values = new Array<string | undefined>(len);
    for (let i = 0; i < len; i += 1) {
      values[i] = fmt(args[i]);
    }
    g.__godottsxConsoleEntries!.push(resolvedCreate(level, values.join(" "), values, ts));
  }

  g.console.log = function log(a0?: unknown, a1?: unknown): void {
    const n = arguments.length;
    if (n === 1) {
      capture1("log", a0);
      return;
    }
    if (n === 2) {
      capture2("log", a0, a1);
      return;
    }
    captureMany("log", arguments);
  };

  g.console.warn = function warn(a0?: unknown, a1?: unknown): void {
    const n = arguments.length;
    if (n === 1) {
      capture1("warn", a0);
      return;
    }
    if (n === 2) {
      capture2("warn", a0, a1);
      return;
    }
    captureMany("warn", arguments);
  };

  g.console.error = function error(a0?: unknown, a1?: unknown): void {
    const n = arguments.length;
    if (n === 1) {
      capture1("error", a0);
      return;
    }
    if (n === 2) {
      capture2("error", a0, a1);
      return;
    }
    captureMany("error", arguments);
  };

  function fastLog2WithTs(a0: unknown, a1: unknown, ts: number): void {
    if (fastLog2 !== null && fastLog2(a0, a1, ts, resolvedCreate)) return;
    if (fastPush !== null && fastPush("log", 2, a0, a1, null, ts, resolvedCreate)) return;
    if (epochArr !== null) epochArr[7] = 0;
    const s0 = typeof a0 === "string" ? a0 : fmt(a0);
    const s1 = typeof a1 === "string" ? a1 : fmt(a1);
    const vals = [s0, s1];
    g.__godottsxConsoleEntries!.push(
      resolvedCreate("log", (s0 === undefined ? "" : s0) + " " + (s1 === undefined ? "" : s1), vals, ts),
    );
  }

  return [resolvedCreate, getVals, entryProto, setFastPush, fastLog2WithTs];
});
