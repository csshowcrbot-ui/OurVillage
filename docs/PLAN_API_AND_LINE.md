# 「咱的里」後端 API 契約與各里獨立 LINE OA 整合規格書

本文件定義「咱的里」多里通用平台（Next.js App Router + TypeScript + Prisma + PostgreSQL on Railway）的後端 API 端點契約、多租戶權限隔離規則、圖片上傳驗證與 `StorageProvider` 規範、各里獨立 LINE 官方帳號（LINE OA）雙向整合設計，以及對齊 `docs/SDD_SECURITY.md` 的安全控制清單。

> [!NOTE]
> **階段範圍聲明**：第一階段（Phase 1～4）**不導入 AI／LLM 功能**；但所有 API 契約、憑證加密、最小權限、輸入驗證與稽核軌跡皆遵循 `docs/SDD_SECURITY.md` 安全基線設計，確保未來擴充相容性。

---

## 1. 共用 API 規範與資料模型命名約定

### 1.1 基礎約定
- **Base URL**：`/api/...`（Next.js App Router Route Handlers，部署於 Railway，全站強制 HTTPS / TLS 1.2+）。
- **健康檢查**：`GET /api/health`（檢查 PostgreSQL 連線與 Railway Volume 可寫性，不暴露敏感系統資訊）。
- **認證機制**：
  - 網站使用者採用伺服器端驗證之 Session Cookie（`HttpOnly`、`Secure`、`SameSite=Lax`），支援「平台統一 LINE Login」與「Email 帳密登入」。
  - LINE Webhook 端點不走 Session 認證，強制採用各里獨立 Channel Secret 之 HMAC-SHA256 簽章驗證。
- **輸入驗證**：所有 Request Body、Query、Path Parameters 皆透過 `zod` 進行嚴格型別與長度驗證；未知欄位一律 strip 或拒絕。
- **追蹤識別碼**：每個請求皆產生或沿用 `X-Request-Id`（UUID v4），納入錯誤回應與伺服器稽核日誌。

### 1.2 統一回應與錯誤格式
```json
// 成功回應（單筆）
{
  "data": { ... },
  "requestId": "req_01J..."
}

// 成功回應（分頁列表，pageSize 預設 20、上限 50）
{
  "data": [ ... ],
  "pagination": {
    "page": 1,
    "pageSize": 20,
    "total": 128,
    "totalPages": 7
  },
  "requestId": "req_01J..."
}

// 錯誤回應
{
  "error": {
    "code": "FORBIDDEN_TENANT_ACCESS",
    "message": "您沒有權限存取此里別的資源",
    "details": null
  },
  "requestId": "req_01J..."
}
```

### 1.3 核心 Enum 與欄位命名對齊（對齊 `PLAN_ARCHITECTURE_AND_DB.md`）

| Enum / 概念 | 值定義 | 說明 |
| :--- | :--- | :--- |
| `GlobalRole` | `SUPER_ADMIN` \| `RESIDENT` | 全站角色（里管理員另由 `VillageAdmin` 指派表綁定特定 `villageId`） |
| `VillageAdminRole` | `VILLAGE_CHIEF` \| `VILLAGE_STAFF` | 里管理員子角色（里長／里幹事），存於 `VillageAdmin` |
| `IssueStatus` | `PENDING` \| `IN_PROGRESS` \| `REFERRED` \| `RESOLVED` | 待受理 → 處理中 → 已轉介 → 已結案 |
| `IssueCategory` | `ROAD_TRAFFIC` \| `STREETLIGHT` \| `SANITATION` \| `DRAINAGE` \| `PARK_FACILITY` \| `SAFETY_ORDER` \| `ANIMAL_CARE` \| `OTHER` | 道路交通、路燈照明、環境清潔、排水溝渠、公園設施、治安秩序、動保防疫、其他建議 |
| `BusinessStatus` | `PENDING_REVIEW` \| `APPROVED` \| `REJECTED` \| `ARCHIVED` | 待審核、已上架、已退回、已下架 |
| `MediaOwnerType` | `ISSUE_REPORT` \| `ISSUE_RESOLUTION` \| `ISSUE_COMMENT` \| `BUSINESS_COVER` \| `BUSINESS_GALLERY` | 通報問題照、管理者回覆完工照、留言附圖、商家封面照、商家環境照 |
| `caseNumber` | `{casePrefix}-{YYYYMMDD}-{NNN}`（例：`TPDA01-20261230-001`） | 全站唯一可讀案號，方便里民於網站與 LINE 查詢 |

---

## 2. 多租戶權限隔離與個資遮罩規則

### 2.1 角色權限總覽
| 角色視角 | 資料庫判定方式 | 權限範圍 |
| :--- | :--- | :--- |
| `GUEST`（訪客） | 無有效 Session | 瀏覽合作里別清單、公開案件看板與公開詳情（遮罩個資）、已上架商家（`status = APPROVED`） |
| `RESIDENT`（里民） | `User.role = RESIDENT` | `GUEST` 權限 + 通報問題、檢視自己通報的不公開案件、補充留言、+1、提交與維護本人商家、綁定該里 LINE 通知 |
| `VILLAGE_ADMIN`（里管理員） | `VillageAdmin(villageId, userId, isActive = true)`（`VILLAGE_CHIEF` / `VILLAGE_STAFF`） | `RESIDENT` 權限 + 僅限受指派 `villageId` 內之所有案件（含不公開與報案人聯絡個資）管理與回覆、商家審核、LINE OA 金鑰與推播開關設定 |
| `SUPER_ADMIN`（平台總管理員） | `User.role = SUPER_ADMIN` | 手動建立／管理合作里別、指派／移除各里 `VillageAdmin`、檢視全站統計與所有里別資源 |

