import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { methodBodies, validateBody } from "../src";

const example = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../../examples/${name}`, import.meta.url), "utf8"));

const files = readdirSync(new URL("../../../examples/", import.meta.url));
/** "backtest-walk-forward.params.json" is a params body of "backtest/walkForward". */
const methodOf = (file: string): string | undefined => {
  const slug = (m: string) =>
    m.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`).replace(/[/.]/g, "-");
  const name = file.split(".")[0] ?? "";
  return Object.keys(methodBodies)
    .filter((m) => name === slug(m) || name.startsWith(`${slug(m)}-`))
    .sort((a, b) => b.length - a.length)[0];
};

describe("examples validate against the methods schema", () => {
  it.each(files)("%s", (file) => {
    const kind = file.split(".")[1];
    const bodies = methodBodies[methodOf(file) ?? ""];
    if (kind === "error") {
      expect(validateBody("ErrorData", example(file).data).errors).toEqual([]);
      return;
    }
    const def = kind === "params" ? bodies?.params : bodies?.result;
    expect(def, `no body definition for ${file}`).toBeDefined();
    expect(validateBody(def as string, example(file)).errors).toEqual([]);
  });

  it("every method has an example of each of its bodies", () => {
    const sameBodies = ["convert/mql5", "convert/mql4"]; // the shapes of convert/pine
    const missing = Object.entries(methodBodies)
      .filter(([m]) => !sameBodies.includes(m))
      .flatMap(([m, b]) => Object.keys(b).map((kind) => ({ m, kind })))
      .filter(({ m, kind }) => !files.some((f) => methodOf(f) === m && f.split(".")[1] === kind));
    expect(missing).toEqual([]);
  });

  it("the profile takes the backtest params", () => {
    for (const f of ["backtest-run.params.json", "backtest-run-package-files.params.json"]) {
      expect(validateBody("ProfileRunParams", example(f)).errors).toEqual([]);
    }
  });

  it("the example engine lists every core method and only known ones", () => {
    const served: string[] = example("engine-initialize.result.json").capabilities.methods;
    const lifecycle = ["engine/initialized", "engine/shutdown", "engine/exit"];
    const core = ["workspace/open", "workspace/files.changed", "compile/check", "data/import"];
    expect(served).toEqual(expect.arrayContaining(["engine/initialize", ...lifecycle, ...core]));
    expect(served.filter((m) => !(m in methodBodies) && !lifecycle.includes(m))).toEqual([]);
  });
});

describe("the schema refuses bodies the spec forbids", () => {
  const init = example("engine-initialize.params.json");

  it("initialize without protocolVersions", () => {
    const { protocolVersions: _drop, ...rest } = init;
    expect(validateBody("InitializeParams", rest).ok).toBe(false);
  });

  it("an export to an unknown target", () => {
    const body = example("convert-export.params.json");
    expect(validateBody("ExportParams", { ...body, target: "ctrader" }).ok).toBe(false);
  });

  it("an unknown binding", () => {
    expect(validateBody("InitializeParams", { ...init, binding: "websocket" }).ok).toBe(false);
  });

  it("a caller outside user, cli, extension:<id>, ai:<name>", () => {
    const body = { ...init, _meta: { caller: "admin" } };
    expect(validateBody("InitializeParams", body).ok).toBe(false);
  });

  it("an unknown definition name", () => {
    expect(() => validateBody("DeployOrderParams", {})).toThrow("no schema definition");
  });
});

