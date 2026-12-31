import type {
  CapabilitiesBundleContract,
  ChapterContentContract,
  ChapterPage,
  ChapterPayload,
  ChapterSummary,
  ComicDetailContract,
  ComicListScene,
  ComicListSceneBundleContract,
  ComicPagedListContract,
  CreatorPageAction,
  FetchImageBytesPayload,
  FilterBundleContract,
  ReadSnapshotContract,
  ReadSnapshotPayload,
  SearchComicPayload,
  SearchResultContract,
  SettingChangedPayload,
  SettingsBundleContract,
} from "breeze-plugin-kit";
import { pluginConfig } from "breeze-plugin-kit";
import {
  PLUGIN_ID,
  REGIONS,
  STATES,
  TYPES,
  USER_AGENT,
  createActionItem,
  createImage,
  createMetadataActionList,
  fetchText,
  loadSiteBase,
  loadSiteKey,
  parseCards,
  parseClassifyMaxPage,
  parseDetailHtml,
  parseReaderImages,
  sourceDefaults,
  toComicItem,
  toStringMap,
} from "./common";
import type { ChapterRef } from "./common";
import {
  orgChapter,
  orgComicDetail,
  orgListData,
  orgReadSnapshot,
  orgSearchComic,
} from "./org";
import { buildPluginInfo } from "./get-info";

async function init(): Promise<{ source: string; data: { ok: boolean } }> {
  return { source: PLUGIN_ID, data: { ok: true } };
}

async function getInfo() {
  return buildPluginInfo();
}

