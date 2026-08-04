from __future__ import annotations

from dataclasses import asdict, dataclass, field
import json
import os
from pathlib import Path
import re
import time
from typing import Any, Mapping, Protocol
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from uuid import uuid4

DISCLAIMER = "仅供法律信息参考，不构成正式法律意见。"
SNAPSHOT_WARNING = "本地法条来自项目内归档文本，使用前应核对最新有效版本和适用地区。"
URGENT_WARNING = "涉及诉讼时效、刑事风险、重大金额或紧急保全时，请尽快寻求执业律师复核。"
LABOR_TERMS = (
    "劳动", "用人单位", "雇主", "老板", "工资", "薪资", "加班", "工时", "上班",
    "下班", "休假", "年假", "产假", "辞退", "解雇", "开除", "离职", "劳动合同",
    "社保", "社会保险", "工伤", "仲裁", "经济补偿", "赔偿金", "试用期", "劳务派遣",
)


class WorkflowConfigurationError(RuntimeError):
    pass


class WorkflowInputError(ValueError):
    pass


@dataclass(slots=True)
class Evidence:
    id: str
    title: str
    content: str
    source: str
    locator: str | None = None
    url: str | None = None
    score: float | None = None


@dataclass(slots=True)
class ConsultationResult:
    trace_id: str
    original_query: str
    optimized_query: str
    knowledge_query: str | None
    intent: str
    intent_source: str
    route: str
    answer: str
    evidence: list[Evidence]
    citations: list[dict[str, Any]]
    degraded: bool
    fallback_reasons: list[str]
    warnings: list[str]
    outputs: dict[str, str | None]

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


class LlmPort(Protocol):
    def optimize_search_query(self, query: str) -> str: ...
    def classify_labor_scope(self, query: str) -> str: ...
    def optimize_knowledge_query(self, query: str) -> str: ...
    def answer_from_knowledge(self, query: str, evidence: list[Evidence]) -> str: ...
    def answer_from_web(self, query: str, evidence: list[Evidence]) -> str: ...


class EvidencePort(Protocol):
    def search(self, query: str, *, top_k: int = 6) -> list[Evidence]: ...


def _clean_question(value: Any) -> str:
    if not isinstance(value, str):
        raise WorkflowInputError("query 必须是字符串。")
    query = re.sub(r"\s+", " ", value).strip()
    if not query:
        raise WorkflowInputError("query 不能为空。")
    if len(query) > 2_000:
        raise WorkflowInputError("query 不能超过 2000 个字符。")
    return query


def _bool_env(value: str | None, fallback: bool) -> bool:
    if value is None or not value.strip():
        return fallback
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _int_env(value: str | None, fallback: int, minimum: int, maximum: int) -> int:
    try:
        parsed = int(value or "")
    except ValueError:
        return fallback
    return max(minimum, min(maximum, parsed))


def _plugin_root() -> Path:
    return Path(__file__).resolve().parents[4]


def _load_definition() -> dict[str, Any]:
    return json.loads((_plugin_root() / "config" / "workflow.json").read_text(encoding="utf-8"))


def _prompt(template: str, query: str, evidence: list[Evidence] | None = None) -> str:
    compact = [
        {
            "id": item.id,
            "title": item.title,
            "locator": item.locator,
            "content": item.content[:2_000],
            "url": item.url,
        }
        for item in (evidence or [])
    ]
    return template.replace("{query}", query).replace(
        "{search_result}", json.dumps(compact, ensure_ascii=False)
    )


def _request_json(
    url: str,
    payload: Mapping[str, Any],
    headers: Mapping[str, str],
    *,
    timeout_seconds: float,
    max_retries: int,
) -> Any:
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    last_error: Exception | None = None
    for attempt in range(max_retries + 1):
        try:
            request = Request(url, data=data, headers=dict(headers), method="POST")
            with urlopen(request, timeout=timeout_seconds) as response:
                return json.loads(response.read().decode("utf-8"))
        except HTTPError as error:
            last_error = error
            if error.code != 429 and error.code < 500:
                break
        except (URLError, TimeoutError, json.JSONDecodeError) as error:
            last_error = error
        if attempt < max_retries:
            time.sleep(min(2.0, 0.25 * (2**attempt)))
    raise last_error or RuntimeError("远程服务请求失败。")


