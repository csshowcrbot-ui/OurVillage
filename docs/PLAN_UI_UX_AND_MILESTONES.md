# 「咱的里」前端頁面規劃、UI/UX 設計系統與實作里程碑

> **文件定位**：本文件定義「咱的里」多里通用平台的前端資訊架構（Sitemap）、角色權限矩陣、溫暖在地社區風與長輩友善設計系統（Design Tokens & LINE WebView 適配）、關鍵使用者旅程，以及 Phase 1～Phase 4 分階段實作與 Railway 上線驗收計畫。  
> **技術棧**：Next.js（App Router, TypeScript）+ Tailwind CSS，部署於 Railway。  
> **階段一範圍**：純系統與規則驅動，**不導入 AI**。

---

## 1. 產品體驗原則（Core UX Pillars）

1. **溫暖在地社區風**：以暖白與米白為底色，搭配沉穩翠綠（公共服務與信任感）與暖橘（主要行動點綴），營造親切、無距離感的鄰里布告欄氛圍。
2. **手機優先與 LINE WebView 深度適配**：預期超過 80% 里民從 LINE 聊天室或群組直接點擊連結開啟網站，所有頁面以單手手機操作（360px～430px 寬度）為優先設計，桌面版採置中閱讀容器或雙欄擴充。
3. **長輩友善與白話用語**：
   - 全站提供**「標準／大字體」一鍵切換**（設定存於 `localStorage`，跨頁與下次造訪皆保留）。
   - 所有按鈕與輸入欄位具備足夠點擊熱區（≥ 48px），狀態標籤同時具備「高對比色塊 + 圖示 + 白話文字」。
   - 全站文案避免生硬系統術語，採台灣在地親切白話表達。
4. **隱私透明且預設安全**：問題通報預設公開（自動遮罩真實姓名與電話，僅顯示暱稱與案號），提供清楚的「不公開（僅管理者與本人可見）」勾選與說明，讓里民安心反應敏感議題。

---

## 2. 完整頁面地圖（Sitemap）與角色權限矩陣

### 2.1 頁面資訊架構圖

```mermaid
flowchart TD
    Root["/ 平台首頁<br/>(縣市→區→里選擇器 / 記憶上次造訪)"]

    subgraph PublicVillage["各里公開與里民入口 /v/[villageSlug]"]
        VHome["/v/[villageSlug]<br/>各里首頁 & 公開問題看板"]
        IssueNew["/v/[villageSlug]/issues/new<br/>問題通報表單 (需登入)"]
        IssueDetail["/v/[villageSlug]/issues/[caseNumber]<br/>案件詳情、時間軸、留言、+1、LINE 綁定"]
        BizList["/v/[villageSlug]/businesses<br/>工作室與商家黃頁"]
        BizDetail["/v/[villageSlug]/businesses/[businessId]<br/>商家詳情 (優惠/聯絡方式)"]
        BizNew["/v/[villageSlug]/businesses/new<br/>提交我的商家 (需登入)"]
        BizEdit["/v/[villageSlug]/businesses/[businessId]/edit<br/>編輯我的商家 (擁有者/里管理員)"]
    end

    subgraph AuthMe["認證與個人中心"]
        Login["/login<br/>LINE Login + Email 登入/註冊"]
        Onboarding["/onboarding<br/>首次登入選擇所屬里別"]
        Me["/me<br/>個人中心 (所屬里/我的案件/追蹤/商家/LINE綁定)"]
    end

    subgraph VillageAdmin["里管理員後台 /admin/village/[villageId]"]
        VADash["/admin/village/[villageId]<br/>本里總覽儀表板"]
        VAIssues["/admin/village/[villageId]/issues<br/>本里案件管理 (含不公開)"]
        VAIssueDetail["/admin/village/[villageId]/issues/[caseNumber]<br/>案件處理、狀態切換、完工照"]
        VABiz["/admin/village/[villageId]/businesses<br/>商家審核佇列 (核准/退回)"]
        VALine["/admin/village/[villageId]/settings/line<br/>LINE OA 金鑰、Webhook、Push 開關"]
    end

    subgraph PlatformAdmin["平台總管理員後台 /admin/platform"]
        PADash["/admin/platform<br/>全站總覽統計"]
        PAVillages["/admin/platform/villages<br/>合作里別 CRUD"]
        PAAdmins["/admin/platform/admins<br/>各里管理者帳號發放與指派"]
    end

    Root --> VHome
    Root --> Login
    VHome --> IssueNew
    VHome --> IssueDetail
    VHome --> BizList
    BizList --> BizDetail
    BizList --> BizNew
    BizDetail --> BizEdit
    Login --> Onboarding --> Me
    Me --> VADash
    Me --> PADash
    VADash --> VAIssues --> VAIssueDetail
    VADash --> VABiz
    VADash --> VALine
    PADash --> PAVillages
    PADash --> PAAdmins
```