### 2.2 強制多租戶檢查規則（防 IDOR 與跨里越權）
1. **禁止信任前端身分參數**：絕不從 Request Body/Query 信任 `userId`、`role` 或未校驗的 `villageId`。所有操作主體一律取自伺服器端 Session。
2. **Prisma 查詢強制帶入 `villageId`**：凡涉及里管理員操作（`/api/admin/villages/[villageId]/...`），必須先驗證 `session.user.role === "SUPER_ADMIN"` 或存在有效 `VillageAdmin(userId, villageId, isActive: true)`，且後續所有更新／查詢條件強制附帶 `where: { id, villageId }`。
3. **不公開案件防枚舉原則**：當案件 `isPublic === false` 時，若請求者非「通報本人（`reporterId === session.user.id`）」、「該里 `VillageAdmin`」或 `SUPER_ADMIN`，API 一律回傳 **`404 Not Found`**（而非 `403`），避免攻擊者藉由 HTTP 狀態碼推測不公開案號是否存在。
4. **公開案件個資遮罩（PII Masking）**：
   - 對 `GUEST` 與非通報本人的 `RESIDENT`，API 回傳時**嚴格移除**報案人的 `User.realName`（真實姓名）、`User.phone`（聯絡電話）、`User.email`、`User.lineLoginUserId`，以及管理者內部的 `IssueStatusLog.internalNote`。
   - 僅顯示 `User.displayName`（暱稱，未設則顯示「熱心里民」）與 `Issue.caseNumber`。
   - 僅通報本人、該里 `VillageAdmin` 與 `SUPER_ADMIN` 可取得報案人完整聯絡欄位（`User.realName`、`User.phone`）；`IssueStatusLog.internalNote` 則僅限該里 `VillageAdmin` 與 `SUPER_ADMIN` 可見。
5. **敏感憑證永不回傳明文**：各里 `VillageLineConfig` 中的 `channelSecretEnc` 與 `channelAccessTokenEnc` 於資料庫以 **AES-256-GCM** 加密儲存；管理後台查詢端點**永不回傳明文**，僅回傳設定狀態布林值（`hasChannelSecret`、`hasChannelAccessToken`）與 `tokenLast4` 遮罩。

---

## 3. 完整 API 端點規格表

### 3.1 認證與個人中心（Auth & Me）

| Method | Path | Auth / Role | Request 摘要 | Response 摘要 | 權限與安全規則 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Public | `{ email, password, displayName, realName?, phone?, homeVillageId? }` | `201`: `{ user: { id, email, displayName, role, homeVillageId } }` | 密碼至少 8 碼含英數，以 Argon2id/bcrypt 雜湊；IP 限流防註冊濫用；Email 重複回統一錯誤防枚舉 |
| `POST` | `/api/auth/login` | Public | `{ email, password }` | `200`: `{ user }` + Set-Cookie Session | 帳號/IP 限流（如 5 次/15 分鐘）；錯誤訊息統一為「帳號或密碼錯誤」 |
| `GET` | `/api/auth/line` | Public | Query: `?redirect=/v/xxx` | `302` 重導至 LINE Login OAuth 授權頁 | 產生高熵 `state` 與 `nonce` 存於短效 HttpOnly Cookie；驗證 `redirect` 僅允許站內相對路徑（防 Open Redirect） |
| `GET` | `/api/auth/line/callback` | Public | Query: `?code=...&state=...` | `302` 重導至目標頁或首次選里頁 + Set-Cookie | 嚴格比對 `state` 與 ID Token `nonce`；以平台統一 LINE Login `lineLoginUserId` 建立或登入 `User` |
| `POST` | `/api/auth/logout` | Authenticated | 無 | `200`: `{ ok: true }` + 清除 Session Cookie | 伺服器端撤銷 Session |
| `GET` | `/api/me` | Authenticated | 無 | `200`: `{ user, managedVillages[], lineBindings[] }` | 僅回傳登入者本人資料（含 `realName`、`phone`）與所屬 `VillageAdmin` 里別清單 |
| `PATCH` | `/api/me` | Authenticated | `{ displayName?, realName?, phone?, homeVillageId? }` | `200`: `{ user }` | 僅可修改本人資料；驗證 `homeVillageId` 為已啟用里別 |
| `GET` | `/api/me/issues` | Authenticated | Query: `?page&pageSize&status` | `200`: 分頁案件列表（含本人公開與不公開案件） | 強制 `where: { reporterId: session.user.id, deletedAt: null }` |
| `GET` | `/api/me/upvotes` | Authenticated | Query: `?page&pageSize` | `200`: 本人曾 +1 之公開案件列表 | 僅回傳仍具讀取權限的案件（遮罩他人個資） |
| `GET` | `/api/me/businesses` | Authenticated | Query: `?page&pageSize` | `200`: 本人提交的商家列表（含 `status`、`rejectionReason`） | 強制 `where: { ownerId: session.user.id, deletedAt: null }` |

### 3.2 公開里別目錄（Public Villages）