class DeepSeekLlmAdapter:
    def __init__(
        self,
        *,
        api_key: str | None,
        base_url: str = "https://api.deepseek.com",
        model: str = "deepseek-v4-flash",
        thinking: str = "disabled",
        timeout_ms: int = 20_000,
        max_retries: int = 2,
        prompts: Mapping[str, str] | None = None,
    ) -> None:
        self.api_key = (api_key or "").strip()
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.thinking = "enabled" if thinking == "enabled" else "disabled"
        self.timeout_seconds = timeout_ms / 1_000
        self.max_retries = max_retries
        self.prompts = dict(prompts or _load_definition()["prompts"])

    def _complete(self, system: str, user: str, max_tokens: int) -> str:
        if not self.api_key:
            raise WorkflowConfigurationError("缺少 DEEPSEEK_API_KEY。")
        body = _request_json(
            f"{self.base_url}/chat/completions",
            {
                "model": self.model,
                "messages": [
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
                "thinking": {"type": self.thinking},
                "stream": False,
                "temperature": 0.1,
                "max_tokens": max_tokens,
            },
            {"Content-Type": "application/json", "Authorization": f"Bearer {self.api_key}"},
            timeout_seconds=self.timeout_seconds,
            max_retries=self.max_retries,
        )
        content = body.get("choices", [{}])[0].get("message", {}).get("content", "").strip()
        if not content:
            raise RuntimeError("DeepSeek 没有返回有效文本。")
        return content

    def optimize_search_query(self, query: str) -> str:
        return self._complete(_prompt(self.prompts["outer_query_optimization"], query), f"原始问题：{query}", 500)

    def classify_labor_scope(self, query: str) -> str:
        value = self._complete(_prompt(self.prompts["intent_classification"], query), f"用户问题：{query}", 20)
        normalized = re.sub(r"[\s。.!！\"'“”]", "", value)
        if normalized == "是":
            return "labor"
        if normalized == "否":
            return "other"
        raise RuntimeError(f"意图识别返回无效值：{value[:40]}")

    def optimize_knowledge_query(self, query: str) -> str:
        return self._complete(_prompt(self.prompts["inner_query_optimization"], query), f"原始问题：{query}", 500)

    def answer_from_knowledge(self, query: str, evidence: list[Evidence]) -> str:
        return self._complete(_prompt(self.prompts["knowledge_answer"], query, evidence), "请严格依据知识库证据回答。", 2_400)

    def answer_from_web(self, query: str, evidence: list[Evidence]) -> str:
        return self._complete(_prompt(self.prompts["web_answer"], query, evidence), "请严格依据网页证据回答。", 2_400)


class LocalTextKnowledgeBase:
    warning = SNAPSHOT_WARNING

    def __init__(self, corpus_path: Path | None = None) -> None:
        path = corpus_path or (_plugin_root() / "config" / "law-corpus.json")
        self.corpus = json.loads(path.read_text(encoding="utf-8"))

    def search(self, query: str, *, top_k: int = 6) -> list[Evidence]:
        terms = {term for term in LABOR_TERMS if term in query}
        chunks = re.findall(r"[\u4e00-\u9fff]{2,12}", query)
        for chunk in chunks:
            if len(chunk) <= 6:
                terms.add(chunk)
            terms.update(chunk[index : index + 2] for index in range(len(chunk) - 1))
        expansions = {
            "加班": ("延长工作时间", "休息日", "法定休假日"),
            "辞退": ("解除劳动合同", "经济补偿", "赔偿"),
            "开除": ("解除劳动合同", "经济补偿", "赔偿"),
            "工资": ("劳动报酬", "最低工资"),
            "社保": ("社会保险",),
        }
        for trigger, additions in expansions.items():
            if trigger in query:
                terms.update(additions)
        scored: list[tuple[float, dict[str, Any]]] = []
        for article in self.corpus:
            haystack = f"{article['title']} {article['locator']} {article['content']}"
            score = sum(max(1, len(term) - 1) for term in terms if term in haystack)
            if score:
                scored.append((float(score), article))
        scored.sort(key=lambda item: item[0], reverse=True)
        return [
            Evidence(
                id=f"KB-{index + 1}",
                title=article["title"],
                locator=article.get("locator"),
                content=article["content"],
                source=article.get("source", "bundled-law-snapshot"),
                url=article.get("url"),
                score=score,
            )
            for index, (score, article) in enumerate(scored[:top_k])
        ]


def _response_items(body: Any) -> list[Mapping[str, Any]]:
    if isinstance(body, list):
        return body
    if not isinstance(body, Mapping):
        return []
    for key in ("results", "data", "items", "outputList", "references"):
        value = body.get(key)
        if isinstance(value, list):
            return value
        nested = body.get("data")
        if isinstance(nested, Mapping) and isinstance(nested.get(key), list):
            return nested[key]
    # 兼容百度 AI 搜索（web_summary / chat.completions）的 choices/result 结构
    choice_content = None
    try:
        choice_content = (
            body.get("choices", [{}])[0].get("message", {}).get("content")
            or body.get("choices", [{}])[0].get("text")
            or body.get("result")
        )
    except (IndexError, AttributeError, TypeError):
        choice_content = None
    if isinstance(choice_content, str) and choice_content.strip():
        item: dict[str, Any] = {"title": "百度 AI 搜索", "content": choice_content}
        references = body.get("references")
        if isinstance(references, list) and references:
            first = references[0]
            if isinstance(first, Mapping) and first.get("url"):
                item["url"] = first["url"]
        return [item]
    return []


class _HttpEvidenceAdapter:
    def __init__(self, *, url: str, api_key: str | None, source: str, require_url: bool, timeout_ms: int, max_retries: int) -> None:
        self.url = url
        self.api_key = api_key or ""
        self.source = source
        self.require_url = require_url
        self.timeout_seconds = timeout_ms / 1_000
        self.max_retries = max_retries

    def search(self, query: str, *, top_k: int = 6) -> list[Evidence]:
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers.update({"Authorization": f"Bearer {self.api_key}", "X-API-Key": self.api_key})
        body = _request_json(
            self.url,
            {"query": query, "top_k": top_k, "max_results": top_k},
            headers,
            timeout_seconds=self.timeout_seconds,
            max_retries=self.max_retries,
        )
        result: list[Evidence] = []
        for index, item in enumerate(_response_items(body)):
            content = item.get("content") or item.get("text") or item.get("output") or item.get("snippet")
            url = item.get("url") or item.get("link") or item.get("source_url")
            if not isinstance(content, str) or not content.strip():
                continue
            if self.require_url and not re.match(r"^https?://", str(url or ""), re.I):
                continue
            result.append(Evidence(
                id=f"{'WEB' if self.require_url else 'KB'}-{index + 1}",
                title=str(item.get("title") or item.get("name") or f"result {index + 1}"),
                locator=item.get("locator") or item.get("article") or item.get("article_number"),
                content=re.sub(r"\s+", " ", content).strip(),
                url=str(url) if url else None,
                source=self.source,
                score=float(item["score"]) if isinstance(item.get("score"), (int, float)) else None,
            ))
        return result[:top_k]


class HttpKnowledgeBase(_HttpEvidenceAdapter):
    def __init__(self, **kwargs: Any) -> None:
        super().__init__(source="remote-knowledge-base", require_url=False, **kwargs)


class HttpPublicSearch(_HttpEvidenceAdapter):
    def __init__(self, **kwargs: Any) -> None:
        super().__init__(source="public-web", require_url=True, **kwargs)


class BaiduPublicSearch(_HttpEvidenceAdapter):
    def __init__(
        self,
        *,
        url: str = "https://qianfan.baidubce.com/v2/ai_search/web_summary",
        **kwargs: Any,
    ) -> None:
        super().__init__(url=url, source="public-web", require_url=True, **kwargs)

    def search(self, query: str, *, top_k: int = 6) -> list[Evidence]:
        if not self.api_key:
            raise WorkflowConfigurationError("百度公网搜索缺少 PUBLIC_SEARCH_API_KEY。")
        try:
            body = _request_json(
                self.url,
                {
                    "messages": [{"role": "user", "content": query[:36]}],
                    "stream": False,
                    "resource_type_filter": [{"type": "web", "top_k": top_k}],
                },
                {
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {self.api_key}",
                    "X-Appbuilder-Authorization": f"Bearer {self.api_key}",
                },
                timeout_seconds=self.timeout_seconds,
                max_retries=self.max_retries,
            )
        except Exception as error:
            raise WorkflowConfigurationError(f"百度公网搜索请求失败：{error}") from error
        items = _response_items(body)
        references = body.get("references") if isinstance(body, Mapping) else None
        if isinstance(references, list) and references and not any(
            item.get("url") for item in items
        ):
            items = items + [
                item for item in references
                if isinstance(item, Mapping) and item.get("url")
            ]
        result: list[Evidence] = []
        for index, item in enumerate(items):
            content = item.get("content") or item.get("snippet") or item.get("text")
            url = item.get("url") or item.get("link") or item.get("source_url")
            if not isinstance(content, str) or not content.strip() or not re.match(r"^https?://", str(url or ""), re.I):
                continue
            result.append(Evidence(
                id=f"WEB-{index + 1}",
                title=str(item.get("title") or item.get("web_anchor") or f"百度搜索结果 {index + 1}"),
                content=re.sub(r"\s+", " ", content).strip(),
                url=str(url),
                source="public-web",
            ))
        return result[:top_k]


class UnavailablePublicSearch:
    def search(self, query: str, *, top_k: int = 6) -> list[Evidence]:
        return []


def _heuristic_intent(query: str) -> str:
    return "labor" if any(term in query for term in LABOR_TERMS) else "other"


def _evidence_only_answer(evidence: list[Evidence]) -> str:
    rows = []
    for item in evidence:
        locator = f" {item.locator}" if item.locator else ""
        link = f"（{item.url}）" if item.url else ""
        rows.append(f"- [{item.id}] {item.title}{locator}{link}：{item.content[:500]}")
    return "回答生成服务暂时不可用。以下仅列出已检索到的原始依据，未据此生成法律结论：\n\n" + "\n".join(rows)


@dataclass(slots=True)
class LegalWorkflow:
    llm: LlmPort
    knowledge_base: EvidencePort
    web_search: EvidencePort
    top_k: int = 6
    allow_web_fallback_on_kb_error: bool = True

    def consult(self, query: str, *, trace_id: str | None = None, allow_web_fallback_on_kb_error: bool | None = None) -> ConsultationResult:
        original = _clean_question(query)
        optimized = original
        fallback_reasons: list[str] = []
        warnings = [DISCLAIMER, URGENT_WARNING]
        try:
            optimized = _clean_question(self.llm.optimize_search_query(original))
        except Exception as error:
            fallback_reasons.append(f"outer_query_optimization:{error}")

        intent_source = "model"
        try:
            intent = self.llm.classify_labor_scope(original)
            if intent not in {"labor", "other"}:
                raise RuntimeError("invalid intent")
        except Exception as error:
            intent = _heuristic_intent(original)
            intent_source = "heuristic"
            fallback_reasons.append(f"intent_classification:{error}")

        route = "knowledge_base" if intent == "labor" else "public_web"
        knowledge_query: str | None = None
        evidence: list[Evidence] = []
        web_fallback = self.allow_web_fallback_on_kb_error if allow_web_fallback_on_kb_error is None else allow_web_fallback_on_kb_error

        if route == "knowledge_base":
            knowledge_query = optimized
            try:
                knowledge_query = _clean_question(self.llm.optimize_knowledge_query(original))
            except Exception as error:
                fallback_reasons.append(f"knowledge_query_optimization:{error}")
            try:
                evidence = self.knowledge_base.search(knowledge_query, top_k=self.top_k)
            except Exception as error:
                fallback_reasons.append(f"knowledge_base:{error}")
                if web_fallback:
                    route = "public_web"
                    try:
                        evidence = self.web_search.search(optimized, top_k=self.top_k)
                    except Exception as web_error:
                        fallback_reasons.append(f"public_search:{web_error}")
        else:
            try:
                evidence = self.web_search.search(optimized, top_k=self.top_k)
            except Exception as error:
                fallback_reasons.append(f"public_search:{error}")

        if any(item.source == "bundled-law-snapshot" for item in evidence):
            warnings.append(SNAPSHOT_WARNING)

        if not evidence:
            answer = (
                "当前劳动法知识库未检索到足以支持回答的内容。请补充劳动关系、合同、时间和争议行为等事实，或由专业人士核对。"
                if route == "knowledge_base"
                else "当前未检索到可核验的公网来源，无法可靠回答该问题。请配置公网搜索接口或补充更具体的信息。"
            )
        else:
            try:
                answer = self.llm.answer_from_knowledge(original, evidence) if route == "knowledge_base" else self.llm.answer_from_web(original, evidence)
                answer = _clean_question(answer)
            except Exception as error:
                fallback_reasons.append(f"answer_generation:{error}")
                answer = _evidence_only_answer(evidence)

        citations = [
            {"id": item.id, "title": item.title, "locator": item.locator, "url": item.url, "source": item.source}
            for item in evidence
        ]
        warnings = list(dict.fromkeys(warnings))
        return ConsultationResult(
            trace_id=trace_id or str(uuid4()),
            original_query=original,
            optimized_query=optimized,
            knowledge_query=knowledge_query,
            intent=intent,
            intent_source=intent_source,
            route=route,
            answer=answer,
            evidence=evidence,
            citations=citations,
            degraded=bool(fallback_reasons),
            fallback_reasons=fallback_reasons,
            warnings=warnings,
            outputs={"output1": answer if route == "knowledge_base" else None, "output2": answer if route == "public_web" else None},
        )


def create_workflow_from_env(env: Mapping[str, str] | None = None) -> LegalWorkflow:
    values = dict(os.environ if env is None else env)
    timeout_ms = _int_env(values.get("LEGAL_HTTP_TIMEOUT_MS"), 20_000, 1_000, 120_000)
    max_retries = _int_env(values.get("LEGAL_MAX_RETRIES"), 2, 0, 5)
    top_k = _int_env(values.get("LEGAL_TOP_K"), 6, 1, 20)
    llm = DeepSeekLlmAdapter(
        api_key=values.get("DEEPSEEK_API_KEY"),
        base_url=values.get("DEEPSEEK_BASE_URL", "https://api.deepseek.com"),
        model=values.get("DEEPSEEK_MODEL", "deepseek-v4-flash"),
        thinking=values.get("DEEPSEEK_THINKING", "disabled"),
        timeout_ms=timeout_ms,
        max_retries=max_retries,
    )
    knowledge_base: EvidencePort = (
        HttpKnowledgeBase(url=values["LEGAL_KB_URL"], api_key=values.get("LEGAL_KB_API_KEY"), timeout_ms=timeout_ms, max_retries=max_retries)
        if values.get("LEGAL_KB_URL")
        else LocalTextKnowledgeBase()
    )
    search_provider = values.get("PUBLIC_SEARCH_PROVIDER", "").strip().lower()
    public_search_url = values.get("PUBLIC_SEARCH_URL", "")
    if search_provider == "baidu" or re.search(r"qianfan\.baidubce\.com/v2/ai_search/(web_summary|web_search)", public_search_url, re.I):
        web_search: EvidencePort = BaiduPublicSearch(
            url=public_search_url or "https://qianfan.baidubce.com/v2/ai_search/web_summary",
            api_key=values.get("PUBLIC_SEARCH_API_KEY"),
            timeout_ms=timeout_ms,
            max_retries=max_retries,
        )
    elif public_search_url:
        web_search = HttpPublicSearch(
            url=public_search_url,
            api_key=values.get("PUBLIC_SEARCH_API_KEY"),
            timeout_ms=timeout_ms,
            max_retries=max_retries,
        )
    else:
        web_search = UnavailablePublicSearch()
    return LegalWorkflow(
        llm=llm,
        knowledge_base=knowledge_base,
        web_search=web_search,
        top_k=top_k,
        allow_web_fallback_on_kb_error=_bool_env(values.get("LEGAL_ALLOW_WEB_FALLBACK_ON_KB_ERROR"), True),
    )


def consult_legal_question(query: str, *, env: Mapping[str, str] | None = None) -> dict[str, Any]:
    return create_workflow_from_env(env).consult(query).to_dict()
