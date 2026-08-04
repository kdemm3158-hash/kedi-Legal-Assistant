import unittest
from unittest.mock import patch

from legal_workflow import BaiduPublicSearch, Evidence, LegalWorkflow


KB = [Evidence(id="KB-1", title="劳动合同法", locator="第三十九条", content="测试证据", source="mock-kb")]
WEB = [Evidence(id="WEB-1", title="测试网页", content="网页证据", source="public-web", url="https://example.com/legal")]


class MockLlm:
    intent = "labor"
    fail = False

    def optimize_search_query(self, query):
        if self.fail: raise RuntimeError("offline")
        return "通用优化问题"

    def classify_labor_scope(self, query):
        if self.fail: raise RuntimeError("offline")
        return self.intent

    def optimize_knowledge_query(self, query):
        if self.fail: raise RuntimeError("offline")
        return "知识库优化问题"

    def answer_from_knowledge(self, query, evidence):
        if self.fail: raise RuntimeError("offline")
        return "知识库回答"

    def answer_from_web(self, query, evidence):
        if self.fail: raise RuntimeError("offline")
        return "网页回答"


class Port:
    def __init__(self, value=None, error=None):
        self.value = value or []
        self.error = error
        self.calls = 0

    def search(self, query, *, top_k=6):
        self.calls += 1
        if self.error: raise self.error
        return self.value


class WorkflowTests(unittest.TestCase):
    def test_labor_route(self):
        web = Port(WEB)
        result = LegalWorkflow(MockLlm(), Port(KB), web).consult("公司违法辞退我怎么办？")
        self.assertEqual(result.route, "knowledge_base")
        self.assertEqual(result.outputs["output1"], "知识库回答")
        self.assertEqual(web.calls, 0)

    def test_public_route(self):
        llm = MockLlm()
        llm.intent = "other"
        result = LegalWorkflow(llm, Port(KB), Port(WEB)).consult("开车撞到人怎么办？")
        self.assertEqual(result.route, "public_web")
        self.assertEqual(result.citations[0]["url"], "https://example.com/legal")

    def test_model_failure_degrades_without_guessing(self):
        llm = MockLlm()
        llm.fail = True
        result = LegalWorkflow(llm, Port(KB), Port()).consult("公司拖欠工资怎么办？")
        self.assertTrue(result.degraded)
        self.assertEqual(result.intent_source, "heuristic")
        self.assertIn("原始依据", result.answer)

    def test_kb_error_can_fall_back_to_web(self):
        result = LegalWorkflow(MockLlm(), Port(error=RuntimeError("KB down")), Port(WEB)).consult("公司辞退我怎么办？")
        self.assertEqual(result.route, "public_web")
        self.assertTrue(result.degraded)

    def test_empty_kb_does_not_silently_switch_branches(self):
        web = Port(WEB)
        result = LegalWorkflow(MockLlm(), Port(), web).consult("劳动合同问题")
        self.assertEqual(result.route, "knowledge_base")
        self.assertEqual(web.calls, 0)

    @patch("legal_workflow.workflow._request_json")
    def test_baidu_search_uses_official_request_contract(self, request_json):
        request_json.return_value = {
            "result": "测试摘要",
            "references": [{
                "id": 1,
                "title": "百度测试结果",
                "content": "可核验的网页摘要",
                "url": "https://example.com/baidu-result",
            }]
        }
        adapter = BaiduPublicSearch(api_key="test-key", timeout_ms=1_000, max_retries=0)

        evidence = adapter.search("测试百度公网搜索", top_k=3)

        url, payload, headers = request_json.call_args.args
        self.assertEqual(url, "https://qianfan.baidubce.com/v2/ai_search/web_summary")
        self.assertEqual(headers["Authorization"], "Bearer test-key")
        self.assertEqual(payload["messages"][0]["content"], "测试百度公网搜索")
        self.assertEqual(payload["resource_type_filter"], [{"type": "web", "top_k": 3}])
        self.assertNotIn("search_source", payload)
        self.assertNotIn("safe_search", payload)
        self.assertEqual(evidence[0].url, "https://example.com/baidu-result")


if __name__ == "__main__":
    unittest.main()