| Method | Path | Auth / Role | Request 摘要 | Response 摘要 | 權限與安全規則 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/villages` | Public | Query: `?city&district&q` | `200`: `[{ id, slug, name, city, district, casePrefix, isActive }]` | 僅回傳 `isActive = true AND deletedAt IS NULL` 之合作里別 |
| `GET` | `/api/villages/[villageSlug]` | Public | Path: `villageSlug` | `200`: `{ id, slug, name, city, district, description?, officeAddress?, officePhone?, lineOa: { isConfigured, oaBasicId, oaAddFriendUrl, pushEnabled } }` | 嚴禁回傳任何 LINE Secret / Access Token；停用或已刪除里別回 `404` |

### 3.3 問題通報與互動（Issues）

| Method | Path | Auth / Role | Request 摘要 | Response 摘要 | 權限與安全規則 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/villages/[villageSlug]/issues` | Public | Query: `?category&status&q&sort=latest\|upvotes&page&pageSize` | `200`: 公開案件卡片分頁列表（`caseNumber`, `category`, `status`, `title`, `locationText`, `thumbnailUrl`, `upvoteCount`, `commentCount`, `reporterDisplayName`, `createdAt`） | **強制 `where: { villageId, isPublic: true, deletedAt: null }`**；嚴格遮罩 `User.realName` 與 `User.phone` |
| `POST` | `/api/villages/[villageSlug]/issues` | `RESIDENT`+ | `{ category, title, description, locationText, latitude?, longitude?, isPublic, realName?, phone?, mediaIds?: string[] }` | `201`: `{ id, caseNumber, status: "PENDING", ... }` | 驗證里別啟用；若提供 `realName`/`phone` 同步更新通報者 `User.realName`/`User.phone`；`mediaIds` 最多 5 張且必須為本人剛上傳、同 `villageId`、ownerType=`ISSUE_REPORT` 且未綁定之媒體（防盜用他人媒體 ID）；自動建立首筆 `IssueStatusLog` |
| `GET` | `/api/villages/[villageSlug]/issues/[caseNumber]` | Public / Auth | Path: `villageSlug`, `caseNumber` | `200`: `{ issue, media[], statusLogs[]（含 replyContent 與完工照）, comments[], hasUpvoted }` | 強制校驗案件屬於該 `villageSlug`；若 `isPublic === false` 且非本人／該里 `VillageAdmin`／`SUPER_ADMIN`，**回傳 `404`**；公開案件對非本人／非管理員移除 `User.realName`、`User.phone`；對非管理員移除 `IssueStatusLog.internalNote` |
| `POST` | `/api/villages/[villageSlug]/issues/[caseNumber]/comments` | `RESIDENT`+ | `{ content }`（1~1000 字） | `201`: `{ comment }` | 公開案件所有登入里民可補充留言；不公開案件僅限通報本人、該里 `VillageAdmin` 與 `SUPER_ADMIN`，否則回 `404`；同步遞增 `Issue.commentCount`；防洗版限流 |
| `POST` | `/api/villages/[villageSlug]/issues/[caseNumber]/upvote` | `RESIDENT`+ | 無（Toggle 切換） | `200`: `{ upvoted: boolean, upvoteCount: number }` | 使用 `IssueUpvote` 唯一鍵 `(issueId, userId)` 於 Transaction 內同步維護 `Issue.upvoteCount`；不公開案件非授權者回 `404` |

### 3.4 工作室與商家黃頁（Businesses）

| Method | Path | Auth / Role | Request 摘要 | Response 摘要 | 權限與安全規則 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/villages/[villageSlug]/businesses` | Public | Query: `?category&q&page&pageSize` | `200`: 已上架商家分頁列表 | **強制 `where: { villageId, status: "APPROVED", deletedAt: null }`** |
| `GET` | `/api/villages/[villageSlug]/businesses/[businessId]` | Public / Auth | Path: `villageSlug`, `businessId` | `200`: 商家完整資訊（`name`, `category`, `description`, `businessHours`, `address`, `phone`, `lineOfficialUrl`, `websiteUrl`, `residentOffer`, `media[]`） | 強制校驗 `villageId`；非 `APPROVED` 商家僅提交者本人、該里 `VillageAdmin` 與 `SUPER_ADMIN` 可見，否則 `404` |
| `POST` | `/api/villages/[villageSlug]/businesses` | `RESIDENT`+ | `{ name, category, description, address, businessHours?, phone?, lineOfficialUrl?, websiteUrl?, residentOffer?, mediaIds? }` | `201`: `{ id, status: "PENDING_REVIEW", ... }` | 伺服器端強制初始狀態為 `PENDING_REVIEW`（忽略前端任何 `status` 欄位）；`ownerId` 取自 Session |
| `PATCH` | `/api/villages/[villageSlug]/businesses/[businessId]` | `RESIDENT`（本人） | 可更新欄位同上（部分更新） | `200`: `{ business }` | 強制校驗 `business.ownerId === session.user.id` 且 `villageId` 相符；`APPROVED` 狀態下本人可直接維護更新；`REJECTED` 狀態下編輯送出後狀態自動重設為 `PENDING_REVIEW` 重新進入審核佇列；`ARCHIVED` 禁止自行恢復 |

### 3.5 媒體上傳與受控存取（Media & StorageProvider）

| Method | Path | Auth / Role | Request 摘要 | Response 摘要 | 權限與安全規則 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/media/upload` | `RESIDENT`+ | `multipart/form-data`: `file`, `ownerType` (`ISSUE_REPORT` \| `ISSUE_RESOLUTION` \| `ISSUE_COMMENT` \| `BUSINESS_COVER` \| `BUSINESS_GALLERY`), `villageId` | `201`: `{ mediaId, url: "/api/media/{mediaId}", width, height, sizeBytes }` | `ISSUE_RESOLUTION` 限該里 `VillageAdmin` / `SUPER_ADMIN`；執行完整檔案安全驗證（見第 4 節） |
| `GET` | `/api/media/[mediaId]` | Public / Auth | Path: `mediaId` | `200`: 圖片二進位串流（`Content-Type`, `Cache-Control`, `X-Content-Type-Options: nosniff`） | **權限檢查核心**：若 `MediaAsset` 歸屬 `isPublic === false` 之案件或未上架之私有草稿，強制驗證讀取者為本人／該里 `VillageAdmin`／`SUPER_ADMIN`，否則回 `404`；不暴露實體檔案路徑 |

