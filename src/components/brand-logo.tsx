import type { CSSProperties } from "react";

import { categoryAccent } from "@/lib/catalog";
import { BRAND_LOGOS } from "@/lib/logo-data";
import { resolveBrandSlug } from "@/lib/logos";

type BrandLogoProps = {
  title: string;
  url?: string | null;
  username?: string | null;
  category?: string;
  size?: "md" | "sm";
  className?: string;
};

const channel = (value: number): number => {
  const normalized = value / 255;
  return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
};

// 相对亮度：太深的品牌色（GitHub / X / PayPal 这类）直接上同色字会看不清，改用浅色字
const luminance = (hex: string): number => {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};

/**
 * 账号图标：能识别出品牌就显示该品牌的官方 Logo（单色矢量 + 品牌色玻璃底），
 * 认不出来才回退成首字母色块。
 */
export function BrandLogo({ title, url, username, category = "other", size = "md", className }: BrandLogoProps) {
  const slug = resolveBrandSlug({ title, url, username });
  const logo = slug ? BRAND_LOGOS[slug] : undefined;
  const classes = `avatar${size === "sm" ? " avatar-sm" : ""}${className ? ` ${className}` : ""}`;

  if (logo) {
    const ink = luminance(logo.color) < 0.095 ? "light" : "brand";
    return (
      <span
        className={`${classes} brand-tile`}
        data-brand={slug}
        data-ink={ink}
        style={{ "--brand": logo.color } as CSSProperties}
        title={logo.title}
      >
        <svg viewBox="0 0 24 24" role="img" aria-label={`${logo.title} 标志`} focusable="false">
          <path d={logo.path} fill="currentColor" />
        </svg>
      </span>
    );
  }

  const accent = categoryAccent(category);
  const letter = (title.trim().slice(0, 1) || "·").toUpperCase();
  return (
    <span className={classes} style={{ "--avatar-bg": `${accent}cc` } as CSSProperties} aria-hidden="true">
      {letter}
    </span>
  );
}

/** Keynest 自己的品牌标：渐变圆角方块 + 白色钥匙。侧栏、登录页与 favicon 共用同一套造型。 */
export function KeynestMark({ size = 34, className }: { size?: number; className?: string }) {
  return (
    <span className={`kn-mark${className ? ` ${className}` : ""}`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id="kn-mark-bg" x1="5" y1="2" x2="27" y2="30" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#a3b8ff" />
            <stop offset="0.5" stopColor="#5f7bf2" />
            <stop offset="1" stopColor="#3a51cf" />
          </linearGradient>
          <linearGradient id="kn-mark-gloss" x1="16" y1="1.5" x2="16" y2="16" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.32" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
        </defs>
        <rect x="1.5" y="1.5" width="29" height="29" rx="9" fill="url(#kn-mark-bg)" />
        <rect x="1.5" y="1.5" width="29" height="17" rx="9" fill="url(#kn-mark-gloss)" />
        <rect x="2" y="2" width="28" height="28" rx="8.5" fill="none" stroke="#ffffff" strokeOpacity="0.32" strokeWidth="1" />
        <g
          transform="translate(4.6 4.6) scale(0.95)"
          fill="none"
          stroke="#ffffff"
          strokeWidth="2.05"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z" />
          <circle cx="16.5" cy="7.5" r="1" fill="#ffffff" stroke="none" />
        </g>
      </svg>
    </span>
  );
}