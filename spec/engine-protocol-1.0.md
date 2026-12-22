# Glot Engine Protocol 1.0 (draft 0.1)

Status: draft for review · 2026-12-03 · Freezes before the first public Glot Studio release · Schema: [methods.schema.json](../schema/methods.schema.json) · Examples: [examples/](../examples/)

> **Draft.** Glot is in development. Method names and payloads may change until 1.0 is frozen; after that, 1.x only adds optional fields and methods (§3).

The Engine Protocol is the only interface between a front end (web Studio, `glot` CLI, later the desktop shell and `vscode-glot`) and the Glot engine (compiler, VM, backtest, replay, debug, packager). Front ends never link engine internals.

## 1. Message layer

- JSON-RPC 2.0: requests, responses, notifications, batch not allowed.
- Method names are `family/name`; the families are the ones listed in §4, and a new family arrives only as an optional addition (§3). `$/` methods are protocol-level.
- Every request may carry `params._meta` with `caller` (§6) and `traceId`. The front-end core sets `caller`; it is never taken from an extension or an AI tool call.
- Bulk data (bars, equity curves, trade lists, series) is never JSON. It travels as Apache Arrow IPC stream frames referenced from JSON by a `FrameRef` (`{ "frame": "<id>", "schema": "<name>", "rows": <int> }`). Frame schemas are listed in §5.
- Times are Unix milliseconds UTC (integers), as in the language (`time`). Prices and money are decimal strings (`"4116.40"`), never floats, so values are exact.

## 2. Bindings

The same messages run over two bindings. Version 1.0 freezes both.

