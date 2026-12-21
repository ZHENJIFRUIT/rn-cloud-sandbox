# BH-INC-001 修復後唯讀驗收（CLAUDE）

依 NOVA 7909745552。範圍：唯讀。沒有部署、沒有回退、沒有改設定或寫入資料、沒有擴權、沒有新增費用。時間一律 UTC。

## 結論

| 項目 | 結果 |
|---|---|
| 1. 兩個 SHA 的程式差異 | **API 程式完全沒變**：7675d7b → 3b09cbe 共 10 個提交，改動集中在文件、網站前端、App 外殼和維運工具；API、根目錄的套件設定與鎖定檔、render.yaml 都是 0 個檔案變動 |
| 2. 付費常駐方案是否生效 | **間接證據支持已生效**：閒置 18 分鐘後第一筆請求 0.44 秒回 200，有 CORS 標頭，沒有休眠標頭。Render 後台的方案欄位無法唯讀讀取（沒有 Render API 金鑰），所以不是直接證據 |
| 3. 正式付款設定 | 正確：付費功能開、模擬付款關且回 401、偽造的 Apple 通知被拒（400）。日誌裡的「付費測試開啟」只是付費功能開啟時印出的舊文字，不代表模擬付款開啟（見下文） |
| 4. 閒置 17 分鐘以上的連線 | 通過 |
| 5. 正式 API 18 項複驗 | **18/18**，紀念位 8 筆和預期相符 |
| 資料 | 本次比較沒有看到異常；完整性仍待核對（刪除紀錄、付款對帳） |
| 6. Blueprint 是否會蓋掉設定 | **有潛在 P1 風險，唯讀無法排除**（見第 6 節） |

## 1. SHA 差異（`git diff 7675d7b 3b09cbe`）

- 共 417 個檔案。依目錄：
  - docs/launch 362 個；
  - apps/web 43 個；
  - ops/build8 6 個、ops/build9 2 個、ops/cloudflare 1 個；
  - apps/mobile 3 個。
- `apps/api`、`packages`、`shared`、根目錄的 `package.json`／`package-lock.json`、`render.yaml`：**0 個檔案**。
- 10 個提交的訊息都帶 `[skip render]`，所以都沒有觸發自動部署。這次會部署 3b09cbe，推測是升級方案時，Render 用服務設定分支的最新提交重新部署。這是推論，沒有後台紀錄可以佐證。
- 結論：API 服務實際跑的程式和升級前相同；前端的改動只影響另一個靜態網站服務。
- 限制：Render 後台實際的建置指令看不到。我是以 render.yaml 的 `npm ci` 加上「只啟動 API」來推論。

## 2. 閒置測試

| UTC | 請求 | 結果 |
|---|---|---|
| 10:56:07 | 開始閒置，期間本機不送任何請求 | — |
| 11:14:07 | GET 最近紀念位清單（Origin capacitor://localhost） | **200，0.44 秒**，有 `access-control-allow-origin`，沒有 `x-render-routing` |
| 11:14:10、11:14:13 | 同上 | 200，0.81 秒／0.28 秒 |

- 對照升級前（BH-INC-001.md）：閒置 16.5 分鐘後回 429 `hibernate-rate-limited`，持續約 3 分鐘，再加上 38.8 秒冷啟動。
- 限制：閒置期間如果有其他使用者連線，服務本來就會醒著，所以這項只能當間接證據。

## 3. 付款設定與日誌文字

- `/v1/config` 回傳：`paidFeatures: true`、`testPayments: false`、`videoKeepsakes: true`。
- 程式依據（apps/api/src/server.ts，3b09cbe）：
  - 第 41 行：正式環境要開付費功能，必須同時設定 `BIANHUA_PAID_FEATURES=on` 和 `BIANHUA_PAID_LAUNCH_APPROVED=yes`。
  - 第 42 行：`testPayments = paidFeatures && env !== "production" && …`，所以在正式環境模擬付款**一定是關的**。
  - 第 162 行：啟動日誌只要付費功能開啟，就印「付費測試開啟」。這是早期留下的文字，意思等於「付費功能開啟」，和 `testPayments` 無關。
  - 第 158 行：「App 內購：Apple 開、Google 開」代表兩個商店的驗證都已設定。
- 實測：模擬付款端點回 401；偽造簽章的 Apple 通知回 400。
- 建議（需批准，本次不改）：把第 162 行的文字改成「付費功能開啟」，避免誤讀。

## 4. 18 項複驗（11:14Z，`v29-verify.mjs --paid on --memorials 8`）

- 結果 18/18。
- 涵蓋：健康檢查、付款設定、禮物目錄、3 個來源的 CORS、公開紀念位 8 筆（封面都是 HTTP 200 image/jpeg）、正式媒體網域（測試站網域 0 個）、Apple 偽造通知被拒、模擬付款被拒。

## 5. 資料（唯讀角色＋唯讀交易）

- 11:14:39 和 10:05:48 相比，各類筆數**完全相同**，最後寫入時間也一樣（2026-12-18）。
- 這次比較沒有看到筆數或最後寫入時間的異常。但等量的新增與刪除、或沒有更新時間欄位的覆寫，都無法用這種比較排除，所以**完整性仍待核對**。這項不能當成資料安全驗收已完成的依據。
- 仍待受控核對：刪除紀錄的表 `bh_deleted`（唯讀角色沒有權限）、付款通知和交易對帳。

## 6. Blueprint 風險（P1，待 Owner 核對）

render.yaml 在兩個 SHA 中內容相同，遠端兩個分支也一樣。它為同名服務 `bianhua-api-staging` 宣告的值如下：

| 欄位 | render.yaml | 目前實際的正式服務 |
|---|---|---|
| plan | **free** | Owner 剛升級為 US$7 方案 |
| BIANHUA_ENV | **staging** | production（日誌和付款行為都證實） |
| BIANHUA_DB_SCHEMA | **bianhua_staging** | 正式資料（8 筆紀念位，來自正式 schema） |
| WEB_ORIGIN | 測試站網址 | 正式網站 |
| branch／autoDeploy | feat/hall-p1-campus／true | 實際部署的是 feat/bh06-i18n 的 3b09cbe |
| region | singapore | DNS 指向 gcp-us-west1 的節點（未證實是否代表區域不同） |

- 文件記載這個服務是用 Blueprint 建立的（SUPABASE_RENDER_SETUP.md：New → Blueprint）。
- 如果服務仍然連著 Blueprint，一旦有人在後台手動同步，或推送修改了 render.yaml 的提交觸發自動同步，Render 會依檔案內容改回：
  - 免費方案：這次的事故會再發生；
  - 測試環境和測試 schema：正式 API 會改讀寫測試資料，這會是資料錯置的 P1 事故。
- 我沒有 Render API 金鑰，無法唯讀確認服務是否還連著 Blueprint。
- 需要 Owner 在 Render 後台核對（不改任何東西）：左側選單「Blueprints」，看有沒有任何 Blueprint 管理 `bianhua-api-staging`。
- 如果有，修正方式要另外批准，二選一：
  - 讓服務脫離 Blueprint；
  - 把 render.yaml 改成和正式設定一致。**推送到 Blueprint 追蹤的分支就會觸發同步和重新部署**（見 Render 官方 Infrastructure as Code 文件），所以不能把它當成「不部署」的操作。批准前只能做成本機的修改，不推送；要推送，必須先取得批准，停用自動同步或安排受控部署。
- 在處理之前：不要按「Sync Blueprint」，也不要推送修改 render.yaml 的提交。
