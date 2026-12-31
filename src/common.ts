import type {
  ActionItem,
  ComicInfoPageAction,
  ComicListItem,
  ImageItem,
  MetadataListItem,
  StringMap,
} from "breeze-plugin-kit";
import { pluginConfig } from "breeze-plugin-kit";

// 包子漫畫（正牌系統）：www.baozimh.com 對機房 IP 上 Gatekeeper 挑戰，
// 鏡像 www.twbzmg.com / www.twmanga.com 同一套系統且可直接存取，預設走鏡像，
// 設定裡可切換域名。列表／搜尋／詳情／閱讀皆為 SSR HTML 解析。
export const PLUGIN_ID = "2ea9c928-4965-4b95-a896-97ea9dc48afe";
export const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

export const DOMAINS: Record<string, string> = {
  twbzmg: "https://www.twbzmg.com",
  twmanga: "https://www.twmanga.com",
  baozimh: "https://www.baozimh.com",
};

export async function loadSiteKey(): Promise<string> {
  try {
    const raw = await pluginConfig.load("site.domain", "");
    if (!raw) return "twbzmg";
    // load 回傳 {ok, value} 信封；舊版存的是 {value: "..."} 物件，兩種都解。
    let value: unknown = JSON.parse(raw).value;
    if (value && typeof value === "object") {
      value = (value as Record<string, unknown>).value;
    }
    const key = String(value ?? "");
    return key === "org" || DOMAINS[key] ? key : "twbzmg";
  } catch {
    return "twbzmg";
  }
}

export async function loadSiteBase(): Promise<string> {
  return DOMAINS[await loadSiteKey()] ?? DOMAINS.twbzmg;
}

// ---------------------------------------------------------------------------
// 列表來源與篩選
// ---------------------------------------------------------------------------

export const REGIONS = [
  { id: "cn", title: "國漫" },
  { id: "kr", title: "韓漫" },
  { id: "jp", title: "日漫" },
  { id: "en", title: "歐美" },
];

export const TYPES = [
  ["lianai", "戀愛"],
  ["chunai", "純愛"],
  ["gufeng", "古風"],
  ["yineng", "異能"],
  ["xuanyi", "懸疑"],
  ["juqing", "劇情"],
  ["kehuan", "科幻"],
  ["qihuan", "奇幻"],
  ["xuanhuan", "玄幻"],
  ["chuanyue", "穿越"],
  ["mouxian", "冒險"],
  ["tuili", "推理"],
  ["wuxia", "武俠"],
  ["gedou", "格鬥"],
  ["zhanzheng", "戰爭"],
  ["rexie", "熱血"],
  ["gaoxiao", "搞笑"],
  ["danuzhu", "大女主"],
  ["dushi", "都市"],
  ["zongcai", "總裁"],
  ["hougong", "後宮"],
  ["richang", "日常"],
  ["hanman", "韓漫"],
  ["shaonian", "少年"],
  ["qita", "其它"],
].map(([id, title]) => ({ id, title }));

export const STATES = [
  { id: "serial", title: "連載中" },
  { id: "pub", title: "已完結" },
];

/** 入口 source → 初始篩選。new 為最新上架專頁（無分頁）。 */
export function sourceDefaults(source: string): Record<string, string> {
  if (REGIONS.some((r) => r.id === source)) return { region: source };
  if (STATES.some((s) => s.id === source)) return { state: source };
  return {};
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

export async function fetchText(base: string, path: string): Promise<string> {
  const url = path.startsWith("http") ? path : `${base}${path}`;
  const res = await fetch(url, {
    redirect: "follow",
    headers: { "user-agent": USER_AGENT, referer: `${base}/` },
  });
  if (!res.ok) throw new Error(`請求失敗 HTTP ${res.status}：${url}`);
  return await res.text();
}

// ---------------------------------------------------------------------------
// HTML 解析
// ---------------------------------------------------------------------------

export type CardItem = {
  slug: string;
  title: string;
  cover: string;
  author: string;
  tabs: string[];
};

export function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

export function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

export function parseCards(html: string): CardItem[] {
  const out: CardItem[] = [];
  const seen = new Set<string>();
  const re =
    /<a href="\/comic\/([A-Za-z0-9_-]+)" title="([^"]*)"[^>]*class="comics-card__poster[^"]*">([\s\S]*?)<\/a>\s*<a href="\/comic\/\1"[^>]*class="comics-card__info">([\s\S]*?)<\/a>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const slug = m[1];
    if (seen.has(slug)) continue;
    const title = decodeEntities(m[2]).trim();
    if (!title) continue;
    const coverMatch = m[3].match(/<amp-img[^>]+src="([^"]+)"/);
    const tabs = [...m[3].matchAll(/<span class="tab[^"]*">([\s\S]*?)<\/span>/g)].map((t) =>
      stripTags(t[1]),
    );
    const authorMatch = m[4].match(/<small class="tags[^"]*">([\s\S]*?)<\/small>/);
    seen.add(slug);
    out.push({
      slug,
      title,
      cover: coverMatch ? decodeEntities(coverMatch[1]) : "",
      author: authorMatch ? stripTags(authorMatch[1]) : "",
      tabs: tabs.filter(Boolean),
    });
  }
  return out;
}

