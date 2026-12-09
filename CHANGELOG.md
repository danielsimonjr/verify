# Changelog

All notable changes to this project are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.13.0] - 2026-12-09

### Added
- `models.yaml` at the package root: the one place that names the verifier lanes, the benchmark judges and the
  Ollama address. `VERIHARNESS_MODELS_FILE` names another file (a blank value counts as absent). The reader is
  `harness/models-file.ts` (package `yaml`, pinned to 2.9.1); `harness/models.ts` holds the lookups.

### Changed
- The verifier lanes, the context window of each lane model, the Ollama and llama.cpp addresses and the judges of the
  wsb, jb and wb benchmarks now come from `models.yaml`. `LANES`, `CLAUDE_CODE_WINDOWS` and `claudeCodeWindow` moved from
  `harness/config.ts` to `harness/models.ts` (`lanes()`, `claudeCodeWindow()`); `DEFAULT_OLLAMA_BASE_URL` and `DEFAULT_LLAMACPP_BASE_URL` are removed.
  The lanes and the models are the same as before. The Ollama address still comes from `--base-url`,
  `VERIHARNESS_OLLAMA_BASE_URL` and `OLLAMA_HOST` first. `sharedServerWarnings` now also reads `OLLAMA_HOST`, as
  the model config already did. A blank `JB_JUDGE_MODEL` or `JB_JUDGE_API_BASE` counts as unset.
  The llama.cpp address comes from `--base-url`, `VERIHARNESS_LLAMACPP_BASE_URL` and `LLAMA_BASE_URL` first, then the host
  `llamacpp` (provider `openai`) of the file. The wb judge slug is the role `wb-judge`; the Python driver reads it from
  `VH_WB_JUDGE_SLUG`. The key of a lane window is `context_window`; the file check refuses `num_ctx` on a role of a
  hosted host, and a lane role without `context_window` is an error. `judgeModel` returns `JB_JUDGE_MODEL` before it
  reads the file.
- The runner passes its models file to each driver as an absolute path (`VERIHARNESS_MODELS_FILE`), so a driver in another working folder reads the same file. A pool whose lane the file does not define (the `flash` pool and the lane `fable`) is an error that names the path.
- An invalid `VERIHARNESS_CONTEXT_SIZE`, `VERIHARNESS_MAX_TOKENS`, `VERIHARNESS_MODEL_TIMEOUT` or `VERIHARNESS_MODEL_RETRIES` is an error that names the variable and the value.
- Documentation examples use `ollama.example` instead of a real host name and address.
- A test checks that `harness/pi-home/models.json` and `harness/scripts/litellm.yaml` name the model and address of
  the `wsb-judge` role. The guard test `tests/verify-model-names.test.ts` fails when a source file holds a model name.

### Security
- The tool-check cache of local models moves from a fixed file in the shared temp folder to a per-user
  folder (`veriharness-<uid>`, mode 0700, or `VERIHARNESS_CACHE_DIR`). The cache is off when the folder
  is a symbolic link, is not a folder, or belongs to another user, and a cache file that another user
  owns is not read. Another local user can no longer plant a cache hit that skips the live tool check.

### Fixed
- `llamacppBaseUrl` and `ollamaBaseUrl` say `host "<name>" has no url` when the host is in the file and has no url. The message said the host was not in hosts, which sent the reader to add a host that already existed.
- The test "a recalc timeout waits for a slow docker kill to finish" has its own 30 s timeout. Its fake kill takes 11 s by design, so a bare `bun test` (5 s default) timed it out on Windows.
- The test of a relative `CLAUDE_CONFIG_DIR` runs in its own temp folder, so a test run no longer leaves `rel-config-dir-for-test` in the repo root.

## [0.12.16] - 2026-11-27

### Security
- Raise `fast-xml-parser` from 5.11.2 to 5.12.0 (`^5.12.0`) in `package.json`, `package-lock.json` and
  `bun.lock`. Version 5.12.0 is the first patched version for Dependabot alert 3 (low severity).

## [0.12.15] - 2026-10-12

### Fixed
- The window warning of `workers` said that a window at or below 16384 tokens makes every rollout
  compact. A pi session with the window registered at 12288 had 0 compactions, and the guard cut each of
  its tool results to 1000 characters. The warning now says that (`noRoomWarning`).
- `PI_CONTEXT_RESERVE` stated that pi withholds 4096 tokens. pi 0.84.4 holds back none at that size; the
  one reserve it has is the compaction reserve of 16384 tokens. The constant is `MIN_CONTEXT_WINDOW`, a
  floor of the harness, and the error, the warning and the docs say what it is. The floor is the same:
  a window of 4096 tokens or less is refused.

### Changed
- Every exported symbol of the harness has a doc comment (154 had none), and the doc gate passes.

## [0.12.14] - 2026-10-12

### Added
- A final message that is a tool call written as text is sent back as a call, on a turn that offers the
  tools (the nudge `call`). Ollama turns a message into a call only when the whole message parses as JSON;
  prose before the call, or a value such as `True`, `6871-1` or `40*6983`, leaves it as text, and the
  session ended with that text. The harness read the text as the answer and sent it back with no tools:
  `missing property 'rows'`, a nudge that the model could not act on. The new nudge says that the tool did
  not run and why (text around the call, the place where its JSON breaks, or more than one call), and asks
  for one call. It is sent once, and has the time of a first turn. One run had 13 such messages in
  9 sessions.
- The guard cuts a message that writes a second call to a tool of the session as text. A message of 104
  calls ran to the output limit, because the offset differs in each call and no unit
  repeats exactly. Calls to a name that is not a tool of the session, as in an answer that lists function
  specs, are left alone.