### 2.2 頁面路由與功能規格表

| 路由（Next.js App Router） | 頁面名稱 | 核心元件與互動功能 |
| :--- | :--- | :--- |
| `/` | 平台首頁 | 縣市→行政區→里別三層連動選擇器；若 `localStorage` 存有上次造訪的里，於頂部顯示「快速回到：○○區○○里」大按鈕；平台三大功能白話介紹。 |
| `/v/[villageSlug]` | 各里首頁與問題看板 | 里別橫幅（里名、公告簡介、加入本里 LINE 連結）；「我要通報問題」浮動／置頂 CTA；分類篩選晶片、狀態篩選、關鍵字／案號搜尋列；公開案件卡片列表（案號、分類、狀態標籤、地點、縮圖、+1 數、留言數、更新時間）；分頁載入。 |
| `/v/[villageSlug]/issues/new` | 問題通報表單 | 需登入；分類選擇、標題、詳細說明、地點文字（必填）＋選填地圖選點（經緯度）、多張照片上傳（前端預覽／刪除／壓縮，最多 5 張）、「不公開（僅管理者與本人可見）」清楚核取方塊與提醒文案；草稿暫存 `sessionStorage`。 |
| `/v/[villageSlug]/issues/[caseNumber]` | 案件詳情與追蹤頁 | 狀態進度時間軸（待受理→處理中→已轉介→已結案）；通報照片燈箱檢視；管理者回覆區塊（含完工照對比檢視）；里民補充留言列表與表單；「我也遇到（+1）」切換按鈕；「一鍵綁定本里 LINE 接收進度推播」引導卡片（該里已設定 LINE OA 時顯示）。 |
| `/v/[villageSlug]/businesses` | 工作室與商家黃頁 | 分類篩選（餐飲、修繕、美容、教學、生活服務等）、關鍵字搜尋、已上架商家卡片（封面照、店名、分類、里民優惠標籤、營業狀態）、「刊登我的工作室／商家」入口按鈕。 |
| `/v/[villageSlug]/businesses/[businessId]` | 商家詳情頁 | 店名、分類、簡介、多圖輪播、營業時間、地址（一鍵開啟 Google Maps）、電話（`tel:` 一鍵撥打）、LINE 聯絡按鈕、里民專屬優惠亮點卡；若為本人商家則顯示「編輯商家資料」按鈕。 |
| `/v/[villageSlug]/businesses/new` | 提交工作室／商家 | 需登入；表單含店名、分類、簡介、地址、營業時間、聯絡電話／LINE、里民優惠、照片上傳；送出提示「已送出，待里長／里幹事審核後上架」。 |
| `/v/[villageSlug]/businesses/[businessId]/edit` | 編輯我的商家 | 僅商家擁有者或本里管理員可見；頂部顯示目前審核狀態徽章（審核中／已上架／已退回）及退回原因；支援修改資料與退回後重新送審。 |
| `/login` | 登入／註冊頁 | LINE Login 一鍵登入（主按鈕，綠色品牌識別）+ Email 帳密登入／註冊切換頁籤；保留 `callbackUrl` 登入後自動導回原頁。 |
| `/onboarding` | 首次登入設定 | 首次登入強制引導：設定顯示暱稱、選擇所屬里別（縣市→行政區→里別），完成後導向原頁面或所屬里看板。 |
| `/me` | 個人中心 | 個人暱稱與所屬里別變更；分頁檢視「我的通報案件」（含公開與不公開）、「我按過 +1 的案件」、「我的商家」（含審核狀態與退回原因）、「已綁定 LINE 推播的里別」；若具管理員身分則顯示快速進入後台入口。 |
| `/admin/village/[villageId]` | 里管理員總覽 | 本里關鍵數字卡片（待受理案件、處理中案件、待審核商家、本月結案數）、快速待辦清單。 |
| `/admin/village/[villageId]/issues` | 本里案件管理列表 | 檢視本里所有案件（含公開與不公開，不公開標示鎖頭）；依狀態、分類、隱私、案號／關鍵字篩選。 |
| `/admin/village/[villageId]/issues/[caseNumber]` | 案件處理與回覆頁 | 檢視完整案件資訊（含報案人暱稱／聯絡資訊，若已提供）；狀態切換下拉（待受理／處理中／已轉介／已結案）；撰寫官方回覆與上傳多張完工照；送出時顯示是否將觸發 LINE Push 推播提示。 |
| `/admin/village/[villageId]/businesses` | 商家審核佇列與管理 | 分頁：待審核（紅點計數）、已上架、已退回；逐筆檢視提交內容，提供「核准上架」與「退回修改（彈窗必填退回原因）」操作，亦可下架違規商家。 |
| `/admin/village/[villageId]/settings/line` | 本里 LINE OA 設定頁 | 專屬 Webhook URL（`/api/line/webhook/[villageId]`）唯讀顯示＋一鍵複製；LINE Developers 步驟式白話教學摺疊卡；Channel ID、Channel Secret、Channel Access Token 安全輸入欄（**已設定僅顯示遮罩如 `已設定 (****1234)`，永不回傳明文**，支援覆寫更新）；「測試連線」按鈕；**Push 主動推播總開關**（附每月免費訊息額度提醒）；LINE 官方帳號加好友連結設定。 |
| `/admin/platform` | 平台總管理員總覽 | 全站合作里別數、累計通報案件數、各狀態分布、已上架商家數、近期系統活動。 |
| `/admin/platform/villages` | 合作里別管理（CRUD） | 手動新增合作里別（縣市、行政區、里名、網址代稱 `villageSlug`、啟用狀態）；編輯與停用里別（不開放外部自助認領）。 |
| `/admin/platform/admins` | 各里管理者帳號管理 | 建立或指派使用者為指定里別的 `VILLAGE_ADMIN`（里長／里幹事），管理多里指派、停用／解除管理權限。 |