function normalizeComicId(comicId: string): string {
  let s = String(comicId ?? "").trim();
  if (/^https?:\/\//i.test(s)) {
    try {
      s = new URL(s).pathname;
    } catch {
      // 保持原樣走下面的清洗
    }
  }
  return s
    .replace(/^\/+/, "")
    .split("?")[0]
    .split("#")[0]
    .replace(/^comic\//, "")
    .replace(/\/+$/, "");
}

// ---------------------------------------------------------------------------
// 搜尋：GET /search?q=（站方對簡體關鍵字較友善）
// ---------------------------------------------------------------------------

async function searchComic(payload: SearchComicPayload = {}): Promise<SearchResultContract> {
  const extern = toStringMap(payload.extern);
  const keyword = String(payload.keyword ?? extern.keyword ?? "").trim();
  if ((await loadSiteKey()) === "org") {
    const page = Math.max(1, Number(payload.page ?? 1) || 1);
    return orgSearchComic(keyword, page, payload.extern ?? null);
  }
  const base = await loadSiteBase();
  const html = await fetchText(base, `/search?q=${encodeURIComponent(keyword)}`);
  const items = parseCards(html).map(toComicItem);
  const paging = { page: 1, pages: 1, total: items.length, hasReachedMax: true };
  return {
    source: PLUGIN_ID,
    extern: payload.extern ?? null,
    scheme: { version: "1.0.0", type: "searchResult", source: PLUGIN_ID, list: "comicGrid" },
    data: { paging, items },
    paging,
    items,
  };
}

// ---------------------------------------------------------------------------
// 列表：getListData / getListFilterBundle / 場景與首頁 bundle
// ---------------------------------------------------------------------------

async function getListData(payload: SearchComicPayload = {}): Promise<ComicPagedListContract> {
  const extern = toStringMap(payload.extern);
  const page = Math.max(1, Number(payload.page ?? 1) || 1);
  const source = String(extern.source ?? "all");
  if ((await loadSiteKey()) === "org") {
    return orgListData(extern, page, payload.extern ?? null);
  }
  const base = await loadSiteBase();

  // 最新上架專頁無分頁。
  if (source === "new" && !extern.region && !extern.type && !extern.state) {
    const html = await fetchText(base, "/list/new");
    const items = page === 1 ? parseCards(html).map(toComicItem) : [];
    return {
      source: PLUGIN_ID,
      extern: payload.extern ?? null,
      scheme: { version: "1.0.0", type: "comicPagedList", source: PLUGIN_ID },
      data: { items, hasReachedMax: true },
    };
  }

  const defaults = sourceDefaults(source);
  const params = new URLSearchParams();
  const region = String(extern.region ?? defaults.region ?? "");
  const type = String(extern.type ?? "");
  const state = String(extern.state ?? defaults.state ?? "");
  if (region) params.set("region", region);
  if (type) params.set("type", type);
  if (state) params.set("state", state);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  const html = await fetchText(base, `/classify${query ? `?${query}` : ""}`);
  const items = parseCards(html).map(toComicItem);
  const maxPage = parseClassifyMaxPage(html);
  return {
    source: PLUGIN_ID,
    extern: payload.extern ?? null,
    scheme: { version: "1.0.0", type: "comicPagedList", source: PLUGIN_ID },
    data: { items, hasReachedMax: page >= maxPage || items.length === 0 },
  };
}

async function getListFilterBundle(
  payload: SearchComicPayload = {},
): Promise<FilterBundleContract> {
  const extern = toStringMap(payload.extern);
  const defaults = sourceDefaults(String(extern.source ?? "all"));
  const field = (
    key: string,
    label: string,
    options: Array<{ id: string; title: string }>,
  ) => ({
    key,
    kind: "choice" as const,
    label,
    options: [
      { label: "全部", value: "", result: { extern: { [key]: "" } } },
      ...options.map((o) => ({
        label: o.title,
        value: o.id,
        result: { extern: { [key]: o.id } },
      })),
    ],
  });
  return {
    source: PLUGIN_ID,
    scheme: {
      version: "1.0.0",
      type: "rankingFilter",
      title: "篩選",
      fields: [
        field("region", "地區", REGIONS),
        field("type", "類型", TYPES),
        field("state", "狀態", STATES),
      ],
    },
    data: {
      values: {
        region: String(extern.region ?? defaults.region ?? ""),
        type: String(extern.type ?? ""),
        state: String(extern.state ?? defaults.state ?? ""),
      },
    },
  };
}

function buildListScene(title: string, source: string): ComicListScene {
  return {
    title,
    source: PLUGIN_ID,
    body: {
      type: "pluginPagedComicList" as const,
      request: { fnPath: "getListData", core: {}, extern: { source } },
    },
    filter: { fnPath: "getListFilterBundle", extern: { source } },
  };
}

async function getComicListSceneBundle(): Promise<ComicListSceneBundleContract> {
  return {
    source: PLUGIN_ID,
    scheme: { version: "1.0.0", type: "comicListSceneBundle" },
    data: { scene: buildListScene("最新上架", "new") },
  };
}

// kit 型別未宣告 PluginHomePagesBundleContract（嬉皮插件已實證），按文件手寫。
type HomePageTab = { id: string; title: string; scene: ComicListScene };
type PluginHomePagesBundleContract = {
  source: string;
  scheme: { version: "1.0.0"; type: "homePagesBundle" };
  data: { tabs: HomePageTab[] };
};

async function getPluginHomePagesBundle(): Promise<PluginHomePagesBundleContract> {
  const tabs: HomePageTab[] = [
    { id: "new", title: "最新上架", scene: buildListScene("最新上架", "new") },
    { id: "all", title: "全部漫畫", scene: buildListScene("全部漫畫", "all") },
    ...REGIONS.slice(0, 3).map((r) => ({
      id: `region-${r.id}`,
      title: r.title,
      scene: buildListScene(r.title, r.id),
    })),
    { id: "state-pub", title: "已完結", scene: buildListScene("已完結", "pub") },
  ];
  return {
    source: PLUGIN_ID,
    scheme: { version: "1.0.0" as const, type: "homePagesBundle" as const },
    data: { tabs },
  };
}

// ---------------------------------------------------------------------------
// 詳情與閱讀
// ---------------------------------------------------------------------------

function toChapterSummaries(list: ChapterRef[]): ChapterSummary[] {
  return list.map((c, idx) => {
    const id = `${c.section}_${c.chapter}`;
    return {
      id,
      requestId: id,
      logicalKey: id,
      storageChapterId: id,
      name: c.name || `第 ${c.chapter + 1} 話`,
      order: idx + 1,
      extern: { section: c.section, chapter: c.chapter },
    };
  });
}

type LoadedDetail = {
  comicId: string;
  canonicalSlug: string;
  title: string;
  chapters: ChapterSummary[];
  detail: ComicDetailContract;
};

async function loadDetail(
  comicIdRaw: string,
  extern: Record<string, unknown> | null,
): Promise<LoadedDetail> {
  const comicId = normalizeComicId(comicIdRaw);
  if (!comicId) throw new Error("comicId 不能為空");
  const base = await loadSiteBase();
  const meta = parseDetailHtml(await fetchText(base, `/comic/${comicId}`), comicId);
  const chapters = toChapterSummaries(meta.chapters);
  const statusLabel = meta.status || "未知";
  const detail: ComicDetailContract = {
    source: PLUGIN_ID,
    comicId,
    extern,
    scheme: { version: "1.0.0", type: "comicDetail", source: PLUGIN_ID },
    data: {
      normal: {
        comicInfo: {
          id: comicId,
          title: meta.title,
          titleMeta: [createActionItem(statusLabel), createActionItem(`${chapters.length} 章`)],
          creator: {
            id: "",
            name: meta.author,
            avatar: createImage("", "", ""),
            onTap: {} as CreatorPageAction,
            extern: {},
          },
          description: meta.description,
          cover: createImage(comicId, meta.cover),
          metadata: [
            createMetadataActionList("author", "作者", meta.author ? [meta.author] : []),
            createMetadataActionList("categories", "分類", meta.categories),
          ],
          extern: { status: meta.status, canonicalSlug: meta.canonicalSlug },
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
      raw: { slug: comicId, canonicalSlug: meta.canonicalSlug, chapterCount: chapters.length },
    },
  };
  return { comicId, canonicalSlug: meta.canonicalSlug, title: meta.title, chapters, detail };
}

async function getComicDetail(
  payload: ChapterPayload & { comicId?: string } = {},
): Promise<ComicDetailContract> {
  if ((await loadSiteKey()) === "org") {
    return orgComicDetail(normalizeComicId(String(payload.comicId ?? "")), payload.extern ?? null);
  }
  const loaded = await loadDetail(String(payload.comicId ?? ""), payload.extern ?? null);
  return loaded.detail;
}

function findChapter(chapters: ChapterSummary[], chapterId: string): ChapterSummary {
  return chapters.find((item) => item.requestId === chapterId || item.id === chapterId) ?? chapters[0];
}

async function loadPages(canonicalSlug: string, chapter: ChapterSummary): Promise<ChapterPage[]> {
  const base = await loadSiteBase();
  const html = await fetchText(
    base,
    `/comic/chapter/${canonicalSlug}/${chapter.requestId}.html`,
  );
  const urls = parseReaderImages(html);
  if (urls.length === 0) throw new Error("章節圖片解析失敗（站方頁面結構可能已變更）");
  return urls.map((url, idx) => ({
    id: `${idx + 1}`,
    name: `${idx + 1}`,
    path: url.split("/")[url.split("/").length - 1] || `${idx + 1}`,
    url,
    extern: {},
  }));
}

async function getChapter(payload: ChapterPayload = {}): Promise<ChapterContentContract> {
  if ((await loadSiteKey()) === "org") {
    return orgChapter(
      normalizeComicId(String(payload.comicId ?? "")),
      String(payload.chapterId ?? "").trim(),
      payload.extern ?? null,
    );
  }
  const loaded = await loadDetail(String(payload.comicId ?? ""), payload.extern ?? null);
  if (loaded.chapters.length === 0) throw new Error(`暫無章節：${loaded.comicId}`);
  const chapterId = String(payload.chapterId ?? "").trim();
  const chapter = chapterId ? findChapter(loaded.chapters, chapterId) : loaded.chapters[0];
  const pages = await loadPages(loaded.canonicalSlug, chapter);
  return {
    source: PLUGIN_ID,
    comicId: loaded.comicId,
    chapterId: chapter.id,
    extern: payload.extern ?? null,
    scheme: { version: "1.0.0", type: "chapterContent", source: PLUGIN_ID },
    data: {
      comic: { id: loaded.comicId, source: PLUGIN_ID, title: loaded.title, extern: {} },
      chapter: { ...chapter, pages },
      chapters: loaded.chapters,
    },
  };
}

async function getReadSnapshot(
  payload: ReadSnapshotPayload = {},
): Promise<ReadSnapshotContract> {
  if ((await loadSiteKey()) === "org") {
    return orgReadSnapshot(
      normalizeComicId(String(payload.comicId ?? "")),
      String(payload.chapterId ?? "").trim(),
      payload.extern ?? null,
    );
  }
  const loaded = await loadDetail(String(payload.comicId ?? ""), payload.extern ?? null);
  if (loaded.chapters.length === 0) throw new Error(`暫無章節：${loaded.comicId}`);
  const chapterId = String(payload.chapterId ?? "").trim();
  const chapter = chapterId ? findChapter(loaded.chapters, chapterId) : loaded.chapters[0];
  const pages = await loadPages(loaded.canonicalSlug, chapter);
  return {
    source: PLUGIN_ID,
    extern: payload.extern ?? null,
    data: {
      comic: { id: loaded.comicId, source: PLUGIN_ID, title: loaded.title, extern: {} },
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

// ---------------------------------------------------------------------------
// 圖片與設定
// ---------------------------------------------------------------------------

async function fetchImageBytes(payload: FetchImageBytesPayload = {}): Promise<Uint8Array> {
  const url = String(payload.url ?? "").trim();
  if (!url) throw new Error("圖片地址為空");
  const base = await loadSiteBase();
  const timeoutMs = Math.max(1000, Number(payload.timeoutMs ?? 30000) || 30000);
  const res = await fetch(url, {
    headers: {
      "x-rquickjs-host-offload-binary-v1": "1",
      "User-Agent": USER_AGENT,
      Referer: `${base}/`,
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`圖片下載失敗：HTTP ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

async function getDownloadConcurrency(): Promise<{ concurrency: number }> {
  return { concurrency: 4 };
}

async function getSettingsBundle(): Promise<SettingsBundleContract> {
  const domain = await loadSiteKey();
  return {
    source: PLUGIN_ID,
    scheme: {
      version: "1.0.0" as const,
      type: "settings" as const,
      sections: [
        {
          id: "site",
          title: "站點域名",
          fields: [
            {
              key: "site.domain",
              kind: "choice" as const,
              label: "站點域名（某域名打不開時可切換）",
              options: [
                { label: "www.twbzmg.com（鏡像，預設）", value: "twbzmg" },
                { label: "www.twmanga.com（鏡像）", value: "twmanga" },
                { label: "www.baozimh.com（主站）", value: "baozimh" },
                { label: "baozimh.org（備用站）", value: "org" },
              ],
              fnPath: "onDomainChanged",
            },
          ],
        },
      ],
    },
    data: { canShowUserInfo: false, values: { "site.domain": domain } },
  };
}

async function getCapabilitiesBundle(): Promise<CapabilitiesBundleContract> {
  return {
    source: PLUGIN_ID,
    scheme: { version: "1.0.0" as const, type: "capabilities" as const, actions: [] },
    data: {},
  };
}

async function onDomainChanged(
  payload: SettingChangedPayload<string> = { extern: {}, key: "", value: "" },
): Promise<Record<string, unknown>> {
  await pluginConfig.save(payload.key, String(payload.value ?? ""));
  return {};
}

export default {
  init,
  getInfo,
  searchComic,
  getComicDetail,
  getChapter,
  getReadSnapshot,
  fetchImageBytes,
  getDownloadConcurrency,
  getListData,
  getListFilterBundle,
  getComicListSceneBundle,
  getPluginHomePagesBundle,
  getSettingsBundle,
  getCapabilitiesBundle,
  onDomainChanged,
};
