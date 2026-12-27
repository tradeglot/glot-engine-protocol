# Changelog

The protocol follows its own versions (spec §3): 1.x only adds. Dates are release dates.

## Unreleased

- New optional method `compile/explain` (§4.7): what one program does, in plain words, read from its code alone, so a person can compare code an AI wrote with what they asked for. Client: `explain(file, lang)`.
- Examples only: the sample strategy sizes with `risk_pct(1%)`. It wrote `risk_pct(1)`, which risks 100% of equity per trade and made the sample report show an absurd profit. No method, schema or field changed.

## 1.0 (2026-12)

First stable version. Compared with draft 0.1:

- The schema fixes the params and result of every method a 1.0 engine or conversion service serves, and `x-methods` maps methods to definitions. New definitions: `workspace/open`, `workspace/files.changed`, `data/import`, `backtest/optimize`, `backtest/walkForward`, `backtest/monteCarlo`, `backtest/repaintCheck`, `test/run`, `package/pack`, `lsp/message`, `debug/dap`.
- Methods are core, optional or service (spec §4). Names without an implementation or a payload (`compile/build`, `compile/diagnostics`, `workspace/config.get`, `workspace/readFile`, `test/snapshot.accept`, `backtest/progress`, `backtest/cancel`, `backtest/report`, `convert/report`, `replay/*`, `package/sign`, `package/portabilityScore`, `package/publish`, `data/datasets`, `deploy/*`) are reserved (§4.5) and answer `MethodNotFound`.
- `test/run` and `package/pack` results follow the engine: tests carry `line`, `failures` and `error`; a package comes back as manifest, package hash and entries.
- `convert/*` results carry `items`, with severity `warning`, `not_converted` or `note`.
- New optional fields: `reportVersion` on the methods that return a report (§4.4), `capabilities.frames`. Arrow frames are optional.
- Amounts of a dataset profile and the Monte Carlo capital are decimal strings or numbers; a value that is neither fails with `InvalidParams`.
- A limit of the resource level is always `LimitExceeded` (-33007) with `data.glt`. A run-time error of a program is `InvalidParams` (-32602).
- `runContract.inputsHash` covers costs, account, range, split and extra data as well as the inputs (§8), so the same contract really means the same results. Before, two runs with different costs could share a contract.
- Examples for every body, recorded from the reference engine with `scripts/record_examples.py`.
- Client 1.0.0: typed helpers for the analyses, profile, tests and packaging; `serves(method)`. Conformance 1.0.0: `methodBodies`, `useReportSchema`.
