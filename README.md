# Glot Engine Protocol

The open protocol between a Glot front end (the web Glot Studio, the `glot` command line tool, editor extensions) and the Glot engine (compiler, virtual machine, backtester, debugger, packager). Front ends never link engine internals; everything goes through these messages.

> **Status: draft 0.1, in development.** Glot is not released yet. Method names and payloads may change until version 1.0 is frozen. After that, every 1.x version only adds optional fields, optional methods and new enum values, and protocol 1.0 stays served for 24 months after 2.0 ships.

## What is in this repository

| Path                                                         | Content                                                                                                                                                                   | License    |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| [`spec/engine-protocol-1.0.md`](spec/engine-protocol-1.0.md) | The specification: JSON-RPC 2.0 message layer, `stdio` and `postMessage` bindings, lifecycle, methods, Arrow frame schemas, callers and permissions, errors, run contract | CC BY 4.0  |
| [`schema/methods.schema.json`](schema/methods.schema.json)   | JSON Schema (draft 2020-12) for params and results                                                                                                                        | Apache 2.0 |
| [`examples/`](examples/)                                     | Example message bodies, validated in CI                                                                                                                                   | Apache 2.0 |
| [`packages/client`](packages/client)                         | `@tradeglot/engine-protocol-client`: TypeScript client, `postMessage` and `stdio` transports                                                                              | Apache 2.0 |
| [`packages/conformance`](packages/conformance)               | `@tradeglot/engine-protocol-conformance`: schema checks for client and engine test suites                                                                                 | Apache 2.0 |

## The protocol in one minute

- **Messages:** JSON-RPC 2.0, method names `family/name` (`engine`, `workspace`, `compile`, `lsp`, `test`, `backtest`, `convert`, `debug`, `replay`, `package`, `data`).
- **Bulk data** (bars, equity curves, trades, plotted series) never travels as JSON: it is an Apache Arrow IPC stream frame referenced by a `FrameRef`.
- **Exact numbers:** times are Unix milliseconds UTC; prices and money are decimal strings (`"4116.40"`).
- **Callers:** every request names its caller (`user`, `cli`, `extension:<id>`, `ai:<name>`). The engine refuses `package/sign` and every `deploy/*` method to AI callers, always: AI never places a real-money order. No `deploy/*` method is served in version 1.0.
- **Reproducible runs:** every result from running code carries a run contract (package hash, compiler version, inputs hash, dataset hash, seed). The same run contract gives the same result on x86-64, ARM64 and WebAssembly.

## Use the client

```ts
import { EngineClient, StdioTransport } from "@tradeglot/engine-protocol-client";
import { spawn } from "node:child_process";

const engine = spawn("glot", ["engine", "--stdio"]);
const client = new EngineClient(new StdioTransport(engine.stdin, engine.stdout), "cli");
await client.start({ name: "my-tool", version: "0.1.0" }, "stdio");
await client.openWorkspace(process.cwd());
const { diagnostics } = await client.check(["src/main.glot"]);
```

The packages are not on npm yet; use them from this repository until the first release.

## Develop

```bash
pnpm install
just check          # format, lint, typecheck, tests of changed packages, repository checks
pnpm test           # every package
```

Related open repositories: [glot-spec](https://github.com/tradeglot/glot-spec) (the language), `glot-report-schema` (the backtest report a `backtest/run` returns), `glot-extension-api` (extension permissions that map to callers).

Contributions need a signed [CLA](CLA.md); see [CONTRIBUTING.md](CONTRIBUTING.md). Names and logos: [TRADEMARKS.md](TRADEMARKS.md).

Trading involves risk of loss. Backtest results do not guarantee future results.
