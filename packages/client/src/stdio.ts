// The stdio binding (spec §2): LSP-style `Content-Length` headers. An Arrow frame is sent
// before the JSON message that references it, with `Content-Type:
// application/vnd.apache.arrow.stream` and `Frame-Id` headers.
import type { RpcMessage } from "./protocol";
import type { Transport } from "./transport";

export const ARROW_STREAM = "application/vnd.apache.arrow.stream";
/** Largest JSON message (spec §2); bigger data must travel as a frame. */
export const MAX_JSON_BYTES = 16 * 1024 * 1024;

export interface DecodedMessage {
  msg: RpcMessage;
  /** Frames received since the previous JSON message, by frame id. */
  frames: Record<string, Uint8Array>;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function part(headers: Record<string, string>, body: Uint8Array): Uint8Array {
  const head = Object.entries({ "Content-Length": String(body.length), ...headers })
    .map(([k, v]) => `${k}: ${v}\r\n`)
    .join("");
  const h = enc.encode(head + "\r\n");
  const out = new Uint8Array(h.length + body.length);
  out.set(h, 0);
  out.set(body, h.length);
  return out;
}

/** Encodes one message, preceded by its frames. */
export function encodeMessage(
  msg: RpcMessage,
  frames: Record<string, Uint8Array> = {},
): Uint8Array {
  const body = enc.encode(JSON.stringify(msg));
  if (body.length > MAX_JSON_BYTES) throw new Error("JSON message over 16 MiB; send a frame");
  const parts = Object.entries(frames).map(([id, data]) =>
    part({ "Content-Type": ARROW_STREAM, "Frame-Id": id }, data),
  );
  parts.push(part({}, body));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function indexOfHeaderEnd(buf: Uint8Array): number {
  for (let i = 0; i + 3 < buf.length; i++) {
    if (buf[i] === 13 && buf[i + 1] === 10 && buf[i + 2] === 13 && buf[i + 3] === 10) return i;
  }
  return -1;
}

/** Incremental decoder: push byte chunks as they arrive, get whole messages back. */
export class StdioDecoder {
  private buf = new Uint8Array(0);
  private frames: Record<string, Uint8Array> = {};

  push(chunk: Uint8Array): DecodedMessage[] {
    const joined = new Uint8Array(this.buf.length + chunk.length);
    joined.set(this.buf, 0);
    joined.set(chunk, this.buf.length);
    this.buf = joined;
    const out: DecodedMessage[] = [];
    for (;;) {
      const end = indexOfHeaderEnd(this.buf);
      if (end < 0) break;
      const headers = new Map<string, string>();
      for (const line of dec.decode(this.buf.subarray(0, end)).split("\r\n")) {
        const colon = line.indexOf(":");
        if (colon > 0)
          headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
      }
      const length = Number(headers.get("content-length"));
      if (!Number.isInteger(length) || length < 0) throw new Error("missing Content-Length header");
      const start = end + 4;
      if (this.buf.length < start + length) break;
      const body = this.buf.slice(start, start + length);
      this.buf = this.buf.slice(start + length);
      const frameId = headers.get("frame-id");
      if (headers.get("content-type") === ARROW_STREAM && frameId) {
        this.frames[frameId] = body;
        continue;
      }
      out.push({ msg: JSON.parse(dec.decode(body)) as RpcMessage, frames: this.frames });
      this.frames = {};
    }
    return out;
  }
}

/** Minimal stream shapes, so Node child processes and test doubles both fit. */
export interface ByteSink {
  write(data: Uint8Array): unknown;
  end?(): unknown;
}
export interface ByteSource {
  on(event: "data", listener: (chunk: Uint8Array) => void): unknown;
  on(event: "error" | "close", listener: (reason?: unknown) => void): unknown;
}

/** Transport over the stdio binding, for example `glot engine --stdio` as a child process. */
export class StdioTransport implements Transport {
  private listeners: ((msg: RpcMessage) => void)[] = [];
  private fatal: ((reason: string) => void)[] = [];
  private readonly decoder = new StdioDecoder();
  /** Frames that came with the most recent message, by frame id. */
  lastFrames: Record<string, Uint8Array> = {};

  constructor(
    private readonly sink: ByteSink,
    source: ByteSource,
  ) {
    source.on("data", (chunk) => {
      for (const m of this.decoder.push(chunk)) {
        this.lastFrames = m.frames;
        for (const l of this.listeners) l(m.msg);
      }
    });
    source.on("error", (reason) => this.fail(String(reason ?? "engine stream failed")));
    source.on("close", () => this.fail("engine closed the connection"));
  }
  send(msg: RpcMessage): void {
    this.sink.write(encodeMessage(msg));
  }
  onMessage(listener: (msg: RpcMessage) => void): void {
    this.listeners.push(listener);
  }
  onFatal(listener: (reason: string) => void): void {
    this.fatal.push(listener);
  }
  close(): void {
    this.sink.end?.();
  }
  private fail(reason: string): void {
    for (const f of this.fatal) f(reason);
    this.fatal = [];
  }
}
