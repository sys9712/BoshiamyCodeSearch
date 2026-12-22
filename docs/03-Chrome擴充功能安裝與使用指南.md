# 03｜Chrome 擴充功能（MV3）安裝與使用指南

**查蝦米（BCSapp）** Chrome 擴充功能採用 **Manifest V3** 規範，直接共用桌面版查詢核心、字型與資料集，**100% 離線運作**、不回傳任何資料。

---

## 1. 取得與安裝（`.crx` 與 `.zip` 兩種方式）

目前同時提供兩個安裝檔（位於私人 Google Drive `BCSapp（查蝦米）文件` 資料夾，或 GitHub Actions `BCSapp-chrome-ext` Artifact）：

| 檔案 | 格式 | 固定 Extension ID（使用 `bcsapp.pem` 簽章時） | 適用環境 |
|---|---|---|---|
| **`BCSapp-chrome-ext.crx`** | CRX3 簽章封裝檔 | `nnbaoeckgghelkdimpaijlidaibhonhf` | Linux Chrome（開發者模式）、Chromium、Edge、Brave、Vivaldi |
| **`BCSapp-chrome-ext.zip`** | 未封裝原始壓縮檔 | 依本機載入路徑而定 | Windows／macOS 官方 Google Chrome（最穩定）、Chrome Web Store 上傳 |

### 方式 A：直接拖放 `.crx` 安裝（最方便）

1. 開啟瀏覽器擴充功能頁：
   - Chrome：`chrome://extensions`
   - Edge：`edge://extensions`
   - Brave：`brave://extensions`
2. 開啟右上角 **「開發人員模式」**。
3. 將 **`BCSapp-chrome-ext.crx`** 直接拖放至該頁面中。
4. 在彈出的確認視窗點擊 **「新增擴充功能」**，並釘選至工具列。

> **Windows／macOS 官方 Google Chrome 限制說明**：官方版 Chrome 在 Windows／macOS 會阻擋或於重啟後自動停用非 Chrome Web Store 來源的 `.crx`（除非透過企業群組原則 `ExtensionInstallAllowlist` 加入 Extension ID `nnbaoeckgghelkdimpaijlidaibhonhf`）。若遇到停用提示，請改用下方 **方式 B（`.zip` 載入未封裝項目）**。

### 方式 B：解壓 `.zip` 載入未封裝項目（全平台官方 Chrome 通用）

1. 下載並解壓縮 **`BCSapp-chrome-ext.zip`** 至固定資料夾（資料夾根目錄須直接看見 `manifest.json`）。
2. 前往 `chrome://extensions`（或 `edge://extensions`），開啟右上角 **「開發人員模式」**。
3. 點擊 **「載入未封裝項目」**，選取解壓縮後的資料夾。
4. 點擊工具列拼圖圖示，將 **「查蝦米」** 釘選到工具列。

---

## 2. 簽章私鑰（`bcsapp.pem`）備份與固定 Extension ID

`BCSapp-chrome-ext.crx` 的 **Extension ID（`nnbaoeckgghelkdimpaijlidaibhonhf`）** 綁定一把 RSA-2048 私鑰 **`bcsapp.pem`**。使用同一把私鑰重新打包，未來更新 `.crx` 時才能保留既有的收藏、查詢紀錄與外觀主題設定。

- **私鑰備份位置**：僅保存於本機 `extension/keys/bcsapp.pem`（已加入 `.gitignore`）以及您的 **私人 Google Drive `BCSapp（查蝦米）文件` 資料夾**（僅本人權限可讀寫）。
- **嚴禁公開**：`sys9712/BoshiamyCodeSearch` 為公開倉庫，**切勿將 `bcsapp.pem` commit 或上傳至 GitHub 倉庫**。
- **讓 GitHub Actions CI 使用固定私鑰簽章（選用）**：
  1. 從私人 Google Drive 下載 `bcsapp.pem`，複製全文內容（包含 `-----BEGIN PRIVATE KEY-----` 與 `-----END PRIVATE KEY-----`）。
  2. 前往 GitHub 倉庫 → **Settings → Secrets and variables → Actions → New repository secret**。
  3. 名稱填入 **`CRX_PRIVATE_KEY`**，內容貼上 `bcsapp.pem` 全文並儲存。
  4. 之後 CI 建置出的 `.crx` 就會自動維持固定 Extension ID **`nnbaoeckgghelkdimpaijlidaibhonhf`**（未設定時 CI 會以臨時金鑰打包並於 log 提醒）。

---

## 3. 三種使用方式

| 入口 | 操作方式 | 視窗特性 |
|---|---|---|
| **工具列 Popup** | 點擊工具列「嘸」圖示，或按 **`Alt+Shift+B`** | `560 × 600` 固定快查窗，四組字碼單行顯示，輸入框空白時按 `Esc` 可關閉 |
| **網頁右鍵 → 側邊欄** | 在任意網頁反白文字 → 右鍵 **「用查蝦米查詢『…』」** | 開啟瀏覽器側邊欄（Side Panel）並自動帶入反白文字；若側欄已開啟則即時更新查詢 |
| **獨立完整分頁** | 點擊 Popup 或 Side Panel 右上角 **「彈出」** 圖示 | 以新分頁開啟（`index.html?mode=standalone`），並帶入目前查詢詞；適合看字根表與抽考 |

> 若需修改快捷鍵，請前往 `chrome://extensions/shortcuts` 自訂 **「開啟查蝦米快查視窗」**。

---

## 4. 跨視圖同步

在 Popup、Side Panel 與獨立分頁之間，以下設定會透過 `chrome.storage.local` 即時同步：

- 外觀主題（6 套）
- 注音鍵盤排列（順序分區／標準大千）
- 剪貼簿自動秒查開關（預設關閉）
- 常忘字收藏與查詢紀錄

---

## 5. 權限與隱私說明

`extension/manifest.json` 僅申請 3 項最小權限：

| 權限 | 用途 |
|---|---|
| `storage` | 於本機 `chrome.storage.local` 同步主題、收藏與紀錄，並以 `storage.session` 暫存右鍵選單查詢詞 |
| `contextMenus` | 建立反白文字右鍵選單「用查蝦米查詢『…』」 |
| `sidePanel` | 從右鍵選單開啟 Chrome 側邊欄顯示查碼結果 |

**未申請** `<all_urls>`、無內容腳本（Content Scripts）、無 `tabs`、無 `clipboardRead` 權限；所有查詢與字型渲染皆於本機完成，CSP 設定為 `script-src 'self'; object-src 'self'`。

---

## 6. 上架 Chrome Web Store 注意事項

- 上架商店請使用 **`BCSapp-chrome-ext.zip`**（根目錄直接對應 `manifest.json`），而非 `.crx`。
- **授權提醒**：由於內含嘸蝦米相關碼表資料（著作權屬行易有限公司），請僅限個人或非商業自用，切勿未經授權公開散布於商業商店。
- 擴充功能離線完整打包約 **11.7 MiB**（含 5 MB 資料與 10.6 MB WOFF2 字型壓縮後），符合 Chrome Web Store 套件上限。
