/**
 * The matcher of the guard test: it finds a model name, or an address of a model server, in the
 * text of a source file. It matches shapes, not a list of families, so a new family is found too.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** The shapes of a model name and of a server address. */
const SHAPES: RegExp[] = [
  // An Ollama tag: name:tag where the tag holds a digit (phi4:14b, llama3.2:3b, qwen3-embedding:8b).
  // A URL scheme or a host name before a port is not a tag. The name and the tag are lower case, as every
  // Ollama name is, so an XML name such as `c:area3DChart` is not a tag.
  /(?<![/\w.-])(?!https?:|localhost:|file:|node:|bun:|data:)[a-z][a-z0-9._-]*:(?=[a-z0-9._-]*\d)[a-z0-9._-]+(?![A-Za-z0-9])/g,
  // A hosted model name: o1, o3-mini, gpt-..., gemini-..., claude-opus-... Names such as the
  // provider `claude-code` and the folder `claude-persisted` are not model names.
  /\bo\d+(?:-[a-z]+)?\b/gi,
  /\bgpt-[a-z0-9]/gi,
  /\bgemini-[a-z0-9]/gi,
  /\bclaude-(?:opus|sonnet|haiku|fable|mythos|instant|\d)/gi,
  // The default port of an Ollama server.
  /\b11434\b/g,
  // Every address literal. A model server, a provider API and a proxy all have one. A literal that is not a
  // model host needs an exact entry in the allow list of the guard test.
  /\bhttps?:\/\/[^\s"'`)]*/gi,
];

/** True for a file type whose comments start with `#`. In a TypeScript file `#` starts a private field. */
export function hashComments(file: string): boolean {
  return /\.(?:sh|py|ya?ml)$/.test(file);
}

/**
 * The text without its comments, line by line, so that the line numbers stay the same. The scan knows
 * strings: `//` and `#` inside a quoted string are text, not a comment. A quote that is not closed on its
 * line ends at the end of the line. A `/* ... *\/` block can span lines. `hash` says that `#` starts a
 * comment (shell, Python and YAML files) and `//` does not.
 *
 * One limit: a regular expression literal that holds `//` ends the scanned part of its line early.
 */
export function stripComments(text: string, hash = false): string[] {
  const out: string[] = [];
  let inBlock = false;
  for (const line of text.split(/\r?\n/)) {
    let kept = "";
    let quote = "";
    for (let i = 0; i < line.length; i++) {
      const c = line[i]!;
      const next = line[i + 1];
      if (inBlock) {
        if (c === "*" && next === "/") {
          inBlock = false;
          i++;
        }
        continue;
      }
      if (quote) {
        kept += c;
        if (c === "\\") {
          kept += next ?? "";
          i++;
        } else if (c === quote) {
          quote = "";
        }
        continue;
      }
      if (c === '"' || c === "'" || c === "`") {
        quote = c;
        kept += c;
        continue;
      }
      if (hash) {
        if (c === "#" && (i === 0 || /\s/.test(line[i - 1]!))) break;
      } else if (c === "/" && next === "/") {
        break;
      } else if (c === "/" && next === "*") {
        inBlock = true;
        i++;
        continue;
      }
      kept += c;
    }
    out.push(kept);
  }
  return out;
}

/**
 * Every model name in `text`: a match of a shape, or an exact value in `values` (the model names
 * of the shipped models file). Returns the matched strings.
 */
export function modelNameHits(text: string, values: readonly string[] = []): string[] {
  const hits: string[] = [];
  for (const shape of SHAPES) {
    for (const m of text.matchAll(shape)) hits.push(m[0]);
  }
  for (const v of values) {
    if (v && text.includes(v)) hits.push(v);
  }
  return hits;
}

/** The files below each root with an extension in `exts`. A root that does not exist adds none. */
export function sourceFiles(roots: readonly string[], exts: RegExp, skipDirs: readonly string[] = []): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    let names: string[];
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) {
      const p = join(dir, name);
      if (skipDirs.includes(name)) continue;
      if (statSync(p).isDirectory()) walk(p);
      else if (exts.test(name)) out.push(p);
    }
  };
  roots.forEach(walk);
  return out;
}

/** `file:line: text` for each line of each file that holds a hit. Comment text is not scanned. */
export function scan(files: readonly string[], values: readonly string[]): string[] {
  const found: string[] = [];
  for (const file of files) {
    const text = readFileSync(file, "utf8");
    const original = text.split(/\r?\n/);
    stripComments(text, hashComments(file)).forEach((line, i) => {
      if (modelNameHits(line, values).length > 0) found.push(`${file}:${i + 1}: ${original[i]!.trim()}`);
    });
  }
  return found;
}
