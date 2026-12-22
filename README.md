# 查蝦米（BCSapp）

跨平台離線嘸蝦米查碼工具（**BCSapp / BoshiamyCodeSearch App**，**Tauri v2 + Chrome MV3 擴充功能 + Vanilla TypeScript + 純 CSS Tokens**）。桌面版支援系統列（Tray Popover）快查與獨立視窗，瀏覽器版支援 Popup、Side Panel 與反白右鍵查詢，共用同一套離線核心、字集與 WOFF2 字型。

> 完整文件請見 [`docs/`](./docs/)：[專案總覽與系統架構](./docs/01-專案總覽與系統架構.md) · [使用者操作手冊](./docs/02-使用者操作手冊.md) · [Chrome 擴充功能安裝指南](./docs/03-Chrome擴充功能安裝與使用指南.md) · [開發建置與測試指南](./docs/04-開發建置與測試維護指南.md) · [授權與版本紀錄](./docs/05-資料字型授權與版本變更紀錄.md) · [Android APK 安裝與建置指南](./docs/06-Android安裝與建置指南.md)

## 功能特色

- **多向自動查詢（含常用字優先排序）**：
  - **以字查碼**：輸入漢字／假名逐字查碼與三種讀音（注音、漢語拼音、通用拼音），標註 `最簡` 推薦碼；點大字複製該字、點對照字或注音徽章直接跳轉查詢。
  - **以碼反查與萬用字元**：輸入代碼（`A-Za-z,.'[];`）反查精確與前綴符合字，支援 `?`／`*` 萬用字元（如 `O?F`、`O*F`），並保留原有標點字碼（`'`、`''`、`'''`、`'V`）。
  - **注音／同音／拼音查字**：支援注音（`ㄨˇ`）、螢幕注音鍵盤、同音字（`'蝦`）、漢語／通用拼音（`'xia`、`'wu3`、`'jhih1`、`'lv3`），依 Big5 第一級常用字（5,401 字）優先排序。
- **三大精簡分頁**：`查碼` ｜ `字根`（26 鍵形音義口訣＋一碼／兩碼簡碼表）｜ `抽考`（常忘字收藏／一二碼簡碼／常用字隨機、漸進提示、標準碼與簡碼皆算對）。
- **常忘字收藏與查詢紀錄**：支援星號收藏、JSON 匯出／匯入備份與最近 12 筆紀錄（首頁空狀態自動收合說明）。
- **可收放雙排列注音鍵盤**：點擊搜尋欄右側「ㄅ」展開／收合，切換「順序分區（ㄅㄆㄇㄈ）」與「標準大千（ㄅㄉˇˋ）」。
- **六種外觀主題與跨視窗即時同步**：暖紙、晴藍、竹青（淺色）與墨硯、夜海、松夜（暗色），皆達 WCAG AA 對比 ≥ 4.5:1；主題、注音排列、自動剪貼簿、快捷鍵、收藏與紀錄於各視窗／分頁即時同步。
- **多端支援（桌面／Chrome MV3／Android）**：
  - **Tray Popover（`560 × 640`）**：右方字碼單行不換行；Linux 使用 `linux-ksni` 後端支援雙擊／單擊（含 450ms 防誤關保護）；喚出時自動切回「查碼」分頁。
  - **獨立視窗（`860 × 700`）**：關閉時縮小常駐系統列；提供剪貼簿自動秒查開關（預設關閉、≤ 12 字）、全域快捷鍵（預設 `Alt+Shift+B`，Wayland 提供 `bcsapp --tray` 指令複製）與開機自動常駐（預設關閉）。
  - **Chrome MV3 擴充功能（`BCSapp-chrome-ext.zip` / `.crx`）**：工具列 Popup（`560 × 600`、`Alt+Shift+B`）、反白右鍵選單 → Side Panel、一鍵彈出新分頁；最小權限 `["storage", "contextMenus", "sidePanel"]`，100% 離線。
  - **Android APK（`BCSapp-android-arm64.apk`）**：`arm64-v8a` 離線獨立 App（桌面名 `查蝦米`），支援安全區域留白與雙排列注音鍵盤。
- **簡明高對比圖示**：`tools/build_icons.py` 產生粗體白字外框「嘸」圖示（琥珀底 `#B45309`＋米白框 `#FEF3C7`），於深淺色系統列、瀏覽器工具列與手機桌面皆易辨識。
- **完整離線 WOFF2 字型**：三套改名子集轉為 WOFF2（總計 10.6 MB），罕用字與符號附精確 `unicode-range`。
- **無障礙與 IME 保護**：原生 `<button>` 與 `<dialog>`、遵循 `prefers-reduced-motion`、所有 Enter／Escape 快捷鍵避開 `isComposing`。