- `textCallsIn`, `textCallOf`, and `runawayOf` with a `calls` kind.

### Changed
- `workerArgs` takes `withTools`: a nudge turn that keeps `--tools`.

## [0.12.13] - 2026-10-12

### Added
- The guard blocks a tool call with an argument that the tool's schema does not list. Pi ignored such an
  argument and ran the call, so the model read the result of a call it did not make. The block names the
  arguments that the tool takes.
- The guard knows a call that holds the answer: with `--ids`, a list of the name of the `--ids` array whose
  elements have the id field. It blocks the call, says that an answer is the text of a message, and stops
  the session at the end of the turn (error `stuck`; the nudge with no tools follows). In one measured
  run all 28 `ls` calls held `{"rows": [...]}` because the llama3.1 template tells a model that has tools
  to answer as a function call, and the first call listed a directory, so the model read success.
- `runawayOf` names why the guard cut a message: records over the ids of the batch, or text that repeats.

### Changed
- The nudge after a message that the guard cut says what the guard saw (records held and ids of the batch,
  or text written again and again) and asks for the answer once, with one record for each id. It said
  "cut off or held only thinking", and the model wrote the same message again.
- The answer shape that the harness gives the guard has the name of the list (`listField`).

### Fixed
- The nudge for a final message that is not valid JSON names the place where it breaks in every case where
  the parser takes no value. A broken answer that had whole objects after the break (a heading with `\\"`
  inside) was sent back as "not in the format" with no place, because `jsonProblem` read the whole
  objects after the break as values of their own. The parser and `jsonProblem` now read a text with one
  function.

## [0.12.12] - 2026-10-12

### Added
- The error `stuck`: a pi session that ended in its tool calls. The guard stops a session after three
  turns in a row in which every tool call failed, whatever the cause (a repeated call, arguments the
  tool does not accept, a path that is not there). A turn is the unit because pi runs the calls of one
  message together. Before, only a third repeated call stopped it, so a model that sent arguments the
  tool refused 34 times in a row never ended on its own. A streak of two failed calls was followed by
  a call that worked in 12 of 16 cases, and a streak of three or more in 3 of 22.
- The nudge for `stuck` says that the tool calls failed or repeated an earlier call and that no tool is
  offered. The nudge for a final message with broken JSON names the character where the text stops being
  JSON, the rule it breaks and the text around that place (`json` is a kind of its own, so it does not
  use up the format nudge).
- The guard cuts each tool result to half of the room that is left before pi compacts (less the results
  of the same message that the context does not hold yet), at the end of a line where it can, with a
  line that says what was cut and how to ask for less. One 50 KB result is 14 000 to 16 000 tokens of a
  llama model, which is the call that forced most compactions.
- With `--ids`, the output limit of a local model is cut to the answer that the batch needs (1024 tokens
  for each item and 1024 for the rest, at least 4096). The longest record measured took 378 tokens.
  `--max-tokens`, `VERIHARNESS_MAX_TOKENS` and `--thinking` keep the limit of the provider, and the cap
  never raises a limit.
- `workers` warns when the window is at or below the compaction reserve of pi (16384 tokens): every
  rollout then compacts.

### Changed
- `--retries` also runs a rollout again when its error is `stuck` or `compacted`.
- The stderr line for a compacted rollout names the point where pi compacts (the window less the reserve
  of 16384 tokens) and the peak that the worker reached. It no longer says that the batch is too big for
  the window, which the record does not show.
- A session that ends on a tool call, or on an aborted turn after a tool result, is `stuck`, not
  `no-result`. A request that timed out stays `no-result`.

- A retry moves the deliverable of the attempt before it to `trajectory/attempt-N/deliverables/`. A
  compacted rollout keeps its deliverable, and a retry that ended worse left none.
