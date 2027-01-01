# RN 101 3D AI 總部 — 開發原型（RN101-3D-001）

唯讀、隔離分支 `rn-pilot/office-3d-001`。**未部署。** 不寫入任何地方、不動 STOP、不需要 token。

## 內容
- 1F 樓層：NOVA 指揮台（中央）、五個員工工位（CLAUDE、CODEX、MAYA、DOT、MUSE）、RIVER 辦公室、會議室、電梯（1F，2F–3F 預留）。
- 六位原創角色（程式內以基本幾何建成，每人一個識別配件），頭上狀態框，點人物看工作／STOP／授權／最後活動與 GitHub 證據連結。
- 操作：單指旋轉、雙指縮放與移動；底部按鈕飛到各區。

## 資料與規則（`lib/model.mjs`，測試 `test/office3d.test.mjs`）
- 資料＝RN OWNER CENTER 快照（`office/collect.mjs` 產生，`project()` 投影，已過 `assertPublicSafe`）；沒有快照時由瀏覽器唯讀讀取公開 GitHub。
- 人物動作只來自快照中的紀錄：執行中＝打字、待接單＝張望、已完成＝靜坐、受阻／失敗＝紅燈閃、STOP＝靜止＋STOP 牌、無紀錄＝灰色靜止「未知」。
- STOP 優先於工作狀態；讀不到 STOP＝「STOP 未知」，不會顯示成無 STOP。
- MUSE 尚無資料來源 → 永遠顯示未知。
- 交接動畫（文件從 NOVA 指揮台飛到工位）只對應快照中有真實派工留言（`dispatchUrl`）的任務，且 24 小時內才播放。
- 模擬模式只在 `?sim=1`：黃色橫幅、每個標籤都寫「模擬」，不與真實資料混用、不快取。
- 證據連結只接受本公開 repo 的 GitHub 網址。

## 效能（iPhone／Intel 8GB Mac）
無陰影、Lambert 材質、像素比 ≤1.5、≤30fps、分頁隱藏時停止繪製、約 150 draw calls／7.8k 三角形。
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
- 2F–3F、租戶隔離（MUSE 研究）未開始。
