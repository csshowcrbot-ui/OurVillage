# 咱的里（OurVillage）系統架構與資料庫設計規格書

本文件定義「咱的里」多里通用平台之系統整體架構、多租戶隔離與權限治理、完整 PostgreSQL / Prisma 資料庫 Schema、各里獨立 LINE 官方帳號金鑰加密策略、`StorageProvider` 抽象層規格，以及 Railway 部署與環境變數清單。本規格遵循 [AGENTS.md](../AGENTS.md)、[ADR.md](../ADR.md) 與 [SDD_SECURITY.md](./SDD_SECURITY.md)。

---

## 1. 系統總覽與核心設計原則

- **平台定位**：多縣市／區／里通用社區治理與生活平台，各合作里別擁有獨立公開入口 `/v/[villageSlug]`。
- **開通治理**：不開放外部自助申請認領，統一由平台總管理員（`SUPER_ADMIN`）於後台手動建立合作里別並指派里管理員（`VILLAGE_ADMIN`，含里長／里幹事）。
- **身分與隱私**：
  - 公開看板、公開案件進度與已上架商家免登入瀏覽。
  - 問題通報、補充留言、+1、提交／維護商家需登入（平台統一 LINE Login + Email 帳密備援，首次登入選擇所屬里別）。
  - 公開案件預設隱藏報案人真實姓名與聯絡電話，僅顯示暱稱與案號；通報時可勾選「不公開（僅該里管理者、平台總管理員與報案人本人可見）」。
- **第一階段無 AI（Zero-AI Phase 1）**：純確定性程式與規則驅動（見 [ADR-0005](../ADR.md)），預留結構化資料與模組邊界供未來評估導入 Tier 0/1 輔助功能。

---

## 2. 系統架構圖

### 2.1 整體系統架構（Railway 單體全端 + 外部 LINE 整合）

```mermaid
flowchart TB
    subgraph Clients["使用者端（Mobile-First / LINE WebView）"]
        Guest["未登入訪客 / 里民"]
        Resident["已登入里民 (RESIDENT)"]
        VAdmin["里長 / 里幹事 (VILLAGE_ADMIN)"]
        SAdmin["平台總管理員 (SUPER_ADMIN)"]
    end

    subgraph ExternalLINE["LINE 平台"]
        LineLogin["平台統一 LINE Login Channel"]
        LineOA["各里獨立 LINE 官方帳號 (Messaging API)"]
    end

    subgraph Railway["Railway 部署環境"]
        subgraph NextApp["Next.js App Router (TypeScript + Tailwind CSS)"]
            Pages["SSR / RSC 頁面 (/v/[villageSlug], /admin/...)"]
            API["Route Handlers (/api/...)"]
            Guard["Auth & Tenant Guard (RBAC + villageId 強制校驗)"]
            subgraph Services["核心領域服務層"]
                AuthSvc["AuthService (LINE Login + Email)"]
                IssueSvc["IssueService (通報 / 時間軸 / +1 / 留言)"]
                BizSvc["BusinessService (商家提交 / 審核 / 維護)"]
                LineSvc["LineWebhookRouter & LinePushService"]
                CryptoSvc["CryptoService (AES-256-GCM)"]
                StorageIface["StorageProvider 介面"]
            end
            LocalProvider["LocalVolumeStorageProvider (Phase 1)"]
        end

        PG[("Railway PostgreSQL (Prisma ORM)")]
        Volume[("Railway Persistent Volume (/data/uploads)")]
    end

    subgraph FutureStorage["未來可抽換物件儲存 (Phase 2+)"]
        R2S3[("Cloudflare R2 / AWS S3")]
    end

    Guest --> Pages
    Resident --> Pages
    VAdmin --> Pages
    SAdmin --> Pages
    Pages --> API
    Resident --> LineLogin
    LineLogin --> AuthSvc

    API --> Guard
    Guard --> AuthSvc
    Guard --> IssueSvc
    Guard --> BizSvc
    Guard --> LineSvc

    LineOA -- "POST /api/line/webhook/[villageId]" --> LineSvc
    LineSvc -- "Reply / Push API" --> LineOA
    LineSvc --> CryptoSvc

    AuthSvc --> PG
    IssueSvc --> PG
    BizSvc --> PG
    LineSvc --> PG

    IssueSvc --> StorageIface
    BizSvc --> StorageIface
    StorageIface --> LocalProvider
    LocalProvider --> Volume
    StorageIface -. "切換 S3CompatibleStorageProvider" .-> R2S3
```

### 2.2 跨 Provider「一鍵綁定通知碼」與主動推播資料流

因平台統一 LINE Login 與各里獨立 LINE OA 分屬不同 LINE Provider，兩端 `userId` 不互通，故透過短效一次性 `LineBindToken` 建立 `VillageLineBinding` 映射：

