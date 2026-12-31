# 包子漫畫 Breeze 插件

[Breeze](https://github.com/breeze-project-org/Breeze) 漫畫閱讀器的站源插件，站源為 [包子漫畫](https://www.baozimh.com/)（國漫、韓漫、日漫、歐美免費漫畫）。

插件 ID：`2ea9c928-4965-4b95-a896-97ea9dc48afe`

> 主站 `www.baozimh.com` 對部分網路有 Gatekeeper 驗證，插件預設走鏡像
> `www.twbzmg.com`，設定裡可切換 `www.twmanga.com` 或主站。

## 安裝

在 Breeze 插件商店搜尋「包子漫畫」直接安裝即可（本倉庫會被官方插件列表自動收錄）。

手動安裝：到本倉庫的 Releases 下載 `breeze-plugin-baozimh-rico.bundle.cjs`，
在 Breeze：發現頁 → 右上角設定 → 插件商店 → 瀏覽安裝 → 本地安裝，選該檔案。
（Breeze 本地安裝只接受 `.js` / `.cjs` / `.br` 檔，不接受 zip。）

## 功能

- 首頁漫畫源：最新上架、全部漫畫、國漫、韓漫、日漫、已完結六個頁籤
- 發現頁入口：最新上架、全部漫畫、國漫、韓漫、日漫、歐美、連載中、已完結
- 列表篩選：地區（國漫／韓漫／日漫／歐美）、類型（戀愛、玄幻、修仙等 25 種）、狀態（連載中／已完結），可組合
- 搜尋（站方對簡體關鍵字較友善，繁體搜不到時改用簡體）
- 詳情：標題、作者、分類、狀態、簡介、章節列表
- 閱讀／下載：章節圖片直連
- 設定：站點域名切換（twbzmg／twmanga／baozimh 主站／baozimh.org 備用站）

不支援：評論、點讚、雲端收藏（站方無公開接口）。

## 資料來源

皆為站方 SSR HTML：

| 用途 | 請求 |
| --- | --- |
| 列表 | `GET /classify?region=&type=&state=&page=`、`GET /list/new` |
| 搜尋 | `GET /search?q=` |
| 詳情 | `GET /comic/{slug}`（og:novel meta + 章節目錄） |
| 閱讀 | `GET /comic/chapter/{slug}/{section}_{chapter}.html`（amp-img 圖片直連） |

## 開發

需要 Node 22+ 與 pnpm 10+。

```bash
pnpm install
pnpm run build   # 產物在 dist/：.bundle.cjs 與 .bundle.cjs.br
pnpm run dev     # 開發模式，輸出 bundle / log 地址供 Breeze 網絡安裝調試
```

版本號寫在 `src/get-info.ts` 的 `buildPluginInfo()`，build 會同步到
`package.json` 與 `manifest.json`。發 Release 時 tag 須與版本號一致。

## 免責聲明

本插件僅供學習交流，內容版權歸原站方與作者所有。請勿用於商業用途。