### 3.6 里管理員後台（Village Admin）

> 所有 `/api/admin/villages/[villageId]/...` 端點皆經過統一中介層 `requireVillageAdmin(villageId)`，僅允許 `SUPER_ADMIN` 或該 `villageId` 有效之 `VillageAdmin`。

| Method | Path | Auth / Role | Request 摘要 | Response 摘要 | 權限與安全規則 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/admin/villages/[villageId]/issues` | `VillageAdmin` (該里) / `SUPER_ADMIN` | Query: `?status&category&isPublic&q&page&pageSize` | `200`: 本里全部案件列表（含不公開案件與報案人 `realName`/`phone`） | 強制 `where: { villageId, deletedAt: null }` |
| `PATCH` | `/api/admin/villages/[villageId]/issues/[issueId]` | `VillageAdmin` (該里) / `SUPER_ADMIN` | `{ status?, replyContent, internalNote?, mediaIds?: string[], notifyReporter?: boolean }` | `200`: `{ issue, statusLog, pushResult?: { status, reason? } }` | 強制校驗案件屬於該 `villageId`；寫入 `IssueStatusLog` 時間軸與完工照（`ISSUE_RESOLUTION`）；若 `notifyReporter !== false` 且該里開啟 Push 推播且通報者已綁定 LINE，非同步觸發 Push API 並寫入 `LinePushLog`；寫入 `AuditLog` |
| `GET` | `/api/admin/villages/[villageId]/businesses` | `VillageAdmin` (該里) / `SUPER_ADMIN` | Query: `?status=PENDING_REVIEW\|APPROVED\|REJECTED\|ARCHIVED&page&pageSize` | `200`: 本里商家管理清單 | 強制 `where: { villageId, deletedAt: null }` |
| `PATCH` | `/api/admin/villages/[villageId]/businesses/[businessId]/review` | `VillageAdmin` (該里) / `SUPER_ADMIN` | `{ action: "APPROVE" \| "REJECT" \| "ARCHIVE", rejectionReason? }` | `200`: `{ business }` | `REJECT` 時 `rejectionReason` 為必填；對應更新為 `APPROVED` / `REJECTED` / `ARCHIVED`；強制校驗 `villageId`；寫入 `AuditLog` |
| `GET` | `/api/admin/villages/[villageId]/line-config` | `VillageAdmin` (該里) / `SUPER_ADMIN` | 無 | `200`: `{ webhookUrl, channelId, oaBasicId, oaDisplayName, oaAddFriendUrl, hasChannelSecret, hasChannelAccessToken, tokenLast4, isWebhookActive, pushEnabled, monthlyPushCount, monthlyPushQuota, lastVerifiedAt }` | **永不回傳 `channelSecret` 與 `channelAccessToken` 明文**（由 `tokenLast4` 直接顯示末 4 碼，無需解密） |
| `PUT` | `/api/admin/villages/[villageId]/line-config` | `VillageAdmin` (該里) / `SUPER_ADMIN` | `{ channelId?, oaBasicId?, oaAddFriendUrl?, channelSecret?, channelAccessToken?, isWebhookActive?, pushEnabled?, monthlyPushQuota? }` | `200`: 同 `GET` 遮罩摘要 | 若 `channelSecret` / `channelAccessToken` 為空或未傳，保留既有密文不覆蓋；新值以 AES-256-GCM（含 AAD 與版本號）加密寫入並更新 `tokenLast4`；寫入 `AuditLog`（不含密文/明文） |
| `POST` | `/api/admin/villages/[villageId]/line-config/test` | `VillageAdmin` (該里) / `SUPER_ADMIN` | 無 | `200`: `{ ok: true, oaDisplayName, oaBasicId }` 或 `400`: `{ ok: false, reason }` | 伺服器端解密 Token 呼叫 LINE `GET https://api.line.me/v2/bot/info`（Timeout 5s），成功時更新 `lastVerifiedAt` 與 `oaDisplayName`；不回傳可能含敏感資訊的原始 Header |

### 3.7 平台總管理員後台（Super Admin）

> 所有 `/api/admin/platform/...` 端點強制要求 `session.user.role === "SUPER_ADMIN"`。