```mermaid
sequenceDiagram
    actor Resident as 里民（已登入網站）
    participant Web as Next.js Web / API
    participant DB as PostgreSQL
    participant OA as 該里獨立 LINE OA

    Resident->>Web: 點擊「一鍵綁定該里 LINE 通知」
    Web->>DB: 寫入 LineBindToken (存 tokenHash, 10 分鐘 TTL)
    Web-->>Resident: 回傳 Deep Link (oaMessage 預填 BIND-XXXXXXXX)
    Resident->>OA: 點擊連結並送出「綁定 BIND-XXXXXXXX」
    OA->>Web: POST /api/line/webhook/[villageId] (含 x-line-signature)
    Web->>DB: 讀取 VillageLineConfig 並以 AES-256-GCM 解密 Secret
    Web->>Web: 驗證 x-line-signature 並寫入 LineWebhookEvent 去重防重放
    Web->>DB: 以 SHA-256(綁定碼) 比對有效且未使用的 LineBindToken
    Web->>DB: Transaction: 標記 Token usedAt + Upsert VillageLineBinding(villageId, userId, oaLineUserId)
    Web->>OA: 免費 Reply API 回覆「綁定成功」確認訊息

    Note over Web,OA: 後續里管理員更新案件狀態或回覆時
    Web->>DB: 檢查 VillageLineConfig.pushEnabled 與月配額
    Web->>DB: 查詢報案人之 VillageLineBinding(villageId, reporterId)
    alt pushEnabled = true 且已綁定且未超過額度
        Web->>OA: Push API 推播進度卡片（不公開案件不附標題與內文）
        Web->>DB: 寫入 LinePushLog (含 idempotencyKey) 並遞增 monthlyPushCount
    else pushEnabled = false 或未綁定
        Web->>DB: 紀錄 LinePushLog (SKIPPED_DISABLED) 或略過
    end
```

---

## 3. 多租戶隔離與權限治理設計

### 3.1 角色與授權模型

系統採「全站角色（`GlobalRole`）」搭配「里級管理指派（`VillageAdmin`）」兩層結構，對齊業務層四種身分視角：

| 業務身分 | 資料庫判定方式 | 權限範圍 |
| --- | --- | --- |
| **訪客（未登入）** | 無有效 Session | 瀏覽啟用中之里別清單、各里公開看板（`isPublic = true`）、公開案件進度與留言、已上架商家（`status = APPROVED`）。 |
| **里民（`RESIDENT`）** | 已登入且 `User.role = RESIDENT` | 除訪客權限外，可於所屬或瀏覽之里別通報問題、查看本人之不公開案件、對公開案件（或本人案件）留言與 `+1`、綁定各里 LINE 通知、提交商家並編輯本人已上架／待審核商家。 |
| **里管理員（`VILLAGE_ADMIN`）** | 已登入且於 `VillageAdmin` 存在 `(villageId, userId, isActive = true)`（細分 `VILLAGE_CHIEF` 里長 / `VILLAGE_STAFF` 里幹事） | **僅限受指派之 `villageId`**：檢視本里所有公開與不公開案件（含報案人聯絡方式）、更新案件狀態與回覆、上傳完工照、審核本里商家（核准／退回）、設定本里 LINE OA 憑證與 Push 推播開關。 |
| **平台總管理員（`SUPER_ADMIN`）** | 已登入且 `User.role = SUPER_ADMIN` | 全站最高管理權：手動建立／停用合作里別、指派／撤銷各里 `VillageAdmin`、檢視全站統計與稽核日誌；必要時可協助處理各里異常案件或設定。 |

### 3.2 多租戶強制隔離規範（防 IDOR / 跨里越權）

1. **租戶識別與解析**：
   - 公開入口路由 `/v/[villageSlug]` 須先查詢 `Village`（條件：`slug = villageSlug AND isActive = true AND deletedAt IS NULL`）解析出 `villageId`。
   - 管理後台與 API 路由（如 `/api/admin/villages/[villageId]/...`）直接以 `villageId` 為授權邊界。
2. **查詢強制帶入 `villageId`**：
   - 所有租戶資料表（`Issue`, `IssueStatusLog`, `IssueComment`, `IssueUpvote`, `MediaAsset`, `Business`, `VillageLineConfig`, `VillageLineBinding`, `LineBindToken`, `LinePushLog`）皆具備 `villageId` 外鍵欄位。
   - 單筆讀取、更新、刪除操作**嚴禁**僅以 `id` 查詢（如 `findUnique({ where: { id } })`），必須強制使用包含 `villageId` 的複合條件（如 `findFirst({ where: { id, villageId, deletedAt: null } })`），徹底防範跨里 IDOR。
