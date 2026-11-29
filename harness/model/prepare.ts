// Copyright 2026 The VeriHarness Authors.
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

/**
 * Preflight a local backend before pi starts.
 *
 * The verifier cannot do its job without tool calling. When the server says the
 * model lacks tools, this fails immediately. When the server does not say, one
 * short required tool call is the check; a text reply is a failure, not a run.
 * A positive result is cached so a batch does not repeat it. Negative results
 * are not cached, so restarting the server with tool support works on the next try.
 *
 * JSON mode is not required for a normal verifier run (records are files the
 * agent writes). Requesting it on the client still fails closed.
 */

import { lstatSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { writeFileAtomic } from "../fsutil.js";
import { createBackend, DEFAULT_PI_MAX_TOKENS, type BackendDeps, type LocalModelConfig } from "./config.js";
import {
  MIN_CONTEXT_WINDOW,
  contextTooSmallError,
  contextUnknownError,
  contextUnusableError,
  toolsUnsupportedError,
} from "./messages.js";
import { buildPiProvider, type PiProviderRecord } from "./pi.js";
import { LlamaCppBackend } from "./llamacpp.js";
import { OllamaBackend } from "./ollama.js";
import { ModelError, type ModelBackend, type ProbeResult } from "./types.js";

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_FILE = "local-model-caps.json";

/**
 * Return the path of the tool-check cache file, or null when no private cache folder is available.
 * The folder is `VERIHARNESS_CACHE_DIR`, or a folder for the current user under the temp folder.
 * The function creates the folder with mode 0700. It returns null when the folder is a symbolic link,
 * is not a folder, or (on POSIX) belongs to a different user or gives access to other users. A null
 * path turns the cache off, so the live tool check always runs.
 */
export function localModelCachePath(env: NodeJS.ProcessEnv = process.env, base: string = tmpdir()): string | null {
  const user = typeof process.getuid === "function" ? String(process.getuid()) : userInfo().username;
  const dir = env.VERIHARNESS_CACHE_DIR || join(base, `veriharness-${user}`);
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const st = lstatSync(dir);
    if (st.isSymbolicLink() || !st.isDirectory()) return null;
    if (!ownedPrivately(st)) return null;
  } catch {
    return null;
  }
  return join(dir, CACHE_FILE);
}

/** True when the entry belongs to the current user and other users have no access. Always true on Windows. */
function ownedPrivately(st: { uid: number; mode: number }): boolean {
  if (typeof process.getuid !== "function") return true;
  return st.uid === process.getuid() && (st.mode & 0o077) === 0;
}

/** Read the cache file only when it is a regular file that the current user owns. */
function readTrusted(path: string): string | undefined {
  const st = lstatSync(path);
  if (!st.isFile()) return undefined;
  if (typeof process.getuid === "function" && st.uid !== process.getuid()) return undefined;
  return readFileSync(path, "utf8");
}

const PING_TOOL = {
  name: "ping",
  description: "Signal that tool calling works. Call this and do not answer in prose.",
  parameters: { type: "object", properties: {}, additionalProperties: false },
};

/**
 * Test seams and switches for `prepareLocalProvider`. `cache` turns the cache of a passed tool check on
 * or off, `assumeTools` skips the test tool call when the server does not state tool support, and
 * `now` replaces the clock that the cache reads.
 */
export interface PrepareDeps extends BackendDeps {
  cache?: boolean;
  assumeTools?: boolean;
  now?: () => number;
}

/**
 * A checked local backend: the config, the backend, the model name the server reports, the probe with
 * its tool result filled in, the pi provider record for it, and any warnings to show the user.
 */
export interface PreparedLocal {
  config: LocalModelConfig;
  backend: ModelBackend;
  model: string;
  probe: ProbeResult;
  piProvider: PiProviderRecord;
  warnings: string[];
}

/**
 * Probe the backend for `config`, check its context window and its tool calling, and return a
 * `PreparedLocal`. Throws a `ModelError` when the server is unreachable, the model is missing, the window
 * is unknown or too small, or the model cannot call tools.
 */
