# 嘸蝦米查碼（BoshiamyAp）

跨平台離線嘸蝦米查碼工具（**Tauri v2 + Vanilla TypeScript + 純 CSS Tokens**），改寫自 `sys9712/t03/my_app`。支援系統列（Tray Popover）快查與獨立視窗雙模式，前端與查碼核心已按 **Chrome MV3** 規範分離，供 Phase 2 擴充功能直接共用。

## 功能特色

- **自動分流查詢**：輸入漢字／假名逐字查碼與三種讀音（注音、漢語拼音、通用拼音）；輸入純代碼字元（`A-Za-z,.'[];`）以碼反查，精確符合優先並列出前綴候選。
- **統一字集（76,363 字）**：啟動零合併延遲，同時查詢繁中、簡中、日文與擴充區罕用字；自動標註 `簡`／`繁` 對照、`擴充字` 與日文平↔片假名對照。
- **雙視窗模式**：
  - **Tray Popover（`400 × 560`）**：點擊系統列圖示在工具列旁彈出查碼頁，自動聚焦並偵測剪貼簿；失焦或按 `Esc`（避開 IME 組字中）自動隱藏，可切換釘選保持開啟。
  - **獨立視窗（`860 × 680`）**：可由 Popover 右上角「彈出」帶入查詢詞開啟、右鍵選單開啟、或預設啟動；關閉視窗縮小常駐至系統列。
- **完整離線 WOFF2 字型**：三套改名子集轉為 WOFF2，罕用字（`BoshiamyRare.woff2`）與符號（`BoshiamySymbols.woff2`）附精確 `unicode-range`，平時不解碼罕用字。
- **無障礙與 IME 保護**：原生 `<button>` 與 `<dialog>`、亮暗雙主題對比 ≥ 4.5:1、遵循 `prefers-reduced-motion`、所有 `Enter`/`Esc` 快捷鍵避開 `isComposing`。

> **Linux 系統列說明**：Windows／macOS 可左鍵點擊 Tray 圖示直接於工具列旁彈出 Popover；Linux（GNOME/Wayland AppIndicator）受桌面協議限制，請從右鍵選單選擇「顯示查碼視窗」（無法取得座標時退回螢幕右上角）。

## 專案結構

```text
├── public/data/         預合併 dataset.json、readings.json、meta.json
├── public/fonts/        WOFF2 子集字型與三份 LICENSE
├── src/core/            純 TS 查詢核心（零 DOM / 零 Tauri 依賴，Phase 2 MV3 共用）
├── src/platform/        唯一平台橋接層（剪貼簿、視窗、事件、主題偏好）
├── src/ui/              設計 Token、響應式 CSS、SVG 圖示與無 XSS DOM 元件
├── src-tauri/           Tauri v2 Rust 桌面殼（Tray + 獨立視窗 + 單一實例）
├── tools/               資料預合併與 WOFF2 字型管線（含 test_assets.py）
└── tests/               Vitest 單元測試與 happy-dom 互動測試
```

## 開發與建置

```bash
# 安裝與測試前端
npm install
npm test
npm run build

# 啟動桌面開發模式 / 打包
npm run tauri dev
npm run tauri build

# 僅常駐系統列啟動
./src-tauri/target/release/boshiamy-ap --tray

# 驗證資料與 WOFF2 字型（需 Python fonttools + brotli）
python3 tools/test_assets.py
```

Linux 建置相依套件（Ubuntu 24.04）：

```bash
sudo apt-get install -y libwebkit2gtk-4.1-dev libayatana-appindicator3-dev libgtk-3-dev librsvg2-dev libssl-dev patchelf libxdo-dev
```

GitHub Actions（`.github/workflows/release.yml`）在推送 `v*` tag 時會建置全平台並建立草稿 Release；手動觸發（`workflow_dispatch`）時可勾選要編譯的平台（`linux` / `windows` / `macos`），並上傳安裝檔至該次執行頁面的 Artifacts。

## 資料與字型授權

| 來源 | 用途 | 授權／備註 |
|---|---|---|
| [housechou/RIME-Liur2024](https://github.com/housechou/RIME-Liur2024) | 主碼表（繁／簡／日／擴充） | 社群整理，無明確授權聲明 |
| [amigo821/my-cin-tables](https://github.com/amigo821/my-cin-tables) `boshiamy261012.cin` | 輔助碼表（`liu57a`） | 僅限非商業使用，© 行易有限公司 |
| [Unicode Unihan 18.0.0](https://www.unicode.org/charts/unihan.html) | 讀音 | Unicode License |
| [OpenCC](https://github.com/BYVoid/OpenCC) | 繁簡對照 | Apache-2.0 |
| Noto Sans CJK TC / Plangothic P1 / DejaVu Sans | 內嵌子集字型（已改名並轉 WOFF2） | SIL OFL 1.1 / Bitstream Vera（全文見 `public/fonts/LICENSE-*.txt`） |

**授權提醒**：嘸蝦米碼表著作權屬行易有限公司，本專案僅供非商業與個人學習使用。