3. **不公開案件與個資遮罩鐵律**：
   - **公開案件（`isPublic = true`）**：對訪客與一般里民回傳 DTO 時，**嚴禁**包含 `User.realName`、`User.phone`、`User.email`、`User.lineLoginUserId` 與 `IssueStatusLog.internalNote`，僅回傳 `User.displayName`（暱稱）與 `Issue.caseNumber`。
   - **不公開案件（`isPublic = false`）**：
     - 公開看板列表 API 強制附加 `isPublic: true` 過濾條件。
     - 單筆詳情與媒體存取 `/api/media/[mediaId]` 必須驗證存取者為 `reporterId === currentUser.id`、該里 `VILLAGE_ADMIN` 或 `SUPER_ADMIN`；任何未授權存取（含未登入、他里民或他里管理者）API 一律回傳 `404 Not Found`（防案號枚舉），絕不洩漏案件是否存在、標題或內容細節。
     - LINE Webhook Reply 查詢若命中不公開案件，僅回覆固定安全樣板（案號、通用隱私提示與登入查詢連結），**嚴禁回傳案件狀態、標題、說明、地點、照片或回覆內容**。

---

## 4. 完整 Prisma Schema（PostgreSQL）

以下為 `prisma/schema.prisma` 完整規格，涵蓋所有資料表、欄位型別、關聯、複合索引、唯一約束與軟刪除設計：

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

// ==========================================
// Enums
// ==========================================

enum GlobalRole {
  SUPER_ADMIN
  RESIDENT
}

enum VillageAdminRole {
  VILLAGE_CHIEF // 里長
  VILLAGE_STAFF // 里幹事
}

enum IssueCategory {
  ROAD_TRAFFIC  // 道路交通
  STREETLIGHT   // 路燈照明
  SANITATION    // 環境清潔
  DRAINAGE      // 排水溝渠
  PARK_FACILITY // 公園設施
  SAFETY_ORDER  // 治安秩序
  ANIMAL_CARE   // 動保防疫
  OTHER         // 其他建議
}

enum IssueStatus {
  PENDING     // 待受理
  IN_PROGRESS // 處理中
  REFERRED    // 已轉介
  RESOLVED    // 已結案
}

enum MediaOwnerType {
  ISSUE_REPORT     // 里民通報問題照
  ISSUE_RESOLUTION // 管理者回覆完工照
  ISSUE_COMMENT    // 留言附圖（預留）
  BUSINESS_COVER   // 商家封面照
  BUSINESS_GALLERY // 商家環境照
}

enum StorageProviderType {
  RAILWAY_VOLUME
  CLOUDFLARE_R2
  AWS_S3
}

enum BusinessCategory {
  FOOD_DRINK           // 餐飲美食
  RETAIL               // 生活零售
  REPAIR_HOME          // 水電修繕
  BEAUTY_HEALTH        // 美容保健
  EDUCATION_STUDIO     // 才藝工作室
  PROFESSIONAL_SERVICE // 專業服務
  OTHER                // 其他服務
}

enum BusinessStatus {
  PENDING_REVIEW // 待審核
  APPROVED       // 已上架
  REJECTED       // 已退回
  ARCHIVED       // 已下架
}

enum LinePushDeliveryStatus {
  SENT
  FAILED
  SKIPPED_DISABLED
  SKIPPED_QUOTA_EXCEEDED
}

// ==========================================
// 1. 合作里別（租戶主表）與使用者帳號
// ==========================================

model Village {
  id            String    @id @default(cuid())
  slug          String    @unique @db.VarChar(80)  // 公開入口網址 /v/[villageSlug]
  city          String    @db.VarChar(32)          // 縣市（如：台北市）
  district      String    @db.VarChar(32)          // 行政區（如：大安區）
  name          String    @db.VarChar(32)          // 里別（如：龍安里）
  casePrefix    String    @unique @db.VarChar(8)   // 案號前綴（如：TPDA01），確保跨里案號可讀且唯一
  description   String?   @db.Text
  officeAddress String?   @db.VarChar(255)
  officePhone   String?   @db.VarChar(32)
  isActive      Boolean   @default(true)
  createdById   String?
  createdAt     DateTime  @default(now())
  updatedAt     DateTime  @updatedAt
  deletedAt     DateTime?

  // Relations
  createdBy    User?                @relation("VillageCreatedBy", fields: [createdById], references: [id], onDelete: SetNull)
  residents    User[]               @relation("UserHomeVillage")
  admins       VillageAdmin[]
  issues       Issue[]
  statusLogs   IssueStatusLog[]
  comments     IssueComment[]
  upvotes      IssueUpvote[]
  mediaAssets  MediaAsset[]
  businesses   Business[]
  lineConfig    VillageLineConfig?
  webhookEvents LineWebhookEvent[]
  bindTokens    LineBindToken[]
  lineBindings  VillageLineBinding[]
  pushLogs      LinePushLog[]
  auditLogs     AuditLog[]

  @@unique([city, district, name])
  @@index([city, district, isActive])
  @@index([isActive, deletedAt])
  @@map("Vill_Village")
}

