import { describe, expect, it } from "vitest";
import { EngineClient, EngineError, ErrorCode, InProcessTransport, type RpcMessage } from "../src";

function fakeEngine(onRequest: (m: { id?: number; method: string; params?: any }) => unknown) {
  return {
    handle(msg: RpcMessage): RpcMessage | null {
      const m = msg as { id?: number; method: string; params?: any };
      const result = onRequest(m);
      if (m.id === undefined) return null;
      if (result instanceof Error) {
        return { jsonrpc: "2.0", id: m.id, error: { code: -33005, message: result.message } };
      }
      return { jsonrpc: "2.0", id: m.id, result };
    },
  };
}

describe("EngineClient", () => {
  it("runs the lifecycle and sends caller in _meta", async () => {
    const seen: any[] = [];
    const client = new EngineClient(
      new InProcessTransport(
        fakeEngine((m) => {
          seen.push(m);
          return m.method === "engine/initialize"
            ? { protocolVersion: "1.0", engineVersion: "9.9.9", capabilities: {} }
            : null;
        }),
      ),
    );
    const info = await client.start({ name: "test", version: "0" });
    expect(info.engineVersion).toBe("9.9.9");
    await Promise.resolve();
    await Promise.resolve();
    expect(seen.map((m) => m.method)).toEqual(["engine/initialize", "engine/initialized"]);
    expect(seen[0].params._meta.caller).toBe("user");
    expect(seen[0].params.protocolVersions).toEqual(["1.0"]);
  });

  it("turns error responses into EngineError with the code", async () => {
    const client = new EngineClient(
      new InProcessTransport(fakeEngine(() => new Error("call workspace/open first"))),
    );
    const e = await client.check(["a.glot"]).catch((x) => x);
    expect(e).toBeInstanceOf(EngineError);
    expect(e.code).toBe(ErrorCode.WorkspaceNotOpen);
  });

  it("unwraps lsp/message replies", async () => {
    const client = new EngineClient(
      new InProcessTransport(fakeEngine(() => ({ messages: [{ id: 1, result: 2 }] }))),
    );
    expect(await client.lsp({ jsonrpc: "2.0", id: 1, method: "initialize" })).toEqual([
      { id: 1, result: 2 },
    ]);
  });

  it("sends packageFiles and resourceLevel with backtest/run unchanged", async () => {
    const seen: any[] = [];
    const client = new EngineClient(
      new InProcessTransport(
        fakeEngine((m) => {
          seen.push(m);
          return { runId: "r1", report: {} };
        }),
      ),
    );
    const packageFiles = [{ path: "models/m.glotml/model.onnx", base64: "Zm9v" }];
    await client.backtest({
      entry: "main.glot",
      data: { dataset: "d", symbol: "TG:FX:XAUUSD", timeframe: "H1", from: 0, to: 1 },
      packageFiles,
      resourceLevel: 2,
    });
    expect(seen[0].method).toBe("backtest/run");
    expect(seen[0].params.packageFiles).toEqual(packageFiles);
    expect(seen[0].params.resourceLevel).toBe(2);
  });
});
