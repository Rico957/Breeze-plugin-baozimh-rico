import type {
  ChapterContentContract,
  ChapterPage,
  ChapterSummary,
  ComicDetailContract,
  ComicListItem,
  ComicPagedListContract,
  CreatorPageAction,
  ReadSnapshotContract,
  SearchResultContract,
  StringMap,
} from "breeze-plugin-kit";
import {
  PLUGIN_ID,
  USER_AGENT,
  createActionItem,
  createImage,
  createMetadataActionList,
  decodeEntities,
  stripTags,
} from "./common";

// baozimh.org 備用站（與正牌 baozimh.com 不同系統）：
// 列表／搜尋／詳情走 HTML，章節走 v2.apikk.top API，圖片走 6wm.top CDN。
const ORG_BASE = "https://baozimh.org";
const ORG_API = "https://v2.apikk.top";

async function orgFetchText(url: string): Promise<string> {
  const res = await fetch(url, {
    redirect: "follow",
    headers: { "user-agent": USER_AGENT, referer: `${ORG_BASE}/` },
  });
  if (!res.ok) throw new Error(`請求失敗 HTTP ${res.status}：${url}`);
  return await res.text();
}

type OrgCard = { slug: string; title: string; cover: string };

function parseOrgCards(html: string): OrgCard[] {
  const out: OrgCard[] = [];
  const seen = new Set<string>();
  const re = /<a href="\/manga\/([A-Za-z0-9_.-]+)"[^>]*>([\s\S]*?)<\/a>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const slug = m[1];
    if (seen.has(slug)) continue;
    const titleMatch = m[2].match(/<h3 class="cardtitle"[^>]*>([\s\S]*?)<\/h3>/);
    const title = titleMatch ? stripTags(titleMatch[1]) : "";
    if (!title) continue;
    const coverMatch = m[2].match(/<img[^>]+src="([^"]+)"/);
    seen.add(slug);
    out.push({ slug, title, cover: coverMatch ? decodeEntities(coverMatch[1]) : "" });
  }
  return out;
}

function toOrgComicItem(card: OrgCard): ComicListItem {
  return {
    source: PLUGIN_ID,
    id: card.slug,
    title: card.title,
    subtitle: "",
    finished: false,
    likesCount: 0,
    viewsCount: 0,
    updatedAt: "",
    cover: createImage(card.slug, card.cover),
    metadata: [],
    raw: { slug: card.slug },
    extern: {},
  } satisfies ComicListItem;
}

function orgListPath(extern: StringMap): string {
  const region = String(extern.region ?? "");
  const regionMap: Record<string, string> = {
    cn: "/manga-genre/cn",
    kr: "/manga-genre/kr",
    jp: "/manga-genre/jp",
    en: "/manga-genre/ou-mei",
  };
  if (region && regionMap[region]) return regionMap[region];
  const source = String(extern.source ?? "all");
  if (regionMap[source]) return regionMap[source];
  if (source === "new") return "/newss";
  if (source === "serial") return "/dayup";
  if (source === "pub") return "/hots";
  return "/manga";
}

export async function orgSearchComic(
  keyword: string,
  page: number,
  extern: Record<string, unknown> | null,
): Promise<SearchResultContract> {
  const html = await orgFetchText(
    `${ORG_BASE}/s?q=${encodeURIComponent(keyword)}&page=${page}`,
  );
  const items = parseOrgCards(html).map(toOrgComicItem);
  let pages = page;
  const re = /href="[^"]*[?&]page=(\d+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    pages = Math.max(pages, Number.parseInt(m[1], 10));
  }
  const pageSize = items.length || 30;
  const total = page >= pages ? (pages - 1) * pageSize + items.length : pages * pageSize;
  const paging = { page, pages, total, hasReachedMax: page >= pages };
  return {
    source: PLUGIN_ID,
    extern,
    scheme: { version: "1.0.0", type: "searchResult", source: PLUGIN_ID, list: "comicGrid" },
    data: { paging, items },
    paging,
    items,
  };
}