| Binding       | Used by                                     | Framing                                                                                                    | Frames                                                                                                                                                           |
| ------------- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stdio`       | `glot` CLI, CI, later the desktop shell     | LSP-style headers: `Content-Length: <n>\r\n\r\n<json>`                                                     | A frame is sent before the JSON message that references it, with headers `Content-Length`, `Content-Type: application/vnd.apache.arrow.stream`, `Frame-Id: <id>` |
| `postMessage` | Web Studio (engine as WASM in a Web Worker) | One structured-clone object per message: `{ "msg": <json-rpc object>, "frames": { "<id>": ArrayBuffer } }` | `ArrayBuffer`s are transferred, not copied                                                                                                                       |

The converter is not part of the WASM engine. In the browser, `convert/*` is answered by the TradeGlot conversion service over HTTPS with the same request and result bodies; the web Studio routes it, so callers see one protocol.

Rules common to both bindings:

- Frame ids are unique per connection; a frame is released after the message that references it is handled.
- Maximum JSON message: 16 MiB. Larger data must be a frame.
- Cancellation: `$/cancelRequest { id }`; the cancelled request answers with error `RequestCancelled`.
- Progress: long requests accept `params._meta.progressToken`; the engine sends `$/progress { token, value: { kind: "begin" | "report" | "end", message?, percentage? } }`.

## 3. Lifecycle and version negotiation

1. Client sends `engine/initialize` with `protocolVersions` it supports (Phase 1: `["1.0"]`), client name and version, and the binding.
2. Engine answers with the chosen `protocolVersion`, `engineVersion` (the engine release, which is also the compiler version in the run contract, §8) and `capabilities` (§4: which families and methods this engine serves on this binding).
3. Client sends `engine/initialized` (notification). Any other request before it fails with `ServerNotInitialized`.
4. `engine/shutdown` (request) then `engine/exit` (notification).

Compatibility: 1.x minor versions only add optional fields, optional methods and new enum values that clients must tolerate. The engine keeps serving protocol 1.0 for 24 months after 2.0 ships.

## 4. Methods (Phase 1)

"Where" says which side serves the method in Phase 1: E = engine (native or WASM), S = TradeGlot service (HTTPS, routed by the web Studio), C = client (engine calls the client).

| Family      | Method                                          | Kind                  | Where                                 | Purpose                                                                                                                                                 |
| ----------- | ----------------------------------------------- | --------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `engine`    | `initialize`, `initialized`, `shutdown`, `exit` | req / notif           | E                                     | Lifecycle (§3)                                                                                                                                          |
| `workspace` | `open`                                          | req                   | E                                     | Open a project root: files come from OPFS (web) or disk (CLI); returns `glot.toml` summary                                                              |
|             | `files.changed`                                 | notif                 | E                                     | Created, changed, deleted files with content for in-memory edits                                                                                        |
|             | `config.get`                                    | req                   | E                                     | Effective `glot.toml` (including `[backtest]`)                                                                                                          |
|             | `readFile`                                      | req                   | C                                     | The engine asks the client for a file it does not hold (web OPFS access stays in the client)                                                            |
| `compile`   | `check`                                         | req                   | E                                     | Parse and type-check; returns diagnostics only                                                                                                          |
|             | `build`                                         | req                   | E                                     | Compile to bytecode in memory; returns package hash, cost metadata, portability score                                                                   |
|             | `diagnostics`                                   | notif (E→client)      | E                                     | Push diagnostics per file (`GLT-` codes, English and Vietnamese messages)                                                                               |
| `lsp`       | `message`                                       | req / notif both ways | E                                     | Envelope that carries one LSP 3.17 message, so Monaco's LSP client uses the same connection                                                             |
| `test`      | `run`                                           | req                   | E                                     | Run `test` blocks by file, name or tag; results per test                                                                                                |
|             | `list`                                          | req                   | E                                     | List the `test` blocks of one file (name, line) without running them                                                                                    |
|             | `snapshot.accept`                               | req                   | E                                     | Accept new `expect_snapshot` values                                                                                                                     |
| `backtest`  | `run`                                           | req                   | E                                     | Run one backtest; returns a `glot-report` 1.0 document (in-sample and out-of-sample together)                                                           |
|             | `progress`                                      | notif                 | E                                     | Bars processed, current segment                                                                                                                         |
|             | `cancel`                                        | req                   | E                                     | Cancel a run by `runId` (same as `$/cancelRequest` on the `run` request)                                                                                |
|             | `report`                                        | req                   | E                                     | Fetch a finished report again, optionally with frames (trades, equity)                                                                                  |
|             | `optimize`                                      | req                   | E                                     | Parameter search on the in-sample part only; trials counted                                                                                             |
|             | `walkForward`, `monteCarlo`, `repaintCheck`     | req                   | E                                     | [`ml-and-testing.md`](https://github.com/tradeglot/glot-spec/blob/main/spec/stdlib/ml-and-testing.md) §6.4–6.6; results embed in the report             |
| `convert`   | `pine`, `mql5`, `mql4`                          | req                   | S (web), E (CLI with a service token) | Source in, Glot source plus conversion report out ([`compatibility.md`](https://github.com/tradeglot/glot-spec/blob/main/spec/stdlib/compatibility.md)) |
|             | `report`                                        | req                   | S                                     | Fetch a stored conversion report by id                                                                                                                  |
|             | `export`                                        | req                   | S (web)                               | Optional. Glot source in, Pine Script v6, MQL5 or MQL4 source plus export report out (§4.3)                                                             |
| `debug`     | `dap`                                           | req / notif both ways | E                                     | Envelope for one Debug Adapter Protocol message; custom DAP requests `barStep`, `tickStep`, `gotoBar`, `inspectAtBar`                                   |
| `replay`    | `open`, `seek`, `vars`, `explainTrade`, `close` | req                   | E                                     | [`ml-and-testing.md`](https://github.com/tradeglot/glot-spec/blob/main/spec/stdlib/ml-and-testing.md) §5; read-only                                     |
| `profile`   | `run`                                           | req                   | E                                     | Count evaluation steps per bar, line and function for one run (`backtest/run` params); deterministic, no time measured                                  |
| `package`   | `pack`                                          | req                   | E                                     | Build a `.glotpkg` v1 file (package format TGS-3)                                                                                                       |
|             | `sign`                                          | req                   | E                                     | Sign with the developer's local key (Phase 1: no TradeGlot countersignature)                                                                            |
|             | `portabilityScore`                              | req                   | E                                     | [Spec §19](https://github.com/tradeglot/glot-spec/blob/main/spec/glot-spec-0.3.md) score with the items to fix                                          |
| `data`      | `import`                                        | req                   | E                                     | Import CSV or MT5 history export into Glot Candle Format                                                                                                |
|             | `datasets`                                      | req                   | E                                     | List datasets available to the workspace (bundled samples, imported, relay feeds)                                                                       |

Reserved, not served in Phase 1 (the engine answers `MethodNotFound`): `package/publish` (marketplace, Phase 2), every `deploy/*` method (live runner, Phase 2). When served in Phase 2, `deploy/*` accepts only `caller = "user"` with a fresh user gesture token (§6).

### 4.1 Package files (`packageFiles`)

`backtest/run`, `profile/run` and the analyses that take the `backtest/run` parameters accept an optional `packageFiles`: the files of the program's package that the run reads, such as a model for `ml.load`, a scaler for `ml.scaler.load` or a fixture for `fixture.from_csv` ([`ml-and-testing.md`](https://github.com/tradeglot/glot-spec/blob/main/spec/stdlib/ml-and-testing.md) §1.2, §4.3). The engine reads no disk ([spec](https://github.com/tradeglot/glot-spec/blob/main/spec/glot-spec-0.3.md) §12), so the front end sends the bytes.

- Shape: an array of `{ "path": "<relative path>", "base64": "<content>" }` (schema `PackageFile`). A `.glotml` model travels as its parts, for example `models/filter.glotml/model.onnx`, `models/filter.glotml/meta.json`, `models/filter.glotml/scaler.json`.
- `path`: relative, `/` separators, no leading `/`, no empty, `.` or `..` segment, no `\` or `:`, at most 255 bytes in UTF-8. Each path appears once.
- `base64`: standard base64 (RFC 4648 §4) with `=` padding.
- Caps, as for the `.glotpkg` container: at most 4,096 entries and 256 MiB of decoded content in all. The message limit of §2 (16 MiB of JSON) still applies to the whole request, and base64 text counts against it.
- A body outside these rules fails with `InvalidParams` (-32602) and a message that starts with `packageFiles:`. Absent means the run has no package files; a program that then reads one fails as it would on a missing file.

### 4.2 Resource level (`resourceLevel`)

`backtest/run`, `profile/run` and the analyses that take the `backtest/run` parameters accept an optional `resourceLevel`, an integer from 1 to 3: the resource level whose limits apply to the run ([spec](https://github.com/tradeglot/glot-spec/blob/main/spec/glot-spec-0.3.md) §13: compute steps per bar, memory, history, `data.series`, `universe` size).

- When absent, the engine decides. A local engine (desktop, browser, CLI) applies level 3, because a local run uses no server capacity; a hosted service applies the level its own policy gives the caller. The spec does not fix which level a hosted account gets.
- Limits only decide whether a run can start or go on (`LimitExceeded`, `GLT-E0401`, or `GLT-E0402` for `universe`); they never change results. `resourceLevel` is therefore not part of the run contract (§8): the same run at two levels that both allow it gives the same report.
- A value outside 1 to 3 fails with `InvalidParams`. Whether a hosted service accepts a level above the one it would choose is service policy.

### 4.3 Export (`convert/export`)

`convert/export` is an optional method that turns a Glot program into the source of another platform. Like the rest of `convert/*` it is answered by the conversion service, not by the WASM engine (§2).

- Params (schema `ExportParams`): `source`, the Glot source, and `target`, one of `pine-v6`, `mql5` or `mql4`. Any other target fails with `InvalidParams`. A source that does not parse fails with the `GLT-` code in `error.data.glt`.
- Result (schema `ExportResult`): `code`, the source in the target language; `exportId`; `summary`; and `items`, one entry for each construct that needs attention.
- `items[].line` is the 1-based Glot line, or 0 for the whole program. `items[].level` is `approx` (the construct is written, but can behave differently on the target), `none` (no equivalent: a TODO stands in the code) or `note` (for information).
- `summary.statements` counts the program's statements, `summary.approx` and `summary.none` count the items of those levels, and `summary.complete` is false while a TODO stands in the code. A front end shows the report with the code and never presents an incomplete export as ready to run.
- When the source opens with a comment block that carries an `SPDX-License-Identifier`, the exported code starts with that block, so a fork keeps its license and attribution.
- An export is text. It is not run or verified on the target platform, and results there can differ.

## 5. Frame schemas

| Schema name | Columns (Arrow type)                                                                                                                                                      |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bars/1`    | `time` int64 (ms UTC), `open` `high` `low` `close` decimal128(38, s), `volume` float64, `spread` decimal128 nullable                                                      |
| `series/1`  | `time` int64, `value` float64 nullable (`na` = null), one frame per plotted series                                                                                        |
| `equity/1`  | `time` int64, `equity` decimal128, `balance` decimal128, `drawdown` decimal128                                                                                            |
| `trades/1`  | the `ClosedTrade` fields ([`data-and-trading.md`](https://github.com/tradeglot/glot-spec/blob/main/spec/stdlib/data-and-trading.md) §5.4), prices and money as decimal128 |

The decimal scale `s` is carried in the frame's schema metadata (`glot.price_scale`, `glot.money_scale`).

## 6. Callers and permissions

`params._meta.caller` is one of `user`, `extension:<id>`, `ai:<client-name>`, `cli`. The engine enforces:

| Caller        | May not call                                                                                                     |
| ------------- | ---------------------------------------------------------------------------------------------------------------- |
| `extension:*` | `package/sign`, `workspace/open` of another root, anything outside its manifest permissions (Glot Extension API) |
| `ai:*`        | `package/sign`; every `deploy/*` method, always (AI never places a real-money order)                             |
| any           | `deploy/*` in Phase 1                                                                                            |

A refused call fails with `ForbiddenCaller`.

## 7. Errors

JSON-RPC codes plus engine codes. When an error comes from a Glot rule, `error.data.glt` holds the `GLT-` code (registry: [`error-codes.md`](https://github.com/tradeglot/glot-spec/blob/main/spec/stdlib/error-codes.md)).

| Code                                   | Name                   | When                                                                                              |
| -------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------- |
| -32700, -32600, -32601, -32602, -32603 | standard JSON-RPC      |                                                                                                   |
| -32002                                 | `ServerNotInitialized` | Request before `engine/initialized`                                                               |
| -32800                                 | `RequestCancelled`     | Cancelled by the client                                                                           |
| -33001                                 | `NotSupportedHere`     | Method exists but not on this binding (for example `convert/*` asked of the WASM engine directly) |
| -33002                                 | `SignInRequired`       | Service call that needs a TradeGlot ID                                                            |
| -33003                                 | `QuotaExceeded`        | Hosted quota (converter for guests, hosted AI) used up; `data.retryAfterSeconds`                  |
| -33004                                 | `ForbiddenCaller`      | §6                                                                                                |
| -33005                                 | `WorkspaceNotOpen`     | Workspace method before `workspace/open`                                                          |
| -33006                                 | `CompileFailed`        | `build`, `run` or `pack` on code with errors; `data.diagnostics`                                  |
| -33007                                 | `LimitExceeded`        | VM limit hit (`GLT-E0401`) with the most expensive location                                       |
| -33008                                 | `DataUnavailable`      | Dataset or symbol not available to this workspace                                                 |

## 8. Run contract in every result

Every result that comes from running code (`backtest/*`, `test/run`, `replay/open`) carries `runContract`: `packageHash` (SHA-256 of the `.glotpkg` manifest), `compilerVersion`, `inputsHash`, `datasetHash`, `seed`. Two runs with the same run contract give identical results on x86-64, ARM64 and WASM ([spec](https://github.com/tradeglot/glot-spec/blob/main/spec/glot-spec-0.3.md) §12, §17).

## 9. Open questions for review

- `lsp/message` and `debug/dap` envelopes, so LSP and DAP share the engine connection instead of separate channels.
- `workspace/readFile` served by the client, because OPFS access stays on the main thread in the web Studio.
- `data/import` and `data/datasets` added; needed for the Markets screen and CSV import.
- `replay/vars` and `replay/close` added; `debug/dap` custom requests `tickStep` and `gotoBar` added next to `barStep` and `inspectAtBar`.
- Engine error codes in the -33001 to -33008 range.
- `packageFiles` (§4.1) carries files inline; a model close to the 50 MB `model.onnx` cap does not fit the 16 MiB message limit of §2. A frame or a `workspace/readFile` path for large package files is open.
- `resourceLevel` (§4.2) added: optional, default chosen by the engine.
