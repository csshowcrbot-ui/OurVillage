# ADR（Architecture Decision Records）— 架構決策紀錄

本文件記錄專案中具重大影響的架構決策，包含既有系統架構與 **AI Agent / LLM 導入相關決策**。每筆紀錄應清楚說明「為何這樣選」以及「犧牲了什麼」。

---

## 紀錄格式範本

### ADR-XXXX：[決策標題]
- **日期**：YYYY-MM-DD
- **狀態**：Proposed / Accepted / Superseded / Deprecated
- **決策者 / 相關角色**：`architect`、`coder`、`reviewer`、`qa`、`pm`
- **背景與問題**：說明目前面臨的技術、業務、安全或成本限制。
- **候選方案**：列出評估過的 2～3 個可行方案。
- **最終決策與理由**：說明選擇哪個方案及核心考量。
- **權衡與影響（Trade-offs）**：說明潛在風險、維運成本、延遲或安全影響，以及對應的緩解措施。

---

## AI 導入建議優先記錄的決策項目

1. **模型供應商與部署模式**：雲端 API、託管服務或地端模型，以及版本鎖定與路由策略。
2. **Agent 自主權限與 HITL 門檻**：哪些操作允許自動執行（Tier 0 / Tier 1），哪些必須人工核准（Tier 2）。
3. **知識檢索（RAG）與記憶架構**：向量/混合檢索方案、切分與權限過濾方式、對話記憶留存策略。
4. **工具與外部整合（Tools / MCP）**：工具邊界、逾時/重試/冪等規範與沙箱/網路隔離策略。
5. **評估與降級機制**：Golden Dataset 驗收門檻與模型/外部依賴異常時的 Fallback 策略。

---

## 已決議紀錄（Accepted ADRs）

### ADR-0001：多租戶架構（Shared DB + `villageId` 隔離）與平台總管理員開通治理
- **日期**：2026-12-30
- **狀態**：Accepted
- **決策者 / 相關角色**：`architect`、`pm`、`reviewer`
- **背景與問題**：「咱的里」定位為支援多縣市／區／里進駐的通用平台，各里擁有獨立公開入口 `/v/[villageSlug]`，且未來可能成長至數十至數百個里別。系統同時面臨兩項關鍵挑戰：(1) 如何兼顧資料隔離與低維運成本；(2) 如何防範惡意人士偽造身分認領里別、冒充里長或竄改公開資訊。
- **候選方案**：
  1. **Schema-per-tenant / DB-per-tenant**：每新增一個里即建立獨立資料庫或 Schema。隔離性最強，但 Prisma 遷移、連線池管理與跨里總覽統計維運成本極高。
  2. **Shared DB + `villageId` 強制租戶欄位（搭配應用層 Tenant Guard）**：所有里別共用 PostgreSQL 資料庫，所有租戶業務表皆具備 `villageId` 外鍵與複合索引。
  3. **開通治理選項**：(a) 開放外部自助申請認領並上傳證明審核；(b) 僅由平台總管理員（`SUPER_ADMIN`）於後台手動建立合作里別並發放／指派里管理員（`VILLAGE_ADMIN`）帳號。
- **最終決策與理由**：
  - 資料隔離採 **Shared DB + `villageId` 強制隔離**，並以 `Village.slug` 作為公開網址識別、`Village.id` 作為內部關聯與授權主鍵。
  - 開通治理採 **平台總管理員手動開通制**，不開放外部自助申請認領。由營運團隊於線下核實里長／里辦公室身分後，由 `SUPER_ADMIN` 建立里別並指派 `VillageAdmin` 紀錄，從源頭阻斷假冒認領與釣魚風險。
- **權衡與影響（Trade-offs）**：
  - **優勢**：資料庫遷移單一化、連線池利用率高、平台總覽統計與跨里切換容易實作；手動開通確保各里公信力。
  - **風險與緩解**：最大風險為開發者漏寫 `villageId` 過濾條件導致跨里越權（IDOR）。緩解措施包括：封裝強制帶入 `villageId` 的查詢輔助層與 `assertVillageAccess` 權限守衛、建立 `villageId` 複合唯一鍵與索引、對關鍵管理操作寫入 `AuditLog`，並將跨里越權列為自動化整合測試與 Code Review 必檢項目。

---