model User {
  id              String     @id @default(cuid())
  role            GlobalRole @default(RESIDENT)
  email           String?    @unique @db.VarChar(255)
  passwordHash    String?    @db.VarChar(255)       // Argon2id / bcrypt 雜湊
  lineLoginUserId String?    @unique @db.VarChar(64) // 平台統一 LINE Login Provider sub
  displayName     String     @db.VarChar(64)         // 公開顯示暱稱
  realName        String?    @db.VarChar(64)         // 真實姓名（僅本人與管理者可見，嚴禁公開）
  phone           String?    @db.VarChar(32)         // 聯絡電話（僅本人與管理者可見，嚴禁公開）
  avatarUrl       String?    @db.VarChar(512)
  homeVillageId   String?                            // 首次登入所選之所屬里別
  isActive        Boolean    @default(true)
  lastLoginAt     DateTime?
  createdAt       DateTime   @default(now())
  updatedAt       DateTime   @updatedAt
  deletedAt       DateTime?

  // Relations
  homeVillage         Village?             @relation("UserHomeVillage", fields: [homeVillageId], references: [id], onDelete: SetNull)
  createdVillages     Village[]            @relation("VillageCreatedBy")
  adminAssignments    VillageAdmin[]       @relation("VillageAdminUser")
  assignedAdmins      VillageAdmin[]       @relation("VillageAdminAssignedBy")
  reportedIssues      Issue[]              @relation("IssueReporter")
  issueStatusLogs     IssueStatusLog[]     @relation("IssueStatusActor")
  issueComments       IssueComment[]
  issueUpvotes        IssueUpvote[]
  uploadedMedia       MediaAsset[]
  ownedBusinesses     Business[]           @relation("BusinessOwner")
  reviewedBusinesses  Business[]           @relation("BusinessReviewer")
  updatedLineConfigs  VillageLineConfig[]
  lineBindTokens      LineBindToken[]
  lineBindings        VillageLineBinding[]
  linePushLogs        LinePushLog[]
  auditLogs           AuditLog[]

  @@index([homeVillageId])
  @@index([role, isActive])
  @@index([deletedAt])
  @@map("Vill_User")
}

model VillageAdmin {
  id           String           @id @default(cuid())
  villageId    String
  userId       String
  adminRole    VillageAdminRole @default(VILLAGE_CHIEF)
  title        String           @default("里長") @db.VarChar(32)
  isActive     Boolean          @default(true)
  assignedById String?
  createdAt    DateTime         @default(now())
  updatedAt    DateTime         @updatedAt

  // Relations
  village    Village @relation(fields: [villageId], references: [id], onDelete: Cascade)
  user       User    @relation("VillageAdminUser", fields: [userId], references: [id], onDelete: Cascade)
  assignedBy User?   @relation("VillageAdminAssignedBy", fields: [assignedById], references: [id], onDelete: SetNull)

  @@unique([villageId, userId])
  @@index([userId, isActive])
  @@index([villageId, isActive])
  @@map("Vill_VillageAdmin")
}

// ==========================================
// 2. 問題反應、時間軸、留言與 +1
// ==========================================

model Issue {
  id           String        @id @default(cuid())
  villageId    String
  caseNumber   String        @unique @db.VarChar(32) // 例：TPDA01-20261230-001
  reporterId   String
  category     IssueCategory
  title        String        @db.VarChar(120)
  description  String        @db.Text
  locationText String        @db.VarChar(255)
  latitude     Decimal?      @db.Decimal(10, 7)
  longitude    Decimal?      @db.Decimal(10, 7)
  isPublic     Boolean       @default(true)          // false = 僅該里管理者、總管理員與報案人可見
  status       IssueStatus   @default(PENDING)
  upvoteCount  Int           @default(0)             // 與 IssueUpvote 於交易內同步維護
  commentCount Int           @default(0)             // 與 IssueComment 於交易內同步維護
  resolvedAt   DateTime?
  createdAt    DateTime      @default(now())
  updatedAt    DateTime      @updatedAt
  deletedAt    DateTime?

  // Relations
  village    Village          @relation(fields: [villageId], references: [id], onDelete: Restrict)
  reporter   User             @relation("IssueReporter", fields: [reporterId], references: [id], onDelete: Restrict)
  statusLogs IssueStatusLog[]
  comments   IssueComment[]
  upvotes    IssueUpvote[]
  media      MediaAsset[]
  pushLogs   LinePushLog[]

  @@index([villageId, isPublic, status, createdAt(sort: Desc)])
  @@index([villageId, category, status, deletedAt])
  @@index([villageId, status, deletedAt])
  @@index([reporterId, deletedAt, createdAt(sort: Desc)])
  @@map("Vill_Issue")
}

