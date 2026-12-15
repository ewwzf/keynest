// 账号 → 品牌 Logo 的匹配规则。纯函数、无副作用，客户端组件直接调用。
// 数据（路径与品牌色）在 logo-data.ts，由 scripts/fetch-logos.mjs 生成。

import { BRAND_LOGOS } from "./logo-data";

export type LogoQuery = {
  title?: string | null;
  url?: string | null;
  username?: string | null;
};

// 域名后缀 → slug。顺序即优先级：越具体的域名越靠前（mail.google.com 要先于 google.com）。
const HOST_RULES: [string, string][] = [
  ["chatgpt.com", "openai"],
  ["openai.com", "openai"],
  ["claude.ai", "anthropic"],
  ["anthropic.com", "anthropic"],
  ["gemini.google.com", "googlegemini"],
  ["aistudio.google.com", "googlegemini"],
  ["makersuite.google.com", "googlegemini"],
  ["bard.google.com", "googlegemini"],
  ["perplexity.ai", "perplexity"],
  ["huggingface.co", "huggingface"],
  ["ollama.com", "ollama"],
  ["deepseek.com", "deepseek"],
  ["mistral.ai", "mistralai"],
  ["cursor.com", "cursor"],
  ["cursor.sh", "cursor"],
  ["openrouter.ai", "openrouter"],
  ["mail.google.com", "gmail"],
  ["gmail.com", "gmail"],
  ["outlook.live.com", "microsoftoutlook"],
  ["outlook.office.com", "microsoftoutlook"],
  ["outlook.office365.com", "microsoftoutlook"],
  ["outlook.com", "microsoftoutlook"],
  ["hotmail.com", "microsoftoutlook"],
  ["live.com", "microsoftoutlook"],
  ["proton.me", "protonmail"],
  ["protonmail.com", "protonmail"],
  ["zoho.com", "zoho"],
  ["zohomail.com", "zoho"],
  ["icloud.com", "icloud"],
  ["console.cloud.google.com", "googlecloud"],
  ["cloud.google.com", "googlecloud"],
  ["portal.azure.com", "microsoftazure"],
  ["azure.com", "microsoftazure"],
  ["console.aws.amazon.com", "amazonwebservices"],
  ["aws.amazon.com", "amazonwebservices"],
  ["signin.aws.amazon.com", "amazonwebservices"],
  ["awsapps.com", "amazonwebservices"],
  ["aliyun.com", "alibabacloud"],
  ["alibabacloud.com", "alibabacloud"],
  ["cloudflare.com", "cloudflare"],
  ["cloudflareworkers.com", "cloudflare"],
  ["digitalocean.com", "digitalocean"],
  ["heroku.com", "heroku"],
  ["vercel.com", "vercel"],
  ["netlify.app", "netlify"],
  ["netlify.com", "netlify"],
  ["supabase.com", "supabase"],
  ["supabase.co", "supabase"],
  ["railway.app", "railway"],
  ["railway.com", "railway"],
  ["hetzner.com", "hetzner"],
  ["hetzner.cloud", "hetzner"],
  ["vultr.com", "vultr"],
  ["yandex.cloud", "yandexcloud"],
  ["github.com", "github"],
  ["gitlab.com", "gitlab"],
  ["bitbucket.org", "bitbucket"],
  ["npmjs.com", "npm"],
  ["npmjs.org", "npm"],
  ["hub.docker.com", "docker"],
  ["docker.com", "docker"],
  ["postgresql.org", "postgresql"],
  ["redis.io", "redis"],
  ["mongodb.com", "mongodb"],
  ["mysql.com", "mysql"],
  ["nginx.org", "nginx"],
  ["nginx.com", "nginx"],
  ["stackoverflow.com", "stackoverflow"],
  ["jetbrains.com", "jetbrains"],
  ["bitwarden.com", "bitwarden"],
  ["1password.com", "1password"],
  ["figma.com", "figma"],
  ["notion.so", "notion"],
  ["notion.com", "notion"],
  ["x.com", "x"],
  ["twitter.com", "x"],
  ["discord.com", "discord"],
  ["discord.gg", "discord"],
  ["telegram.org", "telegram"],
  ["t.me", "telegram"],
  ["slack.com", "slack"],
  ["weixin.qq.com", "wechat"],
  ["wechat.com", "wechat"],
  ["weibo.com", "sinaweibo"],
  ["reddit.com", "reddit"],
  ["youtube.com", "youtube"],
  ["instagram.com", "instagram"],
  ["facebook.com", "facebook"],
  ["tiktok.com", "tiktok"],
  ["linkedin.com", "linkedin"],
  ["whatsapp.com", "whatsapp"],
  ["stripe.com", "stripe"],
  ["paypal.com", "paypal"],
  ["visa.com", "visa"],
  ["mastercard.com", "mastercard"],
  ["alipay.com", "alipay"],
  ["coinbase.com", "coinbase"],
  ["binance.com", "binance"],
  ["ubuntu.com", "ubuntu"],
  ["debian.org", "debian"],
  ["centos.org", "centos"],
  ["kernel.org", "linux"],
  ["apple.com", "apple"],
  ["dropbox.com", "dropbox"],
  ["zoom.us", "zoom"],
  ["microsoft.com", "microsoft"],
  ["google.com", "google"]
];