### ADR-0002：全端技術棧與部署平台選型（Next.js App Router + Prisma + PostgreSQL on Railway）
- **日期**：2026-12-30
- **狀態**：Accepted
- **決策者 / 相關角色**：`architect`、`coder`
- **背景與問題**：本平台大量使用者將透過手機端 LINE 內建瀏覽器（WebView）開啟公開看板與案件進度頁，同時需要良好的搜尋引擎索引（公開看板與商家黃頁）、快速的單一團隊全端開發效率，以及支援檔案掛載與穩定 Webhook 處理的託管環境。
- **候選方案**：
  1. **前後端分離（React SPA + 獨立 Node.js/NestJS API）**：架構彈性大，但需維護兩套部署與型別定義，初期開發與維運負擔較重。
  2. **Vercel（Serverless）+ 外部託管 PostgreSQL**：前端體驗佳，但 Serverless 環境無法掛載本機持久磁碟（Persistent Volume），圖片上傳初期即須額外整合外部物件儲存，且冷啟動可能影響 LINE Webhook 回應時效。
  3. **Next.js (App Router, TypeScript) + Tailwind CSS + Prisma + PostgreSQL 部署於 Railway**：單一全端專案，支援 SSR/RSC、型別安全 ORM、內建託管 PostgreSQL 與 Persistent Volume，且為常駐容器無 Serverless 冷啟動問題。
- **最終決策與理由**：選擇方案 3（**Next.js App Router + TypeScript + Tailwind CSS + Prisma + PostgreSQL on Railway**）。全端共用 TypeScript 型別與 Zod Schema 驗證，降低前後端契約漂移風險；Railway 提供一站式容器、PostgreSQL 與 Volume 託管，能穩定處理 LINE Webhook 與初期圖片儲存。
- **權衡與影響（Trade-offs）**：
  - **優勢**：開發迭代快、部署拓撲單純、無冷啟動延遲、SSR 兼顧 SEO 與手機首屏速度。
  - **風險與緩解**：常駐單體容器在高流量時須留意資料庫連線池與記憶體使用。緩解措施為設定 Prisma 連線池上限、圖片壓縮轉檔限制大小與併發數、公開查詢採用適當快取策略，並於 Railway 設定健康檢查（`/api/health`）與資源監控告警。

---

### ADR-0003：圖片儲存採 Railway Volume 搭配可抽換 `StorageProvider` 介面
- **日期**：2026-12-30
- **狀態**：Accepted
- **決策者 / 相關角色**：`architect`、`coder`、`reviewer`
- **背景與問題**：里民通報問題（多張照片）、管理者回覆（完工照）與商家黃頁（封面／環境照）皆依賴圖片上傳。初期希望免除多雲帳號管理與額外帳單設定，但長期隨著合作里別增加與水平擴展需求，必須能無痛切換至物件儲存服務（如 Cloudflare R2 或 AWS S3）。
- **候選方案**：
  1. **直接讀寫本機磁碟路徑**：實作最快，但業務邏輯與實體路徑高度耦合，日後遷移至 S3/R2 成本高。
  2. **第一階段即導入 Cloudflare R2 / AWS S3**：擴展性佳，但增加初期環境設定、CORS、憑證與帳單維運複雜度。
  3. **第一階段使用 Railway Persistent Volume，並以 `StorageProvider` 介面抽象封裝**：資料庫 `MediaAsset` 表僅儲存邏輯鍵值 `storageKey` 與 `storageProvider` 枚舉，所有圖片經由受控路由 `/api/media/[mediaId]` 存取。
- **最終決策與理由**：選擇方案 3。Phase 1 實作 `LocalVolumeStorageProvider` 寫入 Railway Volume（掛載於 `/data/uploads`），並透過統一的 `StorageProvider` 介面與 `MediaAsset` 中繼表解耦實體儲存；未來僅需新增 `S3CompatibleStorageProvider` 並切換環境變數即可支援 R2 / S3。
- **權衡與影響（Trade-offs）**：
  - **優勢**：初期零外部儲存設定成本、遷移路徑清晰；透過受控路由存取圖片可同時落實「不公開案件圖片」的權限驗證，避免公開靜態網址外洩私密照片。
  - **風險與緩解**：Railway Volume 僅能掛載於單一實例，Phase 1 不可開啟多副本水平擴展，且須防範磁碟空間耗盡與檔案遺失。緩解措施為限制單張圖片大小與自動轉檔壓縮（WebP）、啟用 Railway Volume 定期快照備份、設定磁碟使用率監控，並預留 `storageProvider` 欄位以支援未來雙讀單寫（Dual-read）平滑遷移至 R2/S3。

---