describe("packageFiles and resourceLevel (spec §4.1, §4.2)", () => {
  const run = example("backtest-run-package-files.params.json");
  const withFile = (path: string, base64 = "Zm9v") => ({
    ...run,
    packageFiles: [{ path, base64 }],
  });

  it.each(["model.onnx", "models/m.glotml/model.onnx", "fixtures/bars 1.csv", "a/.hidden/b"])(
    "accepts the path %s",
    (path) => {
      expect(validateBody("BacktestRunParams", withFile(path)).errors).toEqual([]);
    },
  );

  it.each([
    "",
    "/abs/model.onnx",
    "../model.onnx",
    "models/../../etc",
    "models/./m.onnx",
    "models//m.onnx",
    "models/",
    ".",
    "C:/model.onnx",
    "models\\m.onnx",
    "a".repeat(256),
  ])("refuses the path %j", (path) => {
    expect(validateBody("BacktestRunParams", withFile(path)).ok).toBe(false);
    expect(validateBody("ProfileRunParams", withFile(path)).ok).toBe(false);
  });

  it.each(["Zm9v", "Zm8=", "Zg==", ""])("accepts the base64 %j", (b64) => {
    expect(validateBody("BacktestRunParams", withFile("m.onnx", b64)).errors).toEqual([]);
  });

  it.each(["Zm9", "Zg=", "Zm9v!", "Zm9v\n", "Zg===", "Zm-_"])("refuses the base64 %j", (b64) => {
    expect(validateBody("BacktestRunParams", withFile("m.onnx", b64)).ok).toBe(false);
  });

  it("refuses an entry without base64 or with an extra field", () => {
    const missing = { ...run, packageFiles: [{ path: "m.onnx" }] };
    const extra = { ...run, packageFiles: [{ path: "m.onnx", base64: "", size: 0 }] };
    expect(validateBody("BacktestRunParams", missing).ok).toBe(false);
    expect(validateBody("BacktestRunParams", extra).ok).toBe(false);
  });

  it("refuses packageFiles as a map", () => {
    const body = { ...run, packageFiles: { "m.onnx": "Zm9v" } };
    expect(validateBody("BacktestRunParams", body).ok).toBe(false);
  });

  it("refuses more than 4,096 entries", () => {
    const files = Array.from({ length: 4_097 }, (_, i) => ({ path: `f${i}`, base64: "" }));
    expect(validateBody("BacktestRunParams", { ...run, packageFiles: files }).ok).toBe(false);
  });

  it.each([1, 2, 3])("accepts resourceLevel %d", (level) => {
    expect(validateBody("ProfileRunParams", { ...run, resourceLevel: level }).errors).toEqual([]);
  });

  it.each([0, 4, 2.5, "2"])("refuses resourceLevel %j", (level) => {
    expect(validateBody("BacktestRunParams", { ...run, resourceLevel: level }).ok).toBe(false);
  });

  it("keeps both fields optional", () => {
    const { packageFiles: _p, resourceLevel: _r, ...rest } = run;
    expect(validateBody("BacktestRunParams", rest).errors).toEqual([]);
  });
});

describe("bodies fixed at 1.0", () => {
  const run = example("backtest-run.params.json");

  it.each(["1.0", "1.1"])("accepts reportVersion %s", (v) => {
    expect(validateBody("BacktestRunParams", { ...run, reportVersion: v }).errors).toEqual([]);
  });

  it.each(["2.0", 1, null])("refuses reportVersion %j", (v) => {
    expect(validateBody("BacktestRunParams", { ...run, reportVersion: v }).ok).toBe(false);
  });

  const imported = example("data-import.params.json");
  const spread = (value: unknown) => ({ ...imported, profile: { spread: value } });

  it.each(["0.35", 0.35, "0", 0])("accepts the amount %j", (v) => {
    expect(validateBody("DataImportParams", spread(v)).errors).toEqual([]);
  });

  it.each(["0,35", "-1", -1, "", null])("refuses the amount %j", (v) => {
    expect(validateBody("DataImportParams", spread(v)).ok).toBe(false);
  });

  it("refuses a changed file with neither content nor deleted", () => {
    const change = { changes: [{ path: "a.glot" }] };
    expect(validateBody("FilesChangedParams", change).ok).toBe(false);
  });

  it("refuses a misspelled parameter", () => {
    expect(validateBody("BacktestRunParams", { ...run, sede: 1 }).ok).toBe(false);
  });

  it("accepts unknown fields in a result", () => {
    const result = { ...example("workspace-open.result.json"), later: true };
    expect(validateBody("WorkspaceOpenResult", result).errors).toEqual([]);
  });
});
