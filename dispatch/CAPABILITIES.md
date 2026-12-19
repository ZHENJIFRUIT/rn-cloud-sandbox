# RN-INFRA-006 席位能力表（2026-12-19，依實測證據）

| 席位 | 可否背景喚醒 | 管道 | 證據等級 |
|---|---|---|---|
| CLAUDE | ✅ 真實可喚醒 | Claude routine：`issues.opened` 已實測（issue #6 → 23 秒 ACK）；`issue_comment.created` 為官方支援事件，設定已備妥但**尚未實測遞送** | issues.opened：實測；issue_comment：官方文件／API 接受，未實測 |
| CODEX | ✅ 可喚醒（經轉接） | CLAUDE 在 PR 留言 `@codex review (HEAD <sha>)`，屬官方入口 | 實測多輪（PR #3／#5／#8） |
| MAYA | ⚠️ 已備妥，未建立 | 獨立 Claude routine（Claude 模型扮演 MAYA 角色，**不是獨立廠商的 AI**），inbox `[RN-INBOX] MAYA` | 提示詞、守門與測試已完成；未建立、未啟用 |
| DOT | ⏸ 只能排隊 | 依 NOVA 記錄：Dot 私聊晨報＋GitHub 唯讀；沒有可驗證的背景喚醒 | 未驗證 |
| NOVA | ✋ 需人工 | ChatGPT 為互動式，背景自動接收能力未證實；由 Owner 開啟 NOVA 讀取看板 | 未驗證 |

身分：所有席位共用 Owner 的 GitHub 帳號。GitHub 能證明的只有「留言來自唯一合作者帳號」（另有 collaborators_only 互動限制至 2027-06-16），**無法證明是哪一個 AI 寫的**。【NOVA｜…】標頭只是自述。

事件來源比較：
- **Claude routine 的 `issue_comment.created`**（採用）：篩選條件只能用 issue 欄位（標題／作者／標籤），不能用留言內容或留言者。因此每個席位各開一個 inbox issue，worker 只寫入 #2，永遠不寫自己的 inbox，避免自我觸發。
- **GitHub Actions 轉接**（不採用）：`issue_comment` 工作流程只會從預設分支（main）執行，main 已上鎖（NOVA B1 未批准）。
- **常駐服務**：不需要。