| Method | Path | Auth / Role | Request 摘要 | Response 摘要 | 權限與安全規則 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/admin/platform/stats` | `SUPER_ADMIN` | 無 | `200`: `{ totalVillages, activeVillages, totalIssues, resolvedIssues, totalBusinesses, totalUsers }` | 全站聚合統計，不含個資明細 |
| `GET` | `/api/admin/platform/villages` | `SUPER_ADMIN` | Query: `?q&isActive&page&pageSize` | `200`: 所有合作里別清單（含管理員人數、LINE 設定狀態） | 僅總管理員可讀 |
| `POST` | `/api/admin/platform/villages` | `SUPER_ADMIN` | `{ name, slug, casePrefix, city, district, description?, officeAddress?, officePhone? }` | `201`: `{ village }` | 驗證 `slug`（小寫英數連字號）與 `casePrefix`（最多 8 碼大寫英數）全站唯一；寫入 `AuditLog` |
| `PATCH` | `/api/admin/platform/villages/[villageId]` | `SUPER_ADMIN` | `{ name?, isActive?, description?, officeAddress?, officePhone? }` | `200`: `{ village }` | 停用里別時同步暫停其公開瀏覽與 Push 推播 |
| `GET` | `/api/admin/platform/villages/[villageId]/admins` | `SUPER_ADMIN` | Path: `villageId` | `200`: 該里已指派 `VillageAdmin` 清單 | 僅總管理員可讀 |
| `POST` | `/api/admin/platform/villages/[villageId]/admins` | `SUPER_ADMIN` | `{ userId?, email?, displayName?, tempPassword?, adminRole?: "VILLAGE_CHIEF" \| "VILLAGE_STAFF", title? }` | `201`: `{ villageAdmin }` | 支援指派既有帳號或建立新管理員帳號（強制首次登入變更密碼）；寫入 `AuditLog` |
| `DELETE` | `/api/admin/platform/villages/[villageId]/admins/[userId]` | `SUPER_ADMIN` | Path: `villageId`, `userId` | `200`: `{ ok: true }` | 立即撤銷該里 `VillageAdmin` 權限（`isActive = false` 或移除）並寫入 `AuditLog` |

### 3.8 LINE OA 整合與一鍵綁定通知碼

| Method | Path | Auth / Role | Request 摘要 | Response 摘要 | 權限與安全規則 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/villages/[villageSlug]/line/bind-token` | `RESIDENT`+ | 無 | `201`: `{ code: "BIND-8K4M9P2X", expiresAt, deepLink: "https://line.me/R/oaMessage/@xxx/?BIND-8K4M9P2X", oaBasicId }` | 驗證該里已設定 LINE OA；產生高熵一次性短效碼（TTL 10 分鐘），以 SHA-256 存入 `LineBindToken.tokenHash`；同一使用者對同一里重新產生時作廢舊碼；限流（5 次/10 分鐘） |
| `DELETE` | `/api/villages/[villageSlug]/line/binding` | `RESIDENT`+ | 無 | `200`: `{ ok: true }` | 僅可解除登入者本人於該里之 `VillageLineBinding` |
| `POST` | `/api/line/webhook/[villageId]` | LINE Signature | Raw JSON Webhook Body + Header `x-line-signature` | `200`: `{ ok: true }`（驗簽失敗回 `401`） | 必須讀取原始 Raw Body 驗證 HMAC-SHA256 簽章；詳見第 5 節 |

---

## 4. 圖片上傳驗證、限制與 `StorageProvider` 設計

### 4.1 驗證與安全限制清單
| 項目 | 規格限制 | 防護目的 |
| :--- | :--- | :--- |
| **允許格式（白名單）** | `.jpg` / `.jpeg` / `.png` / `.webp`（**禁止** `.svg`、`.gif`、`.html`、可執行檔） | 防止 Stored XSS（SVG 腳本）與惡意檔案上傳，並確保 Railway 預設 `sharp` 穩定轉檔 |
| **檔案內容驗證** | 同時檢查 `Content-Type` 與檔案二進位 **Magic Bytes**（JPEG `FF D8 FF`、PNG `89 50 4E 47`、WebP `RIFF...WEBP`） | 防止偽造副檔名或偽造 MIME Type |
| **單檔大小上限** | `5 MB`（`5 * 1024 * 1024` bytes） | 防止 DoS 與 Railway Volume 磁碟耗盡 |
| **單一實體張數上限** | 單筆案件通報最多 **5 張**；單次管理者完工回覆最多 **5 張**；單一商家最多 **5 張**（1 封面 + 4 環境照） | 控制儲存成本與頁面載入效能 |
| **圖片清洗與壓縮** | 伺服器端透過 `sharp` 重新編碼為 `image/webp`（長邊上限 **`1600px`**、品質 `82`），並**完全剝除 EXIF / GPS 中繼資料** | 移除可能夾帶的惡意 Payload 與通報者手機隱私（拍攝精確 GPS 座標、裝置序號） |
| **檔名與路徑安全** | 拋棄使用者原始檔名；`storageKey` 統一為 `villages/{villageId}/(issues\|resolutions\|businesses)/{uuid}.webp`；讀取前強制正則校驗與 `path.resolve` 檢查位於 `RAILWAY_VOLUME_MOUNT_PATH` 內 | 徹底防止路徑穿越（Path Traversal）與檔名注入 |
| **上傳限流** | 單一登入帳號每分鐘最多 10 次上傳、每日最多 50 張 | 防止惡意灌爆儲存空間 |
| **受控讀取與防盜連** | 一律經由 `GET /api/media/[mediaId]` 串流輸出，回應標頭強制附加 `X-Content-Type-Options: nosniff`；不公開案件圖片需驗證 Session 權限並回傳 `Cache-Control: private, no-store` | 防止不公開案件照片被猜測 URL 直接存取 |

### 4.2 `StorageProvider` 可抽換介面契約（對齊 `PLAN_ARCHITECTURE_AND_DB.md`）
第一階段實作 `LocalVolumeStorageProvider` 寫入 Railway Volume（`RAILWAY_VOLUME_MOUNT_PATH`，預設 `/data/uploads`），未來無需修改業務邏輯即可無痛切換至 Cloudflare R2 / AWS S3：

```ts
export interface PutObjectInput {
  storageKey: string;       // villages/{villageId}/(issues|resolutions|businesses)/{uuid}.webp
  buffer: Buffer;
  contentType: string;      // 轉檔後白名單 MIME，如 image/webp
}

export interface PutObjectResult {
  storageKey: string;
  sizeBytes: number;
}

export interface GetObjectResult {
  stream: NodeJS.ReadableStream;
  contentType: string;
  contentLength?: number;
}

export interface StorageProvider {
  readonly providerType: "RAILWAY_VOLUME" | "CLOUDFLARE_R2" | "AWS_S3";
  putObject(input: PutObjectInput): Promise<PutObjectResult>;
  getObjectStream(storageKey: string): Promise<GetObjectResult>;
  deleteObject(storageKey: string): Promise<void>;
}
```

---

## 5. 各里獨立 LINE 官方帳號（LINE OA）雙向整合設計

