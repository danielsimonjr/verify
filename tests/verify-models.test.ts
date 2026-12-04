import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, test } from "bun:test";

import { resolveLocalConfig } from "../harness/model/config.ts";
import { MODELS_FILE_ENV, ModelsFileError, readModelsFile, shippedModelsPath } from "../harness/models-file.ts";
import {
  claudeCodeModels,
  claudeCodeWindow,
  clearModelsCache,
  judgeApiBase,
  judgeModel,
  lanes,
  loadModels,
  modelsFileEnv,
  ollamaBaseUrl,
} from "../harness/models.ts";

const FILE = `
schema: 1
hosts:
  ollama: { provider: ollama, url: "http://ollama.example:11434" }
  hosted: { provider: anthropic }
  proxy: { provider: google, url: "http://judge.example:4000/v1" }
roles:
  lane-alpha: { model: "hosted-model-a", host: hosted, num_ctx: 200000 }
  lane-beta: { model: "hosted-model-b", host: hosted, num_ctx: 50000 }
  wsb-judge: { model: "judge-model-w", host: hosted }
  jb-judge: { model: "judge-model-j", host: proxy }
`;

let dir: string;
let path: string;
let env: Record<string, string | undefined>;

beforeEach(() => {
  clearModelsCache();
  dir = mkdtempSync(join(tmpdir(), "veriharness-models-test-"));
  path = join(dir, "models.yaml");
  writeFileSync(path, FILE);
  env = { [MODELS_FILE_ENV]: path };
});
afterEach(() => {
  clearModelsCache();
  rmSync(dir, { recursive: true, force: true });
});

describe("the lanes", () => {
  test("each role named lane-NAME is the lane NAME, run through Claude Code with the model of the role", () => {
    assert.deepEqual(lanes(env), {
      alpha: ["--provider", "claude-code", "--model", "hosted-model-a"],
      beta: ["--provider", "claude-code", "--model", "hosted-model-b"],
    });
  });

  test("the shipped file defines the four lanes", () => {
    assert.deepEqual(Object.keys(lanes({})), ["fable", "opus", "haiku", "sonnet"]);
  });

  test("a file with no lane role is an error that names the path", () => {
    writeFileSync(path, "schema: 1\nhosts:\n  h: { provider: anthropic }\nroles:\n  other: { model: m, host: h }\n");
    assert.throws(
      () => lanes(env),
      (err: unknown) => err instanceof ModelsFileError && err.path === path && /lane/.test(err.reason),
    );
  });
});

describe("the window of a Claude Code model", () => {
  test("the window is the num_ctx of the lane role that names the model", () => {
    assert.equal(claudeCodeWindow("hosted-model-a", env), 200000);
    assert.equal(claudeCodeWindow("hosted-model-b", env), 50000);
    assert.deepEqual(claudeCodeModels(env), ["hosted-model-a", "hosted-model-b"]);
  });

  test("an unknown model and an inherited key have no window", () => {
    assert.equal(claudeCodeWindow("unknown-model", env), undefined);
    assert.equal(claudeCodeWindow("constructor", env), undefined);
  });

  test("a lane role without num_ctx has no window", () => {
    writeFileSync(path, FILE.replace(", num_ctx: 50000", ""));
    assert.equal(claudeCodeWindow("hosted-model-b", env), undefined);
  });
});

describe("the Ollama address", () => {
  test("the order is VERIHARNESS_OLLAMA_BASE_URL, OLLAMA_HOST, the host ollama of the file", () => {
    assert.equal(ollamaBaseUrl(env), "http://ollama.example:11434");
    assert.equal(ollamaBaseUrl({ ...env, OLLAMA_HOST: "http://host.example:1" }), "http://host.example:1");
    assert.equal(
      ollamaBaseUrl({ ...env, OLLAMA_HOST: "http://host.example:1", VERIHARNESS_OLLAMA_BASE_URL: "http://var.example:2" }),
      "http://var.example:2",
    );
  });

  test("a blank variable counts as absent", () => {
    assert.equal(
      ollamaBaseUrl({ ...env, OLLAMA_HOST: "  ", VERIHARNESS_OLLAMA_BASE_URL: "" }),
      "http://ollama.example:11434",
    );
  });

  test("a file without the host ollama is an error that names the host and the path", () => {
    writeFileSync(path, FILE.replace(/  ollama: .*\n/, ""));
    assert.throws(
      () => ollamaBaseUrl(env),
      (err: unknown) => err instanceof ModelsFileError && err.path === path && /host "ollama"/.test(err.reason),
    );
  });

  test("a variable makes the file unnecessary for the address, but a missing file still fails the lookup of the file", () => {
    const missing = join(dir, "none.yaml");
    assert.equal(ollamaBaseUrl({ [MODELS_FILE_ENV]: missing, OLLAMA_HOST: "http://host.example:1" }), "http://host.example:1");
    assert.throws(
      () => ollamaBaseUrl({ [MODELS_FILE_ENV]: missing }),
      (err: unknown) => err instanceof ModelsFileError && err.path === missing,
    );
  });
});

