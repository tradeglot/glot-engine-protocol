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
    ["test-list.params.json", "TestListParams"],
    ["test-list.result.json", "TestListResult"],
    ["profile-run.result.json", "ProfileRunResult"],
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
