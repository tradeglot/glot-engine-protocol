# Glot Engine Protocol 1.0

Status: **1.0, stable** · 2026-12 · Schema: [methods.schema.json](../schema/methods.schema.json) · Examples: [examples/](../examples/) · Changes: [CHANGELOG.md](../CHANGELOG.md)

Method names, payloads and error codes in this document are fixed. Every 1.x version only adds optional fields, optional methods and new enum values (§3). Names listed as reserved (§4.5) are not part of 1.0.

The Engine Protocol is the only interface between a front end (web Studio, `glot` CLI, later the desktop shell and `vscode-glot`) and the Glot engine (compiler, VM, backtest, debug, packager). Front ends never link engine internals.

## 1. Message layer

- JSON-RPC 2.0: requests, responses, notifications, batch not allowed.
- Method names are `family/name`; the families are the ones listed in §4, and a new family arrives only as an optional addition (§3). `$/` methods are protocol-level.
- Every request may carry `params._meta` with `caller` (§6) and `traceId`. The front-end core sets `caller`; it is never taken from an extension or an AI tool call.
- Bulk data has a binary form: bars, equity curves, trade lists and series can travel as Apache Arrow IPC stream frames referenced from JSON by a `FrameRef` (`{ "frame": "<id>", "schema": "<name>", "rows": <int> }`). Frame schemas are listed in §5. Frames are optional in 1.0: an engine lists the schemas it can send in `capabilities.frames`, and one that sends none puts the trades inline in the report.
- Times are Unix milliseconds UTC (integers), as in the language (`time`). Prices and money in reports are decimal strings (`"4116.40"`), so values are exact. Two exceptions: account and cost settings of `data/import` and `backtest/monteCarlo` accept a decimal string or a JSON number, and the statistics of the analyses (§4.6) are JSON numbers, because they are estimates and not account amounts.
- A receiver ignores fields it does not know. The schema is stricter for params, so a sender's typing mistake shows up in its tests.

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
- Cancellation: `$/cancelRequest { id }` (notification). A cancelled request answers with error `RequestCancelled`. An engine may be unable to stop a run; it then ignores the notification and answers normally.
- Progress: long requests accept `params._meta.progressToken`; an engine that reports progress sends `$/progress { token, value: { kind: "begin" | "report" | "end", message?, percentage? } }`.

## 3. Lifecycle and version negotiation

1. Client sends `engine/initialize` with `protocolVersions` it supports (`["1.0"]`), client name and version, and the binding.
2. Engine answers with the chosen `protocolVersion`, `engineVersion` (the engine release, which is also the compiler version in the run contract, §8) and `capabilities` (§4: which families and methods this engine serves on this binding).
3. Client sends `engine/initialized` (notification). Any other request before it fails with `ServerNotInitialized`.
4. `engine/shutdown` (request) then `engine/exit` (notification).

`locale` in `engine/initialize` asks for a message language. An engine that does not have it answers in English.

Compatibility: 1.x minor versions only add optional fields, optional methods and new enum values that clients must tolerate. The engine keeps serving protocol 1.0 for 24 months after 2.0 ships.

## 4. Methods

"Level" says what a 1.0 implementation must serve. **Core**: every engine. **Optional**: an engine lists it in `capabilities.methods`, or answers `MethodNotFound`. **Service**: answered by the conversion service (§2), not by the engine; an engine asked for one may answer `NotSupportedHere` or `MethodNotFound`. Bodies are named after the method: `backtest/run` is `BacktestRunParams` and `BacktestRunResult` in the schema, and `x-methods` in the schema lists the names for every method.