// 标题 / 备注关键词 → slug。越具体的规则越靠前（githubcopilot 必须早于 github，outlook 早于 microsoft）。
const TITLE_RULES: [RegExp, string][] = [
  [/openai|chatgpt|\bgpt\b|\bgpt[-_\s]?\d|sora\b|codex\b|dall[·\s-]?e/i, "openai"],
  [/claude|anthropic/i, "anthropic"],
  [/gemini|\bbard\b|google\s*ai|谷歌\s*ai/i, "googlegemini"],
  [/perplexity|困惑/i, "perplexity"],
  [/hugging\s*face|huggingface/i, "huggingface"],
  [/ollama/i, "ollama"],
  [/deepseek|深度求索/i, "deepseek"],
  [/mistral/i, "mistralai"],
  [/openrouter/i, "openrouter"],
  [/copilot/i, "githubcopilot"],
  [/\bcursor\b/i, "cursor"],
  [/gmail|google\s*mail|谷歌邮箱/i, "gmail"],
  [/outlook|hotmail|office\s*365|微软邮箱/i, "microsoftoutlook"],
  [/proton\s*mail|protonmail|\bproton\b/i, "protonmail"],
  [/zoho/i, "zoho"],
  [/icloud|apple\s*mail/i, "icloud"],
  [/阿里云|aliyun|alibaba\s*cloud|alibabacloud/i, "alibabacloud"],
  [/\baws\b|amazon\s*web|亚马逊云/i, "amazonwebservices"],
  [/azure|微软云/i, "microsoftazure"],
  [/google\s*cloud|\bgcp\b|谷歌云/i, "googlecloud"],
  [/cloudflare/i, "cloudflare"],
  [/digital\s*ocean/i, "digitalocean"],
  [/heroku/i, "heroku"],
  [/vercel/i, "vercel"],
  [/netlify/i, "netlify"],
  [/supabase/i, "supabase"],
  [/railway/i, "railway"],
  [/hetzner/i, "hetzner"],
  [/vultr/i, "vultr"],
  [/yandex\s*cloud/i, "yandexcloud"],
  [/gitlab/i, "gitlab"],
  [/bitbucket/i, "bitbucket"],
  [/github/i, "github"],
  [/\bnpm\b|npmjs/i, "npm"],
  [/docker/i, "docker"],
  [/postgres/i, "postgresql"],
  [/\bredis\b/i, "redis"],
  [/mongo/i, "mongodb"],
  [/mysql/i, "mysql"],
  [/nginx/i, "nginx"],
  [/stack\s*overflow/i, "stackoverflow"],
  [/jetbrains|intellij|webstorm|pycharm|goland/i, "jetbrains"],
  [/bitwarden/i, "bitwarden"],
  [/1password/i, "1password"],
  [/figma/i, "figma"],
  [/\bnotion\b/i, "notion"],
  [/discord/i, "discord"],
  [/telegram|电报/i, "telegram"],
  [/\bslack\b/i, "slack"],
  [/wechat|微信/i, "wechat"],
  [/weibo|微博/i, "sinaweibo"],
  [/reddit/i, "reddit"],
  [/youtube|油管/i, "youtube"],
  [/instagram/i, "instagram"],
  [/facebook/i, "facebook"],
  [/tiktok|抖音|douyin/i, "tiktok"],
  [/linkedin|领英/i, "linkedin"],
  [/whatsapp/i, "whatsapp"],
  [/(^|[^a-z])x([^a-z]|$)|twitter/i, "x"],
  [/stripe/i, "stripe"],
  [/paypal/i, "paypal"],
  [/\bvisa\b/i, "visa"],
  [/master\s*card/i, "mastercard"],
  [/alipay|支付宝/i, "alipay"],
  [/coinbase/i, "coinbase"],
  [/binance|币安/i, "binance"],
  [/ubuntu/i, "ubuntu"],
  [/debian/i, "debian"],
  [/centos/i, "centos"],
  [/linux/i, "linux"],
  [/\bapple\b|苹果/i, "apple"],
  [/microsoft|微软/i, "microsoft"],
  [/\bgoogle\b|谷歌/i, "google"],
  [/dropbox/i, "dropbox"],
  [/\bzoom\b/i, "zoom"]
];

const hasLogo = (slug: string): boolean => Object.prototype.hasOwnProperty.call(BRAND_LOGOS, slug);

const matchHost = (raw: string): string | null => {
  let host = raw.trim().toLowerCase();
  if (!host) return null;
  // 允许直接传域名（username 里是邮箱时取 @ 后半段）
  const at = host.lastIndexOf("@");
  if (at >= 0) host = host.slice(at + 1);
  try {
    if (host.includes("://")) host = new URL(host).hostname;
  } catch {
    return null;
  }
  host = host.replace(/^www\./, "").replace(/:\d+$/, "");
  if (!host.includes(".")) return null;
  for (const [suffix, slug] of HOST_RULES) {
    if ((host === suffix || host.endsWith(`.${suffix}`)) && hasLogo(slug)) return slug;
  }
  return null;
};

const matchTitle = (text: string): string | null => {
  if (!text) return null;
  for (const [pattern, slug] of TITLE_RULES) {
    if (pattern.test(text) && hasLogo(slug)) return slug;
  }
  return null;
};

/** 依次用网址域名、标题、账号里的邮箱域名去匹配品牌；匹配不到返回 null（渲染时回退成首字母头像）。 */
export const resolveBrandSlug = ({ title, url, username }: LogoQuery): string | null => {
  const fromUrl = url ? matchHost(url) : null;
  if (fromUrl) return fromUrl;
  const fromTitle = title ? matchTitle(title) : null;
  if (fromTitle) return fromTitle;
  const fromUsername = username && username.includes("@") ? matchHost(username) : null;
  if (fromUsername) return fromUsername;
  return null;
};