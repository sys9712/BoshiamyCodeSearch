# 查蝦米（BCSapp）

跨平台離線嘸蝦米查碼工具（**BCSapp / BoshiamyCodeSearch App**，**Tauri v2 + Vanilla TypeScript + 純 CSS Tokens**）。支援系統列（Tray Popover）快查與獨立視窗雙模式，前端與查碼核心已按 **Chrome MV3** 規範分離，供 Phase 2 擴充功能直接共用。

## 功能特色

- **三向自動查詢**：輸入漢字／假名逐字查碼與三種讀音（注音、漢語拼音、通用拼音）；輸入代碼字元（`A-Za-z,.'[];`）以碼反查；輸入注音或透過可收放螢幕注音鍵盤以音查字。
- **統一字集（76,363 字）**：啟動零合併延遲，同時查詢繁中、簡中、日文與擴充區罕用字；自動標註 `簡`／`繁` 對照、`擴充字` 與日文平↔片假名對照。
- **可收放雙排列注音鍵盤**：點擊搜尋欄右側「ㄅ」展開／收合，無注音輸入法環境也能直接點選拼字選字查碼；可在右上角「設定」中切換「順序分區（ㄅㄆㄇㄈ）」與「標準大千（ㄅㄉˇˋ）」。
- **六種外觀主題**：暖紙、晴藍、竹青（淺色）與墨硯、夜海、松夜（暗色），全部達 WCAG AA 對比 ≥ 4.5:1。
- **雙視窗模式與 Linux 雙擊支援**：
  - **Tray Popover（`400 × 580`）**：Linux 改用 Tauri 2 內建 `linux-ksni`（StatusNotifierItem D-Bus）後端，支援點兩下（與單擊／中鍵，內建 450ms 防誤關保護）開啟查碼頁，並自動偵測剪貼簿與釘選。
  - **獨立視窗（`860 × 700`）**：可由 Popover 右上角「彈出」帶入查詢詞開啟、右鍵選單開啟、或預設啟動；關閉視窗縮小常駐至系統列。
- **完整離線 WOFF2 字型**：三套改名子集轉為 WOFF2（總計 10.5 MB），罕用字與符號附精確 `unicode-range`。
- **無障礙與 IME 保護**：原生 `<button>` 與 `<dialog>`、遵循 `prefers-reduced-motion`、所有 `Escape` 快捷鍵避開 `isComposing`。

> **Linux 系統列說明**：KDE Plasma／XFCE／Cinnamon／Waybar 可左鍵單擊或雙擊 Tray 圖示直接開查碼頁；Ubuntu GNOME（`ubuntu-appindicators` 延伸）依桌面預設，左鍵單擊開選單、**點兩下或中鍵**直接彈出查碼頁（亦保留選單第一項「顯示查蝦米」）。

## 專案結構

```text
├── public/icon.png      App 與網頁圖示
├── public/data/         預合併 dataset.json、readings.json、meta.json
├── public/fonts/        WOFF2 子集字型與三份 LICENSE
├── src/core/            純 TS 查詢與注音核心（零 DOM / 零 Tauri 依賴，Phase 2 MV3 共用）
├── src/platform/        唯一平台橋接層（剪貼簿、視窗、主題、注音排列偏好）
├── src/ui/              6 套主題 Token、響應式 CSS、注音鍵盤、SVG 圖示與無 XSS DOM 元件
├── src-tauri/           Tauri v2 Rust 桌面殼（linux-ksni Tray + 獨立視窗 + 單一實例）
├── tools/               資料預合併與 WOFF2 字型管線（含 test_assets.py）
└── tests/               Vitest 單元、注音、主題 WCAG 對比與 happy-dom 互動測試
```

## 開發與建置

```bash
# 安裝、測試與建置前端
npm install
npm test
npm run build

# 啟動桌面開發模式 / 單一執行檔建置
npm run tauri dev
npm run tauri build -- --no-bundle   # 產出單一 bcsapp / bcsapp.exe

# 僅常駐系統列啟動
./src-tauri/target/release/bcsapp --tray

# 驗證資料與 WOFF2 字型（需 Python fonttools + brotli）
python3 tools/test_assets.py
```

Linux 建置相依套件（Ubuntu 24.04）：

```bash
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libssl-dev libxdo-dev
```

GitHub Actions（`.github/workflows/release.yml`）手動觸發（`workflow_dispatch`）時可勾選要編譯的平台（`linux` 預設勾選、`windows`、`macos`），並上傳**單一執行檔**（`bcsapp` / `bcsapp.exe` / `BCSapp-macos-*.zip`）至 Artifacts；推送 `v*` tag 時會建立草稿 Release。

## 資料與字型授權

| 來源 | 用途 | 授權／備註 |
|---|---|---|
| [housechou/RIME-Liur2024](https://github.com/housechou/RIME-Liur2024) | 主碼表（繁／簡／日／擴充） | 社群整理，無明確授權聲明 |
| [amigo821/my-cin-tables](https://github.com/amigo821/my-cin-tables) `boshiamy261012.cin` | 輔助碼表（`liu57a`） | 僅限非商業使用，© 行易有限公司 |
| [Unicode Unihan 18.0.0](https://www.unicode.org/charts/unihan.html) | 讀音 | Unicode License |
| [OpenCC](https://github.com/BYVoid/OpenCC) | 繁簡對照 | Apache-2.0 |
| Noto Sans CJK TC / Plangothic P1 / DejaVu Sans | 內嵌子集字型（已改名並轉 WOFF2） | SIL OFL 1.1 / Bitstream Vera（全文見 `public/fonts/LICENSE-*.txt`） |

**授權提醒**：嘸蝦米碼表著作權屬行易有限公司，本專案僅供非商業與個人學習使用。
