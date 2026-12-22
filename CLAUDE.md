# glot-engine-protocol: rules for AI agents and developers

Open Glot Engine Protocol: the spec, its JSON Schema, examples, the shared TypeScript client and the conformance checks. Source of truth for method names and payloads; engines and front ends follow it.

## Commands

| Task                        | Command                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------ |
| Check before reporting done | `just check` (format, lint, typecheck, tests of changed packages, repository checks) |
| Test one package            | `pnpm --filter @tradeglot/engine-protocol-client test`                               |
| Test one case               | `pnpm --filter @tradeglot/engine-protocol-client test -t "round-trips"`              |
| Validate examples           | `pnpm --filter @tradeglot/engine-protocol-conformance test`                          |
| Full suite                  | `pnpm test`                                                                          |
| Record the examples again   | `python3 scripts/record_examples.py --glot path/to/glot`                             |

## Module map

| Path                   | Responsibility                                                | May depend on |
| ---------------------- | ------------------------------------------------------------- | ------------- |
| `spec/`                | The specification (CC BY 4.0)                                 | none          |
| `schema/`              | `methods.schema.json`, params and results per method          | none          |
| `examples/`            | Example bodies; each one is checked in `packages/conformance` | schema        |
| `packages/client`      | Client, transports (`postMessage`, `stdio`), protocol types   | none          |
| `packages/conformance` | `validateBody(name, body)` over the schema                    | ajv, schema   |

## Rules

- Change the spec and the schema in the same pull request; add or update an example for every new body.
- 1.0 is released: every change goes in `CHANGELOG.md`. A reserved name (spec §4.5) becomes a method only with schema, example and a serving engine.
- 1.x is additive only: new optional fields, optional methods, new enum values. A breaking change is 2.0.
- Prices and money are decimal strings; bulk data is an Arrow frame, never JSON.
- AI callers can never reach `package/sign` or `deploy/*`; no `deploy/*` in 1.0.
- Public repository rules: no internal paths, records or plan details (`python3 scripts/check_public.py`).
- Files under 400 lines; functions under ~80 lines. Docs, comments and commits in US English.
- Do not read `pnpm-lock.yaml`, `**/node_modules/**`, `**/dist/**`.