### 2.3 角色權限矩陣（RBAC + 多租戶隔離）

> **安全原則**：前端路由守衛（Middleware / Server Component 檢查）僅負責使用者體驗導流；**所有資料存取與多租戶 `villageId` 權限校驗皆須由後端 API / Server Actions 強制執行**（詳見 `docs/PLAN_API_AND_LINE.md`）。

| 功能 / 路由群組 | 訪客（未登入） | 一般里民 (`RESIDENT`) | 里管理員 (`VILLAGE_ADMIN`) | 總管理員 (`SUPER_ADMIN`) | 未授權處理方式 |
| :--- | :---: | :---: | :---: | :---: | :--- |
| 瀏覽 `/`、`/v/[slug]` 公開看板、已上架商家 | ✅ | ✅ | ✅ | ✅ | — |
| 檢視**公開**案件詳情 `/v/[slug]/issues/[caseNumber]` | ✅（遮罩個資） | ✅（遮罩個資） | ✅（本里可見完整資訊） | ✅ | — |
| 檢視**不公開**案件詳情 | ❌ | 僅限**報案人本人** | 僅限**所屬 `villageId`** | ✅ | 後端 API 對未授權存取統一回傳 `404`（防案號枚舉）；前端未登入導向 `/login?callbackUrl=...`，已登入無權則顯示中性提示頁（「查無此案件或無瀏覽權限」，絕不洩漏案號存在性、標題或內容） |
| 通報問題、補充留言、按 +1、提交商家 | ❌（引導登入） | ✅ | ✅ | ✅ | 點擊操作時導 `/login?callbackUrl=...` |
| 編輯商家 `/businesses/[id]/edit` | ❌ | 僅限**商家擁有者** | 僅限**所屬 `villageId`** | ✅ | 403 友善無權限提示 |
| 個人中心 `/me` | ❌ | ✅（僅本人資料） | ✅（僅本人資料） | ✅ | 導 `/login` |
| 里管理員後台 `/admin/village/[villageId]/*` | ❌ | ❌ | 僅限**被指派之 `villageId`** | ✅ | 403 並記錄跨里越權嘗試 |
| 總管理員後台 `/admin/platform/*` | ❌ | ❌ | ❌ | ✅ | 403 友善無權限提示 |

---

## 3. 溫暖在地社區風 Design Tokens 與無障礙設計系統

### 3.1 色票系統（Color Tokens）

所有前景文字與背景組合均符合 **WCAG 2.1 AA（≥ 4.5:1）**，重要標題與按鈕力求達到 **AAA（≥ 7:1）**。

