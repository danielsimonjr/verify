/**
 * What the code reads from the models file: the verifier lanes, the context window of a Claude
 * Code model, the Ollama address and the benchmark judges. No other module holds a model name or
 * a model-server address as a default.
 *
 * A command reads the file once, at its first need, and keeps it for the rest of the run.
 */

import { resolve } from "node:path";

import {
  MODELS_FILE_ENV,
  ModelsFileError,
  readModelsFile,
  resolveModelsPath,
  resolveRole,
  type ModelsFile,
  type Role,
} from "./models-file.js";

/** The name of the host that `--provider ollama` uses when no variable gives an address. */
export const OLLAMA_HOST_NAME = "ollama";
/** The prefix of the role name of a verifier lane: the role `lane-opus` is the lane `opus`. */
export const LANE_ROLE_PREFIX = "lane-";
/** The name of the host that `--provider llamacpp` uses when no flag or variable gives an address. */
export const LLAMACPP_HOST_NAME = "llamacpp";
/** The roles of the benchmark judges. */
export type JudgeRole = "wsb-judge" | "jb-judge" | "wb-judge";

const cache = new Map<string, ModelsFile>();
const laneCache = new Map<string, Record<string, string[]>>();

/** Forget the files that {@link loadModels} kept. A test calls this after it changes a file. */
export function clearModelsCache(): void {
  cache.clear();
  laneCache.clear();
}

/**
 * The checked content of the models file that `env` names, or of the shipped file.
 *
 * @throws ModelsFileError when the file cannot be read or fails the check. The error names the path.
 */
export function loadModels(env: NodeJS.ProcessEnv = process.env): ModelsFile {
  const path = resolveModelsPath(env);
  let file = cache.get(path);
  if (!file) {
    file = readModelsFile(path);
    cache.set(path, file);
  }
  return file;
}

/**
 * The variable that makes a child process read the same models file as this process. A relative path
 * becomes absolute, because a child can run in another working folder. Nothing is added when the
 * variable is absent or blank: the child then reads the shipped file, as this process does.
 */
export function modelsFileEnv(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const value = env[MODELS_FILE_ENV]?.trim();
  return value ? { [MODELS_FILE_ENV]: resolve(value) } : {};
}

/** The value of a variable, or `undefined` when it is absent or blank. */
function variable(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const v = env[name]?.trim();
  return v ? v : undefined;
}

/**
 * The verifier lanes: for each role `lane-NAME`, the lane `NAME` with the flags that run it through
 * Claude Code with the model of the role. The order of the file is the order of the lanes.
 * The same object comes back for the rest of the run, as the file is read once.
 *
 * @throws ModelsFileError when the file holds no lane role.
 */
export function lanes(env: NodeJS.ProcessEnv = process.env): Record<string, string[]> {
  const file = loadModels(env);
  const kept = laneCache.get(file.path);
  if (kept) return kept;
  const out: Record<string, string[]> = {};
  for (const [role, entry] of laneRoles(file)) {
    out[role.slice(LANE_ROLE_PREFIX.length)] = ["--provider", "claude-code", "--model", entry.model];
  }
  if (Object.keys(out).length === 0) {
    throw new ModelsFileError(file.path, `the file holds no lane role (a role named ${LANE_ROLE_PREFIX}NAME)`);
  }
  laneCache.set(file.path, out);
  return out;
}

/**
 * The lane roles of a file, in file order. Each lane role must have a `context_window`: Claude Code
 * reports no window before a run, so `--context-size auto` reads it from the role.
 *
 * @throws ModelsFileError for a lane role with no `context_window`. The error names the role and the path.
 */
function laneRoles(file: ModelsFile): [string, Role][] {
  const out: [string, Role][] = [];
  for (const [role, entry] of Object.entries(file.roles)) {
    if (!role.startsWith(LANE_ROLE_PREFIX) || role.length === LANE_ROLE_PREFIX.length) continue;
    if (entry.context_window === undefined) {
      throw new ModelsFileError(file.path, `role "${role}": a lane role must have context_window (the window of its model, in tokens)`);
    }
    out.push([role, entry]);
  }
  return out;
}

/** The models of the lane roles, in file order. */
export function claudeCodeModels(env: NodeJS.ProcessEnv = process.env): string[] {
  return laneRoles(loadModels(env)).map(([, entry]) => entry.model);
}

