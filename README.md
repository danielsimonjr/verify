<p align="center">
  <img src="docs/wordmark.svg" alt="VeriHarness" width="440">
</p>

<h3 align="center">Scaling Agentic Verification for Long-Horizon Tasks</h3>

<p align="center"><b>Same model. Better evidence.</b><br>
Check what agent outputs disagree on, and what they all get wrong. Deliver a better artifact with a record of why.</p>

<p align="center">
  <a href="https://arxiv.org/abs/2610.00972"><img src="https://img.shields.io/badge/arXiv-2610.00972-EA4335" alt="arXiv"></a>
  <a href="https://veriharness.com"><img src="https://img.shields.io/badge/Website-veriharness.com-4285F4" alt="Website"></a>
  <a href="https://huggingface.co/datasets/caiqizh/veriharness"><img src="https://img.shields.io/badge/Dataset-Hugging%20Face-FBBC04" alt="Dataset"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache%202.0-34A853" alt="License"></a>
</p>

VeriHarness is a verification harness for long-horizon general agents. Given
a task and *N* independent rollouts of the same agent on it, VeriHarness uses
**the same model that generated the rollouts** to check them against the task
environment and to deliver one artifact that is better than a typical rollout,
together with a record of the evidence behind every change.

The verifier is not a stronger judge. Its advantage comes from two sources
only: the structure of the rollout pool, and evidence it actively acquires
from the environment (files, data, recomputable quantities).

## Overview and results

<table>
  <tr>
    <td width="44%" valign="top"><img src="docs/overview.png" alt="N rollouts from the Workers go to a disagreement Checker and a consensus Challenger, run in parallel with environment evidence; the Reviewer selects or reconstructs the artifact and the Fixer delivers it" width="100%"></td>
    <td width="56%" valign="top"><img src="docs/results.png" alt="Bar charts on five benchmarks: single rollout, the best prior LLM-as-a-verifier, and VeriHarness, with VeriHarness highest on each" width="100%"></td>
  </tr>
</table>