model IssueStatusLog {
  id           String       @id @default(cuid())
  villageId    String
  issueId      String
  actorId      String
  fromStatus   IssueStatus? // 建案初始紀錄為 null
  toStatus     IssueStatus
  replyContent String?      @db.Text // 管理者回覆內容（公開案件對外顯示；不公開案件僅本人與管理者可見）
  internalNote String?      @db.Text // 內部處理備註（僅管理者可見，API 永不對外回傳）
  createdAt    DateTime     @default(now())

  // Relations
  village Village      @relation(fields: [villageId], references: [id], onDelete: Restrict)
  issue   Issue        @relation(fields: [issueId], references: [id], onDelete: Cascade)
  actor   User         @relation("IssueStatusActor", fields: [actorId], references: [id], onDelete: Restrict)
  media   MediaAsset[] // 管理者回覆所附完工照

  @@index([issueId, createdAt(sort: Asc)])
  @@index([villageId, createdAt(sort: Desc)])
  @@map("Vill_IssueStatusLog")
}

model IssueComment {
  id           String    @id @default(cuid())
  villageId    String
  issueId      String
  authorId     String
  content      String    @db.Text
  isAdminReply Boolean   @default(false)
  createdAt    DateTime  @default(now())
  updatedAt    DateTime  @updatedAt
  deletedAt    DateTime?

  // Relations
  village Village @relation(fields: [villageId], references: [id], onDelete: Restrict)
  issue   Issue   @relation(fields: [issueId], references: [id], onDelete: Cascade)
  author  User    @relation(fields: [authorId], references: [id], onDelete: Restrict)

  @@index([issueId, deletedAt, createdAt(sort: Asc)])
  @@index([villageId, authorId])
  @@map("Vill_IssueComment")
}

model IssueUpvote {
  id        String   @id @default(cuid())
  villageId String
  issueId   String
  userId    String
  createdAt DateTime @default(now())

  // Relations
  village Village @relation(fields: [villageId], references: [id], onDelete: Restrict)
  issue   Issue   @relation(fields: [issueId], references: [id], onDelete: Cascade)
  user    User    @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([issueId, userId])
  @@index([userId, createdAt(sort: Desc)])
  @@index([villageId, issueId])
  @@map("Vill_IssueUpvote")
}

// ==========================================
// 3. 媒體資產（搭配可抽換 StorageProvider）
// ==========================================

model MediaAsset {
  id               String              @id @default(cuid())
  villageId        String
  uploaderId       String
  ownerType        MediaOwnerType
  issueId          String?
  statusLogId      String?             // 管理者回覆完工照對應之狀態紀錄
  businessId       String?
  storageProvider  StorageProviderType @default(RAILWAY_VOLUME)
  storageKey       String              @unique @db.VarChar(512) // 例：villages/{villageId}/issues/{uuid}.webp
  originalFilename String              @db.VarChar(255)
  mimeType         String              @db.VarChar(64)
  sizeBytes        Int
  width            Int?
  height           Int?
  sortOrder        Int                 @default(0)
  createdAt        DateTime            @default(now())
  deletedAt        DateTime?

  // Relations
  village   Village         @relation(fields: [villageId], references: [id], onDelete: Restrict)
  uploader  User            @relation(fields: [uploaderId], references: [id], onDelete: Restrict)
  issue     Issue?          @relation(fields: [issueId], references: [id], onDelete: Cascade)
  statusLog IssueStatusLog? @relation(fields: [statusLogId], references: [id], onDelete: Cascade)
  business  Business?       @relation(fields: [businessId], references: [id], onDelete: Cascade)

  @@index([issueId, ownerType, deletedAt, sortOrder])
  @@index([statusLogId, deletedAt, sortOrder])
  @@index([businessId, ownerType, deletedAt, sortOrder])
  @@index([villageId, createdAt(sort: Desc)])
  @@map("Vill_MediaAsset")
}

// ==========================================
// 4. 在地工作室與商家黃頁
// ==========================================

model Business {
  id              String           @id @default(cuid())
  villageId       String
  ownerId         String
  name            String           @db.VarChar(120)
  category        BusinessCategory
  description     String           @db.Text
  address         String           @db.VarChar(255)
  phone           String?          @db.VarChar(32)
  lineOfficialUrl String?          @db.VarChar(255)
  websiteUrl      String?          @db.VarChar(255)
  businessHours   String?          @db.VarChar(255)
  residentOffer   String?          @db.VarChar(255) // 里民專屬優惠說明
  status          BusinessStatus   @default(PENDING_REVIEW)
  reviewedById    String?
  reviewedAt      DateTime?
  rejectionReason String?          @db.Text
  createdAt       DateTime         @default(now())
  updatedAt       DateTime         @updatedAt
  deletedAt       DateTime?

  // Relations
  village    Village      @relation(fields: [villageId], references: [id], onDelete: Restrict)
  owner      User         @relation("BusinessOwner", fields: [ownerId], references: [id], onDelete: Restrict)
  reviewedBy User?        @relation("BusinessReviewer", fields: [reviewedById], references: [id], onDelete: SetNull)
  media      MediaAsset[]

  @@index([villageId, status, deletedAt, createdAt(sort: Desc)])
  @@index([villageId, category, status, deletedAt])
  @@index([ownerId, deletedAt])
  @@map("Vill_Business")
}