/**
 * The context window, in tokens, of a Claude Code model: the `context_window` of the lane role that
 * names the model. `undefined` when no lane role names it.
 *
 * @throws ModelsFileError when a lane role has no `context_window`.
 */
export function claudeCodeWindow(model: string, env: NodeJS.ProcessEnv = process.env): number | undefined {
  for (const [, entry] of laneRoles(loadModels(env))) {
    if (entry.model === model) return entry.context_window;
  }
  return undefined;
}

/**
 * The url of a named host of the file.
 *
 * @throws ModelsFileError when the host is not in hosts, or when it has no url. The two cases have
 * two messages, because the fix differs: add the host, or add its url.
 */
function hostUrl(file: ReturnType<typeof loadModels>, name: string): string {
  if (!Object.hasOwn(file.hosts, name)) {
    throw new ModelsFileError(file.path, `host "${name}" is not in hosts, and no variable gives the address`);
  }
  const url = file.hosts[name]?.url;
  if (!url) throw new ModelsFileError(file.path, `host "${name}" has no url, and no variable gives the address`);
  return url;
}

/**
 * The address of the Ollama server: `VERIHARNESS_OLLAMA_BASE_URL`, then `OLLAMA_HOST`, then the
 * url of the host `ollama` of the file. A blank variable counts as absent.
 *
 * @throws ModelsFileError when no variable is set and the file has no host `ollama`.
 */
export function ollamaBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const set = variable(env, "VERIHARNESS_OLLAMA_BASE_URL") ?? variable(env, "OLLAMA_HOST");
  if (set) return set;
  return hostUrl(loadModels(env), OLLAMA_HOST_NAME);
}

/**
 * The address of the llama.cpp server: `VERIHARNESS_LLAMACPP_BASE_URL`, then `LLAMA_BASE_URL`, then the
 * url of the host `llamacpp` of the file. A blank variable counts as absent. The caller applies a
 * `--base-url` flag before this.
 *
 * @throws ModelsFileError when no variable is set and the file has no host `llamacpp` with a url.
 */
export function llamacppBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const set = variable(env, "VERIHARNESS_LLAMACPP_BASE_URL") ?? variable(env, "LLAMA_BASE_URL");
  if (set) return set;
  return hostUrl(loadModels(env), LLAMACPP_HOST_NAME);
}

/** The variable that replaces the model of a judge, or `undefined` for a judge with no such variable. */
const JUDGE_MODEL_VAR: Partial<Record<JudgeRole, string>> = { "jb-judge": "JB_JUDGE_MODEL" };
/** The variable that replaces the address of a judge. */
const JUDGE_URL_VAR: Partial<Record<JudgeRole, string>> = { "jb-judge": "JB_JUDGE_API_BASE" };

/**
 * The model of a judge: the variable of the judge, then the role.
 *
 * @throws ModelsFileError when the file has no such role.
 */
export function judgeModel(role: JudgeRole, env: NodeJS.ProcessEnv = process.env): string {
  const name = JUDGE_MODEL_VAR[role];
  const set = name ? variable(env, name) : undefined;
  if (set) return set;
  return resolveRole(loadModels(env), role).model;
}

/** The variable that gives the Python driver of the wb grader the judge slug. */
export const WB_JUDGE_SLUG_ENV = "VH_WB_JUDGE_SLUG";

/** The environment that the wb Python driver needs: the judge slug, from the role `wb-judge`. */
export function wbJudgeEnv(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  return { [WB_JUDGE_SLUG_ENV]: judgeModel("wb-judge", env) };
}

/**
 * The address of a judge: the variable of the judge, then the url of the host of the role.
 *
 * @throws ModelsFileError when the role has no url and no variable gives one.
 */
export function judgeApiBase(role: JudgeRole, env: NodeJS.ProcessEnv = process.env): string {
  const name = JUDGE_URL_VAR[role];
  const set = name ? variable(env, name) : undefined;
  if (set) return set;
  const file = loadModels(env);
  const resolved = resolveRole(file, role);
  if (!resolved.host.url) {
    throw new ModelsFileError(file.path, `role "${role}": host "${resolved.host.name}" has no url, and no variable gives the address`);
  }
  return resolved.host.url;
}
