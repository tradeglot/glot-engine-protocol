# @tradeglot/engine-protocol-client

Engine Protocol 1.0 client: JSON-RPC ids, lifecycle (spec §3), `_meta.caller` on every request (§6), errors as `EngineError` (§7).

- Public entry: `src/index.ts`
- `transport.ts`: `Transport`, `WorkerTransport` (postMessage binding), `InProcessTransport`
- `stdio.ts`: `encodeMessage`, `StdioDecoder`, `StdioTransport` (stdio binding, frames before their message)
- Depends on: nothing (no runtime dependencies).
- Test: `pnpm --filter @tradeglot/engine-protocol-client test`
