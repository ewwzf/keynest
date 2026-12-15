import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "Keynest · 账号与密钥保险箱",
  description: "AI 账号、邮箱、云服务与各类密钥的集中管理，字段级加密，查阅留痕。"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <div className="aurora" aria-hidden="true" />
        {children}
      </body>
    </html>
  );
}