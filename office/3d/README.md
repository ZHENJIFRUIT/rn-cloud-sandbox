# RN 101 3D AI 總部 — 開發原型（RN101-3D-001）

唯讀、隔離分支 `rn-pilot/office-3d-001`。**未部署。** 不寫入任何地方、不動 STOP、不需要 token。

## 內容
- RN-OFFICE-003：三層樓 RN 101 總部。預設「外觀」（入口雨遮、玻璃帷幕、約 6 公尺高的招牌位置）；1F 接待大廳（櫃台、等候區、電梯廳）；2F AI 員工辦公區（NOVA 指揮台、五個工位、會議室，六位人物移到此層）；3F MANAGER ROOM（RIVER 是真人，不畫人物）。底部按鈕「外觀／1F／2F／3F」，鍵盤 1–4，切換播放電梯門開關、鏡頭 0.8 秒內平滑移動。
- 每層在第一次進入才建立；離開的樓層隱藏，超過兩次切換沒回去就 dispose（`lib/floors.mjs`）。
- 效能分級（`lib/tier.mjs`）：依 hardwareConcurrency、deviceMemory、螢幕寬度、觸控選 low／high；`?tier=low|high` 強制；連續 3 秒平均 FPS < 30 自動降 low。low＝像素比 ≤1、無 antialias、圓形段數減半；high＝像素比 ≤1.5；兩級都無陰影。靜態家具合併成單一網格，各層 ≤ 60 個 draw call、約 0.3–7.6k 三角形（測試上限 60,000／150）。
- MAYA GLB 介面預留：`mountAsset(slot, object3D)`，插槽見 `lib/build.mjs` 的 `ASSET_SLOTS`；沒有資產時用內建幾何，此任務不載入任何檔案。
- 六位原創角色（程式內以基本幾何建成，每人一個識別配件），頭上狀態框，點人物看工作／STOP／授權／最後活動與 GitHub 證據連結。
- 操作：單指旋轉、雙指縮放與移動（距離與角度受限，鏡頭不會穿出地板）。

## 資料與規則（`lib/model.mjs`，測試 `test/office3d.test.mjs`）
- 資料＝RN OWNER CENTER 快照（`office/collect.mjs` 產生，`project()` 投影，已過 `assertPublicSafe`）；沒有快照時由瀏覽器唯讀讀取公開 GitHub。
- 人物動作只來自快照中的紀錄：執行中＝打字、待接單＝張望、已完成＝靜坐、受阻／失敗＝紅燈閃、STOP＝靜止＋STOP 牌、無紀錄＝灰色靜止「未知」。
- STOP 優先於工作狀態；讀不到 STOP＝「STOP 未知」，不會顯示成無 STOP。
- MUSE 尚無資料來源 → 永遠顯示未知。
- 交接動畫（文件從 NOVA 指揮台飛到工位）只對應快照中有真實派工留言（`dispatchUrl`）的任務，且 24 小時內才播放。
- 模擬模式只在 `?sim=1`：黃色橫幅、每個標籤都寫「模擬」，不與真實資料混用、不快取。
- 證據連結只接受本公開 repo 的 GitHub 網址。

## 效能（iPhone／Intel 8GB Mac）
見上方效能分級；Lambert 材質、分頁隱藏時停止繪製。
手機直向自動拉遠鏡頭；狀態框重疊時縮成「名稱＋顏色」，拉近或點人物看完整內容。

## 本機預覽
```sh
TZ=UTC node --test test/office3d.test.mjs
GITHUB_TOKEN=$(gh auth token) node office/collect.mjs --out office/app/snapshot.json --summary   # 真實唯讀快照（可省略）
node office/scripts/serve.mjs            # http://127.0.0.1:8787/office/3d/   （模擬：/office/3d/?sim=1）
node office/3d/scripts/check3d.mjs /tmp/rn101-shots    # 模擬 iPhone 390×844 與桌機 1280×800（軟體繪圖，FPS 僅供參考）
```
`check3d.mjs` 是模擬，不是 iPhone 驗收；真機驗收需在核准的測試網址上由 Owner 以 iPhone Safari 操作。

