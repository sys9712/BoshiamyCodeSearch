# 03｜Chrome 擴充功能（MV3）安裝與使用指南

**查蝦米（BCSapp）** Chrome 擴充功能採用 **Manifest V3** 規範，直接共用桌面版查詢核心、字型與資料集，**100% 離線運作**、不回傳任何資料。

---

## 1. 取得與安裝（開發者模式載入）

1. 取得擴充功能壓縮檔 `BCSapp-chrome-ext.zip`（來源：Google Drive 文件夾、GitHub Actions `BCSapp-chrome-ext` Artifact，或本地執行 `npm run build:ext` 產出）。
2. 解壓縮至固定資料夾（資料夾根目錄須直接看見 `manifest.json`）。
3. 在 Chrome / Edge / Brave 網址列輸入：
   - Chrome：`chrome://extensions`
   - Edge：`edge://extensions`
4. 開啟右上角 **「開發人員模式」**。
5. 點擊 **「載入未封裝項目」**，選取剛才解壓縮的資料夾。
6. 點擊工具列拼圖圖示，將 **「查蝦米」** 釘選到工具列。

---

## 2. 三種使用方式

| 入口 | 操作方式 | 視窗特性 |
|---|---|---|
| **工具列 Popup** | 點擊工具列「嘸」圖示，或按 **`Alt+Shift+B`** | `560 × 600` 固定快查窗，四組字碼單行顯示，輸入框空白時按 `Esc` 可關閉 |
| **網頁右鍵 → 側邊欄** | 在任意網頁反白文字 → 右鍵 **「用查蝦米查詢『…』」** | 開啟瀏覽器側邊欄（Side Panel）並自動帶入反白文字；若側欄已開啟則即時更新查詢 |
| **獨立完整分頁** | 點擊 Popup 或 Side Panel 右上角 **「彈出」** 圖示 | 以新分頁開啟（`index.html?mode=standalone`），並帶入目前查詢詞；適合看字根表與抽考 |

> 若需修改快捷鍵，請前往 `chrome://extensions/shortcuts` 自訂 **「開啟查蝦米快查視窗」**。

---

## 3. 跨視圖同步

在 Popup、Side Panel 與獨立分頁之間，以下設定會透過 `chrome.storage.local` 即時同步：

- 外觀主題（6 套）
- 注音鍵盤排列（順序分區／標準大千）
- 剪貼簿自動秒查開關（預設關閉）
- 常忘字收藏與查詢紀錄

---

## 4. 權限與隱私說明

`extension/manifest.json` 僅申請 3 項最小權限：

| 權限 | 用途 |
|---|---|
| `storage` | 於本機 `chrome.storage.local` 同步主題、收藏與紀錄，並以 `storage.session` 暫存右鍵選單查詢詞 |
| `contextMenus` | 建立反白文字右鍵選單「用查蝦米查詢『…』」 |
| `sidePanel` | 從右鍵選單開啟 Chrome 側邊欄顯示查碼結果 |

**未申請** `<all_urls>`、無內容腳本（Content Scripts）、無 `tabs`、無 `clipboardRead` 權限；所有查詢與字型渲染皆於本機完成，CSP 設定為 `script-src 'self'; object-src 'self'`。

---

## 5. 上架 Chrome Web Store 注意事項

- 壓縮檔 `BCSapp-chrome-ext.zip` 根目錄已直接對應 `manifest.json`，可直接上傳審查。
- **授權提醒**：由於內含嘸蝦米相關碼表資料（著作權屬行易有限公司），請僅限個人或非商業自用，切勿未經授權公開散布於商業商店。
- 擴充功能離線完整打包約 11–13 MB（含 5 MB 資料與 10.6 MB WOFF2 字型壓縮後），符合 Chrome Web Store 套件上限。