| Family      | Method                                          | Kind         | Level    | Purpose                                                                                                                                                             |
| ----------- | ----------------------------------------------- | ------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `engine`    | `initialize`, `initialized`, `shutdown`, `exit` | req / notif  | Core     | Lifecycle (§3)                                                                                                                                                      |
| `workspace` | `open`                                          | req          | Core     | Open a project root and start with no files and no datasets                                                                                                         |
|             | `files.changed`                                 | req or notif | Core     | Created, changed and deleted files with their content; as a request it answers `null`                                                                               |
| `compile`   | `check`                                         | req          | Core     | Parse and check files; returns diagnostics only                                                                                                                     |
|             | `explain`                                       | req          | Optional | What one program does, in plain words, read from its code alone (§4.7)                                                                                              |
| `data`      | `import`                                        | req          | Core     | Register a CSV file of the workspace as a dataset, with its symbol, account and costs                                                                               |
| `backtest`  | `run`                                           | req          | Core     | Run one backtest; returns a `glot-report` document (in-sample and out-of-sample together)                                                                           |
|             | `optimize`                                      | req          | Optional | Parameter search scored on the in-sample part only; trials counted (§4.6)                                                                                           |
|             | `walkForward`, `monteCarlo`, `repaintCheck`     | req          | Optional | [`ml-and-testing.md`](https://github.com/tradeglot/glot-spec/blob/main/spec/stdlib/ml-and-testing.md) §6.4–6.6 (§4.6)                                               |
| `profile`   | `run`                                           | req          | Optional | Count evaluation steps per bar, line and function for one run (`backtest/run` params); deterministic, no time measured                                              |
| `test`      | `run`                                           | req          | Optional | Run the `test` blocks of one file, all or one by name; results per test                                                                                             |
|             | `list`                                          | req          | Optional | List the `test` blocks of one file (name, line) without running them                                                                                                |
| `package`   | `pack`                                          | req          | Optional | Build the manifest and entries of a `.glotpkg` v1 file (package format TGS-3); the front end writes the ZIP and signs, because the developer's key stays with it    |
| `lsp`       | `message`                                       | req          | Optional | Envelope that carries one LSP 3.17 message; the result lists the server's response and notifications                                                                |
| `debug`     | `dap`                                           | req          | Optional | Envelope for one Debug Adapter Protocol message, with the custom DAP requests `barStep`, `gotoBar` and `inspectAtBar`; the result lists the response and the events |
| `convert`   | `pine`, `mql5`, `mql4`                          | req          | Service  | Source in, Glot source plus conversion report out ([`compatibility.md`](https://github.com/tradeglot/glot-spec/blob/main/spec/stdlib/compatibility.md))             |
|             | `export`                                        | req          | Service  | Glot source in, Pine Script v6, MQL5 or MQL4 source plus export report out (§4.3)                                                                                   |

`languageVersion`, `sizeMode` and `allowAiRepair` of the `convert/*` params are hints: a service that does not support one ignores it. The conversion report always says what was converted, changed or left out.

### 4.1 Package files (`packageFiles`)

`backtest/run`, `profile/run` and the analyses that take the `backtest/run` parameters accept an optional `packageFiles`: the files of the program's package that the run reads, such as a model for `ml.load`, a scaler for `ml.scaler.load` or a fixture for `fixture.from_csv` ([`ml-and-testing.md`](https://github.com/tradeglot/glot-spec/blob/main/spec/stdlib/ml-and-testing.md) §1.2, §4.3). The engine reads no disk ([spec](https://github.com/tradeglot/glot-spec/blob/main/spec/glot-spec-1.0.md) §12), so the front end sends the bytes.

- Shape: an array of `{ "path": "<relative path>", "base64": "<content>" }` (schema `PackageFile`). A `.glotml` model travels as its parts, for example `models/filter.glotml/model.onnx`, `models/filter.glotml/meta.json`, `models/filter.glotml/scaler.json`.
- `path`: relative, `/` separators, no leading `/`, no empty, `.` or `..` segment, no `\` or `:`, at most 255 bytes in UTF-8. Each path appears once.
- `base64`: standard base64 (RFC 4648 §4) with `=` padding.
- Caps, as for the `.glotpkg` container: at most 4,096 entries and 256 MiB of decoded content in all. The message limit of §2 (16 MiB of JSON) still applies to the whole request, and base64 text counts against it.
- A body outside these rules fails with `InvalidParams` (-32602) and a message that starts with `packageFiles:`. Absent means the run has no package files; a program that then reads one fails as it would on a missing file.

### 4.2 Resource level (`resourceLevel`)

`backtest/run`, `profile/run` and the analyses that take the `backtest/run` parameters accept an optional `resourceLevel`, an integer from 1 to 3: the resource level whose limits apply to the run ([spec](https://github.com/tradeglot/glot-spec/blob/main/spec/glot-spec-1.0.md) §13: compute steps per bar, memory, history, `data.series`, `universe` size).

- When absent, the engine decides. A local engine (desktop, browser, CLI) applies level 3, because a local run uses no server capacity; a hosted service applies the level its own policy gives the caller. The spec does not fix which level a hosted account gets.
- Limits only decide whether a run can start or go on (`LimitExceeded`, `GLT-E0401`, or `GLT-E0402` for `universe`); they never change results. `resourceLevel` is therefore not part of the run contract (§8): the same run at two levels that both allow it gives the same report.
- A value outside 1 to 3 fails with `InvalidParams`. Whether a hosted service accepts a level above the one it would choose is service policy.

### 4.3 Export (`convert/export`)

`convert/export` turns a Glot program into the source of another platform. Like the rest of `convert/*` it is answered by the conversion service, not by the WASM engine (§2).

- Params (schema `ExportParams`): `source`, the Glot source, and `target`, one of `pine-v6`, `mql5` or `mql4`. Any other target fails with `InvalidParams`. A source that does not parse fails with the `GLT-` code in `error.data.glt`.
- Result (schema `ExportResult`): `code`, the source in the target language; `exportId`; `summary`; and `items`, one entry for each construct that needs attention.
- `items[].line` is the 1-based Glot line, or 0 for the whole program. `items[].level` is `approx` (the construct is written, but can behave differently on the target), `none` (no equivalent: a TODO stands in the code) or `note` (for information).
- `summary.statements` counts the program's statements, `summary.approx` and `summary.none` count the items of those levels, and `summary.complete` is false while a TODO stands in the code. A front end shows the report with the code and never presents an incomplete export as ready to run.
- When the source opens with a comment block that carries an `SPDX-License-Identifier`, the exported code starts with that block, so a fork keeps its license and attribution.
- An export is text. It is not run or verified on the target platform, and results there can differ.

### 4.4 Report version (`reportVersion`)

`backtest/run` and `backtest/optimize` accept an optional `reportVersion`, `"1.0"` or `"1.1"`: the version of the [glot-report](https://github.com/tradeglot/glot-report-schema) document in the result. Absent means `"1.0"`, so a reader written for 1.0 never receives a field it did not ask for. Another value fails with `InvalidParams`. The version changes only which optional fields the report carries, never a result.

### 4.5 Reserved names

These names have a planned meaning and are **not part of 1.0**. An engine answers `MethodNotFound`; no implementation may use them for something else. Each one can arrive as an optional method of a 1.x version, with its own schema and example.

| Reserved                                                                           | Planned for                                                                                                 |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `compile/build`, `compile/diagnostics`                                             | Bytecode and cost metadata; diagnostics pushed per file (today `lsp/message` carries them)                  |
| `workspace/config.get`, `workspace/readFile`                                       | Effective `glot.toml`; the engine asking the client for a file                                              |
| `test/snapshot.accept`                                                             | Accepting new `expect_snapshot` values                                                                      |
| `backtest/progress`, `backtest/cancel`, `backtest/report`                          | Progress and cancel by `runId`; fetching a finished report again                                            |
| `convert/report`                                                                   | A stored conversion report by id                                                                            |
| `replay/open`, `replay/seek`, `replay/vars`, `replay/explainTrade`, `replay/close` | Read-only [replay](https://github.com/tradeglot/glot-spec/blob/main/spec/stdlib/ml-and-testing.md) §5       |
| `package/sign`, `package/portabilityScore`, `package/publish`                      | Signing inside the engine, the portability score as a method, publishing                                    |
| `data/datasets`                                                                    | Listing the datasets a workspace can use                                                                    |
| every `deploy/*` method                                                            | Live runs. When one is served it accepts only `caller = "user"` with a fresh user gesture, never an AI (§6) |

The custom DAP request `tickStep` is reserved in the same way.

### 4.6 Analyses

`backtest/optimize`, `walkForward` and `repaintCheck` take the `backtest/run` parameters plus their own; `monteCarlo` takes a report or a list of trade results.

- `optimize`: `ranges` gives `{ from, to, step }` for 1 to 3 inputs, at most 400 combinations. Every combination is scored by `metric` on the in-sample segment only, ties keep the first combination, and the returned report states the number of trials. More trials than in-sample trades adds the warning `GLT-W1205`.
- `walkForward`: `windows` windows of `trainBars` training bars followed by `stepBars` test bars; `anchored` keeps the first training bar fixed. Too few bars fails with `GLT-E1203`.
- `monteCarlo`: reorders (`shuffle`), resamples (`bootstrap`) or drops (`skip`) trades with a seeded generator, so the same `seed` gives the same numbers from the same engine version. Fewer than 30 trades fails with `GLT-E1204`.
- `repaintCheck`: compares what the program showed in history with what it would have shown when each checked bar had just closed. Values are compared exactly.

An analysis never replaces out-of-sample results, and none of them predicts future results.

### 4.7 What a program does (`compile/explain`)

`compile/explain` says in plain words what one program does, so a person can compare it with what they asked for before running it. It is meant above all for code an AI wrote, which can compile, run and still do something else.

- Params: `file`, a file of the workspace, and an optional `lang`, a BCP 47 tag. The engine answers in the closest language it has, English when it has none, and names it in `lang` of the result.
- Result: `lines`, one entry for each thing the program does, in reading order (orders first). `text` says what happens, `when` lists the conditions that must all hold, and `details` gives the size, the stop and other terms. `line` is the 1-based source line, 0 when there is none. `role` groups the entries; a reader shows an unknown role like any other.
- The words come from the code. Comments, titles and variable names are what the author meant, so an engine never uses them as an explanation of what the code does.
- An engine never guesses. Code it has no words for stays as code between backticks, and is listed in `unread`. A front end that shows an explanation shows those pieces too.
- `text` is the whole explanation as plain text, for places without a layout.
- A program with errors fails with `CompileFailed`, as in `backtest/run`. An explanation is a reading aid: it is not a check, a test or advice.

## 5. Frame schemas

| Schema name | Columns (Arrow type)                                                                                                                                                      |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bars/1`    | `time` int64 (ms UTC), `open` `high` `low` `close` decimal128(38, s), `volume` float64, `spread` decimal128 nullable                                                      |
| `series/1`  | `time` int64, `value` float64 nullable (`na` = null), one frame per plotted series                                                                                        |
| `equity/1`  | `time` int64, `equity` decimal128, `balance` decimal128, `drawdown` decimal128                                                                                            |
| `trades/1`  | the `ClosedTrade` fields ([`data-and-trading.md`](https://github.com/tradeglot/glot-spec/blob/main/spec/stdlib/data-and-trading.md) §5.4), prices and money as decimal128 |

The decimal scale `s` is carried in the frame's schema metadata (`glot.price_scale`, `glot.money_scale`).

## 6. Callers and permissions

`params._meta.caller` is one of `user`, `extension:<id>`, `ai:<client-name>`, `cli`. The rules:

| Caller        | May not call                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------ |
| `extension:*` | `workspace/open`; `package/sign` once it is served; anything outside its manifest permissions (Glot Extension API) |
| `ai:*`        | `package/sign` and every `deploy/*` method, in every version (AI never deploys a strategy)                         |
| any           | `deploy/*` in 1.0                                                                                                  |

The front-end core sets `caller` and checks extension permissions before it forwards a call. The engine checks the method rules of this table for the methods it serves; a reserved method answers `MethodNotFound` to everyone. An absent `caller` means `user`.

A refused call fails with `ForbiddenCaller`.

## 7. Errors

JSON-RPC codes plus engine codes. When an error comes from a Glot rule, `error.data.glt` holds the `GLT-` code (registry: [`error-codes.md`](https://github.com/tradeglot/glot-spec/blob/main/spec/stdlib/error-codes.md)).

| Code                           | Name                   | When                                                                                                                                                                                             |
| ------------------------------ | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| -32700, -32600, -32601, -32603 | standard JSON-RPC      |                                                                                                                                                                                                  |
| -32602                         | `InvalidParams`        | A missing or wrong field, or a run that cannot finish as asked: no stated costs (`GLT-E1201`), or a run-time error of the program on this data. `error.data.glt` names the rule when one applies |
| -32002                         | `ServerNotInitialized` | Request before `engine/initialized`                                                                                                                                                              |
| -32800                         | `RequestCancelled`     | Cancelled by the client                                                                                                                                                                          |
| -33001                         | `NotSupportedHere`     | Method exists but not on this binding (for example `convert/*` asked of an engine, or the conversion service out of reach)                                                                       |
| -33002                         | `SignInRequired`       | Service call that needs a TradeGlot ID                                                                                                                                                           |
| -33003                         | `QuotaExceeded`        | Hosted quota (converter for guests, hosted AI) used up; `data.retryAfterSeconds`                                                                                                                 |
| -33004                         | `ForbiddenCaller`      | §6                                                                                                                                                                                               |
| -33005                         | `WorkspaceNotOpen`     | Workspace method before `workspace/open`                                                                                                                                                         |
| -33006                         | `CompileFailed`        | A run, analysis, test or `pack` on code with errors; `data.diagnostics`                                                                                                                          |
| -33007                         | `LimitExceeded`        | A limit of the resource level was hit; `error.data.glt` is `GLT-E0401` or `GLT-E0402`                                                                                                            |
| -33008                         | `DataUnavailable`      | Dataset or symbol not available to this workspace                                                                                                                                                |

## 8. Run contract

A `glot-report` carries `runContract`: `packageHash`, `compilerVersion`, `inputsHash`, `datasetHash`, `seed`. Two backtests with the same run contract give identical results on x86-64, ARM64 and WASM ([spec](https://github.com/tradeglot/glot-spec/blob/main/spec/glot-spec-1.0.md) §12, §17).

- `packageHash` is the package hash of TGS-3 when a package runs, or the SHA-256 of the source file when a source file runs.
- `inputsHash` covers the inputs and every other setting that can change a result: account, symbol rules and costs, the range of bars used, the split, other datasets, package files and ticks. How they are encoded is the engine's choice, so the hash is comparable only between runs of the same `compilerVersion`, which the contract also names.
- `datasetHash` is the `datasetHash` of a Glot Candle Format dataset, or the SHA-256 of the CSV file.

## 9. Conformance

An engine conforms to 1.0 when it serves every core method, answers every method it lists with bodies that validate against the schema, answers `MethodNotFound` for every other name, and returns the errors of §7. A client conforms when its requests validate and it tolerates unknown fields, methods and enum values. `packages/conformance` checks bodies in either test suite. The result examples in [examples/](../examples/) were recorded from the reference engine.
