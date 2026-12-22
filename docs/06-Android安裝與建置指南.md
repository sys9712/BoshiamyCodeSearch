# 06｜Android APK 安裝與建置指南

**查蝦米（BCSapp）** Android 版直接由既有 **Tauri v2** 專案建置，完整共用離線核心、76,363 統一字集、三套 WOFF2 子集字型、6 套主題、雙排列螢幕注音鍵盤與字根／抽考功能。

---

## 1. APK 規格

| 項目 | 規格 |
|---|---|
| **桌面顯示名稱** | `查蝦米` |
| **Application ID** | `tw.sys9712.bcsapp` |
| **目標架構** | `arm64-v8a`（`aarch64`，涵蓋絕大多數現代 Android 手機） |
| **最低／目標版本** | Android 7.0（API 24）以上 ／ API 36 |
| **離線特性** | 100% 離線運作，零外部網路請求 |
| **簽章方式** | 正式 Release Keystore（`bcsapp-android.jks`，PKCS12 RSA-2048） |

---

## 2. 手機安裝步驟（側載 APK）

1. 從私人 Google Drive **`BCSapp（查蝦米）文件`** 資料夾，或 GitHub Actions **`BCSapp-android`** Artifact 下載 **`BCSapp-android-arm64.apk`**。
2. 在手機上點開該 APK 檔；若系統提示安全性限制，前往設定允許該瀏覽器／檔案管理器 **「安裝不明應用程式」**。
3. 完成安裝後，桌面會出現琥珀底白框「嘸」字圖示 **「查蝦米」**。

> **保留資料覆蓋更新**：只要新版 APK 使用同一把 `bcsapp-android.jks` 簽章，直接安裝即可覆蓋升級，保留既有常忘字收藏、查詢紀錄與外觀主題。

---

## 3. Android 版功能邊界

- **完整保留**：多向查碼、萬用字元／同音／拼音查字、點大字複製與對照字／注音跳轉、可收放雙排列注音鍵盤、6 套 WCAG AA 主題、`字根`／`抽考` 分頁、星號收藏、JSON 匯出／匯入、最近 12 筆紀錄。
- **自動隱藏桌面限定功能**：系統列 Tray、釘選、彈出獨立視窗、全域快捷鍵、開機自動常駐。
- **版面適配**：已啟用 `viewport-fit=cover` 與 `env(safe-area-inset-*)` 安全區留白、輸入框 `16px` 防自動縮放，並在 `≤ 390px` 窄螢幕隱藏標題文字以避免分頁重疊。
- **目前不含**：系統級輸入法（IME）與懸浮查碼窗。

---

## 4. 簽章金鑰備份與 GitHub Actions Secrets

`bcsapp-android.jks` 與密碼備忘 **`bcsapp-android-keystore-info.txt`** 已嚴格 `.gitignore`，僅備份於您的 **私人 Google Drive `BCSapp（查蝦米）文件` 資料夾**（嚴禁 commit 至公開 GitHub 倉庫）。

若希望未來 GitHub Actions CI 建置出的 APK 維持相同簽章（可直接覆蓋安裝），請於 GitHub Repo → **Settings → Secrets and variables → Actions** 新增：

| Secret 名稱 | 值 |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | `base64 -w 0 bcsapp-android.jks` 的完整輸出 |
| `ANDROID_KEYSTORE_PASSWORD` | `bcsapp-android-keystore-info.txt` 內的 Store Password |
| `ANDROID_KEY_ALIAS` | `bcsapp` |
| `ANDROID_KEY_PASSWORD` | `bcsapp-android-keystore-info.txt` 內的 Key Password |

> 未設定上述 Secrets 時，CI 會自動退回 debug keystore 簽章並在 log 發出警告。

---

## 5. 本機重新建置指令

需求：Node.js 22、Rust `aarch64-linux-android` target、OpenJDK 21、Android SDK（`android-36`、`build-tools;36.0.0`、`ndk;27.2.12479018`）。

```bash
export ANDROID_HOME=/opt/android-sdk
export NDK_HOME="$ANDROID_HOME/ndk/27.2.12479018"

# 若有既有 bcsapp-android.jks，請放置於 src-tauri/gen/android/ 并建立 keystore.properties
npx tauri android build --apk --target aarch64
```

輸出位置：`src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk`。