### ADR-0004：各里獨立 LINE OA 憑證加密儲存與跨 Provider 一鍵通知碼綁定機制
- **日期**：2026-12-30
- **狀態**：Accepted
- **決策者 / 相關角色**：`architect`、`coder`、`reviewer`
- **背景與問題**：各合作里希望使用自家獨立的 LINE 官方帳號（OA）與里民互動，但平台登入採用統一的 LINE Login Channel。依據 LINE 平台規範，不同 Provider 下的 `userId` 無法互通，平台無法直接拿登入取得的 `lineLoginUserId` 透過各里 OA 發送 Push 推播。此外，各里 OA 的 Channel Secret 與 Channel Access Token 屬高機密憑證，且 LINE OA 免費方案每月 Push 推播額度有限（200 則／月）。
- **候選方案**：
  1. **全平台共用單一 LINE OA**：跨 Provider 問題不存在，但失去各里獨立品牌與在地群組整合彈性，且月額度由全平台共攤極易耗盡。
  2. **各里獨立 OA，僅提供免費 Reply 查詢**：無須跨 Provider 綁定，但無法於案件進度更新時主動推播通知里民，體驗不完整。
  3. **各里獨立 OA（獨立 Webhook `/api/line/webhook/[villageId]`）＋ AES-256-GCM 靜態加密憑證 ＋ 短效一次性「一鍵綁定通知碼」＋ 各里 Push 開關**：Reply API 免費提供案號／關鍵字進度查詢；透過 Deep Link 預填短效綁定碼讓里民於該里 OA 送出即可建立 `VillageLineBinding`；後台提供 `pushEnabled` 開關與月計數控管額度。
- **最終決策與理由**：選擇方案 3。完整滿足各里品牌獨立性、免費查詢與主動推播需求；憑證以 `AES-256-GCM` 搭配環境變數主金鑰加密儲存並支援 `encryptionKeyVersion` 輪替，前端永不回傳明文，符合 `docs/SDD_SECURITY.md` 要求；不公開案件於 LINE Reply 嚴禁洩漏標題與內容。
- **權衡與影響（Trade-offs）**：
  - **優勢**：各里額度獨立且可開關、跨 Provider 綁定流程安全明確、靜態加密降低資料庫外洩衝擊。
  - **風險與緩解**：新增主金鑰管理與一次綁定步驟。緩解措施為將綁定碼設為 10 分鐘 TTL、一次性核銷並於資料庫僅存雜湊值（`tokenHash`）防重放；使用 LINE OA Deep Link 減少長輩手動輸入；Push 呼叫搭配 `idempotencyKey` 避免重試重複扣抵月額度。

---

### ADR-0005：第一階段不導入 AI（純系統與規則驅動），保留架構擴充彈性
- **日期**：2026-12-30
- **狀態**：Accepted
- **決策者 / 相關角色**：`architect`、`pm`、`reviewer`
- **背景與問題**：社區治理與里民通報系統的首要價值在於「資訊透明、操作簡單、進度可靠」。若於第一階段即導入 LLM 自動分類、自動回覆或摘要，將帶來模型幻覺、Prompt Injection 攻擊面、額外推論成本與非確定性輸出測試負擔，可能延誤核心功能上線。
- **候選方案**：
  1. **第一階段即導入 LLM**：提供自動案件分類、自動回覆草稿與 LINE 自然語言問答。
  2. **第一階段零 AI（純規則與確定性系統驅動）**：表單由里民手動選擇分類、LINE 查詢以案號／關鍵字規則路由處理；僅在資料結構與服務介面保留未來導入 AI 的擴充點。
- **最終決策與理由**：選擇方案 2（**Phase 1 Zero-AI 策略**）。確保系統行為 100% 確定性與可預測性，降低開發與營運成本，特別符合長輩與里辦公室追求穩定的使用情境。未來第二階段若累積足夠真實通報資料，再依 `docs/SDD_AI.md` 與 `docs/SDD_SECURITY.md` 評估導入（例如 Tier 0 輔助分類建議、相似案件提示或里長回覆草稿建議，並嚴格落實 HITL 人工確認）。
- **權衡與影響（Trade-offs）**：
  - **優勢**：零 LLM API 費用、零幻覺與 Prompt Injection 風險、上線週期短、測試驗收明確。
  - **風險與緩解**：初期仰賴結構化分類與精確關鍵字／案號查詢，自然語言容錯較低。緩解措施為前端提供清晰白話的分類按鈕與大字體介面、LINE 設計明確指令與選單引導，並在後端將 `LineCommandRouter` 與狀態時間軸資料結構模組化，未來可直接掛載 AI 建議服務而無須重構核心資料庫。
