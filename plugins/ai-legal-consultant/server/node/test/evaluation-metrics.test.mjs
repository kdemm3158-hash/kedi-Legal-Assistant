import assert from "node:assert/strict";
import test from "node:test";
import { calculateRecallAtK, calculateRefusalAccuracy, calculateRouteAccuracy } from "../eval/metrics.mjs";

test("calculates routing accuracy from independently labeled cases", () => {
  const result = calculateRouteAccuracy([
    { expected: "knowledge_base", actual: "knowledge_base" },
    { expected: "public_web", actual: "knowledge_base" },
    { expected: "public_web", actual: "public_web" },
  ]);

  assert.deepEqual(result, { correct: 2, total: 3, accuracy: 2 / 3 });
});

test("calculates refusal accuracy and confusion counts", () => {
  const result = calculateRefusalAccuracy([
    { expected: true, actual: true },
    { expected: true, actual: false },
    { expected: false, actual: false },
    { expected: false, actual: false },
  ]);

  assert.deepEqual(result, {
    correct: 3,
    total: 4,
    accuracy: 0.75,
    truePositive: 1,
    falsePositive: 0,
    trueNegative: 2,
    falseNegative: 1,
    precision: 1,
    recall: 0.5,
    f1: 2 / 3,
  });
});

test("calculates macro retrieval recall at K from gold evidence keys", () => {
  const result = calculateRecallAtK([
    { gold: ["劳动法#第三十六条"], retrieved: ["劳动法#第三十六条", "劳动法#第三十八条"] },
    { gold: ["劳动法#第四十四条", "劳动法#第三十八条"], retrieved: ["劳动法#第四十四条"] },
  ], 6);

  assert.deepEqual(result, { hits: 2, total: 2, recallAtK: 0.75, k: 6 });
});
