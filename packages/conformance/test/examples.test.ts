import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateBody } from "../src";

const example = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../../examples/${name}`, import.meta.url), "utf8"));

describe("examples validate against the methods schema", () => {
  it.each([
    ["engine-initialize.params.json", "InitializeParams"],
    ["engine-initialize.result.json", "InitializeResult"],
    ["backtest-run.params.json", "BacktestRunParams"],
    ["backtest-run.params.json", "ProfileRunParams"],
    ["backtest-run-package-files.params.json", "BacktestRunParams"],
    ["backtest-run-package-files.params.json", "ProfileRunParams"],
    ["test-list.params.json", "TestListParams"],
    ["test-list.result.json", "TestListResult"],
    ["profile-run.result.json", "ProfileRunResult"],
    ["convert-export.params.json", "ExportParams"],
    ["convert-export.result.json", "ExportResult"],
  ])("%s is a valid %s", (file, def) => {
    const r = validateBody(def, example(file));
    expect(r.errors).toEqual([]);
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
