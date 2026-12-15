// 生成 src/lib/logo-data.ts：账号卡片 / 抽屉用的品牌 Logo 路径与品牌色。
// 数据来源：
//   1. Simple Icons（CC0-1.0）npm 包，主版本 15；少数在 v15 被移除的品牌从旧主版本（14/13/12）取
//   2. 个别 Simple Icons 从未收录的品牌（如 DeepSeek）从 SVGL（svgl.app）取单色 24×24 路径
// 只保留下面 COLORS 里列出的 slug，生成结果是纯数据、无运行时外部依赖。
// 重新生成：node scripts/fetch-logos.mjs（需要联网）

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "src", "lib", "logo-data.ts");

// slug -> 品牌主色（取自各品牌官方视觉规范）
const COLORS = {
  // AI
  openai: "#10A37F", anthropic: "#D97757", googlegemini: "#8E75B2", perplexity: "#1FB8CD", huggingface: "#FFD21E",
  ollama: "#111111", deepseek: "#4D6BFE", mistralai: "#FA520F", cursor: "#0B0B0B", githubcopilot: "#8957E5", openrouter: "#6467F2",
  // 邮箱
  gmail: "#EA4335", microsoftoutlook: "#0078D4", protonmail: "#6D4AFF", zoho: "#E42527", icloud: "#3693F3", yandexcloud: "#5282FF",
  // 云服务 / 基础设施
  cloudflare: "#F38020", amazonwebservices: "#FF9900", alibabacloud: "#FF6A00", googlecloud: "#4285F4", microsoftazure: "#0078D4",
  digitalocean: "#0080FF", heroku: "#430098", vercel: "#0B0B0B", netlify: "#00C7B7", supabase: "#3FCF8E", railway: "#4B5563",
  hetzner: "#D50C2D", vultr: "#007BFC",
  // 开发者
  github: "#181717", gitlab: "#FC6D26", bitbucket: "#0052CC", npm: "#CB3837", docker: "#2496ED", postgresql: "#4169E1",
  redis: "#FF4438", mongodb: "#47A248", mysql: "#4479A1", nginx: "#009639", stackoverflow: "#F58025", jetbrains: "#0B0B0B",
  bitwarden: "#175DDC", "1password": "#0572EC", figma: "#F24E1E", notion: "#0B0B0B",
  // 社交
  x: "#0B0B0B", discord: "#5865F2", telegram: "#26A5E4", slack: "#4A154B", wechat: "#07C160", sinaweibo: "#E6162D",
  reddit: "#FF4500", youtube: "#FF0000", instagram: "#E4405F", facebook: "#0866FF", tiktok: "#0B0B0B", linkedin: "#0A66C2", whatsapp: "#25D366",
  // 支付
  stripe: "#635BFF", paypal: "#003087", visa: "#1A1F71", mastercard: "#EB001B", alipay: "#1677FF", coinbase: "#0052FF", binance: "#F0B90B",
  // 系统 / 其他
  linux: "#FCC624", ubuntu: "#E95420", debian: "#A80030", centos: "#262577", apple: "#0B0B0B", google: "#4285F4",
  microsoft: "#0078D4", dropbox: "#0061FF", zoom: "#0B5CFF"
};

// 这些 slug 在 Simple Icons 15 里已被移除，去旧主版本取
const LEGACY_SOURCES = {
  amazonwebservices: "14",
  sinaweibo: "14",
  yandexcloud: "14",
  icloud: "14",
  oracle: "13",
  linkedin: "13",
  microsoftoutlook: "12",
  microsoftazure: "12",
  microsoft: "12"
};

// Simple Icons 从未收录的品牌：SVGL 单色 24×24 图
const SVGL_SOURCES = {
  deepseek: { title: "DeepSeek", url: "https://svgl.app/library/deepseek.svg" }
};

const fetchText = async (url) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.text();
};

const extractSimpleIcon = (svg) => {
  const pathMatch = svg.match(/<path[^>]*\sd="([^"]+)"/);
  const titleMatch = svg.match(/<title>([^<]+)<\/title>/);
  if (!pathMatch) throw new Error("no path in svg");
  return { title: titleMatch?.[1] ?? "", path: pathMatch[1] };
};

const main = async () => {
  // 1) Simple Icons 15 全量索引（CJS 模块，直接执行拿 exports）
  const indexSource = await fetchText("https://cdn.jsdelivr.net/npm/simple-icons@15/index.js");
  const mod = { exports: {} };
  new Function("module", "exports", indexSource)(mod, mod.exports);
  const bySlug = new Map(Object.values(mod.exports).map((item) => [item.slug, item]));

  const picked = {};
  const missing = [];

  for (const slug of Object.keys(COLORS)) {
    const item = bySlug.get(slug);
    if (item) {
      picked[slug] = { title: item.title, color: COLORS[slug], path: item.path };
      continue;
    }
    if (LEGACY_SOURCES[slug]) {
      try {
        const svg = await fetchText(`https://cdn.jsdelivr.net/npm/simple-icons@${LEGACY_SOURCES[slug]}/icons/${slug}.svg`);
        const legacy = extractSimpleIcon(svg);
        picked[slug] = { title: legacy.title || slug, color: COLORS[slug], path: legacy.path };
        continue;
      } catch (error) {
        console.warn(`legacy fetch failed: ${slug} (${error.message})`);
      }
    }
    if (SVGL_SOURCES[slug]) {
      try {
        const svg = await fetchText(SVGL_SOURCES[slug].url);
        const single = extractSimpleIcon(svg);
        picked[slug] = { title: SVGL_SOURCES[slug].title, color: COLORS[slug], path: single.path };
        continue;
      } catch (error) {
        console.warn(`svgl fetch failed: ${slug} (${error.message})`);
      }
    }
    missing.push(slug);
  }

  const slugs = Object.keys(picked).sort();
  const lines = [
    "// 自动生成，请勿手改：运行 node scripts/fetch-logos.mjs 重新生成。",
    "// 图标路径来自 Simple Icons（CC0-1.0，v15 为主，少数来自 v14/13/12 旧版）与 SVGL（DeepSeek）；",
    "// 品牌名称与标志是各自所有者的商标，这里仅用于识别对应服务。",
    "",
    "export type BrandLogoData = { title: string; color: string; path: string };",
    "",
    "export const BRAND_LOGOS: Record<string, BrandLogoData> = {"
  ];
  for (const slug of slugs) {
    const item = picked[slug];
    lines.push(`  ${JSON.stringify(slug)}: { title: ${JSON.stringify(item.title)}, color: ${JSON.stringify(item.color)}, path: ${JSON.stringify(item.path)} },`);
  }
  lines.push("};", "");
  fs.writeFileSync(OUT, lines.join("\n"), "utf8");
  console.log(`wrote ${slugs.length} logos -> ${path.relative(ROOT, OUT)} (${fs.statSync(OUT).size} bytes)`);
  if (missing.length > 0) console.log("still missing:", missing.join(", "));
};

await main();