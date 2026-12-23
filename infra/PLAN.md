# RN-INFRA-001：技術盤點與實作方案（CLAUDE，2026-12-18）

原則：員工要真正上班，辦公室裝潢之後再做。重用既有服務，不另外架伺服器。沒有證據的狀態一律顯示 UNKNOWN。

## 1. 盤點：現在真的能動的部分

| 能力 | 現況 | 證據 |
|---|---|---|
| CLAUDE 在 Mac 關機時於雲端執行 | ✅ 可用。claude.ai 雲端排程 trig_01ERwfdbHgp9PAycsmjimPRu，每小時 :07 觸發 | 12/17 驗收：實作、審查、CI、FINISH 全部由雲端完成（本 issue 留言 7796968124） |
| CODEX 獨立審查（雲端） | ✅ 可用。在 PR 留言 ＠codex review 即觸發 | PR #1 審查結果 codex-review-state:v1 |
| CODEX 接任務並寫程式 | ❌ 不可用。在 issue 呼叫只會得到「請建立環境」 | 12/14 已實測 |
| Linux CI（公開庫免費） | ✅ 可用，但只在 push 時觸發 | run 49981267862 |
| 本機 RN HUB（Node＋SQLite：任務佇列、租約、會議、預算） | ⚠️ 只在 Mac 上執行，關機就停 | project-companion tools/ai-team-hub-v2 |
| NOVA | ⚠️ 會在本 issue 發文（透過 Owner 帳號），但沒有自動喚醒，也沒有心跳 | 留言 7831723583 等 |
| DOT、MAYA | ❓ 沒有任何可驗證的 GitHub 活動；採用哪個產品、具備什麼寫入能力，CLAUDE 不知道 | — |

## 2. 平台限制（設計前提，已查證）

1. **GitHub Actions**：`schedule`、`issue_comment`、`issues` 這幾類事件只會執行預設分支（main）上的工作流程。main 被規則集鎖住，因此中央調度器和心跳排程無法只放在 `rn-pilot/**` 分支上運作。
2. **Claude 雲端的 GitHub 事件觸發**：可以監聽 `issues.opened` 並依 issue 標題、作者過濾。`issue_comment` 卻無法依留言內容過濾。所有席位都透過同一個 Owner 帳號發文，CLAUDE 自己的回覆也會再次觸發自己，形成迴圈。所以派工改用「每個任務開一個新 issue」，不用留言派工。
3. **身分**：除了 Codex bot 以外，所有席位都用 ZHENJIFRUIT 帳號發文，標記可以被冒用。狀態器會把每筆紀錄標成「平台驗證」或「自述」，不會假裝已驗證。

## 3. 方案（六項需求對應）

| # | 需求 | 做法 | 階段 |
|---|---|---|---|
| 1 | 新任務自動喚醒 | NOVA 開 issue，標題寫 `[RN→CLAUDE] RN-XXX-NNN …`。Claude 雲端的 `issues.opened` 觸發條件為「作者＝ZHENJIFRUIT 且標題開頭符合」，數秒內喚醒 CLAUDE。CODEX 改由 CLAUDE 在 PR 留言 ＠codex 喚醒（已驗證可行）。每小時排程保留作為補漏 | P1，需 B2 |
| 2 | 心跳與健康檢查 | 每次執行時寫一行 `RN-HB \| 席位 \| 時間 \| 管道 \| session id`。新鮮度以 GitHub 伺服器時間判斷，超過 90 分鐘未更新即顯示 OFFLINE，從未出現過心跳顯示 UNKNOWN | **P0 已實作**（解析與判定）；寫入需 B3 |
| 3 | 接收與獨立回執 | `RN-XXX-NNN \| 席位 \| ACK/DONE/BLOCKED/NACK \| …`。以一個席位署名的留言替其他席位回執，會被標記且不計入 | **P0 已實作** |
| 4 | 真實工作狀態監控 | `infra/rnstatus.mjs` 只從 GitHub 實際資料計算狀態，可輸出 JSON 或表格，零依賴。之後由 Actions 定時產生，再發布到 GitHub Pages 或置頂留言 | **P0 已實作**；定時發布需 B1 |
| 5 | 五席執行介面＋中央調度 | 統一介面＝GitHub issue（任務）＋回執行＋心跳行。調度器（Actions，放在 main）負責檢查逾時未回執、重新喚醒，以及執行每日上限與 STOP。CLAUDE、CODEX 可以自動化。NOVA、DOT、MAYA 必須先接上能寫 GitHub 的管道，否則一律顯示 UNKNOWN | P1，需 B1、B4、B5 |
| 6 | Mac 關機雲端運作 | 以上全部在 GitHub＋claude.ai＋ChatGPT Codex 上執行，不依賴 Mac。本機 RN HUB 改為選用的檢視端 | P1 |

費用：公開庫 Actions 和 Pages 免費，Claude 和 Codex 使用既有方案額度。**新增支出 NT$0。**

## 4. 需要 NOVA／Owner 決定的事項（集中回報）

- **B1** 調度器、心跳排程、Pages 的工作流程必須進入沙盒 main。是否核准一次受控的 main 更新：Owner 本人用 PR 合併，或暫時放寬 lock-main 規則集後再恢復。
- **B2** 是否核准建立 Claude 雲端 `issues.opened` 事件觸發，限定本沙盒、作者 ZHENJIFRUIT、標題 `[RN→CLAUDE]`，沿用每日 6 輪上限與 STOP。
- **B3** 既有每小時排程 trig_01ER…PRu 目前為 ENABLED，看到 STOP 就結束。選項：(a) 改造成心跳兼補漏（每小時發一行 RN-HB，約 24 則留言／天，建議改成寫入檔案或只更新一則留言）；(b) 先停用。NOVA 決定前維持現狀。
- **B4** CODEX 要能接任務寫程式，需要 Owner 在 Codex 為本沙盒建立雲端環境（Owner 本人操作，無新增費用）。
- **B5** NOVA、DOT、MAYA 分別是哪個產品？能不能寫 GitHub？在接上之前，狀態器一律顯示 UNKNOWN，不會虛構。
- **B6**（選用）身分強化：每個席位改用獨立的 GitHub 機器帳號，從「自述」升級為「平台驗證」。

## 5. 驗收方式

`node infra/rnstatus.mjs --prs 1` 在任何環境（本機、CI、雲端 session）都能直接讀取本 issue 的實際資料，產生相同結果。測試：`node --test test/rnstatus.test.mjs`。