describe("the callers", () => {
  test("a local Ollama config takes its address from the models file, and a variable replaces it", () => {
    const fromFile = resolveLocalConfig({ provider: "ollama", model: "m", env });
    assert.equal(fromFile.baseUrl, "http://ollama.example:11434");
    const fromVar = resolveLocalConfig({ provider: "ollama", model: "m", env: { ...env, OLLAMA_HOST: "http://host.example:1" } });
    assert.equal(fromVar.baseUrl, "http://host.example:1");
    const given = resolveLocalConfig({ provider: "ollama", model: "m", baseUrl: "http://given.example:3", env });
    assert.equal(given.baseUrl, "http://given.example:3");
  });

  test("a missing models file stops a local Ollama config with the path", () => {
    const missing = join(dir, "none.yaml");
    assert.throws(() => resolveLocalConfig({ provider: "ollama", model: "m", env: { [MODELS_FILE_ENV]: missing } }), new RegExp(missing.replaceAll("\\", "\\\\")));
  });

  test("the package ships models.yaml", () => {
    const pkg = JSON.parse(readFileSync(join(import.meta.dir, "..", "package.json"), "utf8")) as { files: string[] };
    assert.ok(pkg.files.includes("models.yaml"));
  });
});

describe("the judges", () => {
  test("the model comes from the variable, then the role", () => {
    assert.equal(judgeModel("jb-judge", env), "judge-model-j");
    assert.equal(judgeModel("jb-judge", { ...env, JB_JUDGE_MODEL: "over-ride" }), "over-ride");
    assert.equal(judgeModel("jb-judge", { ...env, JB_JUDGE_MODEL: "  " }), "judge-model-j");
    assert.equal(judgeModel("wsb-judge", env), "judge-model-w");
  });

  test("the jb address comes from the variable, then the host of the role", () => {
    assert.equal(judgeApiBase("jb-judge", env), "http://judge.example:4000/v1");
    assert.equal(judgeApiBase("jb-judge", { ...env, JB_JUDGE_API_BASE: "http://v.example/x" }), "http://v.example/x");
    assert.equal(judgeApiBase("jb-judge", { ...env, JB_JUDGE_API_BASE: "" }), "http://judge.example:4000/v1");
  });

  test("a host with no url and no variable is an error that names the role and the path", () => {
    assert.throws(
      () => judgeApiBase("wsb-judge", env),
      (err: unknown) => err instanceof ModelsFileError && err.path === path && /role "wsb-judge"/.test(err.reason),
    );
  });

  test("a missing role is an error that names the role and the path", () => {
    writeFileSync(path, FILE.replace(/  jb-judge: .*\n/, ""));
    assert.throws(
      () => judgeModel("jb-judge", env),
      (err: unknown) => err instanceof ModelsFileError && err.path === path && /role "jb-judge"/.test(err.reason),
    );
  });
});

describe("the models file for a child process", () => {
  test("a relative path becomes absolute, so a child with another working folder reads the same file", () => {
    assert.deepEqual(modelsFileEnv({ [MODELS_FILE_ENV]: "rel/m.yaml" }), { [MODELS_FILE_ENV]: resolve("rel/m.yaml") });
  });

  test("a blank or absent variable adds nothing, so the child reads the shipped file", () => {
    assert.deepEqual(modelsFileEnv({}), {});
    assert.deepEqual(modelsFileEnv({ [MODELS_FILE_ENV]: "  " }), {});
  });
});

describe("the read", () => {
  test("a pass reads the file once and keeps it", () => {
    assert.equal(loadModels(env).roles["jb-judge"]?.model, "judge-model-j");
    writeFileSync(path, FILE.replace("judge-model-j", "judge-model-z"));
    assert.equal(loadModels(env).roles["jb-judge"]?.model, "judge-model-j");
    clearModelsCache();
    assert.equal(loadModels(env).roles["jb-judge"]?.model, "judge-model-z");
  });

  test("an invalid file is an error that names the path", () => {
    writeFileSync(path, "schema: 2\n");
    assert.throws(
      () => loadModels(env),
      (err: unknown) => err instanceof ModelsFileError && err.path === path,
    );
  });

  test("the shipped file is the default and it passes the check", () => {
    assert.equal(loadModels({}).path, shippedModelsPath());
    assert.equal(readModelsFile(shippedModelsPath()).schema, 1);
  });
});