| Token 名稱 | Hex 色碼 | Tailwind 對應建議 | 用途說明 | 對比度備註 |
| :--- | :--- | :--- | :--- | :--- |
| `--bg-base` | `#FAF8F4` | `bg-cream-50` | 全站頁面主底色（暖白，降低刺眼感） | — |
| `--bg-surface` | `#FFFFFF` | `bg-white` | 案件卡片、表單容器、彈窗背景 | — |
| `--bg-subtle` | `#F2EDE4` | `bg-cream-100` | 次要資訊區塊、篩選列底色、回覆區塊 | — |
| `--border-default` | `#E2D9C8` | `border-cream-200` | 卡片外框、分隔線、輸入框預設邊框 | — |
| `--text-primary` | `#1F2933` | `text-ink-900` | 主要標題、正文內容（深炭黑） | vs `#FAF8F4` = **14.1:1** |
| `--text-secondary` | `#4B5563` | `text-ink-600` | 地點、時間、副標題、表單說明 | vs `#FFFFFF` = **7.5:1** |
| `--text-muted` | `#6B7280` | `text-ink-500` | Placeholder、次要提示文字 | vs `#FFFFFF` = **4.8:1** |
| `--brand-primary` | `#2D6A4F` | `bg-forest-700` | 品牌主色：導覽列重點、次要按鈕、連結、選中態 | 白字對比 **6.3:1** |
| `--brand-primary-hover` | `#1B4332` | `hover:bg-forest-900` | 主色按鈕 Hover / Active 狀態 | 白字對比 **11.1:1** |
| `--brand-primary-soft` | `#E8F3ED` | `bg-forest-50` | 里別徽章底色、選中篩選晶片底色 | 搭 `#1B4332` = **9.9:1** |
| `--accent-warm` | `#D96B27` | `bg-terracotta-600` | 暖橘強調色：主要 CTA（「我要通報問題」）、重點提醒 | 白字對比 **3.6:1**（限粗體大字 ≥ 18px）或搭深字；標準字按鈕採 `#C25517`（對比 **4.7:1**） |
| `--accent-warm-hover` | `#A94711` | `hover:bg-terracotta-800` | 暖橘按鈕 Hover 狀態 | 白字對比 **5.9:1** |
| `--accent-warm-soft` | `#FDF0E6` | `bg-terracotta-50` | 提示卡底色、里民優惠標籤底色 | 搭 `#9A3412` = **7.1:1** |
| `--line-brand` | `#06C755` | `bg-[#06C755]` | LINE Login 與開啟 LINE 官方帳號專用按鈕 | 搭白字粗體（官方品牌規範） |
| `--danger-base` | `#B91C1C` | `text-red-700` | 錯誤提示、退回按鈕、必填星號 | vs `#FFFFFF` = **6.4:1** |

### 3.2 狀態標籤配色規範（色塊 + 圖示 + 文字）

為兼顧色弱長輩與戶外陽光反光閱讀，所有狀態標籤皆採**淺底＋深色高對比文字＋明顯邊框＋語意圖示**。

#### 案件處理狀態（對應後端 `IssueStatus` Enum）

| 狀態值 | 顯示文案 | 背景色 | 文字色 | 邊框色 | 搭配圖示 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `PENDING` | 待受理 | `#FEF3C7` | `#92400E` | `#F59E0B` | 時鐘（Clock） |
| `IN_PROGRESS` | 處理中 | `#DBEAFE` | `#1E40AF` | `#3B82F6` | 扳手／進度（Wrench） |
| `REFERRED` | 已轉介 | `#EDE9FE` | `#5B21B6` | `#8B5CF6` | 轉交箭頭（Forward） |
| `RESOLVED` | 已結案 | `#D1FAE5` | `#065F46` | `#10B981` | 圓形打勾（CheckCircle） |

#### 商家審核與隱私標籤

| 類別 | 狀態值 | 顯示文案 | 背景色 | 文字色 | 搭配圖示 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 商家審核 (`BusinessStatus`) | `PENDING_REVIEW` | 審核中 | `#FEF3C7` | `#92400E` | 沙漏（Hourglass） |
| 商家審核 (`BusinessStatus`) | `APPROVED` | 已上架 | `#D1FAE5` | `#065F46` | 商店打勾（Store） |
| 商家審核 (`BusinessStatus`) | `REJECTED` | 需修改（已退回） | `#FEE2E2` | `#991B1B` | 警示（AlertCircle） |
| 商家審核 (`BusinessStatus`) | `ARCHIVED` | 已下架 | `#F3F4F6` | `#4B5563` | 封存盒（Archive） |
| 案件隱私 (`isPublic`) | `false` | 不公開（僅本人與管理者可見） | `#F3F4F6` | `#374151` | 鎖頭（Lock） |

### 3.3 字級系統：全站「標準／大字體」一鍵切換

- **字型家族**：優先使用系統清晰無襯線繁體中文字型 `Noto Sans TC`, `"PingFang TC"`, `"Microsoft JhengHei"`, `sans-serif`。
- **切換與持久化機制**：
  - 頂部導覽列常駐切換按鈕：`[ A 標準 ] / [ A+ 大字 ]`（點擊區 ≥ 48×44px，具 `aria-pressed` 無障礙屬性）。
  - 切換時更新 `document.documentElement.dataset.fontScale = "normal" | "large"`，並寫入 `localStorage.setItem("ourvillage_font_scale", value)`。
  - 在 Root `layout.tsx` 注入極簡 inline `<script>`，於 Hydration 前讀取 `localStorage` 套用 `data-font-scale`，避免長輩重整頁面時字體閃爍（FOUC）。
- **字級與行高對照表**：