/** /classify 分頁最大頁碼（href 含 page=）。 */
export function parseClassifyMaxPage(html: string): number {
  let max = 1;
  const re = /href="\/classify\?[^"]*page=(\d+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    max = Math.max(max, Number.parseInt(m[1], 10));
  }
  return max;
}

export type ChapterRef = {
  section: number;
  chapter: number;
  name: string;
};

export type DetailMeta = {
  canonicalSlug: string;
  title: string;
  author: string;
  categories: string[];
  status: string;
  cover: string;
  description: string;
  chapters: ChapterRef[];
};

function metaContent(html: string, property: string): string {
  const m = html.match(new RegExp(`property="${property}" content="([^"]*)"`));
  return m ? decodeEntities(m[1]).trim() : "";
}

export function parseDetailHtml(html: string, slug: string): DetailMeta {
  const title =
    metaContent(html, "og:novel:book_name") ||
    metaContent(html, "og:title").replace(/\s*-\s*包子漫畫$/, "").trim() ||
    slug;
  const author = metaContent(html, "og:novel:author");
  const categories = metaContent(html, "og:novel:category")
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const status = metaContent(html, "og:novel:status");
  const cover = metaContent(html, "og:image");
  let description = "";
  const ldMatch = html.match(/"@type":"ComicSeries"[\s\S]*?"description":"((?:[^"\\]|\\.)*)"/);
  if (ldMatch) {
    try {
      description = JSON.parse(`"${ldMatch[1]}"`) as string;
    } catch {
      description = ldMatch[1];
    }
  }
  if (!description) {
    const descMatch = html.match(/name="description" content="([^"]*)"/);
    description = descMatch ? decodeEntities(descMatch[1]).trim() : "";
  }

  // 章節：/user/page_direct?comic_id={canonical}&section_slot={s}&chapter_slot={c}
  // 最新章節與章節目錄會重複，依 (section, chapter) 去重後排序。
  const byKey = new Map<string, ChapterRef>();
  let canonicalSlug = slug;
  const re =
    /page_direct\?comic_id=([^&"]+)&amp;section_slot=(\d+)&amp;chapter_slot=(\d+)"[^>]*>[\s\S]*?<span[^>]*>([^<]+)<\/span>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    canonicalSlug = decodeEntities(m[1]);
    const section = Number.parseInt(m[2], 10);
    const chapter = Number.parseInt(m[3], 10);
    const key = `${section}_${chapter}`;
    const name = stripTags(m[4]);
    const existing = byKey.get(key);
    // 同章節可能先出現書名／推薦連結，優先保留像章節名的名稱（含數字或話/章）。
    const looksLikeChapter = (s: string) => /\d/.test(s) || /[話话章]/.test(s);
    if (
      !existing ||
      (existing.name === title && name !== title) ||
      (!looksLikeChapter(existing.name) && looksLikeChapter(name))
    ) {
      byKey.set(key, { section, chapter, name });
    }
  }
  const chapters = [...byKey.values()].sort(
    (a, b) => a.section - b.section || a.chapter - b.chapter,
  );
  return { canonicalSlug, title, author, categories, status, cover, description, chapters };
}

/** 閱讀頁圖片：amp-img 的 scomic 直連。 */
export function parseReaderImages(html: string): string[] {
  const urls: string[] = [];
  const seen = new Set<string>();
  const re = /<amp-img[^>]+src="([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const url = decodeEntities(m[1]);
    if (!url.includes("/scomic/")) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    urls.push(url);
  }
  return urls;
}

// ---------------------------------------------------------------------------
// 宿主物件小工具
// ---------------------------------------------------------------------------

export function toStringMap(value: unknown): StringMap {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

export function createActionItem(
  name: string,
  onTap: ComicInfoPageAction | null = null,
): ActionItem {
  return { name, onTap, extern: {} };
}

export function createImage(id: string, url: string, name = "cover"): ImageItem {
  return {
    id,
    url,
    name,
    path: url ? url.split("/")[url.split("/").length - 1] || url : "",
    extern: {},
  };
}

export function createMetadataActionList(
  type: string,
  name: string,
  values: string[],
): MetadataListItem {
  return { type, name, value: values.map((v) => createActionItem(v)) };
}

export function toComicItem(card: CardItem): ComicListItem {
  return {
    source: PLUGIN_ID,
    id: card.slug,
    title: card.title,
    subtitle: card.author,
    finished: false,
    likesCount: 0,
    viewsCount: 0,
    updatedAt: "",
    cover: createImage(card.slug, card.cover),
    metadata: [
      createMetadataActionList("author", "作者", card.author ? [card.author] : []),
      createMetadataActionList("tags", "標籤", card.tabs),
    ],
    raw: { slug: card.slug },
    extern: {},
  } satisfies ComicListItem;
}
