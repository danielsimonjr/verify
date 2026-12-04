/**
 * The guard: no source file holds a model name, or an address of a model server. `models.yaml` is the only
 * place that names them.
 *
 * The matcher finds shapes, so a new model family is found without a change to the test. It also finds
 * each model value of the shipped models file, and every http or https address literal. Comment text is not
 * scanned. A hit is fixed by reading the models file. An entry of ALLOWED names one file and the exact text
 * of one line, has a written reason, and must match exactly one hit.
 */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, test } from "bun:test";
import { parse } from "yaml";

import { readModelsFile, shippedModelsPath } from "../harness/models-file.ts";
import { hashComments, modelNameHits, scan, sourceFiles, stripComments } from "./helpers/model-names.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** A hit that is not a default. `line` is the exact text of the line, without outer spaces. */
interface Allowed {
  path: string;
  line: string;
  reason: string;
}

const ARCHIVE = "It names data that exists on disk (an archived benchmark run), not a model that veriharness calls.";
const OPENXML = "An XML namespace name of the Office Open XML format. It is not an address that veriharness connects to.";
const OWN_SERVER = "The address of a server that this process starts itself, on a free port. It is not a model host.";
const REPO_URL = "The address of a source repository that a setup script clones. It is not a model host.";

const PI_FORMAT = "The registry of the pi agent runtime, in the format of pi. The test below checks it against models.yaml.";
const LITELLM_FORMAT = "The config of the litellm proxy, in the format of litellm. The test below checks it against models.yaml.";
const WB_SLUG_FILE = "The file name of a model config that the wb benchmark ships. The script copies that file by name.";

const ALLOWED: Allowed[] = [
  { path: "harness/grade/wb.py", line: 'f"http://127.0.0.1:{port}/health", timeout=2', reason: OWN_SERVER },
  { path: "harness/grade/wb.py", line: '_proxy["url"] = f"http://host.docker.internal:{port}"', reason: OWN_SERVER },
  { path: "harness/grade/wb.ts", line: 'const r = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) });', reason: OWN_SERVER },
  { path: "harness/grade/wb.ts", line: 'proxy.url = `http://host.docker.internal:${port}`;', reason: OWN_SERVER },
  {
    path: "harness/materialize/apex.ts",
    line: '"https://huggingface.co/datasets/mercor/apex-agents/resolve/main/tasks_and_rubrics.json";',
    reason: "The address of a public dataset file that the apex materializer downloads. It is not a model host.",
  },
  { path: "harness/materialize/jb.ts", line: 'const JUDGE = "gemini-3-flash-preview";', reason: "The name of an archived judge file of the jb benchmark (" + ARCHIVE + ") It is not the live role jb-judge." },
  {
    path: "harness/materialize/jb.ts",
    line: 'flash: [...Array.from({ length: 10 }, (_, s) => `gemini-3-5-flash-s${String(s + 1).padStart(2, "0")}`), "gemini-3-5-flash-lo30"],',
    reason: "The names of the archived rollout pools of the jb benchmark. " + ARCHIVE,
  },
  { path: "harness/materialize/wsb.ts", line: 'flash: "Gemini-3.5-Flash",', reason: "The label of an archived rollout pool of the wsb benchmark. " + ARCHIVE },
  { path: "harness/materialize/wsb.ts", line: 'const jf = join(td, "rubrics_judge--claude-opus-4-8.json");', reason: "The name of an archived judge file of the wsb benchmark. " + ARCHIVE },
  { path: "harness/pi-home/models.json", line: '"baseUrl": "http://127.0.0.1:4180",', reason: PI_FORMAT },
  { path: "harness/pi-home/models.json", line: '"id": "claude-opus-4-8",', reason: PI_FORMAT },
  { path: "harness/scripts/litellm.yaml", line: '- model_name: claude-opus-4-8', reason: LITELLM_FORMAT },
  { path: "harness/scripts/litellm.yaml", line: 'model: vertex_ai/claude-opus-4-8', reason: LITELLM_FORMAT },
  { path: "harness/scripts/litellm_up.sh", line: 'HEALTH="http://127.0.0.1:$PORT/health/liveliness"', reason: "The health address of the local litellm proxy that this script starts. The port is compared with models.yaml by the test below." },
  { path: "harness/scripts/setup_benchmarks.sh", line: 'APEX_REPO=https://github.com/Mercor-Intelligence/archipelago', reason: REPO_URL },
  { path: "harness/scripts/setup_benchmarks.sh", line: 'WSB_REPO=https://github.com/OpenDataBox/Workspace-Bench;       WSB_REF=a3a2ee4', reason: REPO_URL },
  { path: "harness/scripts/setup_benchmarks.sh", line: 'WB_REPO=https://github.com/Tencent/workbuddy-bench;            WB_REF=b516950', reason: REPO_URL },
  { path: "harness/scripts/setup_benchmarks.sh", line: 'SB2_REPO=https://github.com/RUCKBReasoning/SpreadsheetBench-2; SB2_REF=5c16026', reason: REPO_URL },
  { path: "harness/scripts/setup_benchmarks.sh", line: 'JB_REPO=https://github.com/Job-Bench/job-bench-eval;           JB_REF=0152c80', reason: REPO_URL },
  { path: "harness/scripts/setup_benchmarks.sh", line: 'cp "$SUPPORT/wb/models/vertex/gemini-3.5-flash.yaml" "$d/configs/models/vertex/"', reason: WB_SLUG_FILE },
  { path: "harness/skills/evidence-patch/scripts/pageprobe.ts", line: 'const origin = `http://127.0.0.1:${port}`;', reason: OWN_SERVER },
  { path: "harness/skills/evidence-pptx/scripts/pptx_text.ts", line: 'const TABLE_URI = "http://schemas.openxmlformats.org/drawingml/2006/table";', reason: OPENXML },
  { path: "harness/skills/evidence-pptx/scripts/pptx_text.ts", line: 'const CHART_URI = "http://schemas.openxmlformats.org/drawingml/2006/chart";', reason: OPENXML },
  { path: "harness/skills/evidence-pptx/scripts/pptx_text.ts", line: 'const OLE_URI = "http://schemas.openxmlformats.org/presentationml/2006/ole";', reason: OPENXML },
  { path: "harness/skills/_shared/xml.ts", line: 'CANONICAL_PREFIX.set(`http://schemas.openxmlformats.org/${path}`, prefix);', reason: OPENXML },
  { path: "harness/skills/_shared/xml.ts", line: 'CANONICAL_PREFIX.set(`http://purl.oclc.org/ooxml/${path.replace("/2006/", "/")}`, prefix);', reason: OPENXML },
  { path: "harness/skills/_shared/xml.ts", line: 'CANONICAL_PREFIX.set("http://schemas.openxmlformats.org/package/2006/relationships", "");', reason: OPENXML },
  { path: "harness/skills/_shared/xml.ts", line: 'CANONICAL_PREFIX.set("http://schemas.openxmlformats.org/package/2006/content-types", "");', reason: OPENXML },
  { path: "harness/skills/_shared/xml.ts", line: 'CANONICAL_PREFIX.set("http://schemas.openxmlformats.org/markup-compatibility/2006", "mc");', reason: OPENXML },
  { path: "package.json", line: '"url": "git+https://github.com/danielsimonjr/verify.git"', reason: "The address of the source repository in the package manifest. It is not a model host." },
];

