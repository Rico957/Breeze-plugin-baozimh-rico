import type { InfoContract } from "breeze-plugin-kit";
import { PLUGIN_ID, REGIONS, STATES } from "./common";

// kit 型別未宣告 haveHome，但宿主首頁源選擇器只列 haveHome === true 的插件
// （嬉皮插件 v0.1.2 已實證），必須手寫補上。
export type PluginInfoWithCapabilities = InfoContract & {
  haveHome?: boolean;
  haveCloudFavorite?: boolean;
};

function comicListEntry(id: string, title: string, source: string) {
  return {
    id,
    title,
    action: {
      type: "openComicList" as const,
      payload: {
        scene: {
          title,
          source: PLUGIN_ID,
          body: {
            type: "pluginPagedComicList" as const,
            request: {
              fnPath: "getListData",
              core: {},
              extern: { source },
            },
          },
          filter: {
            fnPath: "getListFilterBundle",
            extern: { source },
          },
        },
      },
    },
  };
}

export function buildPluginInfo(): PluginInfoWithCapabilities {
  return {
    name: "包子漫畫",
    uuid: PLUGIN_ID,
    iconUrl: "https://static-tw.baozimh.com/static/bzmh/img/favicon.ico",
    describe:
      "包子漫畫（baozimh.com）免費漫畫：國漫、韓漫、日漫、歐美，支援最新上架、地區／類型／狀態篩選、搜尋、詳情、章節閱讀與下載。無需登入，可切換鏡像域名。",
    version: "0.1.2",
    updateUrl:
      "https://api.github.com/repos/Rico957/Breeze-plugin-baozimh-rico/releases/latest",
    haveHome: true,
    home: "https://www.baozimh.com",
    function: [
      comicListEntry("new", "最新上架", "new"),
      comicListEntry("all", "全部漫畫", "all"),
      ...REGIONS.map((r) => comicListEntry(`region-${r.id}`, r.title, r.id)),
      ...STATES.map((s) => comicListEntry(`state-${s.id}`, s.title, s.id)),
    ],
  };
}

export function buildManifestInfo(): PluginInfoWithCapabilities {
  return buildPluginInfo();
}
