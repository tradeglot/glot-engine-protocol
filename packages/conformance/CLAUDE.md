# @tradeglot/engine-protocol-conformance

Validates message bodies against `schema/methods.schema.json` (`validateBody(name, body)`), for client and engine test suites.

- Public entry: `src/index.ts`
- Reads the schema from the repository root at run time; examples in `examples/` are tested here
- Depends on: ajv.
- Test: `pnpm --filter @tradeglot/engine-protocol-conformance test`
