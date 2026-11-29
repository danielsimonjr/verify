import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localModelCachePath } from "../harness/model/prepare.js";

const posix = typeof process.getuid === "function";

describe("localModelCachePath", () => {
  test("uses a per-user folder, not a fixed name in the shared temp folder", () => {
    const base = mkdtempSync(join(tmpdir(), "vh-cache-"));
    try {
      const path = localModelCachePath({}, base);
      expect(path).not.toBeNull();
      expect(path).not.toBe(join(base, "veriharness-local-model-caps.json"));
      expect(path!.startsWith(join(base, "veriharness-"))).toBe(true);
      if (posix) expect(statSync(join(path!, "..")).mode & 0o077).toBe(0);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test("VERIHARNESS_CACHE_DIR sets the folder", () => {
    const base = mkdtempSync(join(tmpdir(), "vh-cache-"));
    try {
      const dir = join(base, "custom");
      expect(localModelCachePath({ VERIHARNESS_CACHE_DIR: dir }, base)).toBe(join(dir, "local-model-caps.json"));
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test("returns null when the folder path is a file", () => {
    const base = mkdtempSync(join(tmpdir(), "vh-cache-"));
    try {
      const file = join(base, "not-a-dir");
      writeFileSync(file, "x");
      expect(localModelCachePath({ VERIHARNESS_CACHE_DIR: file }, base)).toBeNull();
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test.skipIf(!posix)("returns null when the folder is a symbolic link", () => {
    const base = mkdtempSync(join(tmpdir(), "vh-cache-"));
    try {
      const target = mkdtempSync(join(tmpdir(), "vh-target-"));
      const link = join(base, "link");
      symlinkSync(target, link);
      expect(localModelCachePath({ VERIHARNESS_CACHE_DIR: link }, base)).toBeNull();
      rmSync(target, { recursive: true, force: true });
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});
