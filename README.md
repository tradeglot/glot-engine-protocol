<!-- tradeglot:header -->
<div align="center">

# Glot Engine Protocol

**The open JSON-RPC protocol between Glot front ends and the Glot engine, with a TypeScript client and conformance checks.**

[![Status](https://img.shields.io/badge/version-1.0-0b1f3a)](#status)
[![License](https://img.shields.io/badge/license-Apache%202.0%20%7C%20CC%20BY%204.0-blue)](LICENSE)
[![Part of TradeGlot](https://img.shields.io/badge/part%20of-TradeGlot-0b1f3a)](https://github.com/tradeglot)

[Language spec](https://github.com/tradeglot/glot-spec) · [All repositories](https://github.com/tradeglot) · [tradeglot.com](https://tradeglot.com)

</div>
<!-- /tradeglot:header -->

The open protocol between a Glot front end (the web Glot Studio, the `glot` command line tool, editor extensions) and the Glot engine (compiler, virtual machine, backtester, debugger, packager). Front ends never link engine internals; everything goes through these messages.

<a id="status"></a>

> **Version 1.0, stable.** Method names, payloads and error codes are fixed. Every 1.x version only adds optional fields, optional methods and new enum values, and protocol 1.0 stays served for 24 months after 2.0 ships. What 1.0 leaves for later is listed as [reserved names](spec/engine-protocol-1.0.md#45-reserved-names). The engine and Glot Studio are in beta. Changes: [CHANGELOG.md](CHANGELOG.md).

## What is in this repository

| Path                                                         | Content                                                                                                                                                                   | License    |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| [`spec/engine-protocol-1.0.md`](spec/engine-protocol-1.0.md) | The specification: JSON-RPC 2.0 message layer, `stdio` and `postMessage` bindings, lifecycle, methods, Arrow frame schemas, callers and permissions, errors, run contract | CC BY 4.0  |
| [`schema/methods.schema.json`](schema/methods.schema.json)   | JSON Schema (draft 2020-12) for params and results                                                                                                                        | Apache 2.0 |
| [`examples/`](examples/)                                     | Message bodies recorded from the reference engine, validated in CI                                                                                                        | Apache 2.0 |
| [`packages/client`](packages/client)                         | `@tradeglot/engine-protocol-client`: TypeScript client, `postMessage` and `stdio` transports                                                                              | Apache 2.0 |
| [`packages/conformance`](packages/conformance)               | `@tradeglot/engine-protocol-conformance`: schema checks for client and engine test suites                                                                                 | Apache 2.0 |

## The protocol in one minute

- **Messages:** JSON-RPC 2.0, method names `family/name` (`engine`, `workspace`, `compile`, `data`, `backtest`, `profile`, `test`, `package`, `lsp`, `debug`, `convert`). A small core is required; an engine lists the optional methods it serves.
- **Bulk data** (bars, equity curves, trades, plotted series) can travel as Apache Arrow IPC stream frames referenced by a `FrameRef`; an engine without frames puts the trades inline in the report.
- **Exact numbers:** times are Unix milliseconds UTC; prices and money in reports are decimal strings (`"4116.40"`).
- **Callers:** every request names its caller (`user`, `cli`, `extension:<id>`, `ai:<name>`). The engine refuses `package/sign` and every `deploy/*` method to AI callers, always: an AI never deploys a strategy, and its orders, where the user grants that, go through the application's authority gateway, not the engine. No `deploy/*` method is served in version 1.0.
- **Reproducible runs:** every backtest report carries a run contract (package hash, compiler version, inputs hash, dataset hash, seed). The same run contract gives the same result on x86-64, ARM64 and WebAssembly.

## Use the client

```ts
import { EngineClient, StdioTransport } from "@tradeglot/engine-protocol-client";
import { spawn } from "node:child_process";

const engine = spawn("glot", ["engine", "--stdio"]);
const client = new EngineClient(new StdioTransport(engine.stdin, engine.stdout), "cli");
await client.start({ name: "my-tool", version: "1.0.0" }, "stdio");
await client.openWorkspace(process.cwd());
await client.filesChanged([{ path: "src/main.glot", content: source }]);
const { diagnostics } = await client.check(["src/main.glot"]);
if (client.serves("test/run")) console.log(await client.runTests("src/main.glot"));
```

The packages are not on npm yet; use them from this repository until the first release.

## Develop

```bash
pnpm install
just check          # format, lint, typecheck, tests of changed packages, repository checks
pnpm test           # every package
python3 scripts/record_examples.py --glot path/to/glot   # record the examples again
```

Related open repositories: [glot-spec](https://github.com/tradeglot/glot-spec) (the language), `glot-report-schema` (the backtest report a `backtest/run` returns), `glot-extension-api` (extension permissions that map to callers).

Contributions need a signed [CLA](CLA.md); see [CONTRIBUTING.md](CONTRIBUTING.md). Names and logos: [TRADEMARKS.md](TRADEMARKS.md).

Trading involves risk of loss. Backtest results do not guarantee future results.

<!-- tradeglot:footer -->

## Part of the Glot language project

Glot is the trading language of [TradeGlot](https://tradeglot.com), the platform that connects traders' accounts, code and AI tools in one place. Glot brings Pine Script and MQL ideas into one deterministic, AI-friendly language; try it in [Glot Studio (Beta)](https://studio-preview.tradeglot.com/). Each repository states its own version and status.

<details>
<summary>All open repositories</summary>

| Area                   | Repository                                                                    | What it is                                         |
| ---------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------- |
| Language and standards | [glot-spec](https://github.com/tradeglot/glot-spec)                           | The language specification and grammar             |
|                        | [tgs](https://github.com/tradeglot/tgs)                                       | TradeGlot Standards and conformance suites         |
| Formats and protocols  | **glot-engine-protocol** (this repository)                                    | Front end to engine protocol and TypeScript client |
|                        | [glot-report-schema](https://github.com/tradeglot/glot-report-schema)         | Backtest report format and validator               |
|                        | [glot-candle-format](https://github.com/tradeglot/glot-candle-format)         | Market data format and Python library              |
| Building blocks        | [glot-charts](https://github.com/tradeglot/glot-charts)                       | Financial chart library for the web                |
|                        | [glot-extension-api](https://github.com/tradeglot/glot-extension-api)         | API for Glot Studio extensions                     |
|                        | [glot-extension-samples](https://github.com/tradeglot/glot-extension-samples) | Sample extensions                                  |
|                        | [glot-studio](https://github.com/tradeglot/glot-studio)                       | Open web IDE for Glot                              |
|                        | [glot-sdk](https://github.com/tradeglot/glot-sdk)                             | TypeScript, Python and Go SDKs                     |
| AI and learning        | [glot-mcp](https://github.com/tradeglot/glot-mcp)                             | MCP server interface for AI assistants             |
|                        | [mcp-hub](https://github.com/tradeglot/mcp-hub)                               | Hosted TradeGlot MCP server: setup and tools       |
|                        | [glot-skills](https://github.com/tradeglot/glot-skills)                       | Agent Skills for writing Glot                      |
|                        | [glot-examples](https://github.com/tradeglot/glot-examples)                   | Sample indicators and strategies                   |
|                        | [vscode-glot](https://github.com/tradeglot/vscode-glot)                       | VS Code extension                                  |

</details>
<!-- /tradeglot:footer -->