export async function orgListData(
  extern: StringMap,
  page: number,
  rawExtern: Record<string, unknown> | null,
): Promise<ComicPagedListContract> {
  const path = orgListPath(extern);
  const url = page === 1 ? `${ORG_BASE}${path}` : `${ORG_BASE}${path}/page/${page}`;
  const html = await orgFetchText(url);
  const items = parseOrgCards(html).map(toOrgComicItem);
  let maxPage = 1;
  const re = new RegExp(`href="${path.replace(/\//g, "\\/")}/page/(\\d+)"`, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    maxPage = Math.max(maxPage, Number.parseInt(m[1], 10));
  }
  return {
    source: PLUGIN_ID,
    extern: rawExtern,
    scheme: { version: "1.0.0", type: "comicPagedList", source: PLUGIN_ID },
    data: { items, hasReachedMax: page >= maxPage || items.length === 0 },
  };
}

type OrgChapter = { id: string; title: string; order: number };
type OrgLoaded = {
  comicId: string;
  mid: string;
  title: string;
  chapters: ChapterSummary[];
  detail: ComicDetailContract;
};

function metaContent(html: string, property: string): string {
  const m = html.match(new RegExp(`property="${property}" content="([^"]*)"`));
  return m ? decodeEntities(m[1]).trim() : "";
}

function linkTexts(html: string, prefix: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`<a[^>]+href="${prefix}[^"]+"[^>]*>([\\s\\S]*?)</a>`, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const text = stripTags(m[1]).replace(/[,，]\s*$/, "").trim();
    if (text && !out.includes(text)) out.push(text);
  }
  return out;
}

