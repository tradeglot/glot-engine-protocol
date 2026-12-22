// Validates Engine Protocol message bodies against schema/methods.schema.json.
// Use it in a client's or an engine's own tests: validateBody("InitializeParams", params).
import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";

const SCHEMA_URL = new URL("../../../schema/methods.schema.json", import.meta.url);

/** The parsed methods schema. */
export const methodsSchema = JSON.parse(readFileSync(SCHEMA_URL, "utf8")) as {
  $id: string;
  $defs: Record<string, unknown>;
  "x-methods": Record<string, { params: string; result?: string }>;
};

const ajv = new Ajv2020({ allErrors: true, strict: false });
ajv.addSchema(methodsSchema);

// `backtest/run` returns a glot-report document, whose schema lives in glot-report-schema. Until
// `useReportSchema` gets the real one, only the report's outline is checked.
const REPORT_ID = "https://schemas.tradeglot.com/glot-report/1.0/glot-report.schema.json";
ajv.addSchema({
  $id: REPORT_ID,
  type: "object",
  required: ["schema", "runContract", "segments", "costs"],
  properties: { schema: { type: "string", pattern: "^glot-report/1\\." } },
});

/** Checks reports in full from now on: pass `glot-report.schema.json` (glot-report-schema). */
export function useReportSchema(schema: { $id: string; [k: string]: unknown }): void {
  if (schema.$id !== REPORT_ID) throw new Error(`expected the schema ${REPORT_ID}`);
  ajv.removeSchema(methodsSchema.$id);
  ajv.removeSchema(REPORT_ID);
  ajv.addSchema(schema);
  ajv.addSchema(methodsSchema);
}

/** The definition names of each method's bodies, for example `methodBodies["data/import"]`. */
export const methodBodies = methodsSchema["x-methods"];

/** Names of the body definitions, for example "InitializeParams" or "BacktestRunResult". */
export const bodyNames = Object.keys(methodsSchema.$defs);

export interface CheckResult {
  ok: boolean;
  errors: string[];
}

/** Checks one params or result body against `$defs/<name>`. */
export function validateBody(name: string, body: unknown): CheckResult {
  if (!bodyNames.includes(name)) throw new Error(`no schema definition named ${name}`);
  const validate = ajv.getSchema(`${methodsSchema.$id}#/$defs/${name}`);
  if (!validate) throw new Error(`schema ${name} did not compile`);
  const ok = validate(body) as boolean;
  const errors = (validate.errors ?? []).map((e) => `${e.instancePath || "/"} ${e.message ?? ""}`);
  return { ok, errors };
}
