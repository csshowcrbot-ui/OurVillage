import { CASE_NUMBER_REGEX } from "@/lib/constants";
import { prisma } from "@/lib/prisma";
import {
  redeemLineBindToken,
  redeemVillageGroupBindToken,
} from "./binding";
import { type LineMessage, replyLineMessage } from "./client";
import {
  buildBindingSuccessFlexMessage,
  buildHelpFlexMessage,
  buildMyIssuesCarouselFlexMessage,
  buildPrivateIssueSafeFlexMessage,
  buildPublicIssueFlexMessage,
  buildPublicIssuesSearchCarouselFlexMessage,
  buildQuickLinkFlexMessage,
  getAppBaseUrl,
} from "./flex";

export interface LineWebhookSource {
  type: "user" | "group" | "room";
  userId?: string;
  groupId?: string;
  roomId?: string;
}

export interface LineWebhookEventPayload {
  type: string;
  webhookEventId?: string;
  deliveryContext?: {
    isRedelivery?: boolean;
  };
  timestamp?: number;
  replyToken?: string;
  source?: LineWebhookSource;
  message?: {
    id?: string;
    type?: string;
    text?: string;
  };
}

export interface LineWebhookRequestBody {
  destination?: string;
  events?: LineWebhookEventPayload[];
}

export interface ProcessWebhookEventParams {
  villageId: string;
  villageSlug: string;
  villageName: string;
  channelAccessToken: string;
  event: LineWebhookEventPayload;
}

const BIND_COMMAND_REGEX = /^(?:綁定\s+)?(BIND-[A-Za-z0-9]{8})$/i;
const GROUP_BIND_COMMAND_REGEX = /^綁定群組\s+(GRP-[A-Za-z0-9]{8})$/i;
const EXPLICIT_CASE_COMMAND_REGEX = /^(?:\/查|查進度|查詢|進度)\s+#?([A-Za-z0-9-]+)$/;
const HASH_CASE_COMMAND_REGEX = /^#([A-Za-z0-9-]+)$/;
const KEYWORD_SEARCH_REGEX = /^(?:查詢|進度|查進度)\s+(.+)$/;

const REPORT_COMMANDS = new Set(["通報", "我要通報", "報修"]);
const BUSINESS_COMMANDS = new Set(["商家", "黃頁", "找店家"]);
const HELP_COMMANDS = new Set(["幫助", "說明", "選單", "help", "HELP"]);
const MY_ISSUES_COMMANDS = new Set(["我的進度", "我的案件", "我的通報"]);

function textMessage(text: string): LineMessage {
  return { type: "text", text };
}

async function handleCaseNumberLookup(params: {
  villageId: string;
  villageSlug: string;
  villageName: string;
  caseNumber: string;
}): Promise<LineMessage> {
  const normalized = params.caseNumber.trim().toUpperCase();

  const issue = await prisma.issue.findFirst({
    where: {
      villageId: params.villageId,
      caseNumber: normalized,
      deletedAt: null,
    },
    select: {
      caseNumber: true,
      isPublic: true,
      status: true,
      category: true,
      title: true,
      locationText: true,
      updatedAt: true,
      statusLogs: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          replyContent: true,
          createdAt: true,
        },
      },
    },
  });

  if (!issue) {
    return textMessage(
      `查無案號 ${normalized}，請確認案號是否輸入正確或是否屬於${params.villageName}。`
    );
  }

  // 不公開案件：無論在 1-on-1 或群組，皆嚴格零洩漏
  if (!issue.isPublic) {
    return buildPrivateIssueSafeFlexMessage({
      villageSlug: params.villageSlug,
      caseNumber: issue.caseNumber,
    });
  }

  const latestLog = issue.statusLogs[0];
  return buildPublicIssueFlexMessage({
    villageSlug: params.villageSlug,
    villageName: params.villageName,
    caseNumber: issue.caseNumber,
    status: issue.status,
    category: issue.category,
    title: issue.title,
    locationText: issue.locationText,
    latestReply: latestLog?.replyContent ?? null,
    updatedAt: latestLog?.createdAt ?? issue.updatedAt,
  });
}