| 語意層級 | 標準模式 (`normal`) | 大字體模式 (`large`) | 字重 | 排版防破版規則 |
| :--- | :--- | :--- | :--- | :--- |
| H1 頁面主標題 | `24px` / 行高 `1.35` | `30px` / 行高 `1.35` | `700` | 允許自然換行，不設 `truncate` |
| H2 區塊標題 | `20px` / 行高 `1.4` | `25px` / 行高 `1.4` | `700` | — |
| H3 案件／商家卡片標題 | `18px` / 行高 `1.45` | `22px` / 行高 `1.45` | `600` | 最多顯示 2 行 (`line-clamp-2`) |
| Body 正文／表單輸入 | `16px` / 行高 `1.65` | `20px` / 行高 `1.65` | `400` | 輸入框不得小於 `16px`（防止 iOS Safari/LINE WebView 自動放大畫面） |
| Button 主要按鈕文字 | `16px` / 行高 `1.25` | `20px` / 行高 `1.25` | `600` | 大字體模式下雙欄按鈕自動改為單欄滿寬堆疊 |
| Label / 狀態標籤 / 輔助字 | `14px` / 行高 `1.4` | `17px` / 行高 `1.45` | `500` | 卡片底部 Meta 資訊改用 `flex-wrap gap-2`，禁止擠壓重疊 |

### 3.4 觸控熱區與在地白話文案規範

- **觸控熱區**：所有按鈕、輸入框、下拉選單最小高度 `48px`（大字體模式 `54px`），相鄰可點擊元素間距 ≥ `12px`。表單核取方塊（如「不公開」）須將整塊說明卡片設為可點擊 `<label>` 區域。
- **白話用語對照表**：

| 避免的系統術語 | 「咱的里」親切白話文案 |
| :--- | :--- |
| Submit / Create Issue | 送出問題通報 |
| Authentication Required | 請先登入，方便隨時追蹤處理進度 |
| Private / Confidential | 不公開（只有您和里長／里幹事看得到） |
| Upvote (+1) | 我也遇到（+1） |
| Pending / In Progress / Referred / Resolved | 待受理 / 處理中 / 已轉介相關單位 / 已結案 |
| Webhook URL / Channel Secret | （後台加註白話說明）「貼到 LINE 官方帳號後台的回覆網址」、「安全保存中，若不需更換可留空」 |
| Binding Token | 進度通知綁定碼（10 分鐘內有效） |

### 3.5 LINE 手機內建瀏覽器（LINE WebView）專項適配規範

1. **視口與底部安全區**：所有滿版或置底按鈕列（如「送出通報」、「我要通報」）使用 `min-h-[100dvh]` 與 `pb-[calc(1rem+env(safe-area-inset-bottom))]`，避免被 iOS/Android LINE 內建底部導覽列遮擋。
2. **照片多圖上傳與壓縮**：
   - 使用 `<input type="file" accept="image/jpeg,image/png,image/webp" multiple />`，**不強制指定 `capture`**（避免部分 Android LINE WebView 無法從相簿挑選或呼叫相機閃退）。
   - 前端上傳前以 Canvas 自動壓縮（最長邊 ≤ 1600px、JPEG 品質 0.8、單檔上限 5MB、單次最多 5 張），並提供即時縮圖預覽、刪除與單張失敗重試。
   - 支援上傳 EXIF 方向校正，避免手機直拍照片變橫向。
3. **登入跳轉相容性**：LINE Login OAuth 一律採用**同視窗導向（Redirect）**搭配 `callbackUrl`，不使用 `window.open` 彈窗（LINE WebView 容易阻擋或丟失回呼）。Session Cookie 設定 `HttpOnly`、`Secure`、`SameSite=Lax`。
4. **剪貼簿複製降級備援**：複製案號、通知碼或 Webhook URL 時，優先呼叫 `navigator.clipboard.writeText`，失敗時自動降級至隱藏 `<textarea>` + `document.execCommand('copy')`，並顯示明顯 Toast（「已複製！」）。
5. **表單防誤觸遺失**：通報問題與商家提交表單在輸入時自動將文字欄位暫存至 `sessionStorage`，若長輩切去拍照或誤觸上一頁返回時可保留已填內容（送出成功後清除）。

---

## 4. 關鍵使用者旅程（User Journeys）

### 4.1 旅程 A：里民通報問題 → 一鍵綁定 LINE → 追蹤進度