// ==========================================
// 5. 各里獨立 LINE 官方帳號整合與推播追蹤
// ==========================================

model VillageLineConfig {
  id                    String    @id @default(cuid())
  villageId             String    @unique
  oaBasicId             String?   @db.VarChar(64)  // 例：@123abcde（用於生成 Deep Link）
  oaDisplayName         String?   @db.VarChar(120)
  oaAddFriendUrl        String?   @db.VarChar(255) // 該里 LINE OA 加好友連結
  channelId             String    @db.VarChar(64)
  channelSecretEnc      String    @db.Text         // AES-256-GCM 密文
  channelAccessTokenEnc String    @db.Text         // AES-256-GCM 密文
  tokenLast4            String?   @db.VarChar(4)   // Access Token 末四碼（供後台辨識，避免 GET 設定時解密）
  encryptionKeyVersion  Int       @default(1)      // 支援主金鑰版本輪替
  isWebhookActive       Boolean   @default(true)
  pushEnabled           Boolean   @default(false)  // 各里後台開關：控制是否發送計費/限額 Push
  monthlyPushQuota      Int       @default(200)    // 預設對應 LINE 免費方案 200 則/月
  monthlyPushCount      Int       @default(0)
  quotaResetMonth       String?   @db.VarChar(7)   // 格式 YYYY-MM，跨月自動歸零
  lastVerifiedAt        DateTime?
  updatedById           String?
  createdAt             DateTime  @default(now())
  updatedAt             DateTime  @updatedAt

  // Relations
  village   Village @relation(fields: [villageId], references: [id], onDelete: Cascade)
  updatedBy User?   @relation(fields: [updatedById], references: [id], onDelete: SetNull)

  @@map("Vill_VillageLineConfig")
}

model LineWebhookEvent {
  id             String   @id @default(cuid())
  villageId      String
  webhookEventId String   @unique @db.VarChar(64) // LINE Webhook event.webhookEventId，用於無 Redis 環境防重放去重
  receivedAt     DateTime @default(now())

  // Relations
  village Village @relation(fields: [villageId], references: [id], onDelete: Cascade)

  @@index([villageId, receivedAt(sort: Desc)])
  @@index([receivedAt])
  @@map("Vill_LineWebhookEvent")
}

model LineBindToken {
  id        String    @id @default(cuid())
  villageId String
  userId    String
  tokenHash String    @unique @db.VarChar(64) // SHA-256(綁定碼)，資料庫不存明文短碼
  expiresAt DateTime                          // 預設 10 分鐘後失效
  usedAt    DateTime?                         // 一次性核銷時間，防重放攻擊
  createdAt DateTime  @default(now())

  // Relations
  village Village @relation(fields: [villageId], references: [id], onDelete: Cascade)
  user    User    @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([villageId, userId, expiresAt])
  @@index([expiresAt])
  @@map("Vill_LineBindToken")
}

model VillageLineBinding {
  id           String   @id @default(cuid())
  villageId    String
  userId       String
  oaLineUserId String   @db.VarChar(64) // 該里獨立 LINE OA Provider 下的 userId
  isSubscribed Boolean  @default(true)  // 收到 LINE unfollow 事件時更新為 false
  boundAt      DateTime @default(now())
  updatedAt    DateTime @updatedAt

  // Relations
  village Village @relation(fields: [villageId], references: [id], onDelete: Cascade)
  user    User    @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([villageId, userId])
  @@unique([villageId, oaLineUserId])
  @@index([villageId, isSubscribed])
  @@map("Vill_VillageLineBinding")
}

model LinePushLog {
  id             String                 @id @default(cuid())
  villageId      String
  userId         String
  issueId        String?
  eventType      String                 @db.VarChar(64)  // 例：ISSUE_STATUS_CHANGED
  status         LinePushDeliveryStatus
  errorCode      String?                @db.VarChar(64)
  idempotencyKey String                 @unique @db.VarChar(128) // 防重試重複推播
  createdAt      DateTime               @default(now())

  // Relations
  village Village @relation(fields: [villageId], references: [id], onDelete: Cascade)
  user    User    @relation(fields: [userId], references: [id], onDelete: Cascade)
  issue   Issue?  @relation(fields: [issueId], references: [id], onDelete: SetNull)

  @@index([villageId, createdAt(sort: Desc)])
  @@index([issueId])
  @@map("Vill_LinePushLog")
}

// ==========================================
// 6. 系統稽核軌跡（對應 SDD_SECURITY.md）
// ==========================================