async function orgLoadDetail(
  comicId: string,
  extern: Record<string, unknown> | null,
): Promise<OrgLoaded> {
  const html = await orgFetchText(`${ORG_BASE}/manga/${comicId}`);
  const midMatch = html.match(/data-mid="([^"]+)"/);
  const mid = midMatch ? midMatch[1].trim() : "";
  if (!mid) throw new Error(`未找到漫畫 mid：${comicId}（org 站頁面結構可能已變更）`);
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  const h1Text = h1Match ? stripTags(h1Match[1]) : "";
  const badgeMatch = h1Text.match(/(連載中|连载中|已完結|已完结|完結|完结|章節下架|章节下架)\s*$/);
  const title =
    (badgeMatch ? h1Text.slice(0, badgeMatch.index).trim() : h1Text) ||
    metaContent(html, "og:title").replace(/-包子漫畫$/, "").trim() ||
    comicId;
  const author = linkTexts(html, "/manga-author/")[0] ?? "";
  const genres = linkTexts(html, "/manga-genre/");
  const tags = linkTexts(html, "/manga-tag/").map((t) => t.replace(/^#/, ""));
  const description = metaContent(html, "og:description");
  const cover = metaContent(html, "og:image");

  const json = JSON.parse(
    await orgFetchText(`${ORG_API}/api/manga/get?mid=${encodeURIComponent(mid)}&mode=all`),
  ) as {
    code?: number;
    data?: {
      status?: unknown;
      cover?: unknown;
      chapters?: Array<{
        id?: unknown;
        attributes?: { title?: unknown; order?: unknown };
      }>;
    };
  };
  if (json.code !== 200 || !json.data) throw new Error(`org 章節 API 返回異常 mid=${mid}`);
  const rawChapters: OrgChapter[] = [];
  for (const c of json.data.chapters ?? []) {
    const id = String(c.id ?? "").trim();
    if (!id) continue;
    rawChapters.push({
      id,
      title: String(c.attributes?.title ?? "").trim(),
      order: Number(c.attributes?.order ?? 0) || 0,
    });
  }
  rawChapters.sort((a, b) => a.order - b.order);
  const chapters: ChapterSummary[] = rawChapters.map((c, idx) => ({
    id: c.id,
    requestId: c.id,
    logicalKey: c.id,
    storageChapterId: c.id,
    name: c.title || `第 ${c.order} 話`,
    order: idx + 1,
    extern: { mid, order: c.order },
  }));
  const statusLabel =
    badgeMatch?.[1] ?? (String(json.data.status) === "1" ? "已完結" : "連載中");
  const detail: ComicDetailContract = {
    source: PLUGIN_ID,
    comicId,
    extern,
    scheme: { version: "1.0.0", type: "comicDetail", source: PLUGIN_ID },
    data: {
      normal: {
        comicInfo: {
          id: comicId,
          title,
          titleMeta: [createActionItem(statusLabel), createActionItem(`${chapters.length} 章`)],
          creator: {
            id: "",
            name: author,
            avatar: createImage("", "", ""),
            onTap: {} as CreatorPageAction,
            extern: {},
          },
          description,
          cover: createImage(comicId, String(json.data.cover ?? "") || cover),
          metadata: [
            createMetadataActionList("author", "作者", author ? [author] : []),
            createMetadataActionList("categories", "分類", genres),
            createMetadataActionList("tags", "標籤", tags),
          ],
          extern: { mid },
        },
        eps: chapters,
        recommend: [],
        totalViews: 0,
        totalLikes: 0,
        totalComments: 0,
        isFavourite: false,
        isLiked: false,
        allowComments: false,
        allowCommentsReason: "包子漫畫無公開評論接口",
        allowLike: false,
        allowLikeReason: "包子漫畫無公開點讚接口",
        allowCollected: false,
        allowCollectedReason: "雲端收藏需登入，本插件不支援",
        allowDownload: true,
        extern: {},
      },
      raw: { slug: comicId, mid, chapterCount: chapters.length },
    },
  };
  return { comicId, mid, title, chapters, detail };
}

export async function orgComicDetail(
  comicId: string,
  extern: Record<string, unknown> | null,
): Promise<ComicDetailContract> {
  return (await orgLoadDetail(comicId, extern)).detail;
}

// 章節圖片解碼： "J7r" + [A]["kD"][B]["W4s"][C] + "nQ"，還原 C+A+B 後
// 7 字元分塊奇數塊反轉、自訂字母表映射回 base64url、解碼得 [{order,url}]。
const DECODE_SRC = "_-9876543210abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const DECODE_DST = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function base64UrlDecodeToString(input: string): string {
  const std = input.replace(/-/g, "+").replace(/_/g, "/");
  const pad = (4 - (std.length % 4)) % 4;
  const s = std + "=".repeat(pad);
  const bytes: number[] = [];
  for (let i = 0; i < s.length; i += 4) {
    const n = [0, 1, 2, 3].map((k) => (s[i + k] === "=" ? 0 : B64.indexOf(s[i + k])));
    const triple = (n[0] << 18) | (n[1] << 12) | (n[2] << 6) | n[3];
    bytes.push((triple >> 16) & 255, (triple >> 8) & 255, triple & 255);
  }
  const trimmed = bytes.slice(0, bytes.length - pad);
  let out = "";
  for (let i = 0; i < trimmed.length; ) {
    const b = trimmed[i];
    if (b < 0x80) {
      out += String.fromCharCode(b);
      i += 1;
    } else if ((b & 0xe0) === 0xc0) {
      out += String.fromCharCode(((b & 0x1f) << 6) | (trimmed[i + 1] & 0x3f));
      i += 2;
    } else if ((b & 0xf0) === 0xe0) {
      out += String.fromCharCode(
        ((b & 0x0f) << 12) | ((trimmed[i + 1] & 0x3f) << 6) | (trimmed[i + 2] & 0x3f),
      );
      i += 3;
    } else {
      const cp =
        ((b & 0x07) << 18) |
        ((trimmed[i + 1] & 0x3f) << 12) |
        ((trimmed[i + 2] & 0x3f) << 6) |
        (trimmed[i + 3] & 0x3f);
      const v = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (v >> 10), 0xdc00 + (v & 0x3ff));
      i += 4;
    }
  }
  return out;
}