> **Linux 系統列說明**：KDE Plasma／XFCE／Cinnamon／Waybar 可左鍵單擊或雙擊 Tray 圖示直接開查碼頁；Ubuntu GNOME（`ubuntu-appindicators` 延伸）依桌面預設，左鍵單擊開選單、**點兩下或中鍵**直接彈出查碼頁（亦保留選單第一項「顯示查蝦米」）。

## 專案結構

```text
├── public/icon.png      App 與網頁圖示（外框粗體「嘸」）
├── public/data/         預合併 dataset.json（含 Big5-L1 common 排序）、readings.json、meta.json
├── public/fonts/        WOFF2 子集字型與三份 LICENSE
├── extension/           Chrome MV3 manifest.json、background.ts、icons/ (16–128px)
├── docs/                6 份繁體中文專案 Markdown 文件
├── src/core/            純 TS 查詢、注音、26 鍵字根與抽考核心（零 DOM / 零 Tauri / 零 Chrome 依賴）
├── src/platform/        唯一平台橋接層（Tauri 桌面 / Android / Chrome MV3 / Web 同步與視窗能力）
├── src/ui/              6 套主題 Token、字根／抽考視圖、注音鍵盤、SVG 圖示與無 XSS DOM 元件
├── src-tauri/           Tauri v2 Rust 桌面與 Android 專案（gen/android、linux-ksni Tray、global-shortcut、autostart）
├── tools/               資料合併、圖示產生、WOFF2 字型、擴充功能打包與 CRX3 簽章腳本（build_extension.mjs、pack_crx.mjs）
└── tests/               Vitest 單元、注音、主題對比、UI、Android 與擴充功能整合測試
```

## 開發與建置

```bash
# 安裝、測試與建置前端
npm install
npm test
npm run build

# 打包 Chrome MV3 擴充功能（同時輸出 dist-ext/、BCSapp-chrome-ext.zip 與 .crx）
npm run build:ext

# 建置 Android arm64 APK（需 JDK 21、Android SDK/NDK 27 與 aarch64-linux-android target）
npx tauri android build --apk --target aarch64

# 啟動桌面開發模式 / 單一執行檔建置
npm run tauri dev
npm run tauri build -- --no-bundle   # 產出單一 bcsapp / bcsapp.exe

# 僅常駐系統列啟動（亦可綁定 Wayland 系統快捷鍵）
./src-tauri/target/release/bcsapp --tray

# 重新產生高對比圖示與驗證資料／WOFF2 字型（需 Python fonttools + brotli + pillow）
python3 tools/build_icons.py
python3 tools/test_assets.py
```

Linux 建置相依套件（Ubuntu 24.04）：

```bash
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libssl-dev libxdo-dev
```

GitHub Actions（`.github/workflows/release.yml`）手動觸發（`workflow_dispatch`）時可勾選要編譯的目標（`linux` 與 `chrome` 預設勾選，另可勾選 `windows`、`macos`、`android`），並上傳 Artifacts（`BCSapp-chrome-ext`、`BCSapp-android`、`BCSapp-linux`、`BCSapp-windows`、`BCSapp-macos-*.zip`）；推送 `v*` tag 時會建立草稿 Release。

## 資料與字型授權

| 來源 | 用途 | 授權／備註 |
|---|---|---|
| [housechou/RIME-Liur2024](https://github.com/housechou/RIME-Liur2024) | 主碼表（繁／簡／日／擴充） | 社群整理，無明確授權聲明 |
| [amigo821/my-cin-tables](https://github.com/amigo821/my-cin-tables) `boshiamy261012.cin` | 輔助碼表（`liu57a`） | 僅限非商業使用，© 行易有限公司 |
| [Unicode Unihan 18.0.0](https://www.unicode.org/charts/unihan.html) | 讀音 | Unicode License |
| [OpenCC](https://github.com/BYVoid/OpenCC) | 繁簡對照 | Apache-2.0 |
| Noto Sans CJK TC / Plangothic P1 / DejaVu Sans | 內嵌子集字型（已改名並轉 WOFF2） | SIL OFL 1.1 / Bitstream Vera（全文見 `public/fonts/LICENSE-*.txt`） |

**授權提醒**：嘸蝦米碼表著作權屬行易有限公司，本專案僅供非商業與個人學習使用。
