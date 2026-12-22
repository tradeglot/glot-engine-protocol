// Engine Protocol 1.0 message shapes (spec/engine-protocol-1.0.md: §1 message layer,
// §2 bindings, §7 errors). Bodies follow schema/methods.schema.json.

export const PROTOCOL_VERSIONS = ["1.0"] as const;

/** A decimal string (`"0.35"`, preferred) or a JSON number, zero or more (spec §1). */
export type Amount = string | number;

export type Binding = "stdio" | "postMessage";

/** Reference from JSON to a bulk-data Arrow frame (spec §1). */
export interface FrameRef {
  frame: string;
  schema: "bars/1" | "series/1" | "equity/1" | "trades/1" | (string & {});
  rows: number;
}

export interface RpcRequest {
  jsonrpc: "2.0";
  id: number;
  method: string;
  params?: unknown;
}
export interface RpcNotification {
  jsonrpc: "2.0";
  method: string;
  params?: unknown;
}
export interface RpcErrorBody {
  code: number;
  message: string;
  data?: { glt?: string; [k: string]: unknown };
}
export interface RpcResponse {
  jsonrpc: "2.0";
  id: number | null;
  result?: unknown;
  error?: RpcErrorBody;
}
export type RpcMessage = RpcRequest | RpcNotification | RpcResponse;

/** One message of the postMessage binding (spec §2). Frames are transferred ArrayBuffers. */
export interface Envelope {
  msg: RpcMessage;
  frames: Record<string, ArrayBuffer>;
}

/** Engine error codes (spec §7). */
export const ErrorCode = {
  ParseError: -32700,
  InvalidRequest: -32600,
  MethodNotFound: -32601,
  InvalidParams: -32602,
  InternalError: -32603,
  ServerNotInitialized: -32002,
  RequestCancelled: -32800,
  NotSupportedHere: -33001,
  SignInRequired: -33002,
  QuotaExceeded: -33003,
  ForbiddenCaller: -33004,
  WorkspaceNotOpen: -33005,
  CompileFailed: -33006,
  LimitExceeded: -33007,
  DataUnavailable: -33008,
} as const;

export interface InitializeResult {
  protocolVersion: string;
  engineVersion: string;
  capabilities: {
    methods: string[];
    threads?: boolean;
    simd?: boolean;
    /** Arrow frame schemas this engine can send (spec §5); absent means none. */
    frames?: FrameRef["schema"][];
  };
}

/** `compile/check` diagnostic; lines and columns start at 1. */
export interface CheckDiagnostic {
  file: string;
  range: { startLine: number; startColumn: number; endLine: number; endColumn: number };
  severity: "error" | "warning" | "info";
  code: string;
  message: string;
  fixes?: { title: string; edit?: unknown }[];
}

/** `workspace/files.changed` entry. */
export type FileChange = { path: string; content: string } | { path: string; deleted: true };

/** Who is calling (spec §6). The front-end core sets it; never an extension or an AI tool. */
export type Caller = "user" | "cli" | `extension:${string}` | `ai:${string}`;

/** Symbol profile, account and costs for a CSV dataset. Costs must be stated or
 * turned off with `costs: "none"` (GLT-E1201). */
export interface DataProfile {
  costs?: "none";
  capital?: Amount;
  currency?: string;
  spread?: Amount;
  slippage?: Amount;
  commissionPct?: Amount;
  point?: Amount;
  qtyStep?: Amount;
  minQty?: Amount;
  priceBasis?: "bid" | "last";
  volumeKind?: "tick" | "real";
  license?: string;
}

export interface ImportDataParams {
  file: string;
  dataset: string;
  symbol: string;
  timeframe?: string;
  profile?: DataProfile;
}

export interface ImportDataResult {
  dataset: string;
  bars: number;
  from: number;
  to: number;
  timeframe: string;
}

/** One file of the program's package sent with a run (spec §4.1, schema `PackageFile`). */
export interface PackageFile {
  /** Relative `/` path inside the package, no `.` or `..` segment, at most 255 bytes. */
  path: string;
  /** Content as standard base64 with `=` padding. */
  base64: string;
}

/** Caps on `packageFiles` (spec §4.1); the 16 MiB message limit of §2 still applies. */
export const PACKAGE_FILE_LIMITS = {
  maxEntries: 4_096,
  maxPathBytes: 255,
  maxTotalBytes: 256 * 1024 * 1024,
} as const;

/** Resource level whose limits apply to a run (spec §4.2; the Glot spec §13). */
export type ResourceLevel = 1 | 2 | 3;

export interface BacktestParams {
  entry: string;
  data: { dataset: string; symbol: string; timeframe: string; from: number; to: number };
  split?: { inSamplePct?: number; outOfSamplePct?: number; gapBars?: number; mode?: "tail" };
  inputs?: Record<string, unknown>;
  seed?: number;
  /** Package files the run reads, such as ML models (spec §4.1). */
  packageFiles?: PackageFile[];
  /** Limits to apply; when absent the engine decides (spec §4.2). */
  resourceLevel?: ResourceLevel;
  /** glot-report version of the result, 1.0 when absent (spec §4.4). */
  reportVersion?: "1.0" | "1.1";
}

/** `profile/run` takes the same parameters as `backtest/run`. */
export type ProfileParams = BacktestParams;

export interface BacktestResult {
  runId: string;
  /** A glot-report document (published in the glot-report-schema repository). */
  report: unknown;
}

/** `convert/<language>` params (methods.schema.json `ConvertParams`). */
export interface ConvertParams {
  source: string;
  languageVersion?: string;
  sizeMode?: "close_to_original" | "portable";
  allowAiRepair?: boolean;
}

/** One conversion report line. */
export interface ConvertItem {
  /** 1-based source line; 0 is about the whole program. */
  line: number;
  code: string | null;
  severity: "warning" | "not_converted" | "note";
  message: string;
  group?: string;
  /** What to do about it. */
  hint?: string;
}

/** `convert/<language>` result (methods.schema.json `ConvertResult`). */
export interface ConvertResult {
  glot: string;
  reportId: string;
  summary: {
    converted: number;
    warnings: number;
    notConverted: number;
    compatUsed: string[];
    aiAssistedLines: number;
    needsFix?: number;
    behaviorChanges?: number;
    displayNotes?: number;
  };
  lineMap?: [number, number][];
  items: ConvertItem[];
}

export type ConvertLanguage = "pine" | "mql5" | "mql4";

export type ExportTarget = "pine-v6" | "mql5" | "mql4";

/** `convert/export` params (methods.schema.json `ExportParams`). */
export interface ExportParams {
  /** Glot source. */
  source: string;
  target: ExportTarget;
}

/** One export report line: a construct that needs attention on the target. */
export interface ExportItem {
  /** 1-based Glot line; 0 is about the whole program. */
  line: number;
  code: string | null;
  /** `approx` can differ on the target, `none` left a TODO in the code, `note` is information. */
  level: "approx" | "none" | "note";
  message: string;
}

/** `convert/export` result (methods.schema.json `ExportResult`). */
export interface ExportResult {
  target: ExportTarget;
  code: string;
  exportId: string;
  summary: {
    statements: number;
    approx: number;
    none: number;
    /** False while a TODO stands in the code. */
    complete: boolean;
  };
  items: ExportItem[];
}
