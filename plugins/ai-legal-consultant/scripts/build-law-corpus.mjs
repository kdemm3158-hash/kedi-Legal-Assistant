import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const projectRoot = path.resolve(pluginRoot, "..", "..");
const inputs = [
  { file: "劳动法.txt", title: "中华人民共和国劳动法" },
  { file: "劳动合同法.txt", title: "中华人民共和国劳动合同法" },
];

function parseArticles(text, title) {
  const normalized = text.replaceAll("\r\n", "\n");
  const pattern = /(第[零〇一二三四五六七八九十百千万两0-9]+条)[\s　]+/g;
  const matches = [...normalized.matchAll(pattern)];
  return matches.map((match, index) => {
    const start = match.index ?? 0;
    const end = matches[index + 1]?.index ?? normalized.length;
    const content = normalized.slice(start, end).replace(/\s+/g, " ").trim();
    return {
      id: `${title === "中华人民共和国劳动法" ? "LABOR" : "CONTRACT"}-${index + 1}`,
      title,
      locator: match[1],
      content,
      source: "bundled-law-snapshot",
      url: null,
    };
  });
}

const corpus = [];
for (const input of inputs) {
  const text = await readFile(path.join(projectRoot, "public", input.file), "utf8");
  corpus.push(...parseArticles(text, input.title));
}

const target = path.join(pluginRoot, "config", "law-corpus.json");
await writeFile(target, `${JSON.stringify(corpus, null, 2)}\n`, "utf8");
console.log(`Generated ${corpus.length} law articles at ${target}`);
