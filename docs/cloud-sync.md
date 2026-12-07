# 私人雲端同步設定

1. 在私人 Google Sheets 開啟「擴充功能 → Apps Script」，將 server/Code.gs 完整貼入 Code.gs。
2. Learning Hub 首頁「私人雲端同步」點產生隨機金鑰，複製 64 位十六進位字串。不要分享金鑰。
3. Apps Script 專案設定 → 指令碼屬性（Script properties）新增 SYNC_TOKEN，值為剛才金鑰。
4. 儲存程式，執行 setupLearningHub，依畫面授權 Google Sheets。它會取得綁定的試算表 ID，驗證 Events 與 Teacher Summary 欄位。
5. 部署 → 新增部署 → 網頁應用程式。執行身分：我；誰可以存取：任何人（必須允許匿名 HTTPS POST，服務本身另驗證金鑰）。試算表仍保持私人。若不接受匿名端點，勿部署；目前沒有 Google OAuth 替代流程。
6. 複製 /exec URL，貼入 Learning Hub，同一金鑰已在頁面欄位；儲存設定並同步。
7. 完成一題、回首頁或結果頁，查看伺服器已確認及待傳數下降，確認私人試算表出現 Events。若 CORS 或部署錯誤，佇列不會清空；請勿重設本機資料。Apps Script 跨來源回應必須實測，不能用 no-cors 冒充成功。

## 安全及界線

單使用者 HTTPS bearer token，僅能寫入事件，無讀取 API；不是 Google 帳號 OAuth。金鑰由使用者在本機生成，存在瀏覽器 localStorage 和 Apps Script Script Properties，不進 Git、備份或事件。端點公開但未授權請求無法寫入；仍有被濫用配額的風險。停用可停止傳送；更換金鑰需要同步更新兩端。請避免在共用裝置啟用。伺服器只接受有界限的批次，鎖定並依 event_id 去重，防止試算表公式注入。此方案是個人學習分析，不是高安全多人服務；客戶端答案及時間為自報資料。

## 教師讀取

透過已授權 Google Drive connector 讀取私人試算表的 Teacher Summary、Events；先依課程與模式分類，預習/補救不混入正式召回率；以錯誤選項與樣本數判斷弱項，不把反應時間等同於能力。legacy_* 是舊版快照，不與逐題事件直接相加。Teacher Summary 為累計正式答案統計，正式授課前另依日期及題目分析。無法讀取時明確說明，不假設學習結果。
