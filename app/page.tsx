"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import styles from "./page.module.css";

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
};

type QueryResponse = {
  answer?: string;
  threadId?: string;
  error?: string;
};

const EXAMPLES = [
  "劳动法规定每天最多工作多长时间？",
  "法定节假日加班工资如何计算？",
  "什么情况下可以解除劳动合同？",
];

const LIST_ITEM_PATTERN = /^((?:\d+|[一二三四五六七八九十]+)[.、]|[（(](?:\d+|[一二三四五六七八九十]+)[）)])\s*(.*)$/;

function formatInline(text: string) {
  return text.split(/(\*\*.+?\*\*|【.+?】)/g).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={`${part}-${index}`}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("【") && part.endsWith("】")) {
      return <span className={styles.answerCitation} key={`${part}-${index}`}>{part}</span>;
    }
    return part;
  });
}

function FormattedAnswer({ content }: { content: string }) {
  const normalized = content
    .replace(/\r\n?/g, "\n")
    .replace(/([^\n])(?=#{1,6}\s)/g, "$1\n")
    .replace(/([。！？；])\s*(?=【[^】]+】)/g, "$1\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const lines = normalized.split("\n");

  return (
    <div className={styles.answerContent}>
      {lines.map((rawLine, index) => {
        const line = rawLine.trim();
        if (!line) return <div className={styles.answerSpacer} key={`space-${index}`} />;

        const heading = line.match(/^(#{1,6})\s+(.+)$/);
        if (heading) {
          return <h3 className={styles.answerHeading} key={`heading-${index}`}>{formatInline(heading[2])}</h3>;
        }

        const listItem = line.match(LIST_ITEM_PATTERN);
        if (listItem) {
          return (
            <div className={styles.answerListItem} key={`list-${index}`}>
              <span className={styles.answerMarker}>{listItem[1]}</span>
              <p>{formatInline(listItem[2])}</p>
            </div>
          );
        }

        if (/^[-*•]\s+/.test(line)) {
          return (
            <div className={styles.answerListItem} key={`bullet-${index}`}>
              <span className={styles.answerMarker}>•</span>
              <p>{formatInline(line.replace(/^[-*•]\s+/, ""))}</p>
            </div>
          );
        }

        if (line.startsWith(">")) {
          return <blockquote className={styles.answerQuote} key={`quote-${index}`}>{formatInline(line.replace(/^>\s?/, ""))}</blockquote>;
        }

        if (/^[^，。！？；]{2,12}[：:]$/.test(line)) {
          return <h3 className={styles.answerHeading} key={`label-${index}`}>{formatInline(line)}</h3>;
        }

        return <p className={styles.answerParagraph} key={`paragraph-${index}`}>{formatInline(line)}</p>;
      })}
    </div>
  );
}

export default function Home() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const threadIdRef = useRef("");
  const openIdRef = useRef("");

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  async function ask(value: string) {
    const trimmed = value.trim();
    if (!trimmed || loading) return;

    if (!openIdRef.current) {
      openIdRef.current = `web_${crypto.randomUUID().replaceAll("-", "")}`;
    }

    setMessages((current) => [
      ...current,
      { id: crypto.randomUUID(), role: "user", content: trimmed },
    ]);
    setQuestion("");
    setLoading(true);

    try {
      const response = await fetch("/api/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: trimmed,
          openId: openIdRef.current,
          threadId: threadIdRef.current || undefined,
        }),
      });
      const responseBody = await response.text();
      let data: QueryResponse = {};
      try {
        data = responseBody ? (JSON.parse(responseBody) as QueryResponse) : {};
      } catch {
        data = {};
      }

      if (!response.ok || !data.answer) {
        throw new Error(data.error || "回答生成失败");
      }
      if (data.threadId) threadIdRef.current = data.threadId;

      setMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: data.answer ?? "",
        },
      ]);
    } catch {
      setMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content: "外部知识库暂时无法返回回答，请稍后重新尝试。",
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void ask(question);
  }

  return (
    <main className={styles.shell}>
      <aside className={styles.sidebar}>
        <div className={styles.brand}>
          <span className={styles.brandMark}>法</span>
          <div><strong>法律法规智询</strong><span>证据型法律助手</span></div>
        </div>
        <div className={styles.knowledgeCard}>
          <div className={styles.fileIcon}>AI</div>
          <div><strong>法律检索工作流</strong><span>知识库 + 公网分流</span></div>
          <span className={styles.statusDot} aria-label="已启用证据检索" />
        </div>
        <div className={styles.indexStatus}>
          <span className={styles.readyDot} />
          已启用证据检索
        </div>
        <div className={styles.sidebarNote}>
          <span>知识范围</span>
          <p>劳动法,劳动合同法问题优先使用知识库；其他问题仅根据已配置的公网来源回答。</p>
        </div>
      </aside>

      <section className={styles.main}>
        <header className={styles.header}>
          <div><p>AI KNOWLEDGE SEARCH</p><h1>法律法规智能查询</h1></div>
          <span className={styles.badge}>证据工作流</span>
        </header>

        <div className={styles.conversation}>
          {messages.length === 0 ? (
            <div className={styles.emptyState}>
              <div className={styles.seal}>法</div>
              <p className={styles.eyebrow}>WORKFLOW GROUNDED</p>
              <h2>聚焦法律法规,提供清晰指引</h2>
              <p className={styles.lead}>
                输入劳动关系、工时、工资或合同相关问题，由工作流优化查询、识别范围并检索证据。
              </p>
              <div className={styles.examples}>
                {EXAMPLES.map((example) => (
                  <button key={example} type="button" onClick={() => void ask(example)} disabled={loading}>
                    <span>{example}</span><span aria-hidden>↗</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className={styles.messages}>
              {messages.map((message) => (
                <article key={message.id} className={message.role === "user" ? styles.userMessage : styles.assistantMessage}>
                  <span className={styles.role}>{message.role === "user" ? "你" : "法务助手"}</span>
                  {message.role === "assistant"
                    ? <FormattedAnswer content={message.content} />
                    : <p>{message.content}</p>}
                </article>
              ))}
              {loading && (
                <article className={styles.assistantMessage}>
                  <span className={styles.role}>法务助手</span>
                  <div className={styles.thinking}><i /><i /><i />正在优化问题并检索证据</div>
                </article>
              )}
              <div ref={endRef} />
            </div>
          )}
        </div>

        <div className={styles.composerWrap}>
          <form className={styles.composer} onSubmit={submit}>
            <textarea
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder="例如：法定节假日加班工资如何计算？"
              rows={1}
              disabled={loading}
              aria-label="输入劳动法问题"
            />
            <button type="submit" disabled={!question.trim() || loading} aria-label="发送问题">↑</button>
          </form>
          <p>回答仅供法律信息参考，不构成正式法律意见。</p>
        </div>
      </section>
    </main>
  );
}
