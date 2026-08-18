function ratio(correct, total) {
  return total === 0 ? 0 : correct / total;
}

export function calculateRouteAccuracy(records) {
  const correct = records.filter((record) => record.actual === record.expected).length;
  return { correct, total: records.length, accuracy: ratio(correct, records.length) };
}

export function calculateRecallAtK(records, k) {
  const recalls = records.map((record) => {
    const gold = new Set(record.gold);
    const retrieved = new Set(record.retrieved.slice(0, k));
    const matched = [...gold].filter((key) => retrieved.has(key)).length;
    return ratio(matched, gold.size);
  });
  const hits = recalls.filter((value) => value > 0).length;
  const recallAtK = ratio(recalls.reduce((sum, value) => sum + value, 0), recalls.length);
  return { hits, total: records.length, recallAtK, k };
}

export function calculateRefusalAccuracy(records) {
  const truePositive = records.filter((record) => record.expected && record.actual).length;
  const falsePositive = records.filter((record) => !record.expected && record.actual).length;
  const trueNegative = records.filter((record) => !record.expected && !record.actual).length;
  const falseNegative = records.filter((record) => record.expected && !record.actual).length;
  const correct = truePositive + trueNegative;
  const precision = ratio(truePositive, truePositive + falsePositive);
  const recall = ratio(truePositive, truePositive + falseNegative);
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  return {
    correct,
    total: records.length,
    accuracy: ratio(correct, records.length),
    truePositive,
    falsePositive,
    trueNegative,
    falseNegative,
    precision,
    recall,
    f1,
  };
}