```mermaid
sequenceDiagram
    actor Resident as 里民 (手機 / LINE WebView)
    participant Web as 咱的里前端 (Next.js)
    participant API as 後端 API
    participant LineOA as 該里 LINE 官方帳號

    Resident->>Web: 1. 開啟 / 選擇縣市→區→里 (localStorage 記憶)
    Web-->>Resident: 進入 /v/[villageSlug] 公開問題看板
    Resident->>Web: 2. 點擊「我要通報問題」
    alt 尚未登入
        Web-->>Resident: 導向 /login?callbackUrl=... (LINE Login 或 Email)
        Resident->>Web: 完成登入 (首次登入選所屬里別)
    end
    Resident->>Web: 3. 填寫分類、標題、說明、地點、上傳照片、選填「不公開」
    Web->>API: POST /api/villages/[villageSlug]/issues (圖片已前端壓縮)
    API-->>Web: 回傳案號 (例: TPDA01-20261230-001)
    Web-->>Resident: 4. 顯示通報成功頁 +「一鍵綁定本里 LINE 接收進度推播」卡片
    Resident->>Web: 5. 點擊「產生綁定通知碼並開啟 LINE」
    Web->>API: POST /api/villages/[villageSlug]/line/bind-token
    API-->>Web: 回傳短效一次性通知碼 (BIND-XXXXXXXX，10 分鐘有效) + Deep Link
    Resident->>LineOA: 6. 跳轉 LINE OA 送出「綁定 BIND-XXXXXXXX」(或複製貼上)
    LineOA->>API: Webhook 驗證通知碼並綁定該里 LINE userId
    LineOA-->>Resident: Reply 回覆「綁定成功！後續狀態更新將通知您」
    Note over Resident,LineOA: 後續追蹤：免登入可於看板查公開案號；或於 LINE 私訊/群組輸入案號取得進度卡片（不公開案件僅回覆登入連結，不洩漏內容）；管理者更新狀態並附完工照後，若該里開啟 Push 則主動推播。
```

**關鍵體驗防呆設計**：
- 若該里尚未設定 LINE OA，通報成功頁隱藏綁定卡片，改提示「您可記下案號，隨時回到本網站查詢最新處理進度」。
- 若案件勾選「不公開」，詳情頁頂部顯示醒目鎖頭提示「此為不公開案件，僅您與里長／里幹事可見」，並隱藏「分享到 LINE 群組」按鈕避免里民誤分享。

### 4.2 旅程 B：里民提交工作室／商家 → 里管理員審核上架 → 店家後續維護

```mermaid
flowchart LR
    A["里民登入進入<br/>/v/[slug]/businesses"] --> B["點擊「刊登我的商家」<br/>填寫店家資訊與里民優惠"]
    B --> C["送出成功<br/>狀態：審核中 (PENDING_REVIEW)"]
    C --> D["里管理員進入後台<br/>/admin/village/[id]/businesses"]
    D --> E{"審核決定"}
    E -->|核准上架| F["狀態：已上架 (APPROVED)<br/>立即顯示於該里黃頁"]
    E -->|退回修改| G["狀態：已退回 (REJECTED)<br/>必填退回原因"]
    G --> H["里民於 /me 查看退回原因<br/>點擊「修改並重新送審」"]
    H --> C
    F --> I["店家本人可隨時進入<br/>/businesses/[id]/edit<br/>更新營業時間或優惠"]
```

### 4.3 旅程 C：合作里開通與里管理員 LINE OA 初始化

1. **總管理員開通**：`SUPER_ADMIN` 登入 `/admin/platform/villages` 手動建立合作里別（設定 `villageSlug`）→ 於 `/admin/platform/admins` 指派或建立該里 `VILLAGE_ADMIN` 帳號。
2. **里管理員設定 LINE OA**：`VILLAGE_ADMIN` 登入 `/admin/village/[villageId]/settings/line`：
   - 步驟 1：一鍵複製系統產生的專屬 Webhook URL（`https://<domain>/api/line/webhook/[villageId]`），依頁面摺疊圖文指引貼至 LINE Developers Console 並開啟 Webhook。
   - 步驟 2：填入 Channel ID、Channel Secret、Channel Access Token，點擊「儲存並測試連線」（後端以 AES-256-GCM 加密儲存並呼叫 LINE Bot Info API 驗證金鑰有效）。
   - 步驟 3：依該里官方帳號方案決定是否開啟「主動推播進度通知（Push API）開關」，並填寫加好友連結供前台引導使用。

---

## 5. 分階段實作里程碑（Phase 1 ～ Phase 4）

### Phase 1：基礎建設、多租戶底座、認證與總管後台