async function handleMyIssuesLookup(params: {
  villageId: string;
  villageSlug: string;
  villageName: string;
  oaLineUserId: string | undefined;
}): Promise<LineMessage> {
  const baseUrl = getAppBaseUrl();
  const villageUrl = `${baseUrl}/v/${params.villageSlug}`;

  if (!params.oaLineUserId) {
    return textMessage(`無法辨識您的 LINE 身分，請前往網站查看：${villageUrl}`);
  }

  const binding = await prisma.villageLineBinding.findUnique({
    where: {
      villageId_oaLineUserId: {
        villageId: params.villageId,
        oaLineUserId: params.oaLineUserId,
      },
    },
    select: {
      userId: true,
    },
  });

  if (!binding) {
    return textMessage(
      `您尚未綁定【${params.villageName}】LINE 帳號。請先登入網站取得綁定碼後再傳送給我：${villageUrl}`
    );
  }

  const issues = await prisma.issue.findMany({
    where: {
      villageId: params.villageId,
      reporterId: binding.userId,
      deletedAt: null,
    },
    orderBy: { createdAt: "desc" },
    take: 5,
    select: {
      caseNumber: true,
      title: true,
      status: true,
      category: true,
      isPublic: true,
      locationText: true,
      updatedAt: true,
      statusLogs: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          replyContent: true,
          createdAt: true,
        },
      },
    },
  });

  if (issues.length === 0) {
    return textMessage(`您目前在${params.villageName}尚未通報任何案件。`);
  }

  return buildMyIssuesCarouselFlexMessage({
    villageSlug: params.villageSlug,
    villageName: params.villageName,
    issues: issues.map((issue) => ({
      caseNumber: issue.caseNumber,
      title: issue.title,
      status: issue.status,
      category: issue.category,
      isPublic: issue.isPublic,
      locationText: issue.locationText,
      latestReply: issue.statusLogs[0]?.replyContent ?? null,
      updatedAt: issue.statusLogs[0]?.createdAt ?? issue.updatedAt,
    })),
  });
}

async function handleKeywordSearch(params: {
  villageId: string;
  villageSlug: string;
  villageName: string;
  keyword: string;
}): Promise<LineMessage> {
  const cleaned = params.keyword.trim().slice(0, 40);
  if (!cleaned) {
    return textMessage("請輸入要搜尋的關鍵字，例如：查詢 路燈");
  }

  // 關鍵字搜尋嚴格限制 isPublic: true，防止不公開案件被間接枚舉
  const issues = await prisma.issue.findMany({
    where: {
      villageId: params.villageId,
      isPublic: true,
      deletedAt: null,
      OR: [
        { title: { contains: cleaned, mode: "insensitive" } },
        { locationText: { contains: cleaned, mode: "insensitive" } },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 3,
    select: {
      caseNumber: true,
      status: true,
      category: true,
      title: true,
      locationText: true,
      updatedAt: true,
      statusLogs: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          replyContent: true,
          createdAt: true,
        },
      },
    },
  });

  if (issues.length === 0) {
    return textMessage(
      `在${params.villageName}找不到與「${cleaned}」相關的公開案件。`
    );
  }

  return buildPublicIssuesSearchCarouselFlexMessage({
    villageSlug: params.villageSlug,
    keyword: cleaned,
    issues: issues.map((issue) => ({
      villageSlug: params.villageSlug,
      villageName: params.villageName,
      caseNumber: issue.caseNumber,
      status: issue.status,
      category: issue.category,
      title: issue.title,
      locationText: issue.locationText,
      latestReply: issue.statusLogs[0]?.replyContent ?? null,
      updatedAt: issue.statusLogs[0]?.createdAt ?? issue.updatedAt,
    })),
  });
}

function buildBindFailureMessage(reason: string): LineMessage {
  switch (reason) {
    case "EXPIRED":
      return textMessage("此綁定碼已超過 10 分鐘效期，請回網站重新產生新的綁定碼。");
    case "ALREADY_USED":
      return textMessage("此綁定碼已使用過，請回網站重新產生新的綁定碼。");
    case "VILLAGE_MISMATCH":
      return textMessage("此綁定碼不屬於本里官方帳號，請確認後再試。");
    default:
      return textMessage("無效的綁定碼，請確認內容或回網站重新取得綁定碼。");
  }
}

