import test from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  defaultApplicationSupportRoot,
  envFirst,
  sameDataRoot,
} from "../paths.mjs";

test("envFirst returns first non-empty value", () => {
  const prev = process.env.__HERALD_TEST_A;
  const prevB = process.env.__HERALD_TEST_B;
  process.env.__HERALD_TEST_A = "";
  process.env.__HERALD_TEST_B = "ok";
  try {
    assert.equal(envFirst("__HERALD_TEST_A", "__HERALD_TEST_B"), "ok");
  } finally {
    if (prev == null) delete process.env.__HERALD_TEST_A;
    else process.env.__HERALD_TEST_A = prev;
    if (prevB == null) delete process.env.__HERALD_TEST_B;
    else process.env.__HERALD_TEST_B = prevB;
  }
});

test("defaultApplicationSupportRoot is under Application Support/Herald on darwin", () => {
  if (process.platform !== "darwin") return;
  assert.equal(
    defaultApplicationSupportRoot(),
    join(homedir(), "Library", "Application Support", "Herald"),
  );
});

test("sameDataRoot compares resolved paths", () => {
  const root = join(homedir(), "Library", "Application Support", "Herald");
  assert.equal(sameDataRoot(root, `${root}/`), true);
  assert.equal(sameDataRoot(root, join(homedir(), "herald-data")), false);
  assert.equal(sameDataRoot(root, ""), false);
  assert.equal(sameDataRoot(null, root), false);
});