- **階段目標**：建立可部署於 Railway 的穩定骨架、完整設計系統（含大字體切換）、雙軌登入與總管理員手動開通合作里流程。
- **具體交付物**：
  - Next.js App Router + Tailwind CSS 專案初始化，建立色票 Tokens、共用 UI 元件庫（按鈕、狀態標籤、表單欄位、Toast）、全站「標準／大字體」切換與 `localStorage` 持久化。
  - Prisma Schema 建置與 PostgreSQL Migration（對齊 `docs/PLAN_ARCHITECTURE_AND_DB.md`）。
  - 雙軌認證實作：平台統一 LINE Login OAuth + Email 帳密登入／註冊、Session 守衛與 `/onboarding` 首次登入選里流程。
  - `StorageProvider` 介面與 Railway Volume 本機檔案儲存實作（含副檔名／MIME／5MB 上限與防路徑穿越檢核）。
  - 平台總管理員後台（`/admin/platform`）：合作里別 CRUD、各里管理者帳號發放與指派。
  - 平台首頁（`/` 縣市→區→里選擇器＋記憶上次造訪）與各里首頁基礎外框（`/v/[villageSlug]`）。
- **測試與驗收標準**：
  - [ ] 總管理員可手動新增合作里別並指派 `VILLAGE_ADMIN`；一般里民無法存取 `/admin/platform`。
  - [ ] 使用者可透過 LINE Login 或 Email 成功登入，首次登入完成所屬里別設定。
  - [ ] 切換「大字體」後重新整理頁面仍維持大字體且首頁、登入頁於 360px 寬度無水平捲軸破版。
  - [ ] Railway Staging 環境部署成功，`/api/health` 回傳 200 且可讀寫 PostgreSQL 與 Railway Volume。

### Phase 2：核心問題通報、看板追蹤與里管理員案件後台

- **階段目標**：完成里民最核心的「通報問題→查詢進度→管理者回覆完工」閉環體驗與嚴格隱私控制。
- **具體交付物**：
  - 各里公開問題看板（`/v/[villageSlug]`）：分類篩選、狀態篩選、關鍵字／案號搜尋、分頁卡片列表。
  - 問題通報表單（`/v/[villageSlug]/issues/new`）：前端圖片壓縮與多圖上傳（最多 5 張）、地點文字＋選填地圖選點、「不公開」核取方塊、`sessionStorage` 草稿保護。
  - 案件詳情與追蹤頁（`/v/[villageSlug]/issues/[caseNumber]`）：4 階段狀態時間軸、照片燈箱、管理者回覆與完工照、里民補充留言、「我也遇到（+1）」防重複切換。
  - 個人中心（`/me`）：所屬里別設定、我的通報案件（含不公開）、我的追蹤案件。
  - 里管理員案件後台（`/admin/village/[villageId]/issues` 與詳情處理頁）：狀態切換、撰寫回覆、上傳完工照。
- **測試與驗收標準**：
  - [ ] 未登入訪客可瀏覽公開看板與公開案件詳情，且頁面與 API 回傳皆**不含**報案人真實姓名與電話。
  - [ ] 勾選「不公開」（`isPublic: false`）之案件不出現在公開看板；未登入或非報案人／非本里管理者存取該案號 URL 時，後端 API 一律回傳 `404` 防案號枚舉（前端未登入導向 `/login?callbackUrl=...`，已登入無權則顯示中性提示頁），絕不洩漏案號存在性、標題與內容。
  - [ ] A 里管理員無法透過竄改 URL 或 API 參數檢視／修改 B 里案件（多租戶 IDOR 防護測試通過）。
  - [ ] 手機端上傳 5 張照片（含高畫素原圖）經前端壓縮後可順暢完成，圖片於 Railway Volume 重啟部署後仍可正常顯示。

### Phase 3：各里獨立 LINE 官方帳號雙向整合

- **階段目標**：打通各里獨立 LINE OA 的免費查詢回覆（Reply）與安全可控的主動進度推播（Push）。
- **具體交付物**：
  - 里管理員 LINE OA 設定頁（`/admin/village/[villageId]/settings/line`）：Webhook URL 一鍵複製、Channel ID/Secret/Token 安全寫入（AES-256-GCM 加密，前端僅見遮罩）、連線測試按鈕、Push 主動推播開關。
  - 獨立 Webhook `/api/line/webhook/[villageId]`：`x-line-signature` 驗證、1-on-1 與群組案號／關鍵字指令解析、Flex Message 進度卡片回覆。
  - 不公開案件 LINE 保護機制：於私訊或群組查詢不公開案號時，僅回覆「此為不公開案件，請點擊連結登入查看」卡片，嚴禁洩漏標題與內容。
  - 「一鍵綁定通知碼」前端引導卡片（整合於通報成功頁、案件詳情頁與 `/me`）與後端一次性短效 Token 綁定流程。
  - 案件狀態變更／管理者回覆時，檢查該里 Push 開關與里民綁定紀錄，觸發非同步推播通知。