### 5.1 Webhook 處理流程圖（`POST /api/line/webhook/[villageId]`）

```mermaid
flowchart TD
    A["收到 POST /api/line/webhook/[villageId]"] --> B["讀取 Raw Body 與 x-line-signature Header"]
    B --> C{"查詢該里 VillageLineConfig\n是否啟用且已設定 channelSecretEnc?"}
    C -- 否 --> C1["回傳 HTTP 404 並記錄異常"]
    C -- 是 --> D["AES-256-GCM 解密該里 Channel Secret"]
    D --> E["計算 HMAC-SHA256 並以 timingSafeEqual 驗簽"]
    E -- 驗簽失敗 --> E1["回傳 HTTP 401\n寫入資安異常 AuditLog"]
    E -- 驗簽通過 --> F["解析 events 陣列（若為空 Verify 請求直接回 200）"]
    F --> G["逐一檢查 LineWebhookEvent.webhookEventId 去重\n（防重放 / 重複投遞）"]
    G -- 已處理過 --> G1["略過該事件"]
    G -- 新事件 --> H{"判斷事件類型"}
    H -- "follow / unfollow" --> H1["follow: 回覆歡迎與功能選單卡片\nunfollow: 更新 VillageLineBinding.isSubscribed = false"]
    H -- "message (text)" --> I{"解析來源類型\nuser vs group/room"}
    I --> J{"比對指令與格式"}
    J -- "BIND-XXXXXXXX 綁定碼" --> K{"來源是否為 1-on-1 (user)?"}
    K -- 否（群組誤傳） --> K1["不執行綁定\n回覆警示：請勿在群組輸入綁定碼，請私訊官方帳號"]
    K -- 是 --> K2["Transaction 核銷 LineBindToken\n（比對 tokenHash、未過期、未使用、villageId 一致）\nUpsert VillageLineBinding"]
    K2 --> K3["Reply API 回覆綁定成功卡片"]
    J -- "案號查詢（符合案號格式）" --> L["查詢該里 Issue（強制 villageId 條件）"]
    L --> M{"案件是否存在且 isPublic = true?"}
    M -- 不存在 --> M1["Reply API 回覆查無此案號提示"]
    M -- "存在但 isPublic = false" --> M2["嚴禁洩漏標題、狀態與內容！\nReply API 回覆不公開案件安全提示卡片 + 登入連結"]
    M -- "存在且 isPublic = true" --> M3["Reply API 回覆公開案件進度 Flex Card\n（已遮罩個資）"]
    J -- "關鍵字查詢 / 通報 / 商家 / 說明" --> N["僅查詢該里公開資料\nReply API 回覆對應 Flex Card"]
    J -- "其他文字" --> O{"來源是否為群組 (group/room)?"}
    O -- 是 --> O1["靜默忽略（不回覆，不干擾群組聊天）"]
    O -- 否（1-on-1） --> O2["Reply API 回覆精簡指令說明卡片"]
    K3 --> Z["回傳 HTTP 200"]
    M1 --> Z
    M2 --> Z
    M3 --> Z
    N --> Z
    O1 --> Z
    O2 --> Z
    H1 --> Z
    G1 --> Z
```

### 5.2 LINE 關鍵字與群組指令表

> [!IMPORTANT]
> **免費額度策略**：所有對里民訊息的即時回應一律使用 **LINE Reply API（完全免費、不計入每月 Push 額度）**。在群組中嚴格執行「非指令靜默」原則，避免干擾日常聊天。

| 指令 / 輸入格式 | 1-on-1 支援 | 群組 / 多人聊天室支援 | 行為說明與隱私規則 |
| :--- | :---: | :---: | :--- |
| `BIND-XXXXXXXX`（或 `綁定 BIND-XXXXXXXX`） | 支援 | **禁止綁定**（僅提示勿在群組傳送） | 驗證短效一次性綁定碼（比對 `LineBindToken.tokenHash`），將網站 `userId` 與該里 `oaLineUserId` 寫入 `VillageLineBinding`；群組內誤傳時立即拒絕 |
| `{案號}` 或 `查詢 {案號}`（例：`TPDA01-20261230-001`） | 支援 | 支援 | 查詢該里案件：<br>• 公開案件：回覆 Flex Message 進度卡片（不含報案人真實姓名與電話）<br>• **不公開案件**：**嚴禁洩漏標題、描述、地點、狀態或照片**，僅回覆通用隱私提示卡片與登入連結 |
| `查詢 {關鍵字}` 或 `進度 {關鍵字}` | 支援 | 支援 | 僅搜尋該里 **`isPublic = true`** 之公開案件，回覆最多 3 筆 Carousel Flex 卡片與「前往網站查看更多」連結 |
| `通報` / `我要通報` / `報修` | 支援 | 支援（僅精確匹配） | 回覆「問題通報」引導卡片，點擊直達 `https://{domain}/v/{villageSlug}/issues/new` |
| `商家` / `黃頁` / `找店家` | 支援 | 支援（僅精確匹配） | 回覆「在地商家黃頁」入口卡片，點擊直達 `https://{domain}/v/{villageSlug}/businesses` |
| `說明` / `選單` / `help` | 支援 | 支援（僅精確匹配） | 回覆指令教學卡片 |
| 其他任意一般對話 | 回覆精簡說明 | **完全靜默忽略** | 群組一般聊天絕不插嘴，避免造成里民困擾 |

### 5.3 Flex Message 卡片結構設計