const EXTS = /\.(?:ts|mjs|js|cjs|sh|py|json|yaml|yml)$/;
const SKIP = ["benchmarks", "vendor", "node_modules"];
/** The folders and files that the scan covers. Each must exist, so that a moved folder fails the test. */
const ROOTS = ["harness", "scripts"];
const MANIFESTS = ["package.json"];

function shippedFiles(): string[] {
  return [...sourceFiles(ROOTS.map((r) => join(ROOT, r)), EXTS, SKIP), ...MANIFESTS.map((m) => join(ROOT, m))];
}

/** A hit `file:line: text` as its package-relative path and its line text. */
function parseHit(hit: string): { path: string; line: string } {
  const m = /^(.*):\d+: (.*)$/s.exec(hit)!;
  return { path: relative(ROOT, m[1]!).replaceAll("\\", "/"), line: m[2]! };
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

  test("finds a value of the models file, and the default port", () => {
    assert.deepEqual(modelNameHits('const m = "my-private-model";', ["my-private-model"]), ["my-private-model"]);
    assert.ok(modelNameHits("'http://127.0.0.1:11434'").includes("11434"));
  });

  test("finds every http and https address, loopback and provider API alike", () => {
    for (const text of [
      '"http://127.0.0.1:8080"',
      '"https://api.anthropic.com/v1/messages"',
      "`http://127.0.0.1:${port}`",
      'const url = "http://example.test/a";',
      "https://generativelanguage.googleapis.com/v1beta",
    ]) {
      assert.notDeepEqual(modelNameHits(text), [], text);
    }
  });

  test("does not flag ordinary code", () => {
    for (const text of [
      "import { x } from 'node:fs';",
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
});

describe("the comment scan knows strings", () => {
  const one = (text: string, hash = false): string => stripComments(text, hash)[0]!;

  test("removes a comment and keeps the code before it", () => {
    assert.equal(one("  // llama3.1:8b").trim(), "");
    assert.equal(one("const a = 1; // phi4:14b"), "const a = 1; ");
    assert.equal(one("x=1 # phi4:14b", true), "x=1 ");
  });

  test("keeps the text of a string that holds // or #", () => {
    assert.equal(one('const s = "a // claude-opus-9-9";'), 'const s = "a // claude-opus-9-9";');
    assert.equal(one("const s = 'a // phi4:14b';"), "const s = 'a // phi4:14b';");
    assert.equal(one('fetch("http://x.example/a")'), 'fetch("http://x.example/a")');
    assert.equal(one('echo "a # phi4:14b"', true), 'echo "a # phi4:14b"');
  });

  test("a hash starts a comment in a shell, Python or YAML file only", () => {
    assert.equal(one("# phi4:14b", true), "");
    assert.equal(one('#model = "phi4:14b";'), '#model = "phi4:14b";');
    assert.equal(hashComments("a.sh"), true);
    assert.equal(hashComments("a.ts"), false);
  });

  test("a block comment spans lines, and the line numbers stay", () => {
    const lines = stripComments("a\n/* phi4:14b\n llama3.2:3b */ b\nc", false);
    assert.equal(lines.length, 4);
    assert.equal(lines[1], "");
    assert.equal(lines[2]!.trim(), "b");
  });

  test("finds a model name in a string behind // (a family in no list), and skips the same text in a comment", () => {
    const dir = mkdtempSync(join(tmpdir(), "veriharness-guard-"));
    try {
      writeFileSync(join(dir, "a.ts"), 'const a = 1;\nconst m = "phi4:14b";\n// llama3.2:3b\nconst s = "a // claude-opus-9-9";\nclass A {\n  #model = "phi4:14b";\n}\n');
      writeFileSync(join(dir, "b.sh"), "# phi4:14b\n");
      const found = scan(sourceFiles([dir], EXTS), []);
      assert.equal(found.length, 3);
      assert.match(found[0]!, /a\.ts:2/);
      assert.match(found[1]!, /a\.ts:4/);
      assert.match(found[2]!, /a\.ts:6/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("no source file holds a model name or an address", () => {
  const values = Object.values(readModelsFile(shippedModelsPath()).roles).map((r) => r.model);

  test("every scanned root exists, and the scan covers many files", () => {
    for (const root of ROOTS) {
      assert.ok(sourceFiles([join(ROOT, root)], EXTS, SKIP).length > 0, `the root ${root} holds no file to scan`);
    }
    for (const m of MANIFESTS) assert.ok(readFileSync(join(ROOT, m), "utf8").length > 0, m);
    const files = shippedFiles().map((f) => relative(ROOT, f).replaceAll("\\", "/"));
    assert.ok(files.length >= 100, `only ${files.length} files are scanned`);
    assert.ok(files.some((f) => f.startsWith("scripts/")));
    assert.ok(files.includes("harness/config.ts"));
    assert.ok(files.includes("harness/pi-home/models.json"));
    assert.ok(files.includes("package.json"));
    assert.ok(values.length > 0);
  });

  test("every hit is an allowed line, and every allowed entry matches exactly one hit", () => {
    const hits = scan(shippedFiles(), values).map(parseHit);
    const unallowed = hits.filter((h) => !ALLOWED.some((a) => a.path === h.path && a.line === h.line));
    assert.deepEqual(unallowed, []);
    for (const a of ALLOWED) {
      assert.ok(a.reason.length > 20, `${a.path} needs a written reason`);
      const n = hits.filter((h) => h.path === a.path && h.line === a.line).length;
      assert.equal(n, 1, `the entry ${a.path} / ${a.line} matches ${n} hits, not one`);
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
    const doc = parse(readFileSync(join(ROOT, "harness", "scripts", "litellm.yaml"), "utf8")) as {
      model_list: { model_name: string; litellm_params: { model: string } }[];
    };
    assert.equal(doc.model_list.length, 1);
    assert.equal(doc.model_list[0]!.model_name, judge.model);
    assert.equal(doc.model_list[0]!.litellm_params.model, `vertex_ai/${judge.model}`);
    const up = readFileSync(join(ROOT, "harness", "scripts", "litellm_up.sh"), "utf8");
    assert.ok(up.includes(`PORT=${new URL(host.url!).port}`));
  });
});
