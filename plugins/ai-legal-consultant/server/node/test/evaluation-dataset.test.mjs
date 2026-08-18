import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("evaluation dataset has stable, non-overlapping metric cohorts", async () => {
  const cases = JSON.parse(await readFile(new URL("../eval/cases.json", import.meta.url), "utf8"));
  const ids = cases.map((item) => item.id);

  assert.equal(cases.length, 34);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(cases.filter((item) => item.evaluateRoute !== false).length, 28);
  assert.equal(cases.filter((item) => item.goldEvidence?.length > 0).length, 20);
  assert.equal(cases.filter((item) => typeof item.shouldRefuse === "boolean").length, 26);
});
