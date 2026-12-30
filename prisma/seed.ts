import {
  BusinessCategory,
  BusinessStatus,
  GlobalRole,
  IssueCategory,
  IssueStatus,
  PrismaClient,
  VillageAdminRole,
} from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

async function main() {
  console.log("Seeding OurVillage (咱的里) database...");

  // 1. SUPER_ADMIN
  const superAdminEmail =
    process.env.SUPER_ADMIN_BOOTSTRAP_EMAIL?.trim() || "admin@ourvillage.tw";
  const superAdminPassword =
    process.env.SUPER_ADMIN_BOOTSTRAP_PASSWORD?.trim() || "Admin1234!";

  const superAdmin = await prisma.user.upsert({
    where: { email: superAdminEmail },
    update: {
      role: GlobalRole.SUPER_ADMIN,
      isActive: true,
    },
    create: {
      email: superAdminEmail,
      passwordHash: await hashPassword(superAdminPassword),
      role: GlobalRole.SUPER_ADMIN,
      displayName: "平台總管理員",
      realName: "系統管理員",
      isActive: true,
    },
  });

  // 2. Demo Villages
  const longan = await prisma.village.upsert({
    where: { slug: "daan-longan" },
    update: {},
    create: {
      slug: "daan-longan",
      city: "台北市",
      district: "大安區",
      name: "龍安里",
      casePrefix: "TPDA01",
      description:
        "歡迎來到大安區龍安里線上布告欄！里民朋友可在此通報路燈、道路、環境清潔等生活大小事，也能發掘在地好店家。",
      officeAddress: "台北市大安區新生南路二段 81 巷 10 號",
      officePhone: "02-2351-0123",
      isActive: true,
      createdById: superAdmin.id,
    },
  });

  const xinpu = await prisma.village.upsert({
    where: { slug: "banqiao-xinpu" },
    update: {},
    create: {
      slug: "banqiao-xinpu",
      city: "新北市",
      district: "板橋區",
      name: "新埔里",
      casePrefix: "NTBQ01",
      description:
        "板橋區新埔里社區服務平台，即時反映社區大小問題、追蹤里辦公處處理進度，共同打造安心宜居的好鄰里。",
      officeAddress: "新北市板橋區民生路三段 120 號",
      officePhone: "02-2257-0456",
      isActive: true,
      createdById: superAdmin.id,
    },
  });

  // 3. Demo Village Chiefs (VILLAGE_CHIEF)
  const chiefPasswordHash = await hashPassword("Chief1234!");

  const longanChief = await prisma.user.upsert({
    where: { email: "chief.longan@ourvillage.tw" },
    update: {},
    create: {
      email: "chief.longan@ourvillage.tw",
      passwordHash: chiefPasswordHash,
      role: GlobalRole.RESIDENT,
      displayName: "陳里長（龍安里）",
      realName: "陳建華",
      phone: "0912-345-678",
      homeVillageId: longan.id,
      isActive: true,
    },
  });

  const xinpuChief = await prisma.user.upsert({
    where: { email: "chief.xinpu@ourvillage.tw" },
    update: {},
    create: {
      email: "chief.xinpu@ourvillage.tw",
      passwordHash: chiefPasswordHash,
      role: GlobalRole.RESIDENT,
      displayName: "林里長（新埔里）",
      realName: "林淑芬",
      phone: "0922-456-789",
      homeVillageId: xinpu.id,
      isActive: true,
    },
  });

  await prisma.villageAdmin.upsert({
    where: {
      villageId_userId: { villageId: longan.id, userId: longanChief.id },
    },
    update: { isActive: true, adminRole: VillageAdminRole.VILLAGE_CHIEF },
    create: {
      villageId: longan.id,
      userId: longanChief.id,
      adminRole: VillageAdminRole.VILLAGE_CHIEF,
      title: "里長",
      isActive: true,
      assignedById: superAdmin.id,
    },
  });

  await prisma.villageAdmin.upsert({
    where: {
      villageId_userId: { villageId: xinpu.id, userId: xinpuChief.id },
    },
    update: { isActive: true, adminRole: VillageAdminRole.VILLAGE_CHIEF },
    create: {
      villageId: xinpu.id,
      userId: xinpuChief.id,
      adminRole: VillageAdminRole.VILLAGE_CHIEF,
      title: "里長",
      isActive: true,
      assignedById: superAdmin.id,
    },
  });

  // 4. Demo Residents
  const residentPasswordHash = await hashPassword("Resident1234!");

  const residentLongan = await prisma.user.upsert({
    where: { email: "resident.longan@ourvillage.tw" },
    update: {},
    create: {
      email: "resident.longan@ourvillage.tw",
      passwordHash: residentPasswordHash,
      role: GlobalRole.RESIDENT,
      displayName: "王小明",
      realName: "王大明",
      phone: "0933-111-222",
      homeVillageId: longan.id,
      isActive: true,
    },
  });

  const residentXinpu = await prisma.user.upsert({
    where: { email: "resident.xinpu@ourvillage.tw" },
    update: {},
    create: {
      email: "resident.xinpu@ourvillage.tw",
      passwordHash: residentPasswordHash,
      role: GlobalRole.RESIDENT,
      displayName: "張阿姨",
      realName: "張美玲",
      phone: "0955-333-444",
      homeVillageId: xinpu.id,
      isActive: true,
    },
  });

  // 5. Demo Issues (Public & Private) with Timelines
  const demoIssues = [
    {
      caseNumber: "TPDA01-20261230-001",
      villageId: longan.id,
      reporterId: residentLongan.id,
      category: IssueCategory.STREETLIGHT,
      title: "新生南路二段 81 巷口路燈閃爍不亮",
      description:
        "這兩天晚上經過巷口時，編號 104 號路燈一直閃爍，有時甚至完全熄滅，長輩晚上走路比較危險，再麻煩里長協助聯繫檢修。",
      locationText: "新生南路二段 81 巷口（全家便利商店對面）",
      isPublic: true,
      status: IssueStatus.IN_PROGRESS,
      upvoteCount: 2,
      commentCount: 1,
      logs: [
        {
          actorId: residentLongan.id,
          fromStatus: null,
          toStatus: IssueStatus.PENDING,
          replyContent: "里民已送出問題通報。",
          internalNote: null,
        },
        {
          actorId: longanChief.id,
          fromStatus: IssueStatus.PENDING,
          toStatus: IssueStatus.IN_PROGRESS,
          replyContent:
            "感謝通報！里辦公處今早已拍照記錄並轉報公園路燈工程管理處，預計明天下班前派工修復。",
          internalNote: "已通報 1999 案件編號 A-20261230-881",
        },
      ],
      comments: [
        {
          authorId: residentXinpu.id,
          content: "昨天晚上經過那邊真的滿暗的，謝謝熱心通報！",
          isAdminReply: false,
        },
      ],
    },
    {
      caseNumber: "TPDA01-20261230-002",
      villageId: longan.id,
      reporterId: residentLongan.id,
      category: IssueCategory.SAFETY_ORDER,
      title: "深夜巷內長期違規停放並大聲喧嘩（不公開通報）",
      description:
        "每逢週五深夜常有車輛停在紅線並播放音樂聊天，影響一樓住戶長輩休息，希望里長協助與轄區派出所反映加強巡邏。",
      locationText: "永康街 75 巷中段",
      isPublic: false,
      status: IssueStatus.PENDING,
      upvoteCount: 0,
      commentCount: 0,
      logs: [
        {
          actorId: residentLongan.id,
          fromStatus: null,
          toStatus: IssueStatus.PENDING,
          replyContent: "里民已送出不公開通報。",
          internalNote: null,
        },
      ],
      comments: [],
    },
    {
      caseNumber: "TPDA01-20261229-001",
      villageId: longan.id,
      reporterId: residentLongan.id,
      category: IssueCategory.DRAINAGE,
      title: "金華公園側門排水溝落葉淤積",
      description:
        "前幾天大雨過後，側門旁的水溝蓋卡了不少枯枝落葉，擔心下次下大雨會積水。",
      locationText: "金華公園西側入口水溝",
      isPublic: true,
      status: IssueStatus.RESOLVED,
      upvoteCount: 1,
      commentCount: 0,
      resolvedAt: new Date(),
      logs: [
        {
          actorId: residentLongan.id,
          fromStatus: null,
          toStatus: IssueStatus.PENDING,
          replyContent: "里民已送出問題通報。",
          internalNote: null,
        },
        {
          actorId: longanChief.id,
          fromStatus: IssueStatus.PENDING,
          toStatus: IssueStatus.RESOLVED,
          replyContent:
            "已會同環保局清潔隊完成水溝清淤與落葉清掃，目前排水暢通，感謝您的細心提醒！",
          internalNote: "清潔隊已完成清溝",
        },
      ],
      comments: [],
    },
    {
      caseNumber: "NTBQ01-20261230-001",
      villageId: xinpu.id,
      reporterId: residentXinpu.id,
      category: IssueCategory.PARK_FACILITY,
      title: "新埔公園兒童溜滑梯旁地墊翹起",
      description:
        "溜滑梯出口處有兩塊安全地墊邊角翹起來，小朋友跑來跑去容易絆倒，希望能儘快修補。",
      locationText: "新埔公園兒童遊戲區",
      isPublic: true,
      status: IssueStatus.REFERRED,
      upvoteCount: 1,
      commentCount: 0,
      logs: [
        {
          actorId: residentXinpu.id,
          fromStatus: null,
          toStatus: IssueStatus.PENDING,
          replyContent: "里民已送出問題通報。",
          internalNote: null,
        },
        {
          actorId: xinpuChief.id,
          fromStatus: IssueStatus.PENDING,
          toStatus: IssueStatus.REFERRED,
          replyContent:
            "已先到現場拉起簡易警示線，並正式函轉板橋區公所經建課安排廠商更換地墊。",
          internalNote: "公文號 BQ-115-0921",
        },
      ],
      comments: [],
    },
  ];

  for (const item of demoIssues) {
    const existing = await prisma.issue.findUnique({
      where: { caseNumber: item.caseNumber },
    });
    if (existing) continue;

    const created = await prisma.issue.create({
      data: {
        caseNumber: item.caseNumber,
        villageId: item.villageId,
        reporterId: item.reporterId,
        category: item.category,
        title: item.title,
        description: item.description,
        locationText: item.locationText,
        isPublic: item.isPublic,
        status: item.status,
        upvoteCount: item.upvoteCount,
        commentCount: item.commentCount,
        resolvedAt: item.resolvedAt ?? null,
        statusLogs: {
          create: item.logs.map((log) => ({
            villageId: item.villageId,
            actorId: log.actorId,
            fromStatus: log.fromStatus,
            toStatus: log.toStatus,
            replyContent: log.replyContent,
            internalNote: log.internalNote,
          })),
        },
        comments: {
          create: item.comments.map((c) => ({
            villageId: item.villageId,
            authorId: c.authorId,
            content: c.content,
            isAdminReply: c.isAdminReply,
          })),
        },
      },
    });

    if (item.upvoteCount > 0) {
      await prisma.issueUpvote.upsert({
        where: {
          issueId_userId: { issueId: created.id, userId: item.reporterId },
        },
        update: {},
        create: {
          villageId: item.villageId,
          issueId: created.id,
          userId: item.reporterId,
        },
      });
    }
  }

  // 6. Demo Businesses (Approved & Pending Review)
  const demoBusinesses = [
    {
      villageId: longan.id,
      ownerId: residentLongan.id,
      name: "阿宏水電行",
      category: BusinessCategory.REPAIR_HOME,
      description:
        "在地經營二十年，專精居家漏水抓漏、熱水器安裝、開關插座檢修與老屋線路更新，價格公道透明，里民急修優先安排。",
      address: "台北市大安區永康街 60 巷 8 號 1 樓",
      phone: "02-2392-5566",
      businessHours: "週一至週六 09:00–20:00（週日公休）",
      residentOffer: "龍安里里民出示本頁面，免收基本檢測出勤費",
      status: BusinessStatus.APPROVED,
      reviewedById: longanChief.id,
      reviewedAt: new Date(),
    },
    {
      villageId: longan.id,
      ownerId: residentLongan.id,
      name: "暖陽手作烘焙工作室",
      category: BusinessCategory.FOOD_DRINK,
      description:
        "每日新鮮出爐天然酵母歐式麵包與減糖蛋糕，選用小農鮮奶與安心原料，適合長輩與小朋友安心享用。",
      address: "台北市大安區金華街 183 巷 12 號",
      phone: "02-2358-7788",
      businessHours: "週二至週日 11:00–19:30",
      residentOffer: "里民現場購買滿 300 元贈手工餅乾乙份",
      status: BusinessStatus.PENDING_REVIEW,
      reviewedById: null,
      reviewedAt: null,
    },
    {
      villageId: xinpu.id,
      ownerId: residentXinpu.id,
      name: "新埔古早味麵線",
      category: BusinessCategory.FOOD_DRINK,
      description:
        "大腸滷得軟嫩入味，搭配東石新鮮蚵仔與自製蒜泥辣椒，是新埔里民從小吃到大的暖胃點心。",
      address: "新北市板橋區文化路一段 421 巷 5 號",
      phone: "02-2258-9900",
      businessHours: "每日 06:30–14:30（週一公休）",
      residentOffer: "自備環保碗折價 5 元",
      status: BusinessStatus.APPROVED,
      reviewedById: xinpuChief.id,
      reviewedAt: new Date(),
    },
  ];

  for (const biz of demoBusinesses) {
    const existing = await prisma.business.findFirst({
      where: { villageId: biz.villageId, name: biz.name, deletedAt: null },
    });
    if (existing) continue;

    await prisma.business.create({ data: biz });
  }

  console.log("Seed completed successfully!");
  console.log("Demo accounts:");
  console.log(`  SUPER_ADMIN: ${superAdminEmail} / ${superAdminPassword}`);
  console.log("  Longan Chief: chief.longan@ourvillage.tw / Chief1234!");
  console.log("  Xinpu Chief:  chief.xinpu@ourvillage.tw / Chief1234!");
  console.log("  Resident 1:   resident.longan@ourvillage.tw / Resident1234!");
  console.log("  Resident 2:   resident.xinpu@ourvillage.tw / Resident1234!");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