- A turn that an error ended counts as `stuck` only when the error says that the session was aborted
  (`This operation was aborted` and the messages of pi's providers). A timeout or a reset that has the
  word "aborted" in it stays `no-result`.

### Fixed
- A nudge after the empty turn that an abort ended continued a session that held that turn. The harness
  removes it from the saved session first, as it does for a cut message.
- The JSON problem that a nudge names is the one in the answer: a prose example with braces before the
  answer was named instead of it, and a text nested deeper than 200 levels got a place that was not
  the break.

## [0.12.11] - 2026-10-11

### Added
- A pi worker loads one extension, the repeat guard (`harness/pi-extensions/repeat-guard.ts`). It blocks a
  `read`, `grep`, `find` or `ls` call that repeats an earlier call of the session, and the model reads
  that the result is already in its context. The third block in a row stops the session, and the nudge
  for a missing answer follows. In one run a model repeated one call 13 times and then compacted; the
  repeated calls per session rose from 1.4 to 5.3 when the temperature fell to 0.2.
- The same extension cuts a final message that holds more records than the batch has items (with
  `--ids`; a nested key of the same name is not a record), or whose end is one unit of text written 12
  times. One batch of four rows came back as 129 rows of the same id, 8192 tokens and 1353 s. The
  record has the error `length`, and the nudge removes the cut message from the session. The
  extension loads on every turn of a worker, a nudge turn too.
- `toolErrorKinds` has the class `repeated`: a call that the guard blocked. `workers` names it in the
  stderr line for a worker that fails most of its calls.
- `--frequency-penalty` (`VERIHARNESS_FREQUENCY_PENALTY`) for pi workers.
- `model-check` and `workers` warn when the chat template of an Ollama model prints the tool list with
  the last user message only (llama3.1 does): the model sees no tool list after the first tool round.
  `capabilities.toolList` says where the template prints it.

### Changed
- A pi worker is sampled with temperature 0.6 when the caller sets none (`WORKER_SAMPLING`). At the
  server default (0.8) the first turn was a structured call in 85% of 145 samples; at 0.6, in 96% of 80.
  At 0.2 the first turn was always structured, but a session that had repeated a call repeated it again
  in 9 of 10 samples (2 of 10 at 0.8). A frequency penalty is not set: from a loop position it did not
  end the loop.
- The worker charter has the line "Make one tool call in each message. Read its result before you make
  the next call." Messages with ten or more calls fell from 13.7% to 1.3%, and failed calls from 21% to
  5.6%.

### Fixed
- A nudge after a message cut at the output limit continued a session that held the cut text, so the
  model read its own runaway again (two nudges of 300 s each, no answer). The harness removes the cut
  message from the saved session first. The event stream keeps it.
- A pi session whose last turn ends on a tool call (the guard stopped it) was `complete` when that turn
  had text beside the call. It is `no-result` now.
- A `timeout` that came while the model was writing prose is retried by `--retries` (`timeoutWriting`
  in `worker.json`). One attempt ran 1353 s on a runaway and the retry finished in 81 s. A timeout while
  the model was working is still not retried: it is the speed of the batch or the model.

## [0.12.10] - 2026-10-11

### Fixed
- A `workers` session got one nudge in all. An answer that was put right by a nudge could fail the next
  check with no second chance: in one run, 26 of 60 attempts ended as `ids` after their only nudge was
  spent on a format or a schema error, and the ids nudge fixed 6 of the 7 sessions that got it. A session
  is now sent back once for each kind of failure (time, cut, format, schema, ids), five at most.
- With `--ids`, the worker charter lists the array, the id field and the ids of the batch. In that run
  the wrong ids were the number of the record in the model's list (0 to 11) and the line numbers of
  another file of the task, in 7 of 9 final reports.

### Added
- `worker.json` has `nudges`, the number of messages sent. `nudged` stays and is true when it is above 0.

## [0.12.9] - 2026-10-11

### Added
- `--ids ARRAY.FIELD` for `workers`. A deliverable can fit the schema and still cover other rows than
  the batch's: in one run 3 of the 4 rollouts that completed had 4, 5 and 11 records for 10 and 12
  rows, with ids such as 0, 1, 2. The option names the array and the id field of each record. The ids
  must be the item ids of the batch in `manifest.json`, each once. A report that fails ends as the new
  error `ids`, is sent back once with the missing, unexpected and repeated ids, and is retried by
  `--retries`. `deliverables/<name>.ids-errors.txt` lists the errors.

### Documentation
- `docs/local-models.md`: the chat template decides whether a local model calls a tool at all, with
  the measurement and a Modelfile that prints the tool list in the system block.

## [0.12.8] - 2026-10-11

### Fixed
- A pi worker that made no tool call no longer completes. A small local model was seen to answer at
  once, or after one nudge, with a report that fits the schema and holds invented values: 4 of 9
  rollouts in one run had 0 tool calls and a peak context of about 1.2 k to 2.2 k tokens, and the
  harness reported all four as complete. The schema in the charter and the schema nudge of 0.12.7
  made such an answer pass the check. The rollout now ends with the new error `no-tool-calls`; the
  text is kept as `deliverables/<name>.partial.txt` and no deliverable is written.

### Added
- Error `no-tool-calls`: a pi session that was offered tools and ended with none. It is never nudged,
  and `--retries` runs it again from a fresh session. A job with no tool offered, and a Claude Code
  worker, are not held to the rule.

## [0.12.7] - 2026-10-11

### Fixed
- A nudge turn no longer offers tools. A nudge asks a worker for its answer. The llama3.1 chat
  template, given tools with the last user message, tells the model to respond with a function call,
  so a nudged 8b model made more tool calls, wrapped its answer in `{"name": ..., "parameters": ...}`
  or ran out of the nudge time (3 of 3 nudged rollouts in one run). The first turn keeps the tools; a
  nudge has `--no-tools`.
- The charter of a worker that has a `--schema` file carries the schema. A model that compacted its
  context wrote its report from its own summary, which had lost the field names (`line`, `verdict`),
  and used others. The charter is the one text that every turn and every compaction keeps.

### Added
- An answer that parses and does not fit the schema is sent back once, in the same session, with the
  errors the schema found (the first eight). Before, a schema error was only retried from a fresh
  session, which lost what the worker had found.

## [0.12.6] - 2026-10-11

### Fixed
- A pi worker's `find` and `grep` tools no longer fail with `fd is not available and could not be
  downloaded`. pi downloads the binary of each tool on first use, runs the tool calls of one turn at
  the same time, and writes every download to the same archive path: the first extraction deletes the
  archive and the others fail. A local model that sends many calls in one turn met this in three
  rollouts of one run, and the driver's two investigations share one pi home the same way. The harness
  now provides `fd` and `rg` once, in one process, before the first session (`model/pitools.ts`), copies
  them into each pi home, and leaves a tool out of `--tools` when it cannot provide its binary. The
  driver logs `tool find is not offered`; the worker record has `droppedTools`.
- A batch worker no longer runs pi's default system prompt. That prompt names the pi docs under the
  harness checkout, and a local model prefixed every path with that directory (13 of 13 tool calls
  failed in one rollout). `workers` passes its own short charter with `--system-prompt`, as the driver
  already passed `prompts/CHARTER.md`.
- `driver.log` no longer says that a record "was written by another session" when the session wrote
  it itself and the text did not parse. It now says that the record does not parse as JSON, or that
  no tool call of the session wrote it.

## [0.12.5] - 2026-10-11

### Fixed
- Each line of `driver.log` starts with the local time and its offset from UTC
  (`[2026-10-11 06:56:02-05:00]`). The stamp was UTC with no mark, so a log read five hours ahead of
  every other record on the machine and a time quoted from it was taken as local time.
- A model that has no digest is named in the records as well. `batch` writes `model` (`provider`,
  `name`) into the manifest whenever it sized the batch from a model; `workers` writes `model` into each
  `worker.json`; the driver writes every role into `models` in `result.json`. Before, only a local model
  with a digest was named, and a run with every role on Claude Code left no model in any of the three
  files. The digest and quantization are added only when the server lists them.

## [0.12.4] - 2026-10-10

### Added
- A local model is named by its build, not by its tag alone. `model-check` reports the `digest` and
  `quantization` that the server lists for the model (`GET /api/tags`). `batch` writes them into the
  manifest as `model`, `workers` writes them into each `worker.json` as `modelIdentity` and names them
  on its start line, and the driver adds them to each `context:` line and writes `models` (by role) into
  `result.json`. A tag can be re-created under one name: two runs of `llama3.2:1b-64k` ran Q8_0 weights
  and then Q4_K_M weights, and no record showed it. A server that lists no digest leaves the fields out.

## [0.12.3] - 2026-10-10

### Fixed
- `workers` no longer names an `--item-tokens` value for a peak that is above the estimate and inside
  the budget of the manifest. A rebatch with that value gave the same split (peak 32764, estimate
  31399, budget 32768: the value 76 gave an estimate of 32767). The line now means a batch that did
  not fit. A manifest without `budget` is tested against the estimate, as before.

## [0.12.2] - 2026-10-10

### Fixed
- The driver line for an investigation that left no record names the compactions of its session
  (`compacted 3 times`), as the worker record already does. A challenger that compacted three times
  lost the ledger format and wrote another shape in another folder; the line gave message and tool
  counts and no sign of the cause.

## [0.12.1] - 2026-10-10

### Fixed
- The `workers` warning "N of M tool calls failed" no longer guesses its cause. It named paths the task
  did not have even when every failure was a call with no arguments (`grep` with `{}`, 23 of 23 calls in
  one rollout, `rows.md` present). `worker.json` now has `toolErrorKinds` (`invalid`, `missing`, `other`),
  read from each failed result, and the warning names the class that occurred most.

## [0.12.0] - 2026-10-10

### Added
- `batch` checks the files that the spec and the worker prompt name. Each `workspace/<file>` that no batch
  holds is a `batch:` warning and an entry in `manifest.json` (`missing`). A batch used to be built without
  a sign that the task read a file that was not there: a worker then read paths the task did not have, and
  the run failed in the workers instead of at the batch.

## [0.11.0] - 2026-10-10

### Added
- `result.json` has `openItems`: the items the reviewer left open, as it wrote them. Before, only the
  count was there, and the delivered file holds a verdict for each of these items.
- `worker.json` has `totalSeconds`: the seconds of every attempt of the rollout. `seconds` stays the
  time of the last attempt. A retry told the harness nothing about the attempts before it, so a rollout that took
  three tries looked as cheap as its last one.

### Changed
- docs/roles.md states that a run with `base: none` exits 0: the run delivered a checked file, and
  `base` says it was built from the inputs.

## [0.10.1] - 2026-10-10

### Fixed
- A valid record could count as missing. An investigation that wrote its record in its own folder
  (`fals/ledger_fals.json`, next to the format file) and then read it back with a shell command was judged
  to have no record, because the driver looked for a shell-built file in the task root only, while the
  restore step after the run treated the folder as the place of the record. With both investigations
  empty, the run ended with exit 1 and the reviewer and fixer never ran. The driver now reads a
  shell-built record from the task root or from the folder of the investigation.
- A record, `finish.json` or `repair.json` of an earlier run passed for a record of the new run when a
  session only named the file in a shell command, or when the reviewer wrote nothing. The driver moves
  these files to `previous/` at the start of a run.
- The log line for an investigation with no record now gives the assistant messages and tool calls
  of its session (pi lane), so a model that never used a tool shows as that.

## [0.10.0] - 2026-10-10

### Added
- `result.json` in the task folder: which investigations left a record, the base, the delivery check,
  and the writes an investigation made outside its own files. The exit code says only that the run ended;
  an exit 0 with a missing investigation or base `none` no longer looks like a verified run.

### Fixed
- An investigation could write outside its own files (it wrote
  `out/deliverables/report.json` and `finish.json` itself). The harness now keeps a copy of `rollouts/`, `out/`,
  `finish.json` and `repair.json`, restores what an investigation changed, and moves what it added to
  `foreign/`, with one `scope:` line in `driver.log` for each.
- A delivery was valid when a non-empty file existed. A `.json` file that is not valid UTF-8 or does not
  parse, and any text file that is not valid UTF-8, now makes the delivery invalid, with the file named.
- A retry (`--retries`) no longer replaces the stream and the record of the attempt before it.
  The harness moves them to `trajectory/attempt-N/`, and `worker.json` has `attempts`. Before, a rollout
  that took two tries showed only the second one, and its first failure left no trace.

## [0.9.0] - 2026-10-10

### Added
- `veriharness workers --schema FILE` checks each parsed deliverable against a JSON Schema file. A
  deliverable that does not fit ends as `schema`, with the errors in
  `deliverables/<name>.schema-errors.txt`. A schema with a keyword the check does not know is an
  input error, so a schema is never passed by a part that was skipped.
- `veriharness workers --retries N` runs a rollout again when its error is `no-result`, `no-json`,
  `thinking-only`, `length` or `schema`. A timeout, a usage limit, a stop and a turn cap are never
  repeated. Each printed line has `attempts`.
- `worker.json` has `compactions`, the number of times the agent compacted its context, and
  `workers` writes a stderr line when it is above 0: the answer rests on turns the worker no longer
  held.
- New `error` values `length` (the last turn ended at the output limit) and `thinking-only` (the last
  turn held thinking and no text). Both were `no-result` or a cut deliverable before.
- A rollout that ends with an error keeps the last text of the worker as
  `deliverables/<name>.partial.txt`. A timeout no longer loses what the worker had written.
- `manifest.json` of `batch` lists `shared` beside `reference`: the files the estimate counted and
  the files it did not.
- The driver logs when a model's last message ended at the output limit (`stopReason length`), and
  logs the path of the live session stream at the start of each investigation.
- A worker whose pi session ends without an answer (a timeout, a turn of thought alone, a cut, no
  JSON) is continued once in the same session with a short nudge. `--nudge-timeout S` sets its
  budget (default 300; 0 turns it off). `worker.json` has `nudged`. Before, the work was lost.
- A rollout whose agent compacted its context ends as `compacted`, with its deliverable kept, and
  `--allow-compaction` accepts it. A compaction means the batch did not fit the window.
- `workers` writes the largest `--item-tokens` suggestion over all rollouts at the end of a run and
  puts it in the summary line as `itemTokens`. A compacted rollout gives a lower bound ("at least").
- `worker.json` has `toolErrors`, and `workers` warns when at least half of at least five tool
  calls failed: the worker reads paths or patterns that the task does not have.
- The driver writes a progress line to `driver.log` every 60 s (`VERIHARNESS_PROGRESS_SEC`) while a
  pi or Claude Code turn runs, with the session counts. A turn of many minutes no longer looks frozen.
- The driver nudge says "do not think further" when the last message was cut or held only thinking.

### Changed
- The driver adjudicates when one investigation left no record. The missing record is written as
  `{"missing": true, ...}` and the reviewer is told to adjudicate from the other record and the
  rollouts. Before, one failed role stopped the whole pipeline with no `finish.json`. When no
  investigation leaves a record, nothing is adjudicated, as before.

### Fixed
- A JSON deliverable that was a top-level array in prose lost all but its first element with no
  error. The extractor looked for `{` only, so a fence written as `` ```json [ `` fell through to the
  first object inside the array. The record said `embedded` and `error: null`. The extractor now
  returns the longest top-level value, an array included. A value that is cut off or not valid JSON
  gives `no-json`, and the harness never returns an object from inside it.

## [0.8.0] - 2026-10-09

### Added
- `veriharness workers` reads the `manifest.json` of a `batch` root. Each printed rollout line has
  `estTokens`, the estimate of its batch. When the measured `peakContext` is above the estimate, the
  command writes a stderr line with the `--item-tokens` value that would have covered the batch. The
  estimate was never compared with the measurement before.

### Fixed
- `veriharness workers` wrote `trajectory/agent.jsonl` only when the worker stopped, so a worker that
  ran for an hour showed an empty folder. The event stream now goes to the file as it arrives; the
  complete stdout replaces it at the end.

## [0.7.0] - 2026-10-09

### Added
- `veriharness batch --reference PATH`: a file or folder that each batch gets in `workspace/`, like
  `--shared`, but not counted in the token estimate, because the worker only searches it. The manifest
  lists the reference names.

### Fixed
- The batching guide, the spec and the README passed the searched CHANGELOG as `--shared`. The
  estimate counts a shared file as read whole, so a real CHANGELOG (1 MB, about 290,000 tokens) put the
  fixed part of every batch over the budget and the command stopped with exit 2. The examples now use
  `--reference`.

## [0.6.0] - 2026-10-09

### Added
- `veriharness workers --max-turns N`: a worker that passes N assistant turns stops, with the error
  `max-turns`. pi and `claude -p` have no turn cap, so the harness counts turns in the live event
  stream (`turnCounter`, the same rule as the stream stats) and stops the session through its signal.
  A looping qwen3.5:9b worker ran 77 to 106 turns to the timeout; complete ones needed 7 to 12 tool calls.
- `run()` takes `onStdout`, which gets each stdout chunk as it arrives.

## [0.5.0] - 2026-10-09

### Added
- `docs/specs/batching-and-workers.md`: the spec for `--context-size auto`, `veriharness batch` and `veriharness workers`, and for the verify-mcp tools that wrap them.
- `--context-size auto` on `driver`, `runner` and `model-check`, and `--role-context-size ROLE=auto`. `auto` uses the window the server reports: a loaded Ollama model (`/api/ps`), then `num_ctx`, then llama.cpp's `n_ctx`. A Claude Code model reads `CLAUDE_CODE_WINDOWS` in `harness/config.ts` (1,000,000 tokens for each lane model, from Anthropic's model overview). An explicit `auto` also overrides `VERIHARNESS_CONTEXT_SIZE`.
- `driver.log` has one `context: ROLE=PROVIDER:MODEL window=N source=S` line for each role, and a warning when an explicit size differs from the window the model is loaded with. `model-check` reports `window` and `windowSource`.
- `veriharness batch`: splits an items file (`jsonl`, `heading:REGEX` or `blank-line`) into task folders that each fit a token budget, by default half the worker model's window. `manifest.json` records the budget, the window and the estimate of each batch. See `docs/batching.md`.
- `veriharness workers`: runs N worker rollouts on each batch, each in a temp copy of the batch. Each rollout gets `trajectory/agent.jsonl`, `trajectory/worker.json` (turns, tool calls, peak context, output tokens, deliverable form, error) and its deliverable. A second call skips the complete rollouts. A local model runs one batch at a time; Claude Code runs up to the lane cap of the model. A usage limit stops the running workers too (`error: stopped`). A Claude Code worker that exits with a code other than 0, or ends on an error result, records `no-result`. A bad `--tools` name, and `--base-url` or `--context-size` for a provider that is not local, are input errors (exit 2).

### Changed
- `run()` in `harness/grade/proc.ts` takes an abort `signal`; an aborted run stops its process tree and sets `aborted`.
- `rmrf` tries a busy file again (5 times, 100 ms apart), for handles a killed process holds on Windows.
- The lane caps (`fable` 2, `opus` 2, `haiku` 4, `sonnet` 4) move from `harness/runner.ts` to `DEFAULT_LANE_MAX` in `harness/config.ts`, so `runner` and `workers` read one table.

### Fixed
- `claudeTools` reads only its own table keys: a pi tool named `constructor` or `__proto__` is an error, not an `Object.prototype` value.

## [0.4.1] - 2026-10-09

### Added
- `.github/workflows/publish.yml`: a pushed `v*` tag publishes the package to npm, with provenance. `workflow_dispatch` with a `tag` input runs the same job again for a tag from v0.4.1 on. The tag must name `package.json`'s version (`scripts/publish-version-guard.mjs`), and a version already on npm is skipped. The job needs the repository secret `NPM`.

## [0.4.0] - 2026-10-09

### Added
- A model for each role. `--role ROLE=PROVIDER:MODEL` gives the Checker, the Challenger, the Reviewer or the Fixer its own provider and model. `--role-base-url ROLE=URL` and `--role-context-size ROLE=N` set the server and the context window of a local role. The driver and the runner accept the three options; each option can repeat. See `docs/roles.md`.
- A role without `--role` uses the main model. A Fixer without `--role` uses the Reviewer's model and continues its session. A Fixer on another model starts a new session that is told to read `finish.json`, the ledgers, `MISSION.md` and the named rollouts.
- `driver.log` has a `roles:` line. The runner writes the roles to `run.json` (`roles`).
- A warning in `driver.log` when the Checker and the Challenger use two models, or one model with two context sizes, on one local server.

### Changed
- The Claude Code runtimes of one task share one usage-limit state: a limit in one role stops every Claude Code role, and the driver exits with code 75.
- A Claude Code role needs `--env none` also when the main provider is not Claude Code. `--thinking`, `--temperature`, `--max-tokens`, `--top-p` and `--request-timeout` are refused only when no role runs pi.
- The runner checks each lane's driver options with the driver's own parser before it starts a task, in place of a separate Claude Code check.
- `--role-base-url` and `--role-context-size` are refused on a role that is not `ollama` or `llamacpp`, instead of being ignored.

### Fixed
- `docs/claude-code.md` named the `flash` lane in its cap sentence; the lane is `fable`.

## [0.3.0] - 2026-10-09

### Changed
- The lane `flash` is renamed `fable`, after the model it runs (`claude-fable-5-1`). `--max-flash` becomes `--max-fable`, and `--lane-max flash=N` is an unknown-lane error.
- New `POOL_LANES` in `harness/config.ts`: a pool whose name is not a lane takes its lane from it. The archived `flash` pools (Gemini 3.5 Flash rollouts) keep their name and run on the `fable` lane. `--lane` overrides this.
- README: the roles are named Worker, Checker, Challenger, Reviewer and Fixer, with a table that maps each name to its code and file names. The code, the prompts and the output files keep their names (`elim`, `fals`, `ADJUDICATE`, `REPAIR`). The two figures still show the earlier names; the README text says which is which.

## [0.2.0] - 2026-10-09

### Changed
- All four lanes run through Claude Code: `flash` is `claude-fable-5-1`, `opus` is `claude-opus-5-5`, `haiku` is `claude-haiku-5-5` and `sonnet` is `claude-sonnet-5-5`. The lanes `flash` and `opus` no longer use Vertex AI or the litellm proxy, and no lane sets a thinking level. `PROXIED_LANES` is removed from `harness/config.ts`.
- Every lane now needs `--env none`. The runner refuses a run without it, as it did for `haiku` and `sonnet`.
- The default concurrency caps are 2 for `flash` and `opus` and 4 for `haiku` and `sonnet`. All lanes share one Claude Code usage limit.
- The pi providers `google-vertex` and `vertex-litellm` stay available through `--provider`, but no lane uses them.

## [0.1.0] - 2026-10-06

First release, published to npm as `@danielsimonjr/verify`.

### Added
- The harness is TypeScript: Bun runs it in development and Node runs the built `dist/` in production (#1).
- Local model backends: Ollama and llama.cpp, with a `model-check` preflight that refuses a server that is down, a missing model, or a model that cannot call tools (#2).
- `writeFileAtomic` and `renameReplacing` in `harness/fsutil.ts`: one shared temp-file-and-rename write (#8).
- `--provider claude-code` runs the verifier on Claude Haiku and Claude Sonnet through the Claude Code CLI, with the login that Claude Code already holds (`docs/claude-code.md`). These lanes run without the jail: the verifier can read other tasks' results and answer keys, and the driver says so once per task (#11).
- Runner lanes `haiku` and `sonnet`, `--lane-max lane=N`, and `--env` passed to every driver. A usage limit (exit 75) stops the lane, because every session of an account shares it (#11).
- `model-check --provider claude-code` prints the CLI version, the model and the key source (#11).
- CI builds and smoke-runs the built CLI on Linux and Windows, and checks the jail on a real Linux kernel. A control run with capabilities must report every escape and every write, so a "no" in the jail run means the jail held (#9).

### Changed
- The pi agent runtime now comes from `@danielsimonjr/pi` (0.84.4, a fork of `earendil-works/pi` built from upstream `v0.84.4`) and not from `@earendil-works/pi-coding-agent`. `setup_pi.sh` installs it, `PI_SPEC` overrides the install spec, and `PI_CLI_JS` points into the new package directory.
- The package is named `@danielsimonjr/verify`. It was `veriharness`. The plain name `verify` on npm belongs to another package. The command is still `veriharness`: cmd.exe runs its built-in VERIFY command before it searches PATH, so a `verify` command would not run there. A test checks the package name, the command and both lockfiles (#19).
- The npm package ships `dist/` and `harness/` (its TypeScript source, prompts, skills and scripts) and leaves out `harness/vendor/`. `npm publish` runs the typecheck and the build first.

### Fixed
- Runner: an unknown `--lane` is rejected instead of stalling the scheduler; view renders are awaited before the driver starts; tasks run concurrently up to the lane and cell caps; `--sample` and `--fraction` choose the tasks that Python's `random.Random(seed).sample` chose; numeric options reject typos (#4).
- env-derive: images build concurrently up to `--jobs`, and a timed-out build is reported (#4).
- The built CLI resolves its prompts, skills, scripts and data from the repository root, and starts with a Node shebang (#5).
- WorkBuddy, JobBench and SB2 task keys split at the first `__` only (#5, #8).
- The `jb` and `wsb` judge preflights fail on a non-2xx response (#5).
- Model options: zero and negative `--request-timeout`, and zero, negative and fractional `--max-tokens`, `maxTokens`, `timeoutMs` and `retries`, are input errors; the Ollama context-window messages state what a user must run (#3).
- Skill scripts: PDF word coordinates start at the top-left of the displayed page; `pdf_tables` detects tables with pdfplumber; the PPTX, XLSX and PDF renderers fall back to PyMuPDF when Poppler is absent (#6).
- Materialized views keep PPTX speaker notes, grouped text and shape order, and read DOCX text, headings and merged cells as python-docx does (#6).
- Driver: a timed-out turn kills its whole process tree; a turn whose agent never started is reported; timeouts and options are validated; a base name from `finish.json` must be a real rollout (#7).
- Score: graded tasks are appended to `scores.partial.jsonl` as they finish, so a rerun resumes (#7).
- Materialize: meta is written before the done-marker; task keys are checked before any delete; the leak blocklist holds on Windows paths; the renderers and the five adapters match the Python they were ported from (#8).
- Grade: graders run asynchronously, stop the processes and containers that they start on a timeout, and report why they failed; `grade` refuses unknown options (#8).
- Skills: OOXML parts are read by namespace, so a DOCX or PPTX that binds the standard namespace to another prefix, or to the default namespace, reads as before; the markup-compatibility namespace (`mc:`) is mapped too, and a namespace URI that names an `Object.prototype` member is not taken for a standard one (#13).
- Skills: the LibreOffice converter removes a stale PDF before it runs and reports its exit status or signal when it prints nothing (#13).
- Jail: a Node or Python install under `$HOME` (nvm, pyenv) or under `/tmp` stays visible and read-only: the prefixes are bound back after the last cover (#13).
- Docs: `--env none` runs can leave a `setsid` descendant of a timed-out turn running; the README and `docs/claude-code.md` say so (#13).
- Grade: the SB2 batch grader keeps a task key such as `__proto__` in its result instead of dropping it (#13).
- Grade: APEX rejects a runner that wrote `grades.json` and then exited nonzero or was signalled; the judge-key counter is no longer wrapped at 1,000,000 (#13).
- Windows: an atomic write retries while an antivirus scan or the search indexer holds the target open; a relative output path in the current directory works under Bun (#8).
- Grade: a timed-out SB2 recalc waits for its `docker kill` (up to 40 s) before it returns. It waited 10 s, and the grade CLI then exited and ended a slower kill, which left the container running (#10).
- `ensureDir` accepts a directory that exists, such as a Windows drive root, where a recursive mkdir throws EPERM in Node and Bun (#10).
- An atomic write that fails removes a partly written temp file, and reports the write or rename error even when that cleanup fails (#10).
- Skill scripts: `pageprobe` and `xlsx_recalc` run on Windows; output directories go through one helper, so `--out .` works under Bun on Windows; a patchlab candidate splits at the first `=` only (#9).
- `bun run typecheck` checks `tests/` too, with the strict unused-code and implicit-return flags, and the dead code that they reported is removed (#9).
- A pi turn whose message or charter is over the Windows command-line limit sends them on stdin or in a file, and pi starts on Windows through its entry script (#11).
- `runWithBudget` marks a cut stderr as cut, and no longer splits a multi-byte character at a chunk boundary (#11).
- CHARTER.md matches MISSION.md, and states the `# cut at N cells` and 400,000-character limits of the rendered views (#11).
- `docs/local-models.md` and the context-length messages: load the model after setting `OLLAMA_CONTEXT_LENGTH`, and create a variant with `ollama create -f Modelfile` (#11).
- `VERIHARNESS_TMP` defaults to the OS temp directory when `/var/tmp` does not exist (#11).
- Tests: the env-derive timeout test gives its stub 2 s to start instead of 300 ms, and the Windows command-line test makes about 280 folders instead of 1,500, whose delete outlasted the 5 s cleanup hook. (#11).
- Model options: `timeoutMs` must be a whole number of milliseconds; a fractional count of seconds (`--request-timeout`, `VERIHARNESS_MODEL_TIMEOUT`) converts to whole milliseconds, and less than 1 ms is an error (#12).
- Ollama: a generated tool-call id never merges with a server id, in a stream or in a whole reply, so no call is lost (#12).
- `--jobs`, `--cell-cap`, `--lane-max` and `--limit` reject a digit string that is Infinity or an unsafe integer, through one helper, `parseCount` (#12).
- Score: tasks named `__proto__` or `constructor` are graded and saved on the batched path, and the bootstrap interval no longer depends on the order in which tasks finish (#12).
- Materialize: a task named `constructor` or `__proto__` is tracked correctly in `meta.json`; a WorkBuddy string reward must match Python `float()` syntax, so `0x10` is an error (#12).
- The `--skill=NAME` form is accepted like every other `--option=value`; a test and the README say so (#12).
- `secondsToMs` rejects a value below 0.001 s before rounding, so 0.0005 s no longer rounds up to 1 ms (#12).
- The Workspace-Bench (`wsb`) batch grader returns a prototype-free result, so a task named `__proto__` gets its own entry and reaches score (#12).
- A caller-supplied timeout above 2^31-1 ms (about 24.8 days) is clamped, because Node fires such a timer at once: `--request-timeout 2147484` aborted every model request after about 1 ms. `secondsToMs` says "finite" for an infinite product (#12).
- Tests: the env-derive concurrency test counts the builds that are open at once, behind a barrier in the stub docker, instead of timing them. Under CPU load the time check failed at 4.0 s to 7.1 s against its 2.5 s limit, and the old count failed once at 3 of 4, because a fourth build could start after the first one ended. The APEX event-loop test replaces its 400 ms gap limit, which a loaded host passed at 511 ms, with a handshake: the fake runner waits for an answer that only the grading process's event loop can write (#14).
- Tests: the suite has one test timeout, 30 s, from `bun test --timeout 30000` in the `test` script, and CI runs `bun run test`. In Bun 1.4.2 the flag reaches every file and every `beforeAll` and `afterAll` hook; `bunfig.toml` sets no test timeout, and a preloaded `setDefaultTimeout` reaches only the first file. The flag replaces a `setDefaultTimeout(30_000)` call in each of 12 files. Child-process tests measured up to 5.3 s on a loaded Windows host, against Bun's 5 s default. Tests fail when a file sets its own default again, or when a CI step runs a bare `bun test` (#14).
- Driver: what the verifier leaves under `out/` no longer stops the task before the repair block is in finish.json. A file where the bundle directory goes, a directory where a base file goes, or a file that cannot be read made the driver throw (EEXIST, EPERM). Now the delivery is invalid, and the error is its reason (#16).
- Graders: `run()` stops a process the same way when its output passes the stdout cap as when it times out. It kills the process tree, runs the stop hook, and returns after both. Before, the cap killed only the tree, so an SB2 recalc whose output passed 256 MiB left its container running. The hook is renamed from `onTimeout` to `onKill` (#17).
- Tests: the grandchild-kill test no longer races process start-up against a 2.5 s timer. The parent floods its output only after it writes the grandchild's pid, so the kill cannot come first. On Windows the grandchild is detached: a child that Bun or Node starts without `detached` dies with its parent, so the old test could not fail there (#17).
- Tests: the live Claude Code test requires the verifier to choose r1, the rollout with the right sum. It accepted either rollout, so a verifier that chose the wrong answer passed (#18).

### Security
- The driver refuses a delivery with a symlink at `out`, at `out/deliverables` or under it. Inside the jail the verifier can write `out/`, and the driver completes and checks the bundle on the host after the turn. Through a link, that would delete view-named files in a host directory, write base files into it, and list its file names into finish.json. Before the repair turn, it would also create the bundle directory through the link. Now the delivery is invalid, its reason names the link, and nothing under it is touched. A delivery path that the driver cannot check, such as a directory that it cannot list, is refused too (#16).
- Grading refuses a symlink at any step of what a grader reads: the bundle, each directory above it in the workspace, and the base rollout's trace. A link that the verifier makes resolves on the host at grade time. That side of the task stays ungraded, and its error names the link. The `grade` CLI, the APEX `answer.md` read and the WSB trace copy refuse links too (#15).
- SB2 grading refuses a `<task>_output.xlsx` that is a symlink, so a deliverable cannot make the grader read a host file (#13).
- The jail stops when a read-only remount fails, instead of warning and running with a writable skills, vendor or interpreter directory (#13).
- Staging deliverables for grading refuses symlinks instead of copying the files that they point at (#5).
- Grader and judge credentials no longer reach the verifier session (#7).
- Jail: the verifier command runs with no capabilities and `no_new_privs`, so it cannot unmount the covers or remount evidence read-write; `setpriv` is required (#7).
- pageprobe's static server serves only files under its root. It decodes the path once and refuses `..`, a backslash, a NUL byte, and a link that leads out of the root (CodeQL js/path-injection) (#9).
- The WorkBuddy grader probes for a free port on 127.0.0.1 instead of on every interface (CodeQL py/bind-socket-all-network-interfaces) (#9).
- fast-xml-parser 5.x, and uuid 11.1.1 for exceljs through an override (Dependabot alerts #1 and #2) (#9).
- Claude Code verifier sessions run with auto-memory off and no hooks, fail a turn at a usage limit instead of waiting, and inherit none of the parent session's variables, the `CLAUDE_BG_*` credentials included. The login and the provider choice are kept (#11).

### Removed
- The `test:node` script, which ran no tests (#5).
- The unused `DEFAULT_PI_CONTEXT` export (#3).
