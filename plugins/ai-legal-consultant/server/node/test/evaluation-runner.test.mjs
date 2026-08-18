import assert from "node:assert/strict";
import test from "node:test";
import { LocalTextKnowledgeBase } from "../index.mjs";
import { runOfflineEvaluation } from "../eval/runner.mjs";

test("evaluates routing, retrieval and refusal through public workflow seams", async () => {
  const cases = [
    {
      id: "answerable",
      question: "工资什么时候支付？",
      expectedRoute: "knowledge_base",
      goldEvidence: ["中华人民共和国劳动法#第五十条"],
      shouldRefuse: false,
    },
    {
      id: "refuse",
      question: "老板必须提供免费咖啡吗？",
      expectedRoute: "knowledge_base",
      goldEvidence: [],
      shouldRefuse: true,
    },
    { id: "other", question: "交通事故如何索赔？", expectedRoute: "public_web" },
  ];
  const knowledgeBase = new LocalTextKnowledgeBase([{
    title: "中华人民共和国劳动法",
    locator: "第五十条",
    content: "工资应当以货币形式按月支付给劳动者本人。",
    source: "bundled-law-snapshot",
  }]);

  const report = await runOfflineEvaluation(cases, { knowledgeBase, topK: 6 });

  assert.equal(report.route.accuracy, 1);
  assert.equal(report.retrieval.recallAtK, 1);
  assert.equal(report.refusal.accuracy, 1);
  assert.equal(report.cases.length, 3);
});
