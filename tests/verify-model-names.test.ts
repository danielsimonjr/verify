/**
 * The guard: no source file holds a model name or a default model-server address. `models.yaml` is the
 * only place that names them.
 *
 * The matcher finds shapes, so a new model family is found without a change to the test. It also finds
 * each model value of the shipped models file. Comment text is not scanned. A hit is fixed by reading the
 * models file. An entry of ALLOWED needs a written reason, and it must still match a hit.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, test } from "bun:test";

import { readModelsFile, shippedModelsPath } from "../harness/models-file.ts";
import { hashComments, modelNameHits, scan, sourceFiles, withoutComment } from "./helpers/model-names.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** A hit that is not a default. `path` is relative to the package root; `text` is part of the line. */
const ALLOWED: { path: string; text: string; reason: string }[] = [
  {
    path: "harness/materialize/jb.ts",
    text: "gemini-3",
    reason:
      "The name of an archived judge file and the names of the archived rollout pools of the jb benchmark. " +
      "They name data that exists on disk, not a model that veriharness calls.",
  },
  {
    path: "harness/materialize/wsb.ts",
    text: "claude-opus-4-8",
    reason: "The name of an archived judge file of the wsb benchmark. It names data that exists on disk.",
  },
  {
    path: "harness/materialize/wsb.ts",
    text: "Gemini-3.5-Flash",
    reason: "The label of the archived rollout pool of the wsb benchmark. It names data that exists on disk.",
  },
  {
    path: "harness/scripts/setup_benchmarks.sh",
    text: "gemini-3.5-flash.yaml",
    reason: "The file name of a model config that the wb benchmark ships. The script copies that file by name.",
  },
  {
    path: "harness/grade/wb.ts",
    text: "gemini-3.5-flash",
    reason: "The slug of a model config file that the wb benchmark ships (benchmarks/wb/models/vertex). It names that file.",
  },
  {
    path: "harness/grade/wb.py",
    text: "gemini-3.5-flash",
    reason: "The slug of a model config file that the wb benchmark ships (benchmarks/wb/models/vertex). It names that file.",
  },
  {
    path: "harness/pi-home/models.json",
    text: "claude-opus-4-8",
    reason: "The registry of the pi agent runtime, in the format of pi. The test below checks it against models.yaml.",
  },
  {
    path: "harness/scripts/litellm.yaml",
    text: "claude-opus-4-8",
    reason: "The config of the litellm proxy, in the format of litellm. The test below checks it against models.yaml.",
  },
];

const EXTS = /\.(?:ts|mjs|js|cjs|sh|py|json|yaml|yml)$/;
const SKIP = ["benchmarks", "vendor", "node_modules"];

function shippedFiles(): string[] {
  return [...sourceFiles([join(ROOT, "harness"), join(ROOT, "scripts")], EXTS, SKIP), join(ROOT, "package.json")];
}

function rel(hit: string): string {
  const file = hit.slice(0, hit.search(/:\d+: /));
  return relative(ROOT, file).replaceAll("\\", "/");
}

