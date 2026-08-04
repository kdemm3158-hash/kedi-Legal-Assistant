import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI法律咨询智能助手",
  description: "基于 DeepSeek、劳动法,劳动合同法知识库和可配置公网搜索的证据型法律查询助手",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