*Left:* the verifier is the generator's own model inside a harness. The
Checker tests the claims on which the *N* rollouts differ, and the Challenger
seeks evidence against the claims they share; the Reviewer combines their
findings to select and revise the artifact, and the Fixer delivers it. (The
figure uses the earlier names: "disagreement resolver" is the Checker,
"consensus challenger" is the Challenger and "adjudication" is the Reviewer.)
*Right:* with Gemini 3.5 Flash as both generator and verifier, VeriHarness
against a single rollout and the best prior
[LLM-as-a-Verifier](https://arxiv.org/abs/2607.05391) on the five benchmarks. Across the five benchmarks and two frontier models it achieves the
highest selection scores among the evaluated baselines, and evidence-backed
revision raises the average gain over a single rollout to 6.2 points with
Gemini 3.5 Flash and 6.4 points with Claude Opus 4.8. The full pool of about 26,000 rollouts behind
these numbers is released (see [Data](#data)).

## Contents

- [Overview and results](#overview-and-results)
- [How it works](#how-it-works)
- [Repository layout](#repository-layout)
- [Setup](#setup)
- [The models file](#the-models-file)
- [Local models](#local-models)
- [Claude Code as the verifier](#claude-code-as-the-verifier)
- [A model for each role](#a-model-for-each-role)
- [Usage](#usage)
- [Benchmarks and grading](#benchmarks-and-grading)
- [Data](#data)
- [Isolation](#isolation)
- [Native environments (optional)](#native-environments-optional)
- [Operating notes](#operating-notes)
- [Skills](#skills)
- [Citation](#citation)

## How it works

<p align="center">
  <img src="docs/method.png" alt="Worked example: three candidate rollouts report FY2025 revenue; the Checker settles which source applies (draft vs final report), the Challenger tests the unit every rollout shared (USD vs EUR); the Reviewer reviews both records and delivers a corrected report with a verification record" width="900">
</p>

The harness has five roles:

| Role | What it does | Name in the code and the files |
|---|---|---|
| **Worker** | Makes one try at the task. Its output is a *rollout*. | `rollouts/rNN/` |
| **Checker** | Takes the claims on which the rollouts disagree, runs the check that best separates them, and removes the candidates the evidence contradicts. | `elim/`, `ledger_elim.json`, the `resolve-*` skills |
| **Challenger** | Takes the claims on which all rollouts agree and tries to show that they are wrong. | `fals/`, `ledger_fals.json`, the `falsify-*` skills |
| **Reviewer** | Reads the task, the rollouts and both records. Names a base rollout, a revision plan and the claims left open. | `ADJUDICATE` prompt, `finish.json` |
| **Fixer** | Builds the final artifact from the plan. | `REPAIR` prompt, `repair.json`, the `repair-*` skills, `out/deliverables/` |

The Worker is an agent that runs before the harness. The other four roles are
turns of the verifier model (one model by default; see
[A model for each role](#a-model-for-each-role)). Rollouts of one model either disagree on a claim
or agree on it, and the two cases call for different checks:

* **Disagreement → check.** The alternatives are already on the table. The
  *Checker* picks the check that best separates them, runs it against the
  environment, and eliminates the candidates the evidence contradicts.
* **Consensus → challenge.** Agreement is not evidence: rollouts share a
  model and therefore blind spots. The *Challenger* looks for ways a shared
  value, a shared reading, or a shared omission could be wrong, and tests
  them.

Each task runs four model turns in three mutually isolated sessions:

```
materialized task ──► Checker     (own session) ──► ledger_elim.json
                 └──► Challenger  (own session) ──► ledger_fals.json
                              │   (run concurrently; neither sees the other)
                              ▼
                  Reviewer (fresh session: both records + task + rollouts)
                              │        └─► finish.json  {base, work[], open[]}
                              ▼
                  Fixer (same session; a new one on another model) ──► out/deliverables/ + repair.json
```

The Reviewer names a **base** rollout, an evidence-backed **revision plan**
(`work`), and the claims the evidence left **unresolved** (`open`). Selection,
revision and reconstruction are one knob: an empty plan returns the base
unchanged, a non-empty plan revises it, and `base: "none"` rebuilds the artifact
from the task inputs.

The program only materializes workspaces, routes files between sessions and
collects outputs. Which claims to examine, which checks to run and when to stop
are the model's decisions. The single programmatic gate is content-blind: a
delivered bundle must contain every file of its base under the same name.

## Repository layout

```
harness/
  cli.ts           command dispatcher (driver, runner, score, materialize, grade, env-derive,
                   model-check, batch, workers)
  driver.ts        one task: the four turns above
  runner.ts        many tasks: global work pool with per-model and per-benchmark caps; resumable
  score.ts         score a run against the archived pool (selection and final scores)
  config.ts        locations; all host specifics come from the environment
  models-file.ts   the reader and the check of models.yaml
  models.ts        what the code reads from models.yaml: lanes, windows, the Ollama address, judges
  model/           local backends (Ollama, llama.cpp): HTTP client, preflight, pi registry, pi tool binaries
  claude/          the Claude Code runtime: turn runner, stream parser, preflight, session environment
  batch/           split an items file into task folders that fit a token budget
  workers/         run worker rollouts on each task folder, in isolated copies
  pi-extensions/   the guard: the one pi extension a worker loads (blocks a repeated tool call or one
                   with an argument the tool does not list, stops a session after three turns in
                   which every call failed, sizes tool results, cuts a runaway answer or a message
                   that writes its calls as text)
  views.ts         plain-text views rendered beside binary artifacts (.cells.tsv, .text.txt)
  prompts/         CHARTER (system prompt), MISSION, the two investigation playbooks and
                   record formats, ADJUDICATE, REPAIR
  skills/          the skill library (evidence-*, resolve-*, falsify-*, repair-*)
  materialize/     adapters that turn a benchmark's archived rollouts into task workspaces
  grade/           wrappers around each benchmark's own grader, for re-grading revised artifacts
  env/             optional native execution environments (task images) and the office/docs images
  scripts/         mount-namespace jail, agent-runtime setup, benchmark setup, local model proxy
  benchmarks/      our grading configuration and credential templates per benchmark
  pi-home/         the agent runtime's model registry (models.json)
models.yaml        the models and the model servers (see "The models file")
```

Development runs the TypeScript sources with [Bun](https://bun.sh). Production compiles them
(`npm run build`) and runs the emitted JavaScript with Node.js 22.19+. Skill CLIs follow the
same split: `bun scripts/<name>.ts` while iterating, `node scripts/<name>.js` (via the launcher)
after a build.

## Setup

Requirements: Linux with unprivileged user namespaces and util-linux `unshare` and `setpriv`
(for the jail), [Bun](https://bun.sh)
1.1+ for development, Node.js 22.19+ for production and the agent runtime, Python
3.10+ (LiteLLM, WorkBuddy/SB2 grade bridges, benchmark setup), git, curl, `uv` (for the
benchmark checkouts), and Docker for the graders and the optional native
environments.

1. **Install the dependencies.**

   ```bash
   bun install                          # or: npm install
   pip install -r requirements.txt      # remaining Python bridges and setup helpers
   harness/scripts/setup_pi.sh          # installs the pinned pi agent runtime into harness/vendor/
   ```

2. **Configure the models file.** The file is `models.yaml` at the package root.
   - The shipped values are examples of one installation.
   - Make each role name a model that you can reach. A lane role names a Claude model that your Claude Code login can run.
   - Set the `url` of the host `ollama` to the address of your Ollama server.
   - A model that the host does not hold is an error at the first request.
   - An update of the package overwrites `models.yaml`. To keep your edit, copy the file outside the package folder. Set `VERIHARNESS_MODELS_FILE` to the path of the copy.
   - The full description is in [The models file](#the-models-file).

Harness commands:

```bash
# development (Bun, TypeScript sources)
bun harness/cli.ts driver <task-dir> --provider google-vertex --model gemini-3.5-flash --thinking high
bun harness/cli.ts runner --run-name demo --cells sb2:opus apex:opus
bun harness/cli.ts score runs/demo/sb2_opus --workers 24
bun harness/cli.ts materialize <bench>

# production (Node, compiled)
npm run build
node dist/harness/cli.js driver <task-dir> --provider google-vertex --model gemini-3.5-flash --thinking high
```

The harness drives the open-source [pi](https://www.npmjs.com/package/@danielsimonjr/pi)
coding-agent runtime and works with any model provider pi supports (Anthropic,
OpenAI, Google AI Studio, Vertex AI, OpenAI-compatible endpoints and others);
no Google account or service is required. A *lane*
is the verifier model; by default a pool is verified by the model that
generated it. The four lanes are defined in
`harness/config.ts` (`LANES`) and all run through Claude Code. Edit them or pass
`--provider`/`--model` to the driver to use other models, for example
`--provider anthropic --model claude-opus-4-8` with `ANTHROPIC_API_KEY` set.
A pool whose name is not a lane takes its lane from `POOL_LANES`: the archived
`flash` pools (Gemini 3.5 Flash rollouts) run on the `fable` lane. `--lane`
overrides this.
The two options below were the lanes of the paper. They stay available as
driver options, but no lane uses them.

* **Gemini on Vertex AI**: pi's `google-vertex` provider with
  application-default credentials (`gcloud auth application-default login`)
  and `GOOGLE_CLOUD_PROJECT` set. The jail exposes `~/.config/gcloud`
  read-only for this purpose.
* **Claude on Vertex AI**: served through a local
  [litellm](https://github.com/BerriAI/litellm) proxy that the runner starts
  on demand (`harness/scripts/litellm_up.sh`, port 4180; the registry entry
  is `vertex-litellm` in `harness/pi-home/models.json`):

  ```bash
  harness/scripts/setup_litellm.sh
  export VERTEX_PROJECT=<your-gcp-project>       # and optionally VERTEX_LOCATION
  ```

* **Local models** (`ollama`, `llamacpp`): no API key. The Ollama address comes from
  the host `ollama` of `models.yaml`; the address of llama.cpp's `llama-server` comes
  from the host `llamacpp` of `models.yaml`. The harness checks that the server is up, the model
  is pulled or loaded, and tool calling works, then points pi at that server's
  OpenAI-compatible endpoint. Setup, context length and the failure messages
  are in [docs/local-models.md](docs/local-models.md).

  ```bash
  bun harness/cli.ts model-check --provider ollama --model qwen2.5-coder:7b
  bun harness/cli.ts driver <task-dir> --provider ollama --model qwen2.5-coder:7b --env none
  bun harness/cli.ts driver <task-dir> --provider llamacpp --model model.gguf --env none
  ```

* **Claude Code** (all four lanes: `fable`, `opus`, `haiku` and `sonnet`; `models.yaml` names the model of each): the `claude` command-line program,
  signed in on the host, runs each turn. No pi runtime and no API key are
  needed. See [Claude Code as the verifier](#claude-code-as-the-verifier).

The source repository is [danielsimonjr/verify](https://github.com/danielsimonjr/verify)
(renamed from `veriharness`). The package is named `verify`. The command is still `veriharness`,
because cmd.exe runs its built-in VERIFY command before it searches PATH. The environment variables
keep the `VERIHARNESS_` prefix.

Host-specific locations are environment variables (see `harness/config.ts`):

| Variable                                                        | Meaning                                                                           | Default                                             |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------- |
| `VERIHARNESS_DATA`                                            | materialized rollout pools                                                        | `./data`                                          |
| `VERIHARNESS_RUNS`                                            | run outputs                                                                       | `./runs`                                          |
| `VERIHARNESS_BENCH_ROOT`                                      | upstream benchmark checkouts and archived rollouts (materialize and grade only)   | unset                                               |
| `VERIHARNESS_TMP`                                             | staging directory for the graders' containers (bind-mounted, so a real directory) | `/var/tmp`, or the operating system's temporary directory when `/var/tmp` does not exist |
| `VERIHARNESS_WB_INDEX`                                        | index of archived WorkBuddy run directories (materialize only)                    | `<bench root>/benchmarks/workbuddy/wb_index.json` |
| `VERIHARNESS_IMAGE_<BENCH>`, `VERIHARNESS_IMAGE_SB2_GRADER` | image overrides (see "Native environments" and`harness/grade/sb2.ts`)           | per bench                                           |
| `VERIHARNESS_MODELS_FILE`                                   | the path of the models file (a blank value counts as unset)                       | `models.yaml` at the package root                   |
| `VERIHARNESS_OLLAMA_BASE_URL`, `OLLAMA_HOST`                | Ollama server                                                                     | the host `ollama` of the models file                |
| `JB_JUDGE_MODEL`, `JB_JUDGE_API_BASE`                       | the judge of the jb benchmark                                                     | the role `jb-judge` of the models file              |
| `VERIHARNESS_LLAMACPP_BASE_URL`, `LLAMA_BASE_URL`           | llama-server                                                                      | the host `llamacpp` of the models file                             |
| `VERIHARNESS_TEMPERATURE`, `VERIHARNESS_TOP_P`, `VERIHARNESS_MAX_TOKENS`, `VERIHARNESS_CONTEXT_SIZE` | local-model request options                                            | unset (the server must advertise a context window above 4096) |
| `VERIHARNESS_MODEL_TIMEOUT`                                 | preflight HTTP timeout, seconds                                                   | `180`                                               |
| `VERIHARNESS_CLAUDE_BIN`                                    | the `claude` program for `--provider claude-code` (`--claude-bin` overrides it)   | `claude` from `PATH`                                |

`<data>/_worlds/` holds the task environments that accompany the pools: the
APEX world archives and the WorkBuddy task repositories with their image
markers. The materializers link into it, grading and native mode read it, and
the jail exposes it read-only. It is produced together with the pools and is
not part of this repository.

## The models file

The file `models.yaml` names every model, and every model server that has no variable, that the code uses by default. No source file holds a model name or an address of the Ollama server.

```yaml
schema: 1
hosts:
  ollama: { provider: ollama, url: "http://127.0.0.1:11434" }
  claude-code: { provider: anthropic }
  llamacpp: { provider: openai, url: "http://127.0.0.1:8080" }
  judge-proxy: { provider: google, url: "http://127.0.0.1:4000/v1" }
roles:
  lane-opus: { model: "claude-opus-5-5", host: claude-code, context_window: 1000000 }
  jb-judge: { model: "gemini-3-flash-preview", host: judge-proxy }
```

- A host has a `provider` (`ollama`, `anthropic`, `openai` or `google`). A host of the provider `ollama` has an `http` or `https` `url`.
- A role has a `model` and the name of a `host`. A role of an `ollama` host has `num_ctx`, the context length that a request sends. A role of any other host has no `num_ctx`: the file check refuses it. It may have `context_window`, the window of its model in tokens.
- A role named `lane-NAME` is the lane `NAME` of the runner. Its `context_window` is the window that `--context-size auto` uses for a Claude Code model. A lane role without `context_window` is an error that names the role and the file.
- The roles `wsb-judge`, `jb-judge` and `wb-judge` name the judges of the three benchmarks (`wb-judge` is the slug of a model config that the wb benchmark ships). The files `harness/pi-home/models.json` and `harness/scripts/litellm.yaml` are in the format of other tools. They must name the same model and address as `wsb-judge`. A test checks this.
- The host `ollama` gives the address of the Ollama server. `VERIHARNESS_OLLAMA_BASE_URL` and then `OLLAMA_HOST` replace it. A blank variable counts as unset.
- The host `llamacpp` (provider `openai`, with a `url`) gives the address of llama-server. `--base-url`, then `VERIHARNESS_LLAMACPP_BASE_URL`, then `LLAMA_BASE_URL` replace it.
- A command reads the file once, when it first needs it. A missing or invalid file is an error that names the path. There is no built-in fallback for a model name.
- The check is strict. An unknown key, a missing field, an anchor, an alias, a tag and a second document each stop the command.
- `VERIHARNESS_MODELS_FILE` gives the command another file.

## Local models

Ollama and llama.cpp run next to the hosted lanes. Both need `--model` and neither needs an API key. The harness refuses to start when the server is down, the model is missing, or tool calling does not work, because a verifier turn that cannot call tools does not write a ledger. Details, including context length and the in-process GGUF tradeoff, are in [docs/local-models.md](docs/local-models.md).

```bash
ollama serve && ollama pull qwen2.5-coder:7b
bun harness/cli.ts model-check --provider ollama --model qwen2.5-coder:7b
bun harness/cli.ts driver <task-dir> --provider ollama --model qwen2.5-coder:7b --temperature 0.2 --env none

llama-server -m model.gguf --host 127.0.0.1 --port 8080 --jinja -c 32768
bun harness/cli.ts driver <task-dir> --provider llamacpp --model model.gguf --env none
```

## Batches and workers

A large check splits into task folders that each fit a token budget. Workers then write the rollouts that the driver checks. `--context-size auto` resolves each model's window, and `driver.log` records it for each role. Details are in [docs/batching.md](docs/batching.md).

```bash
bun harness/cli.ts batch --items todo.md --split "heading:^### TODO line (\d+)$" --spec task.md \
  --reference CHANGELOG.md --prompt worker_prompt.md --provider ollama --model qwen3.5:9b-64k --out work
bun harness/cli.ts workers work --provider ollama --model qwen3.5:9b-64k --count 3
bun harness/cli.ts driver work/b01 --provider ollama --model qwen3.6:latest --env none
```

## Claude Code as the verifier

Claude Fable, Claude Opus, Claude Sonnet and Claude Haiku run as the verifier through the `claude` command-line program. The harness uses the login that Claude Code already holds. It sets no credential. Details, including the isolation flags, the session files and the usage-limit behavior, are in [docs/claude-code.md](docs/claude-code.md).

```bash
bun harness/cli.ts model-check --provider claude-code --model claude-haiku-5-5
bun harness/cli.ts driver <task-dir> --provider claude-code --model claude-haiku-5-5 --env none
bun harness/cli.ts runner --run-name demo --cells sb2:haiku --env none --lane-max haiku=4
```

`model-check` prints the CLI version, the model and the credential source.

* `--env none` is required. The jail replaces `$HOME`, so Claude Code finds no login in it, and the containers run pi only. `--env jail`, `native` and `native-full` stop with an error. Without the jail, the verifier's Bash tool runs on the host with the permissions of the user who starts the driver: run it on a host where that is acceptable.
* The `fable` and `opus` lanes start at two concurrent drivers each and the `haiku` and `sonnet` lanes at four, because every Claude Code session of the account counts against one usage limit.
* When Claude Code reports a usage limit, the driver exits with code 75. The runner stops that lane and marks the queued tasks `lane-stopped`.
* Windows is supported for this provider. Install Python 3 with `openpyxl` and `python-docx` for the repair turn.

## A model for each role

The Checker, the Challenger, the Reviewer and the Fixer can each use a different provider and model. A role without `--role` uses `--provider` and `--model`. A Fixer without `--role` uses the Reviewer's model and continues its session. Details, including local servers and the session rules, are in [docs/roles.md](docs/roles.md).

```bash
bun harness/cli.ts driver <task-dir> --provider claude-code --model claude-opus-5-5 --env none \
  --role checker=ollama:qwen3.5:9b --role challenger=ollama:qwen3.5:9b
```

## Usage

**Task workspace.** Everything the verifier sees is a directory:

```
<data>/<bench>/<pool>/tasks/<task-key>/
  spec/task.md                        the task description
  workspace/                          the task's input files
  rollouts/rNN/deliverables/          what rollout NN delivered
  rollouts/rNN/trajectory/            its execution trace, if available
<data>/<bench>/<pool>/meta.json       archived per-rollout scores; never visible to the verifier
```

`bun harness/cli.ts materialize <bench>` (or `node dist/harness/cli.js materialize <bench>`) builds these from an archive of
rollouts. The adapters encode the archive layout our pools were generated
into; to verify your own rollouts, produce the layout above directly or write
a TypeScript adapter in `harness/materialize/` whose `iterTasks(pool)` generator yields `Task` objects (the `Task` and `Rollout` classes in `harness/materialize/base.ts`).

**Run one task.**

```bash
bun harness/cli.ts driver <task-dir> --provider google-vertex --model gemini-3.5-flash --thinking high
```

The driver writes the two investigation records (`elim/`, `fals/`,
`ledger_*.json`), `finish.json`, `repair.json`, `driver.log`, the model
transcripts under `session/` and the result under `out/deliverables/` into the
task directory. `--contract pick-only` stops
after the Reviewer (selection only), `--no-skills` runs with an empty skill
library, `--skill <dir>` (or `--skill=<dir>`, like every other option) swaps in another library, `--skills-mode auto` lets the
verifier choose which skills to read (see "Skills"), and `--env none` runs without the jail (debugging only, and required with `--provider claude-code`).

**Run a benchmark.** A cell is one `bench:pool` pair; the runner copies each
task workspace under `<runs>/<run-name>/<bench>_<pool>/` and drives the tasks
through the driver with per-lane and per-benchmark concurrency caps. It is
resumable: finished tasks are skipped, unfinished ones re-staged.

```bash
bun harness/cli.ts runner --run-name demo --cells sb2:opus apex:opus
bun harness/cli.ts score runs/demo/sb2_opus --workers 24
```

`score.ts` reports the single-rollout mean, the selection score, the final
score after revision, and the selection oracle. `--select-only` uses only the
archived scores and needs no grader; otherwise the delivered bundle and the
unrevised base are re-graded in the same pass and
`final = select + (revised − base_regraded)`, so grader drift and judge noise
cancel in the difference.

## Benchmarks and grading

The paper evaluates on APEX-Agents, Workspace-Bench Lite, WorkBuddy Bench,
SpreadsheetBench 2 and JobBench. This repository does not redistribute any
benchmark data, rollouts or images. `harness/scripts/setup_benchmarks.sh`
installs what re-grading needs under `$VERIHARNESS_BENCH_ROOT/benchmarks/`:
each benchmark's own code cloned at the commit the paper's graders were
validated against, its data from Hugging Face, and its environment and
Docker images built with its own tooling.

```bash
export VERIHARNESS_BENCH_ROOT=/path/to/benchmarks-root
harness/scripts/setup_benchmarks.sh sb2 jb          # or: all; --no-images skips the Docker builds
```

| Bench    | Upstream                                                                              | Grader and what it needs at scoring time                                                                                                                                                                                                              |
| -------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apex` | [archipelago](https://github.com/Mercor-Intelligence/archipelago) grading runner       | the benchmark's rubric judge with our settings in`harness/benchmarks/apex/`; `GEMINI_API_KEY` (several keys may be comma-separated and are rotated) or `APEX_JUDGE_MODEL=vertex_ai/<model>` with `VERTEXAI_PROJECT` and `VERTEXAI_LOCATION` |
| `wsb`  | [Workspace-Bench](https://github.com/OpenDataBox/Workspace-Bench) `a3a2ee4`          | the benchmark's agent-as-a-judge in its Docker image; judge endpoint in the checkout's`evaluation/.env` (template: `harness/benchmarks/wsb/env.example`)                                                                                          |
| `wb`   | [workbuddy-bench](https://github.com/Tencent/workbuddy-bench) `b516950`              | the benchmark's composite verifier in each task's own image (built per task by the setup script); judge endpoint in the checkout's`.env` (template: `harness/benchmarks/wb/env.example`)                                                          |
| `sb2`  | [SpreadsheetBench-2](https://github.com/RUCKBReasoning/SpreadsheetBench-2) `5c16026` | the official recalculation and cell comparison; LibreOffice in the official image plus`tqdm` (`veriharness-sb2`). The Visualization category is not wrapped                                                                                       |
| `jb`   | [job-bench-eval](https://github.com/Job-Bench/job-bench-eval) `0152c80`              | the benchmark's text judge through an OpenAI-compatible endpoint:`JB_JUDGE_MODEL`, `JB_JUDGE_API_BASE`, `JB_JUDGE_API_KEY`                                                                                                                      |

The three LLM judges (`wb`, `wsb`, `jb`) need an OpenAI-compatible endpoint
that you provide: the `.env` templates default to `http://127.0.0.1:4100` and
`jb` to `JB_JUDGE_API_BASE`; the proxy in `harness/scripts/litellm.yaml` serves
only the verifier lane and can be extended with the judge models.
`harness/grade/<bench>.ts` documents, per benchmark, which upstream entry
point is wrapped. Scoring refuses to start when a judge is unreachable
(`preflight`), because the upstream judges report a failed call as a 0.0 score
rather than an error, and it warns when re-grading the archived bases does not reproduce
their archived scores.

The `harness/materialize/` adapters build task workspaces from the archived
rollout pools of the paper; they document how those pools were produced and
are not needed to verify your own rollouts (see "Task workspace" above).

## Data

The rollout pool of the paper, about 26,000 rollouts of Gemini 3.5 Flash and
Claude Opus 4.8 on the five benchmarks (ten per task), is released on Hugging
Face: [caiqizh/veriharness](https://huggingface.co/datasets/caiqizh/veriharness).
It contains the rendered trajectory the verifier saw and the files each
rollout delivered, with each benchmark's own grader score and a key that maps
to the official task id; no benchmark inputs, rubrics or answer keys are
included, so the task workspaces are rebuilt from the upstream benchmarks
(see the dataset card). `bun harness/cli.ts materialize` is the adapter that
produced the pool from our run archives; to verify the released rollouts,
place them in the task-workspace layout described under [Usage](#usage).

## Isolation

Verifier sessions run inside `harness/scripts/jail_run.sh`, a mount-namespace
jail (`unshare -r -m -p`, no privileges needed): the task workspace is the
only visible project state, `spec/`, `workspace/` and `rollouts/` are
read-only, the rest of `$HOME`, the data root, the run outputs, the benchmark
checkout, `/tmp` and `/var/tmp` are hidden, host Python and Node stay
read-only, and container runtimes are masked. The session runs with no
capabilities, so it cannot undo those mounts. Archived scores and benchmark
answer keys are therefore unreachable from a pi session that runs in the jail.
This does not hold for `claude-code` lanes: they require `--env none`, run
without the jail, and can read other tasks' results, archived grades and the
benchmark answer keys. Scores from those lanes are not protected against
that (see `docs/claude-code.md`). The task workspace and
the repo must not be under `/tmp`: the jail refuses such a path. There is no
network namespace, so model endpoints stay reachable. Graders run on the host
after the verifier batch, never inside the jail.

The four settings of `--env`: `jail` (default), `none` (no isolation: for hosts
without unprivileged user namespaces, or when the data root holds nothing a
session should not see; the driver refuses to start in `jail` mode on such a
host and says so), `native` and `native-full` (next section).

Without the jail, a timed-out turn kills the process group of the agent and every
descendant that is still visible as its child. A descendant that leaves the group with
`setsid` and loses its parent can outlive the turn. In the jail this cannot happen:
`unshare -p -f --kill-child` makes the kernel kill every process of the PID namespace when
the turn ends.

## Native environments (optional)

By default every turn runs in the host jail. With `--env native` the
Reviewer and Fixer turns run inside a fresh container of the
benchmark's own task image, so the verifier revises the artifact with the
interpreter, libraries and tools the rollouts were produced with; the two
investigations stay in the jail. `--env native-full` runs the investigations
in the image as well. A task without an image falls back to the jail for
every turn. The container sees the task directory at its real path (evidence
read-only), the agent runtime and skills read-only, and the host network,
which is the same exposure the jail has.

```bash
bun harness/cli.ts runner --run-name demo --cells jb:opus --driver-arg=--env --driver-arg=native
```

Images are resolved per benchmark (`harness/env/index.ts`); each can be
overridden with `VERIHARNESS_IMAGE_<BENCH>`:

| Bench           | Default image                                                                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `wb`          | each task's own exported environment image, or its`vh/<name>` derivative when built with `bun harness/cli.ts env-derive` (the task image plus the harness tool stack) |
| `sb2`, `jb` | `veriharness-office`: `docker build -f harness/env/Dockerfile.office -t veriharness-office .` (on top of the SpreadsheetBench image)                                  |
| `wsb`         | `workspace-bench:local` (the benchmark's image)                                                                                                                         |
| `apex`        | `veriharness-docs`: `docker build -f harness/env/Dockerfile.apex -t veriharness-docs .`                                                                               |

Two things a native setup must provide. Task images carry no JavaScript
runtime, so the agent runs on a self-contained Node.js 22 placed under
`harness/vendor/node-v22/` (the official Linux x64 tarball, 22.19 or later:
`curl -L https://nodejs.org/dist/v22.19.0/node-v22.19.0-linux-x64.tar.xz | tar -xJ -C harness/vendor && mv harness/vendor/node-v22.19.0-linux-x64 harness/vendor/node-v22`). And
a task image must carry the libraries the skills use, or the verifier's
revisions degrade: keep the tool stack in the image, not only the task's own
dependencies (`harness/env/derive.ts` adds it to WorkBuddy's task images).

## Operating notes

* Concurrency: a driver holds up to two model sessions (the investigations run
  concurrently). Lane limits are a shared budget: a second runner on the same
  host must be given the same lane limits (`--lane-max <lane>=N`, repeatable;
  `--max-fable` and `--max-opus` are aliases), since each counts the
  other's drivers.
* Grading containers: `wb` and `wsb` grade in networked containers; churning
  more than about twenty short-lived ones at once destabilises the host's
  network stack. Use `--batch N` where the grader supports it (`wsb`, `sb2`):
  a batch of N bundles is judged in one long-lived container, so
  `--workers 8 --batch 12` grades 96 bundles at a time with eight containers.
  `wb` grades one task per container; keep it to about 12 workers.
* Native mode needs Docker and the benchmarks' task images (WorkBuddy) or the
  images built from `harness/env/Dockerfile.*`; without them the driver keeps
  the jail and says so in `driver.log`. Long-lived task containers scale to
  hundreds without trouble.
* Budgets: `--turn-timeout` (1800 s) caps one model turn, `--task-timeout`
  (3600 s) the whole task; the Gemini 3.5 Flash verifier of the paper's runs regularly used
  the full turn budget in an investigation on spreadsheet tasks.

## Skills

A skill is a short text (optionally with scripts) describing a reusable
failure mode and how to check for it; skills never contain task-specific
answers. They are organised by phase: `evidence-*` (tools for reading and comparing artifacts;
every phase), `resolve-*` (what evidence settles a disagreement; Checker),
`falsify-*` (how a consensus can be wrong; Challenger) and `repair-*` (how to
revise an artifact without breaking it; Fixer). The Reviewer receives only
the `evidence-*` skills.

`--skills-mode` (driver and runner) selects how skills reach a turn:
`mounted` (default) gives the verifier the skills that apply to the delivered
files; `auto` gives only a catalogue and lets the verifier decide which to
read. The runner records the mode in each cell's `run.json`.

Provenance: the `evidence-*`, `falsify-*` and `repair-*` texts are the
human-authored library of the paper. `resolve-*`, `evidence-patch`,
`evidence-bundle`, `repair-patch` and the `xlsx_gaps` / `xlsx_forks` scanners
were written afterwards from failure analyses of the harness on the paper's
benchmarks, including lessons from the self-evolution experiments on
SpreadsheetBench 2 (only reference-free, benchmark-agnostic procedures were
kept; scripts that filled cells automatically or encoded a benchmark's
reference conventions were not). Those later additions were written from
failures on the same benchmarks the harness is evaluated on: no answers or
reference conventions entered the library, but the failure modes did, so they
are not a held-out test of the library. Each rule is written conditionally on
what the task's own text asks for.

## Citation

```bibtex
@article{veriharness2026,
  title   = {VeriHarness: Scaling Agentic Verification for Long-Horizon Tasks},
  author  = {Zhang, Caiqi and Han, Rujun and Wang, Zifeng and CuiZhu, Zoey and Collier, Nigel and Pfister, Tomas and Lee, Chen-Yu},
  journal = {arXiv preprint arXiv:2610.00972},
  year    = {2026},
  url     = {https://arxiv.org/abs/2610.00972}
}
```

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md). This project follows
[Google&#39;s Open Source Community Guidelines](https://opensource.google/conduct/);
see [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).

## License

Apache 2.0; see [`LICENSE`](LICENSE).

## Acknowledgements

The verifier runs on the [pi](https://github.com/danielsimonjr/pi) coding-agent
runtime (MIT; a fork of [earendil-works/pi](https://github.com/earendil-works/pi)); Claude is served through a local
[LiteLLM](https://github.com/BerriAI/litellm) proxy (MIT). Neither is vendored:
the setup scripts install both. Re-grading uses the benchmarks' own graders: the
[APEX-Agents](https://github.com/Mercor-Intelligence/archipelago) grading runner,
[Workspace-Bench](https://github.com/OpenDataBox/Workspace-Bench),
[WorkBuddy Bench](https://github.com/Tencent/workbuddy-bench),
[SpreadsheetBench 2](https://github.com/RUCKBReasoning/SpreadsheetBench-2) and
[JobBench](https://github.com/Job-Bench/job-bench-eval).

## Disclaimer

This is not an officially supported Google product. This project is not
eligible for the [Google Open Source Software Vulnerability Rewards
Program](https://bughunters.google.com/open-source-security).