function decodeOrgImages(enc: string): string[] {
  if (!enc.startsWith("J7r") || !enc.endsWith("nQ")) {
    throw new Error("org 章節圖片編碼格式不符（站方可能已更換解碼器）");
  }
  const inner = enc.slice(3, -2);
  const n = inner.length - 5;
  if (n <= 0) throw new Error("org 章節圖片編碼長度異常");
  const cLen = Math.floor(n / 3);
  const aLen = Math.floor((n - cLen) / 2);
  const bLen = n - cLen - aLen;
  const partA = inner.slice(0, aLen);
  if (inner.slice(aLen, aLen + 2) !== "kD") throw new Error("org 章節圖片編碼校驗失敗");
  const partB = inner.slice(aLen + 2, aLen + 2 + bLen);
  if (inner.slice(aLen + 2 + bLen, aLen + 2 + bLen + 3) !== "W4s") {
    throw new Error("org 章節圖片編碼校驗失敗");
  }
  const partC = inner.slice(aLen + 2 + bLen + 3);
  if (partC.length !== cLen) throw new Error("org 章節圖片編碼校驗失敗");
  const payload = partC + partA + partB;
  let unshuffled = "";
  for (let i = 0, idx = 0; i < payload.length; i += 7, idx++) {
    const chunk = payload.slice(i, i + 7);
    unshuffled += idx % 2 ? [...chunk].reverse().join("") : chunk;
  }
  let b64 = "";
  for (const ch of unshuffled) {
    const j = DECODE_SRC.indexOf(ch);
    if (j < 0) throw new Error("org 章節圖片編碼含未知字元");
    b64 += DECODE_DST[j];
  }
  const parsed: unknown = JSON.parse(base64UrlDecodeToString(b64));
  if (!Array.isArray(parsed)) throw new Error("org 章節圖片解析失敗");
  return (parsed as Array<{ order?: unknown; url?: unknown }>)
    .filter((it) => typeof it?.url === "string" && it.url)
    .sort((a, b) => (Number(a.order ?? 0) || 0) - (Number(b.order ?? 0) || 0))
    .map((it) => String(it.url));
}

async function orgLoadPages(mid: string, cid: string): Promise<ChapterPage[]> {
  const json = JSON.parse(
    await orgFetchText(
      `${ORG_API}/api/v2/chapter/getinfo?m=${encodeURIComponent(mid)}&c=${encodeURIComponent(cid)}`,
    ),
  ) as {
    code?: number;
    data?: { info?: { images?: { images?: unknown; line?: unknown } } };
  };
  if (json.code !== 200 || !json.data?.info) {
    throw new Error(`org 章節 API 返回異常 mid=${mid} cid=${cid}`);
  }
  const enc = String(json.data.info.images?.images ?? "").trim();
  if (!enc) throw new Error(`org 章節圖片數據為空 mid=${mid} cid=${cid}`);
  const line = Number(json.data.info.images?.line ?? 0) || 0;
  const host = line === 2 ? "https://c-nd2-1.6wm.top" : "https://c-nd3-1.6wm.top";
  return decodeOrgImages(enc).map((path, idx) => {
    const url = path.startsWith("http") ? path : `${host}${path}`;
    return {
      id: `${idx + 1}`,
      name: `${idx + 1}`,
      path: url.split("/")[url.split("/").length - 1] || `${idx + 1}`,
      url,
      extern: {},
    };
  });
}

function findOrgChapter(chapters: ChapterSummary[], chapterId: string): ChapterSummary {
  return chapters.find((item) => item.requestId === chapterId || item.id === chapterId) ?? chapters[0];
}

export async function orgChapter(
  comicId: string,
  chapterId: string,
  extern: Record<string, unknown> | null,
): Promise<ChapterContentContract> {
  const loaded = await orgLoadDetail(comicId, extern);
  if (loaded.chapters.length === 0) throw new Error(`暫無章節：${comicId}`);
  const chapter = chapterId ? findOrgChapter(loaded.chapters, chapterId) : loaded.chapters[0];
  const pages = await orgLoadPages(loaded.mid, chapter.requestId);
  return {
    source: PLUGIN_ID,
    comicId,
    chapterId: chapter.id,
    extern,
    scheme: { version: "1.0.0", type: "chapterContent", source: PLUGIN_ID },
    data: {
      comic: { id: comicId, source: PLUGIN_ID, title: loaded.title, extern: {} },
      chapter: { ...chapter, pages },
      chapters: loaded.chapters,
    },
  };
}

export async function orgReadSnapshot(
  comicId: string,
  chapterId: string,
  extern: Record<string, unknown> | null,
): Promise<ReadSnapshotContract> {
  const loaded = await orgLoadDetail(comicId, extern);
  if (loaded.chapters.length === 0) throw new Error(`暫無章節：${comicId}`);
  const chapter = chapterId ? findOrgChapter(loaded.chapters, chapterId) : loaded.chapters[0];
  const pages = await orgLoadPages(loaded.mid, chapter.requestId);
  return {
    source: PLUGIN_ID,
    extern,
    data: {
      comic: { id: comicId, source: PLUGIN_ID, title: loaded.title, extern: {} },
      chapter: { ...chapter, pages },
      chapters: loaded.chapters.map((item) => ({
        id: item.id,
        name: item.name,
        order: item.order,
        extern: item.extern,
      })),
    },
  };
}