## 尚未做／待決策
- 測試網址：未部署（需 Owner／NOVA 核准部署方式，沿用 RN-OFFICE-002 的 B/C 提案）。
- MUSE、DOT 無可驗證通道 → 未知；CODEX 審查事件尚未進入快照（目前只有派工交接）。
- 角色外觀目前為占位原創幾何，待 MAYA 角色規格、DOT 開源資產研究後替換（須先登錄 ASSETS.md）。
- 租戶隔離（MUSE 研究）未開始。
- 執行中降到 low 時 antialias 無法在既有 WebGL context 關閉（瀏覽器限制），其餘（像素比、段數）會生效。
- 真機（iPhone／Intel MacBook Air）效能未驗證；3 秒 FPS 降級閾值需實機調校。

## MAYA models (RN-OFFICE-004)

`lib/assets.mjs` loads the four GLBs in `assets/` with the vendored `GLTFLoader`, only names listed in `assets/MANIFEST.json`:
the file is fetched as an `ArrayBuffer`, its size and sha256 (`crypto.subtle`) must equal the manifest, and a GLB with any
`uri` is refused, before it is parsed. Any failure (or no `crypto.subtle`) is final for the session — no retry — keeps the
built-in geometry and shows one line, 「素材未載入，使用內建模型」, in the corner.

- Exterior: `sign-*` nodes of `facade-sign-staff.glb` replace the built-in sign plate.
- 1F / 2F / 3F: `lobby.glb`, `staff-floor.glb`, `chairman-office.glb` are fetched the first time that floor is entered and
  replace the floor's built-in furniture (merged per material, so a floor stays under 150 draw calls). The lift frame, floor
  labels and tap areas stay. Disposing a floor disposes its GLB geometry and materials.
- 2F figures wear the `*-body` subtrees of the facade file at their desks. Motion, the half-transparent 未知 state, the STOP
  marker and the status sheet are the existing status-driven code; GLB animation clips are never played.
- Camera defaults come from the screen aspect ratio (`lib/frame.mjs`): portrait phones pull back so the furniture takes
  at least 60 % of the width; the exterior view always shows the whole building.
- `scripts/check3d.mjs` tolerates exactly one 404 — `office/app/snapshot.json`, absent by design (live GitHub read) — and
  requires the on-screen source 「瀏覽器即時讀取公開 GitHub」.

## 互動式總部（RN-OFFICE-011）

- 1F 接待員：固定站在櫃台後的原創人偶，點擊後介紹公司、樓層，並帶訪客前往 NOVA 或 MANAGER ROOM。不是 AI 席，沒有工作狀態。
- 訪客人偶（`lib/visitor.mjs`、`lib/avatar.mjs`、`lib/walk.mjs`）：暱稱加六款外觀，點地板或 WASD 移動，碰撞與尋路由畫面上的樓層幾何推算。只存在本分頁的 `sessionStorage`，不上傳，也沒有模擬訪客。
- 任務卡：名稱、進度（三步紀錄）、時間、耗時、成果、下一筆與證據。成果只取自 DONE 回執的固定欄位，且帳本也要是完成，並標示「回報自述」。NOVA 顯示派工紀錄，CODEX 顯示開發席回報的審查紀錄。
- NOVA 黑板（`lib/novaboard.mjs`）：只查已載入的公開快照，不是 AI 對話。需求草稿不會送出。安全通訊方案見 `NOVA-COMMS-PLAN.md`。
- MANAGER ROOM：RIVER｜MANAGER、公司客服信箱（`mailto:`）。專案諮詢、商業合作、預約為預留，沒有動作。
- 檢查：`node office/3d/scripts/check011.mjs <輸出資料夾>`（本機模擬，不是 iPhone 驗收）。
