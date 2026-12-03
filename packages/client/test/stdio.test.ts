import { describe, expect, it } from "vitest";
import { EventEmitter } from "node:events";
import { EngineClient, StdioDecoder, StdioTransport, encodeMessage, type RpcMessage } from "../src";

const msg: RpcMessage = { jsonrpc: "2.0", id: 1, method: "compile/check", params: { files: [] } };

describe("stdio binding", () => {
  it("round-trips a message with a frame sent before it", () => {
    const frame = new Uint8Array([1, 2, 3, 4]);
    const bytes = encodeMessage(msg, { f1: frame });
    const text = new TextDecoder().decode(bytes);
    expect(text.indexOf("Frame-Id: f1")).toBeLessThan(text.indexOf('"jsonrpc"'));
    const out = new StdioDecoder().push(bytes);
    expect(out).toHaveLength(1);
    expect(out[0]!.msg).toEqual(msg);
    expect([...out[0]!.frames.f1!]).toEqual([1, 2, 3, 4]);
  });

  it("decodes messages split across chunks at any byte", () => {
    const bytes = new Uint8Array([...encodeMessage(msg), ...encodeMessage({ ...msg, id: 2 })]);
    for (let cut = 1; cut < bytes.length; cut += 7) {
      const d = new StdioDecoder();
      const got = [...d.push(bytes.subarray(0, cut)), ...d.push(bytes.subarray(cut))];
      expect(got.map((m) => (m.msg as { id: number }).id)).toEqual([1, 2]);
    }
  });

  it("counts Content-Length in bytes, not characters", () => {
    const vi: RpcMessage = { jsonrpc: "2.0", method: "x", params: { text: "Lệnh mua" } };
    expect(new StdioDecoder().push(encodeMessage(vi))[0]!.msg).toEqual(vi);
  });

  it("drives the client over a fake engine process", async () => {
    const stdout = new EventEmitter();
    const decoder = new StdioDecoder();
    const stdin = {
      write(data: Uint8Array) {
        for (const { msg: m } of decoder.push(data)) {
          const req = m as { id?: number };
          if (req.id === undefined) continue;
          const result = { protocolVersion: "1.0", engineVersion: "0.0.1", capabilities: {} };
          stdout.emit("data", encodeMessage({ jsonrpc: "2.0", id: req.id, result }));
        }
      },
    };
    const client = new EngineClient(new StdioTransport(stdin, stdout), "cli");
    const info = await client.start({ name: "test", version: "0" }, "stdio");
    expect(info.protocolVersion).toBe("1.0");
  });

  it("rejects pending requests when the engine exits", async () => {
    const stdout = new EventEmitter();
    const client = new EngineClient(new StdioTransport({ write() {} }, stdout), "cli");
    const pending = client.check(["a.glot"]);
    stdout.emit("close");
    await expect(pending).rejects.toThrow("engine closed the connection");
  });
});