export async function prepareLocalProvider(config: LocalModelConfig, deps: PrepareDeps = {}): Promise<PreparedLocal> {
  const backend = createBackend(config, deps);
  const probe = await backend.probe();
  const warnings: string[] = [];
  enforceContext(config, probe, warnings);
  if (probe.capabilities.toolList === "message") {
    warnings.push(
      `the chat template of '${probe.model}' prints the tool list with the last user message only. ` +
        `After the first tool result the model sees no list, and may write calls as prose or invent tools. ` +
        `docs/local-models.md has a Modelfile that prints the list in the system block.`,
    );
  }
  const tools = await confirmTools(config, backend, probe, deps, warnings);
  const capabilities = { ...probe.capabilities, tools };
  if (backend instanceof OllamaBackend || backend instanceof LlamaCppBackend) {
    backend.remember(capabilities);
  }
  const contextWindow = config.contextSize ?? probe.capabilities.contextSize;
  return {
    config,
    backend,
    model: probe.model,
    probe: { ...probe, capabilities },
    piProvider: buildPiProvider(config, probe.model, contextWindow),
    warnings,
  };
}

/** Throw when the server reports no window, a window too small for pi, or one smaller than the size asked for. */
export function enforceContext(config: LocalModelConfig, probe: ProbeResult, warnings: string[]): void {
  const have = probe.capabilities.contextSize;
  const want = config.contextSize;
  if (have === undefined) {
    throw contextUnknownError(config.provider, probe.model, want);
  }
  if (want !== undefined && want > have) {
    throw contextTooSmallError(config.provider, probe.model, have, want);
  }
  const window = want ?? have;
  if (window <= MIN_CONTEXT_WINDOW) {
    throw contextUnusableError(config.provider, probe.model, window);
  }
  if (window < DEFAULT_PI_MAX_TOKENS) {
    warnings.push(
      `${config.provider} model '${probe.model}' is registered with a ${window}-token context. ` +
        `The task prompt, the tool results and a reply of up to ${DEFAULT_PI_MAX_TOKENS} tokens must fit in it, ` +
        `and verifier tasks are long; raise it above ${DEFAULT_PI_MAX_TOKENS} ` +
        `(Ollama: OLLAMA_CONTEXT_LENGTH or a Modelfile num_ctx; llama-server: -c).`,
    );
  }
}

async function confirmTools(
  config: LocalModelConfig,
  backend: ModelBackend,
  probe: ProbeResult,
  deps: PrepareDeps,
  warnings: string[],
): Promise<boolean | "unknown"> {
  if (probe.capabilities.tools === false) {
    throw toolsUnsupportedError(config.provider, probe.model);
  }
  if (probe.capabilities.tools === true) return true;
  const assume = deps.assumeTools ?? process.env.VERIHARNESS_ASSUME_TOOLS === "1";
  if (assume) {
    warnings.push(
      `tool calling was not verified for '${probe.model}' because VERIHARNESS_ASSUME_TOOLS=1. ` +
        `If the model cannot call tools, the run will not produce a ledger.`,
    );
    return "unknown";
  }
  const useCache = deps.cache ?? process.env.VERIHARNESS_MODEL_CACHE !== "0";
  const key = `${config.provider}\0${config.baseUrl}\0${probe.model}`;
  const now = (deps.now ?? Date.now)();
  if (useCache && readCache(key, now) === true) return true;
  try {
    await backend.complete({
      messages: [{ role: "user", content: "Call the ping tool now." }],
      tools: [PING_TOOL],
      toolChoice: "required",
      maxTokens: 64,
      temperature: 0,
    });
  } catch (err) {
    if (err instanceof ModelError && (err.code === "unsupported" || err.code === "bad_response")) {
      throw toolsUnsupportedError(config.provider, probe.model, err.message);
    }
    throw err;
  }
  if (useCache) writeCache(key, now);
  return true;
}

function readCache(key: string, now: number): boolean | undefined {
  const path = localModelCachePath();
  if (path === null) return undefined;
  try {
    const text = readTrusted(path);
    if (text === undefined) return undefined;
    const parsed = JSON.parse(text) as Record<string, { at?: number }>;
    const hit = parsed[key];
    if (!hit || typeof hit.at !== "number") return undefined;
    if (now - hit.at > CACHE_TTL_MS) return undefined;
    return true;
  } catch {
    return undefined;
  }
}

function writeCache(key: string, now: number): void {
  const path = localModelCachePath();
  if (path === null) return;
  let parsed: Record<string, { at: number }> = {};
  try {
    parsed = JSON.parse(readTrusted(path) ?? "{}") as Record<string, { at: number }>;
  } catch {
    parsed = {};
  }
  parsed[key] = { at: now };
  writeFileAtomic(path, JSON.stringify(parsed));
}
