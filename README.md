# AI Engineering Learning Hub

手機優先的工程知識練習平台，採用 GitHub Pages、Vanilla JavaScript、JSON、IndexedDB 與 PWA。無需後端或 AI API。

## MVP v0.1

- W01D01P1 Section 1.1–1.4 共 46 題，涵蓋 C++17 型別、二補數、初始化、溢位、整數提升、浮點精確度與飽和運算。
- 單選、多選、是非、填空、程式輸出與程式碼填空。
- 每日 10 題、章節練習、完整題庫、錯題重練。
- IndexedDB 儲存每題作答與測驗結果；正確後間隔 1、3、7、14、30 天，答錯後重設為一天。
- 優先到期題，再選新題，不足時提前複習其他題目。
- JSON 備份與還原；本機紀錄不會上傳，也不跨裝置自動同步。
- Service Worker 快取網站；首次使用需要網路。更新網站後重新開啟以取得新版。
- 題庫與答案為公開資料，不包含個人原始作答或成績。

## 開發與測試

使用 Node.js 20+ 執行：

```sh
node --test tests/quiz.test.mjs
python3 -m http.server 8000
```

開啟 http://localhost:8000 。請勿直接以 file:// 開啟 HTML。

## GitHub Pages

Settings → Pages → Deploy from a branch → main → / (root)。

iPhone：Safari 開啟網站，透過分享選單加入主畫面。實際安裝及離線行為依瀏覽器版本而異。

## 題庫維護

題目定義在 data/cpp/w01d01p1.json，穩定 ID 用於對應本機複習紀錄。增題時勿改動既有 ID。新增課程檔案時需更新 app.mjs 的載入清單及 Service Worker 快取版本與資產清單。MVP 尚未提供通用課程索引、跨裝置同步或程式編譯器。