/**
 * 處理單一 LINE Webhook 事件並透過免費 Reply API 回覆。
 */
export async function processLineWebhookEvent(
  params: ProcessWebhookEventParams
): Promise<void> {
  const { villageId, villageSlug, villageName, channelAccessToken, event } =
    params;

  // 1. 加入好友事件：恢復訂閱狀態並回覆歡迎卡片
  if (event.type === "follow") {
    const oaLineUserId = event.source?.userId;
    if (oaLineUserId) {
      await prisma.villageLineBinding.updateMany({
        where: { villageId, oaLineUserId },
        data: { isSubscribed: true },
      });
    }
    if (event.replyToken) {
      await replyLineMessage(channelAccessToken, event.replyToken, [
        buildHelpFlexMessage({ villageSlug, villageName, isGroup: false }),
      ]);
    }
    return;
  }

  // 2. 封鎖 / 取消追蹤事件：關閉推播訂閱
  if (event.type === "unfollow") {
    const oaLineUserId = event.source?.userId;
    if (oaLineUserId) {
      await prisma.villageLineBinding.updateMany({
        where: { villageId, oaLineUserId },
        data: { isSubscribed: false },
      });
    }
    return;
  }

  // 2b. 機器人離開群組事件：若為已綁定的推播群組，自動解除綁定並關閉群組推播
  if (event.type === "leave" && event.source?.type === "group") {
    const leftGroupId = event.source.groupId;
    if (leftGroupId) {
      await prisma.villageLineConfig.updateMany({
        where: {
          villageId,
          notifyGroupId: leftGroupId,
        },
        data: {
          notifyGroupId: null,
          notifyGroupName: null,
          groupPushEnabled: false,
        },
      });
    }
    return;
  }

  // 3. 文字訊息事件
  if (
    event.type !== "message" ||
    event.message?.type !== "text" ||
    typeof event.message.text !== "string" ||
    !event.replyToken
  ) {
    return;
  }

  const rawText = event.message.text.trim();
  if (!rawText) {
    return;
  }

  const sourceType = event.source?.type ?? "user";
  const isGroup = sourceType === "group" || sourceType === "room";

  // 3a-0. 群組推播綁定指令（綁定群組 GRP-XXXXXXXX）
  const groupBindMatch = rawText.match(GROUP_BIND_COMMAND_REGEX);
  if (groupBindMatch) {
    if (sourceType !== "group" || !event.source?.groupId) {
      await replyLineMessage(channelAccessToken, event.replyToken, [
        textMessage(
          "群組綁定指令僅限於 LINE 群組中使用，請先將本里官方帳號加入群組後，再於群組中傳送此指令。"
        ),
      ]);
      return;
    }

    const redeemResult = await redeemVillageGroupBindToken({
      villageId,
      rawCode: groupBindMatch[1],
      groupId: event.source.groupId,
      accessToken: channelAccessToken,
    });

    const replyMsg = redeemResult.ok
      ? textMessage(
          `已成功綁定本群組接收『${villageName}』公開案件進度推播！（僅推播公開案件，不公開案件絕不顯示於群組）`
        )
      : buildBindFailureMessage(redeemResult.reason);

    await replyLineMessage(channelAccessToken, event.replyToken, [replyMsg]);
    return;
  }

  // 3a. 綁定碼指令（BIND-XXXXXXXX 或 綁定 BIND-XXXXXXXX）
  const bindMatch = rawText.match(BIND_COMMAND_REGEX);
  if (bindMatch) {
    if (isGroup) {
      await replyLineMessage(channelAccessToken, event.replyToken, [
        textMessage(
          "為保護您的帳號安全，請勿在群組中輸入綁定碼，請點選本里官方帳號進入一對一私訊聊天室再傳送。"
        ),
      ]);
      return;
    }

    const oaLineUserId = event.source?.userId;
    if (!oaLineUserId) {
      await replyLineMessage(channelAccessToken, event.replyToken, [
        textMessage("無法取得您的 LINE 識別碼，請稍後再試。"),
      ]);
      return;
    }

    const redeemResult = await redeemLineBindToken({
      villageId,
      oaLineUserId,
      rawCode: bindMatch[1],
    });

    const replyMsg = redeemResult.ok
      ? buildBindingSuccessFlexMessage({
          villageSlug,
          villageName,
          displayName: redeemResult.displayName,
        })
      : buildBindFailureMessage(redeemResult.reason);

    await replyLineMessage(channelAccessToken, event.replyToken, [replyMsg]);
    return;
  }

  // 3b. 明確案號查詢指令（/查 {案號}、查進度 {案號}、查詢 {案號}）
  const explicitCaseMatch = rawText.match(EXPLICIT_CASE_COMMAND_REGEX);
  if (explicitCaseMatch) {
    const candidate = explicitCaseMatch[1].toUpperCase();
    if (CASE_NUMBER_REGEX.test(candidate)) {
      const replyMsg = await handleCaseNumberLookup({
        villageId,
        villageSlug,
        villageName,
        caseNumber: candidate,
      });
      await replyLineMessage(channelAccessToken, event.replyToken, [replyMsg]);
      return;
    }
  }

  // 3c. 1-on-1 支援 #{案號} 或直接輸入案號
  if (!isGroup) {
    const hashMatch = rawText.match(HASH_CASE_COMMAND_REGEX);
    const directCandidate = (hashMatch ? hashMatch[1] : rawText).toUpperCase();
    if (CASE_NUMBER_REGEX.test(directCandidate)) {
      const replyMsg = await handleCaseNumberLookup({
        villageId,
        villageSlug,
        villageName,
        caseNumber: directCandidate,
      });
      await replyLineMessage(channelAccessToken, event.replyToken, [replyMsg]);
      return;
    }

    // 1-on-1「我的進度」
    if (MY_ISSUES_COMMANDS.has(rawText)) {
      const replyMsg = await handleMyIssuesLookup({
        villageId,
        villageSlug,
        villageName,
        oaLineUserId: event.source?.userId,
      });
      await replyLineMessage(channelAccessToken, event.replyToken, [replyMsg]);
      return;
    }
  }

  // 3d. 關鍵字搜尋（僅限公開案件）
  const keywordMatch = rawText.match(KEYWORD_SEARCH_REGEX);
  if (keywordMatch && (!isGroup || rawText.startsWith("查進度") || rawText.startsWith("查詢"))) {
    const replyMsg = await handleKeywordSearch({
      villageId,
      villageSlug,
      villageName,
      keyword: keywordMatch[1],
    });
    await replyLineMessage(channelAccessToken, event.replyToken, [replyMsg]);
    return;
  }

  // 3e. 精確功能入口指令（通報 / 商家 / 幫助）
  const baseUrl = getAppBaseUrl();
  if (REPORT_COMMANDS.has(rawText)) {
    await replyLineMessage(channelAccessToken, event.replyToken, [
      buildQuickLinkFlexMessage({
        title: `${villageName} 問題通報`,
        description: "發現路燈不亮、道路破損或環境問題？點擊下方按鈕立即線上通報並追蹤進度。",
        buttonLabel: "立即通報問題",
        url: `${baseUrl}/v/${villageSlug}/issues/new`,
      }),
    ]);
    return;
  }

  if (BUSINESS_COMMANDS.has(rawText)) {
    await replyLineMessage(channelAccessToken, event.replyToken, [
      buildQuickLinkFlexMessage({
        title: `${villageName} 在地商家黃頁`,
        description: "探索鄰里好店家、水電修繕與里民專屬優惠，支持在地工作室與商家！",
        buttonLabel: "瀏覽在地商家",
        url: `${baseUrl}/v/${villageSlug}/businesses`,
      }),
    ]);
    return;
  }

  if (HELP_COMMANDS.has(rawText)) {
    await replyLineMessage(channelAccessToken, event.replyToken, [
      buildHelpFlexMessage({ villageSlug, villageName, isGroup }),
    ]);
    return;
  }

  // 3f. 其他一般對話：群組完全靜默不打擾，1-on-1 回覆精簡說明卡片
  if (isGroup) {
    return;
  }

  await replyLineMessage(channelAccessToken, event.replyToken, [
    buildHelpFlexMessage({ villageSlug, villageName, isGroup: false }),
  ]);
}
