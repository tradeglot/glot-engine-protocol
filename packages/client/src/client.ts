// Engine Protocol client: JSON-RPC requests with ids, lifecycle (spec §3) and typed helpers
// for common methods. Transport-neutral (spec §2).
import {
  PROTOCOL_VERSIONS,
  type Binding,
  type Caller,
  type CheckDiagnostic,
  type BacktestParams,
  type BacktestResult,
  type FileChange,
  type ImportDataParams,
  type ImportDataResult,
  type InitializeResult,
  type ProfileParams,
  type RpcErrorBody,
  type RpcMessage,
  type RpcResponse,
} from "./protocol";
import type {
  MonteCarloParams,
  MonteCarloResult,
  OptimizeParams,
  OptimizeResult,
  ProfileResult,
  RepaintParams,
  RepaintResult,
  WalkForwardParams,
  WalkForwardResult,
} from "./analysis";
import type { ExplainResult } from "./explain";
import type { PackParams, PackResult } from "./package";
import type { TestListResult, TestRunResult } from "./testing";
import type { Transport } from "./transport";

export class EngineError extends Error {
  readonly code: number;
  readonly glt: string | undefined;
  readonly data: RpcErrorBody["data"];
  constructor(method: string, body: RpcErrorBody) {
    super(`${method}: ${body.message}`);
    this.name = "EngineError";
    this.code = body.code;
    this.glt = body.data?.glt;
    this.data = body.data;
  }
}

type Pending = { method: string; resolve: (v: unknown) => void; reject: (e: unknown) => void };
type NotificationListener = (method: string, params: unknown) => void;

export interface ClientInfo {
  name: string;
  version: string;
}

export class EngineClient {
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private listeners: NotificationListener[] = [];
  private fatalReason: string | null = null;
  info: InitializeResult | null = null;

  constructor(
    private readonly transport: Transport,
    private readonly caller: Caller = "user",
  ) {
    transport.onMessage((m) => this.receive(m));
    transport.onFatal((reason) => {
      this.fatalReason = reason;
      for (const p of this.pending.values()) p.reject(new Error(reason));
      this.pending.clear();
    });
  }

  /** `engine/initialize` then `engine/initialized` (spec §3). */
  async start(client: ClientInfo, binding: Binding = "postMessage"): Promise<InitializeResult> {
    this.info = await this.request<InitializeResult>("engine/initialize", {
      protocolVersions: PROTOCOL_VERSIONS,
      client,
      binding,
    });
    this.notify("engine/initialized", {});
    return this.info;
  }

  request<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    if (this.fatalReason) return Promise.reject(new Error(this.fatalReason));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { method, resolve: resolve as (v: unknown) => void, reject });
      this.transport.send({
        jsonrpc: "2.0",
        id,
        method,
        params: { ...params, _meta: { caller: this.caller } },
      });
    });
  }

  notify(method: string, params: Record<string, unknown> = {}): void {
    this.transport.send({ jsonrpc: "2.0", method, params });
  }

  onNotification(listener: NotificationListener): () => void {
    this.listeners.push(listener);
    return () => (this.listeners = this.listeners.filter((l) => l !== listener));
  }

  openWorkspace(root: string): Promise<{ root: string }> {
    return this.request("workspace/open", { root });
  }

  /** Sent as a request, so callers can await it; the spec also allows a notification. */
  filesChanged(changes: FileChange[]): Promise<unknown> {
    return this.request("workspace/files.changed", { changes });
  }

  check(files: string[]): Promise<{ diagnostics: CheckDiagnostic[] }> {
    return this.request("compile/check", { files });
  }

  /** What one program does, in plain words (spec §4.7). Optional: ask `serves("compile/explain")`. */
  explain(file: string, lang?: string): Promise<ExplainResult> {
    return this.request("compile/explain", lang === undefined ? { file } : { file, lang });
  }

  /** Registers a CSV file of the workspace as a dataset. */
  importData(params: ImportDataParams): Promise<ImportDataResult> {
    return this.request("data/import", { ...params });
  }

  /** Runs one backtest; the result holds a glot-report document. */
  backtest(params: BacktestParams): Promise<BacktestResult> {
    return this.request("backtest/run", { ...params });
  }

  /** True when the engine lists `method`; ask before calling an optional method (spec §4). */
  serves(method: string): boolean {
    return this.info?.capabilities.methods.includes(method) ?? false;
  }

  optimize(params: OptimizeParams): Promise<OptimizeResult> {
    return this.request("backtest/optimize", { ...params });
  }

  walkForward(params: WalkForwardParams): Promise<WalkForwardResult> {
    return this.request("backtest/walkForward", { ...params });
  }

  monteCarlo(params: MonteCarloParams): Promise<MonteCarloResult> {
    return this.request("backtest/monteCarlo", { ...params });
  }

  repaintCheck(params: RepaintParams): Promise<RepaintResult> {
    return this.request("backtest/repaintCheck", { ...params });
  }

  profile(params: ProfileParams): Promise<ProfileResult> {
    return this.request("profile/run", { ...params });
  }

  listTests(entry: string): Promise<TestListResult> {
    return this.request("test/list", { entry });
  }

  /** Runs the `test` blocks of one file, or the one called `name`. */
  runTests(entry: string, name?: string): Promise<TestRunResult> {
    return this.request("test/run", name === undefined ? { entry } : { entry, name });
  }

  pack(params: PackParams): Promise<PackResult> {
    return this.request("package/pack", { ...params });
  }

  /** One LSP message in the `lsp/message` envelope; returns the server's reply and notifications. */
  async lsp(message: unknown): Promise<unknown[]> {
    const r = await this.request<{ messages: unknown[] }>("lsp/message", { message });
    return r.messages ?? [];
  }

  /** One DAP message in the `debug/dap` envelope; returns the response and events. */
  async dap(message: unknown): Promise<unknown[]> {
    const r = await this.request<{ messages: unknown[] }>("debug/dap", { message });
    return r.messages ?? [];
  }

  async shutdown(): Promise<void> {
    await this.request("engine/shutdown");
    this.notify("engine/exit");
    this.transport.close();
  }

  private receive(m: RpcMessage): void {
    if ("id" in m && m.id !== null && ("result" in m || "error" in m)) {
      const r = m as RpcResponse;
      const p = this.pending.get(r.id as number);
      if (!p) return;
      this.pending.delete(r.id as number);
      if (r.error) p.reject(new EngineError(p.method, r.error));
      else p.resolve(r.result);
      return;
    }
    if ("method" in m && !("id" in m)) {
      for (const l of this.listeners) l(m.method, m.params);
    }
  }
}