#### A. 公開案件進度卡片（Public Issue Status Bubble）
```json
{
  "type": "flex",
  "altText": "案件進度：TPDA01-20261230-001（處理中）",
  "contents": {
    "type": "bubble",
    "size": "kilo",
    "header": {
      "type": "box",
      "layout": "horizontal",
      "backgroundColor": "#2E7D5B",
      "contents": [
        { "type": "text", "text": "TPDA01-20261230-001", "color": "#FFFFFF", "weight": "bold", "size": "sm", "flex": 1 },
        { "type": "text", "text": "處理中", "color": "#FEF3C7", "weight": "bold", "size": "sm", "align": "end" }
      ]
    },
    "body": {
      "type": "box",
      "layout": "vertical",
      "spacing": "sm",
      "contents": [
        { "type": "text", "text": "路燈照明", "size": "xs", "color": "#2E7D5B", "weight": "bold" },
        { "type": "text", "text": "仁愛路三段 12 巷口路燈不亮", "weight": "bold", "size": "md", "wrap": true },
        { "type": "text", "text": "地點：仁愛路三段 12 巷口", "size": "xs", "color": "#666666", "wrap": true },
        { "type": "separator", "margin": "md" },
        { "type": "text", "text": "最新回覆：已通知區公所工務課派員檢修，預計明日修復。", "size": "sm", "color": "#333333", "wrap": true, "margin": "md" },
        { "type": "text", "text": "更新時間：2026/12/30 14:30", "size": "xxs", "color": "#999999", "margin": "sm" }
      ]
    },
    "footer": {
      "type": "box",
      "layout": "vertical",
      "contents": [
        {
          "type": "button",
          "style": "primary",
          "color": "#2E7D5B",
          "action": {
            "type": "uri",
            "label": "查看完整進度與照片",
            "uri": "https://ourvillage.tw/v/daan-longan/issues/TPDA01-20261230-001"
          }
        }
      ]
    }
  }
}
```

#### B. 不公開案件安全提示卡片（Private Issue Privacy-Safe Bubble）
> [!CAUTION]
> 不公開案件卡片與 `altText` 皆**嚴禁**帶入案件標題、分類、地點、處理狀態或回覆內容。

```json
{
  "type": "flex",
  "altText": "案件 TPDA01-20261230-002 為不公開案件，請登入網站查看",
  "contents": {
    "type": "bubble",
    "size": "kilo",
    "header": {
      "type": "box",
      "layout": "horizontal",
      "backgroundColor": "#4B5563",
      "contents": [
        { "type": "text", "text": "TPDA01-20261230-002", "color": "#FFFFFF", "weight": "bold", "size": "sm", "flex": 1 },
        { "type": "text", "text": "不公開案件", "color": "#E5E7EB", "size": "xs", "align": "end" }
      ]
    },
    "body": {
      "type": "box",
      "layout": "vertical",
      "spacing": "md",
      "contents": [
        {
          "type": "text",
          "text": "為保護通報人隱私，不公開案件不會在 LINE 對話中顯示標題、內容或進度。若您為通報本人或本里管理員，請點擊下方按鈕登入網站查看。",
          "size": "sm",
          "color": "#374151",
          "wrap": true
        }
      ]
    },
    "footer": {
      "type": "box",
      "layout": "vertical",
      "contents": [
        {
          "type": "button",
          "style": "primary",
          "color": "#4B5563",
          "action": {
            "type": "uri",
            "label": "前往網站登入查看",
            "uri": "https://ourvillage.tw/v/daan-longan/issues/TPDA01-20261230-002"
          }
        }
      ]
    }
  }
}
```

### 5.4 跨 LINE Provider `userId` 解法：一鍵綁定通知碼時序圖

由於「平台統一 LINE Login」與「各里獨立 LINE Messaging API OA」分屬不同 LINE Provider，同一位里民在兩邊取得的 `userId` 完全不同，無法直接跨 Provider 推播。透過「短效一次性綁定碼 + Deep Link」可於 2 次點擊內完成安全綁定：

```mermaid
sequenceDiagram
    actor Resident as 里民（手機 / LINE WebView）
    participant Web as 「咱的里」網站後端
    participant DB as PostgreSQL
    participant LINE as 該里 LINE 官方帳號（OA）

    Resident->>Web: 點擊「一鍵綁定本里 LINE 接收進度推播」<br/>POST /api/villages/[villageSlug]/line/bind-token
    Web->>DB: 驗證登入 Session 與該里已設定 LINE OA<br/>產生一次性高熵碼 BIND-8K4M9P2X（TTL 10 分鐘）<br/>寫入 LineBindToken(userId, villageId, tokenHash, expiresAt)
    Web-->>Resident: 回傳 code 與 Deep Link<br/>https://line.me/R/oaMessage/@villageBot/?BIND-8K4M9P2X

    Resident->>LINE: 點擊 Deep Link 開啟該里 OA 1-on-1 聊天室<br/>並按下「傳送」送出 BIND-8K4M9P2X
    LINE->>Web: POST /api/line/webhook/[villageId]<br/>(含 x-line-signature、source.type="user"、source.userId=oaLineUserId、text="BIND-8K4M9P2X")

    Web->>DB: 讀取並解密該里 channelSecretEnc，驗證 HMAC-SHA256 簽章
    Web->>DB: 執行原子 Transaction：<br/>1. 驗證 tokenHash 未過期、未使用、且 villageId 一致<br/>2. 標記 LineBindToken.usedAt = NOW()<br/>3. Upsert VillageLineBinding(userId, villageId, oaLineUserId, isSubscribed=true)
    Web->>LINE: 呼叫免費 Reply API（附 replyToken）<br/>回傳「已完成【OO里】進度通知綁定」Flex Card
    Web-->>LINE: 回傳 HTTP 200
    LINE-->>Resident: 顯示綁定成功訊息卡片
```