- **測試與驗收標準**：
  - [ ] A 里與 B 里各自綁定不同 LINE OA，雙方 Webhook 獨立運作、互不干擾，且管理後台與 API 永不回傳明文 Secret/Token。
  - [ ] 在 LINE 群組與 1-on-1 輸入公開案號可立即收到 Flex Message 進度卡片與網頁連結；輸入不公開案號絕不顯示標題與內容。
  - [ ] 里民透過「一鍵綁定通知碼」成功綁定該里 LINE OA 後，當該里 Push 開關為「開啟」且管理者更新案件狀態時，可收到主動推播；當 Push 開關為「關閉」時不發送推播。
  - [ ] 過期或已使用之通知碼無法重複綁定（防重放驗證通過）。

### Phase 4：工作室與商家黃頁、審核流程與上線強化

- **階段目標**：完成在地商家黃頁與審核上架機制，並執行全面跨裝置、無障礙、資安與效能驗收。
- **具體交付物**：
  - 工作室與商家黃頁列表（`/v/[villageSlug]/businesses`）與詳情頁（`/v/[villageSlug]/businesses/[businessId]`）：分類篩選、電話一鍵撥號、LINE 聯絡、里民優惠卡片。
  - 里民提交商家（`/new`）、編輯我的商家（`/[businessId]/edit`）與 `/me`「我的商家」狀態管理。
  - 里管理員商家審核佇列（`/admin/village/[villageId]/businesses`）：核准上架、退回並填寫原因、下架管理。
  - 完整 E2E 測試腳本、資安檢核、SEO Meta / Open Graph（讓分享至 LINE 聊天室時顯示正確里名與公開案件摘要；不公開案件 OG 僅顯示通用標題「咱的里 — 案件進度查詢」）。
- **測試與驗收標準**：
  - [ ] 里民提交商家後預設為「審核中」，不顯示於公開黃頁；經該里管理員核准後立即上架；若被退回，里民於 `/me` 可見退回原因並修改重送。
  - [ ] 上架後僅商家擁有者與該里管理員可編輯；其他里民無法越權修改。
  - [ ] 分享不公開案件連結到 LINE 時，Open Graph 預覽卡片不會洩漏案件標題或內文。
  - [ ] iOS 與 Android 實機 LINE 內建瀏覽器完整走完旅程 A 與旅程 B，無破版、無卡頓、上傳順暢。

---

## 6. Railway 上線前檢查清單（Go-Live Checklist）

### 6.1 環境變數與密鑰設定
- [ ] `DATABASE_URL`：已連結 Railway PostgreSQL 正式庫，連線啟用 SSL。
- [ ] `NEXT_PUBLIC_APP_URL`：設定為正式 HTTPS 網域（供 LINE Login 回呼與各里 Webhook URL 生成）。
- [ ] `AUTH_SECRET`：已使用高強度隨機 32+ bytes 密鑰。
- [ ] `LINE_CREDENTIAL_ENCRYPTION_KEY_V1` 與 `LINE_CREDENTIAL_ENCRYPTION_KEY_CURRENT_VERSION`：已設定 32-byte（64 hex）AES-256-GCM 主金鑰與現行版本號（如 `1`），且**未提交至 Git**，並已備份於安全密碼管理工具。
- [ ] 平台統一 LINE Login `LINE_LOGIN_CHANNEL_ID`、`LINE_LOGIN_CHANNEL_SECRET` 已設定，且 LINE Developers Callback URL 已加入正式網域。
- [ ] `STORAGE_PROVIDER=RAILWAY_VOLUME` 與 `RAILWAY_VOLUME_MOUNT_PATH=/data/uploads` 已對應 Railway Volume 掛載路徑。

### 6.2 基礎設施與資料安全
- [ ] Railway Volume 已正確掛載於 `/data/uploads`，且重新部署後測試圖片仍可存取。
- [ ] PostgreSQL 已設定定期備份排程，且 `prisma migrate deploy` 已納入部署啟動流程。
- [ ] 確認伺服器日誌與錯誤追蹤已遮罩敏感資訊（不含 Channel Secret、Access Token、密碼、報案人電話）。
- [ ] 確認已建立首位 `SUPER_ADMIN` 初始帳號（透過安全 Seed 腳本或環境變數初始化，並於上線後變更預設密碼）。

### 6.3 實機與資安最終驗收
- [ ] **LINE WebView 實機測試**：分別於 iOS LINE 與 Android LINE 內建瀏覽器完成「登入→通報上傳多圖→產生綁定碼→開啟 LINE OA 綁定→查進度」。
- [ ] **長輩大字體走查**：開啟「大字體」模式檢查首頁、看板、通報表單、案件詳情、商家黃頁，確認無文字裁切、按鈕重疊或表單無法送出。
- [ ] **多租戶與隱私滲透檢查**：驗證跨里管理員 IDOR 防護、不公開案件前台／API／OG／LINE Reply 全路徑零外洩、圖片上傳非法副檔名與路徑穿越（`../`）一律阻擋。