model AuditLog {
  id         String   @id @default(cuid())
  villageId  String?  // 平台總管理員全站操作可為 null
  actorId    String?
  action     String   @db.VarChar(80) // 例：VILLAGE_CREATED, LINE_CONFIG_UPDATED, BUSINESS_APPROVED
  targetType String   @db.VarChar(40)
  targetId   String   @db.VarChar(64)
  metadata   Json?    // 嚴禁紀錄密鑰、密碼或非必要個資
  ipAddress  String?  @db.VarChar(64)
  requestId  String?  @db.VarChar(64)
  createdAt  DateTime @default(now())

  // Relations
  village Village? @relation(fields: [villageId], references: [id], onDelete: SetNull)
  actor   User?    @relation(fields: [actorId], references: [id], onDelete: SetNull)

  @@index([villageId, createdAt(sort: Desc)])
  @@index([actorId, createdAt(sort: Desc)])
  @@index([action, createdAt(sort: Desc)])
  @@map("Vill_AuditLog")
}
```

---

## 5. 各里 LINE 金鑰 AES-256-GCM 加密儲存策略

遵循 [SDD_SECURITY.md](./SDD_SECURITY.md) 第 2、3 節對機密保護與憑證輪替之要求：

1. **加密演算法與參數**：
   - 使用 Node.js 內建 `node:crypto` 之 `aes-256-gcm`（AEAD 認證加密，同時確保機密性與防竄改）。
   - 每次加密皆以 `crypto.randomBytes(12)` 產生全新 96-bit 隨機 IV，**嚴禁重用 IV**。
   - 帶入 AAD（Additional Authenticated Data）：`${villageId}:${fieldName}`（例如 `${villageId}:channelSecret`），防止資料庫密文遭跨里複製替換。
2. **密文儲存格式**：
   - 單一字串格式：`v{version}:{iv_base64url}:{authTag_base64url}:{ciphertext_base64url}`。
   - 對應存入 `VillageLineConfig.channelSecretEnc` 與 `channelAccessTokenEnc`，並記錄 `encryptionKeyVersion`。
3. **主金鑰管理與輪替（Key Rotation）**：
   - 主金鑰由環境變數注入：`LINE_CREDENTIAL_ENCRYPTION_KEY_V1`（32 bytes / 64 位十六進位字串），當前寫入版本由 `LINE_CREDENTIAL_ENCRYPTION_KEY_CURRENT_VERSION` 控制。
   - 輪替時新增 `LINE_CREDENTIAL_ENCRYPTION_KEY_V2`，讀取時依密文前綴版本解密，並透過維護腳本批次以新版主金鑰重新加密後再移除舊金鑰。
4. **零明文外洩規範**：
   - 後台查詢 LINE 設定 API **永不回傳** `channelSecret` 或 `channelAccessToken` 明文，僅回傳 `hasChannelSecret: boolean`、`hasChannelAccessToken: boolean`、`tokenLast4`、`channelId`、`oaBasicId`、`oaAddFriendUrl`、`pushEnabled` 與 `lastVerifiedAt`（避免讀取設定頁時觸發解密）。
   - 更新設定時若前端未輸入新密鑰欄位（留空），後端維持既有密文不覆蓋。
   - 解密後的明文僅存活於單次請求記憶體中，禁止寫入 console log、錯誤監控（Sentry）或 `AuditLog.metadata`。

---

## 6. `StorageProvider` 抽象介面與圖片安全防護

### 6.1 TypeScript 介面規格

位置建議：`src/lib/storage/types.ts`

```ts
export interface PutObjectInput {
  storageKey: string;       // 由後端生成：villages/{villageId}/{folder}/{uuid}.{ext}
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

### 6.2 Phase 1 實作與安全防線

1. **`LocalVolumeStorageProvider`（Phase 1）**：
   - 根目錄由 `RAILWAY_VOLUME_MOUNT_PATH`（預設 `/data/uploads`）決定。
   - **路徑穿越防護（Path Traversal Prevention）**：所有讀寫刪除前皆須驗證 `storageKey` 符合安全正規式 `^villages/[a-zA-Z0-9_-]+/(issues|resolutions|businesses)/[a-f0-9-]+\.(webp|jpg|png)$`，並執行：
     ```ts
     const baseDir = path.resolve(this.mountPath);
     const targetPath = path.resolve(baseDir, storageKey);
     if (!targetPath.startsWith(baseDir + path.sep)) {
       throw new Error("Invalid storage path");
     }
     ```
2. **上傳檔案驗證與消毒（Sanitization）**：
   - **大小與數量上限**：單張上傳上限 `5 MB`；單筆通報問題最多 `5` 張、單次管理者回覆完工照最多 `5` 張、單筆商家最多 `5` 張（1 封面 + 4 環境照）。
   - **Magic Bytes 驗證**：不信任瀏覽器提供的副檔名與 `Content-Type`，須於伺服器端檢查檔案前導位元組（白名單僅允許 `JPEG / PNG / WebP`）。
   - **重新編碼與去 EXIF**：統一使用 `sharp` 轉檔為 `image/webp`（長邊上限 `1600px`，品質 `82`），自動剝離 EXIF GPS 座標與拍攝裝置個資，同時消除圖片夾帶惡意腳本風險。
3. **受控媒體存取（`/api/media/[mediaId]`）**：
   - 所有圖片統一經由 `/api/media/[mediaId]` 串流輸出，不直接對外暴露實體磁碟目錄。
   - 若 `MediaAsset` 關聯之 `Issue.isPublic === false`，強制校驗請求者須為報案人本人、該里 `VILLAGE_ADMIN` 或 `SUPER_ADMIN`，且回應標頭設定 `Cache-Control: private, no-store`。
   - 公開案件與已上架商家圖片則可加上 `Cache-Control: public, max-age=86400, immutable` 提升行動端載入速度。
4. **無痛切換至 Cloudflare R2 / AWS S3（Phase 2+）**：
   - 實作 `S3CompatibleStorageProvider`（使用 `@aws-sdk/client-s3`），並依 `MediaAsset.storageProvider` 動態派發讀取，寫入則一律採用環境變數 `STORAGE_PROVIDER` 指定之目標，達成零停機雙讀單寫平滑遷移。

---

## 7. Railway 部署架構與環境變數清單

### 7.1 Railway 服務拓撲

| 服務元件 | 規格與配置說明 |
| --- | --- |
| **Web Service (`ourvillage-web`)** | Next.js App Router (`output: "standalone"`)，Node.js 20 LTS。Build 指令：`npx prisma generate && npm run build`；Start 指令：`npx prisma migrate deploy && node .next/standalone/server.js`。健康檢查端點：`GET /api/health`（檢查 DB 連線與 Volume 可寫性）。 |
| **Database (`ourvillage-postgres`)** | Railway Managed PostgreSQL 16，啟用每日自動備份。 |
| **Persistent Volume (`ourvillage-uploads`)** | 掛載於 `ourvillage-web` 的 `/data/uploads`（Phase 1 維持單副本 `replicas = 1`），啟用 Railway 定期 Snapshot 備份。 |

### 7.2 環境變數清單

| 變數名稱 | 必填 | 格式 / 範例 | 用途與資安備註 |
| --- | --- | --- | --- |
| `DATABASE_URL` | 是 | `postgresql://user:pass@host:5432/db` | Railway PostgreSQL 內部私有連線字串（含連線池參數如 `?connection_limit=15`）。 |
| `NEXT_PUBLIC_APP_URL` | 是 | `https://ourvillage.tw` | 對外公開基準網址，用於組裝 LINE Login Callback、Webhook URL 顯示與 Flex Message 連結。 |
| `AUTH_SECRET` | 是 | 32+ bytes 隨機字串（Base64） | Session / JWT 簽章與加密密鑰，嚴禁外洩或寫入版控。 |
| `LINE_LOGIN_CHANNEL_ID` | 是 | `2000000000` | 平台統一 LINE Login Channel ID。 |
| `LINE_LOGIN_CHANNEL_SECRET` | 是 | 32 字元密鑰 | 平台統一 LINE Login Channel Secret。 |
| `LINE_CREDENTIAL_ENCRYPTION_KEY_V1` | 是 | 64 位 Hex（32 bytes） | 各里 LINE OA 憑證之 AES-256-GCM 主金鑰（v1）。 |
| `LINE_CREDENTIAL_ENCRYPTION_KEY_CURRENT_VERSION` | 是 | `1` | 當前寫入加密使用的主金鑰版本號。 |
| `STORAGE_PROVIDER` | 是 | `RAILWAY_VOLUME` | 啟用之儲存提供者（`RAILWAY_VOLUME` / `CLOUDFLARE_R2` / `AWS_S3`）。 |
| `RAILWAY_VOLUME_MOUNT_PATH` | 是（Phase 1） | `/data/uploads` | Railway Persistent Volume 掛載路徑。 |
| `S3_ENDPOINT` | 否（Phase 2+） | `https://<account>.r2.cloudflarestorage.com` | 未來切換 R2 / S3 時之端點 URL。 |
| `S3_BUCKET` | 否（Phase 2+） | `ourvillage-media` | 未來切換 R2 / S3 時之 Bucket 名稱。 |
| `S3_REGION` | 否（Phase 2+） | `auto` | 未來切換 R2 / S3 時之 Region。 |
| `S3_ACCESS_KEY_ID` | 否（Phase 2+） | — | 未來切換 R2 / S3 時之存取金鑰 ID。 |
| `S3_SECRET_ACCESS_KEY` | 否（Phase 2+） | — | 未來切換 R2 / S3 時之存取密鑰。 |
| `SUPER_ADMIN_BOOTSTRAP_EMAIL` | 僅初次初始化 | `admin@ourvillage.tw` | 首次執行 `prisma db seed` 建立平台總管理員用，建置完成後應立即自環境變數移除。 |
| `SUPER_ADMIN_BOOTSTRAP_PASSWORD` | 僅初次初始化 | 高強度密碼 | 同上，首次登入後應強制變更密碼並自環境變數移除。 |