describe("the matcher", () => {
  test("finds a family that no list names", () => {
    for (const text of ["phi4:14b", "mistral-nemo:12b", "llama3.2:3b", 'x = "granite3.3:8b"']) {
      assert.notDeepEqual(modelNameHits(text), [], text);
    }
  });

  test("finds a hosted model name", () => {
    for (const text of ["o3", "o4-mini", "gpt-5", "gemini-3-pro", "claude-opus-5-5", "claude-3-haiku"]) {
      assert.notDeepEqual(modelNameHits(text), [], text);
    }
  });

  test("finds a value of the models file, and the default address", () => {
    assert.deepEqual(modelNameHits('const m = "my-private-model";', ["my-private-model"]), ["my-private-model"]);
    assert.deepEqual(modelNameHits("'http://127.0.0.1:11434'"), ["11434"]);
  });

  test("does not flag ordinary code", () => {
    for (const text of [
      "import { x } from 'node:fs';",
      'const url = "http://example.test/a";',
      "localhost:8080",
      "a ? b : c",
      "type T = { a: string; b: number }",
      "case 1: return x;",
      "for (let o = 0; o < n; o++)",
      '"claude-code"',
      "claude-persisted",
    ]) {
      assert.deepEqual(modelNameHits(text), [], text);
    }
  });

  test("skips comment text", () => {
    assert.equal(withoutComment("  // llama3.1:8b"), "");
    assert.equal(withoutComment(" * phi4:14b"), "");
    assert.equal(withoutComment('const a = 1; // phi4:14b'), "const a = 1;");
    assert.equal(withoutComment('fetch("http://x.example/a")'), 'fetch("http://x.example/a")');
  });

  test("a hash starts a comment in a shell, Python or YAML file only", () => {
    assert.equal(withoutComment("# phi4:14b", true), "");
    assert.equal(withoutComment("x=1 # phi4:14b", true), "x=1");
    assert.notEqual(withoutComment('#model = "phi4:14b";'), "");
    assert.notEqual(withoutComment('const s = "a # phi4:14b";'), "");
    assert.equal(hashComments("a.sh"), true);
    assert.equal(hashComments("a.ts"), false);
  });

  test("finds a model name behind a hash in a TypeScript file, and skips it in a shell file", () => {
    const dir = mkdtempSync(join(tmpdir(), "veriharness-guard-"));
    try {
      writeFileSync(join(dir, "a.ts"), 'class A {\n  #model = "phi4:14b";\n}\n');
      writeFileSync(join(dir, "b.sh"), "# phi4:14b\n");
      assert.equal(scan(sourceFiles([dir], EXTS), []).length, 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("finds a hit in a file on disk (a family in no list)", () => {
    const dir = mkdtempSync(join(tmpdir(), "veriharness-guard-"));
    try {
      const file = join(dir, "sample.ts");
      writeFileSync(file, 'const a = 1;\nconst m = "phi4:14b";\n// llama3.2:3b\n');
      const found = scan(sourceFiles([dir], EXTS), []);
      assert.equal(found.length, 1);
      assert.match(found[0]!, /sample\.ts:2/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("no source file holds a model name", () => {
  const values = Object.values(readModelsFile(shippedModelsPath()).roles).map((r) => r.model);

  test("the scan covers the harness, the scripts and the package manifest", () => {
    assert.ok(values.length > 0);
    const files = shippedFiles().map((f) => relative(ROOT, f).replaceAll("\\", "/"));
    assert.ok(files.includes("harness/config.ts"));
    assert.ok(files.includes("harness/pi-home/models.json"));
    assert.ok(files.includes("package.json"));
  });

  test("every hit is allowed with a reason, and every allowed entry still matches a hit", () => {
    const hits = scan(shippedFiles(), values);
    const unallowed = hits.filter((h) => !ALLOWED.some((a) => rel(h) === a.path && h.includes(a.text)));
    assert.deepEqual(unallowed, []);
    for (const a of ALLOWED) {
      assert.ok(a.reason.length > 20, `${a.path} needs a written reason`);
      assert.ok(
        hits.some((h) => rel(h) === a.path && h.includes(a.text)),
        `the allowed entry ${a.path} / ${a.text} matches no hit`,
      );
    }
  });
});

describe("the files in a third-party format name what models.yaml names", () => {
  const file = readModelsFile(shippedModelsPath());
  const judge = file.roles["wsb-judge"]!;
  const host = file.hosts[judge.host]!;

  test("pi-home/models.json holds the model and the url of the wsb judge", () => {
    const pi = JSON.parse(readFileSync(join(ROOT, "harness", "pi-home", "models.json"), "utf8")) as {
      providers: Record<string, { baseUrl: string; models: { id: string }[] }>;
    };
    const entry = pi.providers["vertex-litellm"]!;
    assert.deepEqual(entry.models.map((m) => m.id), [judge.model]);
    assert.equal(entry.baseUrl, host.url);
  });

  test("scripts/litellm.yaml serves the model of the wsb judge, and litellm_up.sh uses its port", () => {
    const text = readFileSync(join(ROOT, "harness", "scripts", "litellm.yaml"), "utf8");
    assert.ok(text.includes(`model_name: ${judge.model}`));
    const up = readFileSync(join(ROOT, "harness", "scripts", "litellm_up.sh"), "utf8");
    assert.ok(up.includes(`PORT=${new URL(host.url!).port}`));
  });
});