### 5.5 主動 Push API 推播與免費額度控管策略
1. **雙重開關閘門**：觸發推播前必須同時滿足：
   - 該里 `VillageLineConfig.pushEnabled === true`
   - 通報者於該里存在有效 `VillageLineBinding` 且 `isSubscribed === true`
   - 該里本月推播計數 `monthlyPushCount < monthlyPushQuota`（預設 `200`，對應 LINE 輕用量免費方案上限；跨月依 `quotaResetMonth` 自動歸零）
2. **不公開案件推播內容最小化**：若案件為不公開，Push 訊息僅發送「您通報的案件 `{caseNumber}` 已有最新處理進度，請登入網站查看」，避免手機鎖定畫面推播預覽洩漏個資。
3. **冪等與非同步降級**：
   - 呼叫 LINE `POST https://api.line.me/v2/bot/message/push` 時必帶 `X-Line-Retry-Key`（UUID v4）並寫入 `LinePushLog.idempotencyKey`，防止網路逾時重試造成重複扣額度。
   - 設定 HTTP Timeout `5000ms`；若 Push API 失敗、開關關閉或額度已滿，寫入 `LinePushLog`（`FAILED` / `SKIPPED_DISABLED` / `SKIPPED_QUOTA_EXCEEDED`），**絕不回滾里管理員的案件狀態更新交易**。

---

## 6. 防重放、防越權與防個資外洩安全控制清單

對照 `docs/SDD_SECURITY.md` 安全基線，所有 API 與 LINE 整合實作前與審查時必須逐項通過以下檢核：

### 6.1 多租戶隔離與防越權（IDOR / Privilege Escalation）
- [ ] **伺服器端權限強制校驗**：所有管理員端點統一透過中介層檢查 `User.role === "SUPER_ADMIN"` 或 `VillageAdmin(session.user.id, villageId, isActive: true)`，絕不依賴前端隱藏按鈕。
- [ ] **查詢必帶租戶條件**：里管理員對案件、商家、LINE 設定的讀寫操作，SQL/Prisma `where` 條件皆強制綁定 `villageId`。
- [ ] **不公開案件防枚舉**：未授權使用者請求不公開案件（含詳情、留言、+1、所屬圖片）一律回傳 `404 Not Found`，不洩漏案號存在性。
- [ ] **商家狀態防竄改**：里民提交與編輯商家 API 忽略前端傳入的 `status`、`reviewedById`、`villageId`，由後端狀態機強制控管。

### 6.2 LINE Webhook 防重放與憑證安全
- [ ] **Raw Body 驗簽**：Webhook 端點使用 `await request.text()` 讀取未修改之原始 Body，以該里解密後 Channel Secret 計算 HMAC-SHA256，並以 `crypto.timingSafeEqual` 比對 `x-line-signature`。
- [ ] **防重放去重**：解析每個事件之 `webhookEventId`（與 `deliveryContext.isRedelivery`），寫入 PostgreSQL `LineWebhookEvent`（`webhookEventId @unique`），確保重複投遞的事件不會重複執行綁定或回覆。
- [ ] **綁定碼安全**：一次性高熵隨機碼（`BIND-XXXXXXXX`，排除易混淆字元）、資料庫僅存 SHA-256 雜湊（`LineBindToken.tokenHash`）、10 分鐘自動過期、僅限 1-on-1 聊天室核銷，且必須與當前 Webhook 的 `villageId` 完全一致。
- [ ] **憑證靜態加密與禁出規則**：`channelSecretEnc` 與 `channelAccessTokenEnc` 以 AES-256-GCM（含 AAD `${villageId}:${fieldName}`）加密儲存，主金鑰存於環境變數 `LINE_CREDENTIAL_ENCRYPTION_KEY_V1`（搭配 `LINE_CREDENTIAL_ENCRYPTION_KEY_CURRENT_VERSION` 支援版本輪替）；API 與日誌嚴禁輸出明文或密文。

### 6.3 個資保護（PII）與不公開案件防外洩
- [ ] **公開看板個資遮罩**：`GET /api/villages/[villageSlug]/issues` 與公開詳頁回應使用明確的白名單 DTO（Field Projection），確保 `User.realName`、`User.phone`、`User.email`、`User.lineLoginUserId`、`VillageLineBinding.oaLineUserId` 與 `IssueStatusLog.internalNote` 絕不意外序列化輸出。
- [ ] **LINE 群組與 Reply 防洩漏**：群組與 1-on-1 查詢不公開案號時，僅回傳固定安全文案卡片，零標題、零描述、零狀態外洩；關鍵字搜尋僅查 `isPublic = true`。
- [ ] **圖片 EXIF 剝除**：所有上傳圖片經由 `sharp` 重新編碼為 WebP（長邊上限 1600px）並移除 EXIF/GPS 拍攝資訊；不公開案件照片透過 `/api/media/[mediaId]` 強制權限驗證後串流。

### 6.4 輸入安全、限流與稽核軌跡
- [ ] **全端點輸入驗證**：所有 API 輸入經 `zod` 嚴格驗證；防止 SQL Injection（Prisma 參數化查詢）與 XSS（純文字儲存 + React 預設轉義，嚴禁渲染未淨化 HTML）。
- [ ] **關鍵端點限流（Rate Limiting）**：登入、註冊、通報建立、留言、圖片上傳、綁定碼產生皆套用 IP + 帳號雙維度限流。
- [ ] **不可否認稽核日誌**：針對里管理員案件狀態變更、商家審核核准/退回/下架、LINE 憑證更新、總管理員建立里別與指派/移除 `VillageAdmin`、Webhook 驗簽失敗等事件，寫入 `AuditLog`（記錄 `requestId`、`actorId`、`villageId`、`action`、`targetType`、`targetId`、`ipAddress`，並遮罩敏感欄位）。
