import type { IssueCategory, IssueStatus } from "@prisma/client";
import { ISSUE_CATEGORY_META, ISSUE_STATUS_META } from "@/lib/constants";
import type { LineFlexMessage } from "./client";

const PRIMARY_GREEN = "#2E7D5B";
const NEUTRAL_SLATE = "#4B5563";

export function getAppBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL?.trim() || "http://localhost:3000"
  ).replace(/\/+$/, "");
}

function formatTaipeiDateTime(date: Date): string {
  try {
    return new Intl.DateTimeFormat("zh-TW", {
      timeZone: "Asia/Taipei",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace("T", " ");
  }
}

function truncateText(text: string, maxLength: number): string {
  const cleaned = text.trim();
  if (cleaned.length <= maxLength) {
    return cleaned;
  }
  return `${cleaned.slice(0, Math.max(1, maxLength - 1))}…`;
}

export interface PublicIssueCardInput {
  villageSlug: string;
  villageName?: string;
  caseNumber: string;
  status: IssueStatus;
  category: IssueCategory;
  title: string;
  locationText?: string | null;
  latestReply?: string | null;
  updatedAt: Date;
}

function buildPublicIssueBubble(
  input: PublicIssueCardInput
): Record<string, unknown> {
  const statusMeta = ISSUE_STATUS_META[input.status];
  const categoryMeta = ISSUE_CATEGORY_META[input.category];
  const issueUrl = `${getAppBaseUrl()}/v/${input.villageSlug}/issues/${encodeURIComponent(input.caseNumber)}`;

  const bodyContents: Record<string, unknown>[] = [
    {
      type: "text",
      text: categoryMeta.label,
      size: "xs",
      color: PRIMARY_GREEN,
      weight: "bold",
    },
    {
      type: "text",
      text: truncateText(input.title, 80),
      weight: "bold",
      size: "md",
      color: "#111827",
      wrap: true,
    },
  ];

  if (input.locationText && input.locationText.trim().length > 0) {
    bodyContents.push({
      type: "text",
      text: `地點：${truncateText(input.locationText, 80)}`,
      size: "xs",
      color: "#6B7280",
      wrap: true,
    });
  }

  bodyContents.push({
    type: "separator",
    margin: "md",
  });

  const replySummary =
    input.latestReply && input.latestReply.trim().length > 0
      ? `最新回覆：${truncateText(input.latestReply, 140)}`
      : "目前尚無管理者文字回覆，請點擊下方按鈕追蹤最新進度。";

  bodyContents.push(
    {
      type: "text",
      text: replySummary,
      size: "sm",
      color: "#374151",
      wrap: true,
      margin: "md",
    },
    {
      type: "text",
      text: `更新時間：${formatTaipeiDateTime(input.updatedAt)}`,
      size: "xxs",
      color: "#9CA3AF",
      margin: "sm",
    }
  );

  return {
    type: "bubble",
    size: "kilo",
    header: {
      type: "box",
      layout: "horizontal",
      backgroundColor: PRIMARY_GREEN,
      paddingAll: "14px",
      contents: [
        {
          type: "text",
          text: input.caseNumber,
          color: "#FFFFFF",
          weight: "bold",
          size: "sm",
          flex: 1,
        },
        {
          type: "text",
          text: statusMeta.shortLabel,
          color: "#FEF3C7",
          weight: "bold",
          size: "sm",
          align: "end",
        },
      ],
    },
    body: {
      type: "box",
      layout: "vertical",
      spacing: "sm",
      contents: bodyContents,
    },
    footer: {
      type: "box",
      layout: "vertical",
      contents: [
        {
          type: "button",
          style: "primary",
          color: PRIMARY_GREEN,
          height: "sm",
          action: {
            type: "uri",
            label: "查看完整進度",
            uri: issueUrl,
          },
        },
      ],
    },
  };
}

/**
 * 公開案件進度卡片（不含報案人個資）。
 */
export function buildPublicIssueFlexMessage(
  input: PublicIssueCardInput
): LineFlexMessage {
  const statusMeta = ISSUE_STATUS_META[input.status];
  return {
    type: "flex",
    altText: `案件進度：${input.caseNumber}（${statusMeta.shortLabel}）`,
    contents: buildPublicIssueBubble(input),
  };
}

/**
 * 不公開案件安全卡片（零洩漏）：
 * 嚴禁出現標題、內容、分類、地點或處理狀態，僅顯示案號、通用隱私提示與登入連結按鈕。
 */
export function buildPrivateIssueSafeFlexMessage(input: {
  villageSlug: string;
  caseNumber: string;
}): LineFlexMessage {
  const issueUrl = `${getAppBaseUrl()}/v/${input.villageSlug}/issues/${encodeURIComponent(input.caseNumber)}`;

  return {
    type: "flex",
    altText: `案件 ${input.caseNumber} 為不公開案件，請登入後查看完整進度`,
    contents: {
      type: "bubble",
      size: "kilo",
      header: {
        type: "box",
        layout: "horizontal",
        backgroundColor: NEUTRAL_SLATE,
        paddingAll: "14px",
        contents: [
          {
            type: "text",
            text: input.caseNumber,
            color: "#FFFFFF",
            weight: "bold",
            size: "sm",
            flex: 1,
          },
          {
            type: "text",
            text: "不公開案件",
            color: "#E5E7EB",
            size: "xs",
            align: "end",
          },
        ],
      },
      body: {
        type: "box",
        layout: "vertical",
        spacing: "md",
        contents: [
          {
            type: "text",
            text: "此為不公開案件，請登入後查看完整進度。為保護通報人隱私，LINE 對話中不會顯示案件標題、內容、地點或處理狀態。",
            size: "sm",
            color: "#374151",
            wrap: true,
          },
        ],
      },
      footer: {
        type: "box",
        layout: "vertical",
        contents: [
          {
            type: "button",
            style: "primary",
            color: NEUTRAL_SLATE,
            height: "sm",
            action: {
              type: "uri",
              label: "前往網站登入查看",
              uri: issueUrl,
            },
          },
        ],
      },
    },
  };
}

/**
 * 綁定成功卡片。
 */
export function buildBindingSuccessFlexMessage(input: {
  villageSlug: string;
  villageName: string;
  displayName: string;
}): LineFlexMessage {
  const villageUrl = `${getAppBaseUrl()}/v/${input.villageSlug}`;

  return {
    type: "flex",
    altText: `已完成【${input.villageName}】LINE 進度通知綁定`,
    contents: {
      type: "bubble",
      size: "kilo",
      header: {
        type: "box",
        layout: "vertical",
        backgroundColor: PRIMARY_GREEN,
        paddingAll: "14px",
        contents: [
          {
            type: "text",
            text: "通知綁定成功",
            color: "#FFFFFF",
            weight: "bold",
            size: "md",
          },
          {
            type: "text",
            text: `咱的里｜${input.villageName}`,
            color: "#D1FAE5",
            size: "xs",
            margin: "xs",
          },
        ],
      },
      body: {
        type: "box",
        layout: "vertical",
        spacing: "sm",
        contents: [
          {
            type: "text",
            text: `${truncateText(input.displayName, 32)} 您好，您已完成本里 LINE 帳號綁定！`,
            size: "sm",
            weight: "bold",
            color: "#111827",
            wrap: true,
          },
          {
            type: "text",
            text: "當您通報的案件有最新回覆或進度更新時，系統將會透過本官方帳號通知您。您也可以隨時輸入「我的進度」或案號查詢最新處理情形。",
            size: "xs",
            color: "#4B5563",
            wrap: true,
            margin: "sm",
          },
        ],
      },
      footer: {
        type: "box",
        layout: "vertical",
        contents: [
          {
            type: "button",
            style: "primary",
            color: PRIMARY_GREEN,
            height: "sm",
            action: {
              type: "uri",
              label: `前往${input.villageName}看板`,
              uri: villageUrl,
            },
          },
        ],
      },
    },
  };
}

/**
 * 案件進度更新推播卡片（若為不公開案件，嚴格遵守不洩漏標題/狀態/回覆細節，引導登入查看）。
 */
export function buildIssueUpdatePushFlexMessage(input: {
  villageSlug: string;
  villageName: string;
  caseNumber: string;
  title: string;
  isPublic: boolean;
  fromStatus: IssueStatus | null;
  toStatus: IssueStatus;
  replyContent: string | null;
}): LineFlexMessage {
  const issueUrl = `${getAppBaseUrl()}/v/${input.villageSlug}/issues/${encodeURIComponent(input.caseNumber)}`;

  if (!input.isPublic) {
    return {
      type: "flex",
      altText: `【${input.villageName}】您通報的不公開案件 ${input.caseNumber} 已有最新處理進度，請登入網站查看`,
      contents: {
        type: "bubble",
        size: "kilo",
        header: {
          type: "box",
          layout: "horizontal",
          backgroundColor: NEUTRAL_SLATE,
          paddingAll: "14px",
          contents: [
            {
              type: "text",
              text: "案件進度更新通知",
              color: "#FFFFFF",
              weight: "bold",
              size: "sm",
              flex: 1,
            },
            {
              type: "text",
              text: "不公開案件",
              color: "#E5E7EB",
              size: "xs",
              align: "end",
            },
          ],
        },
        body: {
          type: "box",
          layout: "vertical",
          spacing: "sm",
          contents: [
            {
              type: "text",
              text: `案號：${input.caseNumber}`,
              weight: "bold",
              size: "sm",
              color: "#111827",
            },
            {
              type: "text",
              text: "您通報的不公開案件已有最新處理進度。為保護您的隱私，請登入網站查看完整內容與回覆。",
              size: "sm",
              color: "#374151",
              wrap: true,
              margin: "sm",
            },
          ],
        },
        footer: {
          type: "box",
          layout: "vertical",
          contents: [
            {
              type: "button",
              style: "primary",
              color: NEUTRAL_SLATE,
              height: "sm",
              action: {
                type: "uri",
                label: "登入查看最新進度",
                uri: issueUrl,
              },
            },
          ],
        },
      },
    };
  }

  const toMeta = ISSUE_STATUS_META[input.toStatus];
  const statusTransition = input.fromStatus
    ? `${ISSUE_STATUS_META[input.fromStatus].shortLabel} → ${toMeta.shortLabel}`
    : toMeta.shortLabel;

  const bodyContents: Record<string, unknown>[] = [
    {
      type: "text",
      text: `案號：${input.caseNumber}`,
      size: "xs",
      color: PRIMARY_GREEN,
      weight: "bold",
    },
    {
      type: "text",
      text: truncateText(input.title, 80),
      weight: "bold",
      size: "md",
      color: "#111827",
      wrap: true,
    },
    {
      type: "text",
      text: `進度狀態：${statusTransition}`,
      size: "sm",
      color: "#1F2937",
      weight: "bold",
      margin: "sm",
    },
  ];

  if (input.replyContent && input.replyContent.trim().length > 0) {
    bodyContents.push(
      { type: "separator", margin: "md" },
      {
        type: "text",
        text: `里辦公處回覆：${truncateText(input.replyContent, 160)}`,
        size: "sm",
        color: "#374151",
        wrap: true,
        margin: "md",
      }
    );
  }

  return {
    type: "flex",
    altText: `【${input.villageName}】案件 ${input.caseNumber} 進度更新：${toMeta.shortLabel}`,
    contents: {
      type: "bubble",
      size: "kilo",
      header: {
        type: "box",
        layout: "horizontal",
        backgroundColor: PRIMARY_GREEN,
        paddingAll: "14px",
        contents: [
          {
            type: "text",
            text: `${input.villageName} 進度通知`,
            color: "#FFFFFF",
            weight: "bold",
            size: "sm",
            flex: 1,
          },
          {
            type: "text",
            text: toMeta.shortLabel,
            color: "#FEF3C7",
            weight: "bold",
            size: "sm",
            align: "end",
          },
        ],
      },
      body: {
        type: "box",
        layout: "vertical",
        spacing: "sm",
        contents: bodyContents,
      },
      footer: {
        type: "box",
        layout: "vertical",
        contents: [
          {
            type: "button",
            style: "primary",
            color: PRIMARY_GREEN,
            height: "sm",
            action: {
              type: "uri",
              label: "查看完整進度",
              uri: issueUrl,
            },
          },
        ],
      },
    },
  };
}

/**
 * 公開案件搜尋結果 Carousel 卡片（僅用於公開案件）。
 */
export function buildPublicIssuesSearchCarouselFlexMessage(input: {
  villageSlug: string;
  keyword: string;
  issues: PublicIssueCardInput[];
}): LineFlexMessage {
  const bubbles = input.issues.slice(0, 3).map(buildPublicIssueBubble);
  const searchUrl = `${getAppBaseUrl()}/v/${input.villageSlug}?q=${encodeURIComponent(input.keyword)}`;

  bubbles.push({
    type: "bubble",
    size: "kilo",
    body: {
      type: "box",
      layout: "vertical",
      justifyContent: "center",
      spacing: "md",
      contents: [
        {
          type: "text",
          text: `查看更多「${truncateText(input.keyword, 20)}」相關案件`,
          weight: "bold",
          size: "md",
          color: "#111827",
          wrap: true,
        },
        {
          type: "text",
          text: "點擊下方按鈕前往網站瀏覽完整公開案件清單。",
          size: "xs",
          color: "#6B7280",
          wrap: true,
        },
      ],
    },
    footer: {
      type: "box",
      layout: "vertical",
      contents: [
        {
          type: "button",
          style: "primary",
          color: PRIMARY_GREEN,
          height: "sm",
          action: {
            type: "uri",
            label: "前往網站查看更多",
            uri: searchUrl,
          },
        },
      ],
    },
  });

  return {
    type: "flex",
    altText: `搜尋「${truncateText(input.keyword, 20)}」找到 ${input.issues.length} 筆公開案件`,
    contents: {
      type: "carousel",
      contents: bubbles,
    },
  };
}

/**
 * 「我的進度」卡片（1-on-1 專屬）：
 * 若列表包含不公開案件，僅呈現案號與引導登入按鈕，避免對話預覽外洩隱私。
 */
export function buildMyIssuesCarouselFlexMessage(input: {
  villageSlug: string;
  villageName: string;
  issues: Array<{
    caseNumber: string;
    title: string;
    status: IssueStatus;
    category: IssueCategory;
    isPublic: boolean;
    locationText?: string | null;
    latestReply?: string | null;
    updatedAt: Date;
  }>;
}): LineFlexMessage {
  const bubbles = input.issues.slice(0, 5).map((issue) => {
    if (!issue.isPublic) {
      return buildPrivateIssueSafeFlexMessage({
        villageSlug: input.villageSlug,
        caseNumber: issue.caseNumber,
      }).contents;
    }
    return buildPublicIssueBubble({
      villageSlug: input.villageSlug,
      villageName: input.villageName,
      caseNumber: issue.caseNumber,
      status: issue.status,
      category: issue.category,
      title: issue.title,
      locationText: issue.locationText,
      latestReply: issue.latestReply,
      updatedAt: issue.updatedAt,
    });
  });

  return {
    type: "flex",
    altText: `您在${input.villageName}最近通報的 ${input.issues.length} 筆案件進度`,
    contents:
      bubbles.length === 1
        ? bubbles[0]
        : {
            type: "carousel",
            contents: bubbles,
          },
  };
}

/**
 * 指令說明 / 歡迎卡片。
 */
export function buildHelpFlexMessage(input: {
  villageSlug: string;
  villageName: string;
  isGroup?: boolean;
}): LineFlexMessage {
  const baseUrl = getAppBaseUrl();
  const reportUrl = `${baseUrl}/v/${input.villageSlug}/issues/new`;
  const businessUrl = `${baseUrl}/v/${input.villageSlug}/businesses`;

  const commandLines = input.isGroup
    ? [
        "• /查 案號 或 查進度 案號：查詢公開案件進度",
        "• 查詢 關鍵字：搜尋本里公開案件",
        "• 通報 / 商家 / 幫助：開啟快速入口",
        "※ 群組中一般對話不會打擾；不公開案件與綁定碼請私訊官方帳號。",
      ]
    : [
        "• 查進度 案號（或直接輸入案號）：查詢案件進度",
        "• 我的進度：查看您最近通報的案件",
        "• 綁定 BIND-XXXXXXXX：綁定本里進度推播通知",
        "• 通報 / 商家：快速前往通報或在地商家黃頁",
      ];

  return {
    type: "flex",
    altText: `咱的里｜${input.villageName} LINE 服務指令說明`,
    contents: {
      type: "bubble",
      size: "kilo",
      header: {
        type: "box",
        layout: "vertical",
        backgroundColor: PRIMARY_GREEN,
        paddingAll: "14px",
        contents: [
          {
            type: "text",
            text: `咱的里｜${input.villageName}`,
            color: "#FFFFFF",
            weight: "bold",
            size: "md",
          },
          {
            type: "text",
            text: "LINE 便民查詢與通知服務",
            color: "#D1FAE5",
            size: "xs",
            margin: "xs",
          },
        ],
      },
      body: {
        type: "box",
        layout: "vertical",
        spacing: "sm",
        contents: commandLines.map((line) => ({
          type: "text",
          text: line,
          size: "xs",
          color: "#374151",
          wrap: true,
        })),
      },
      footer: {
        type: "box",
        layout: "horizontal",
        spacing: "sm",
        contents: [
          {
            type: "button",
            style: "primary",
            color: PRIMARY_GREEN,
            height: "sm",
            action: {
              type: "uri",
              label: "問題通報",
              uri: reportUrl,
            },
          },
          {
            type: "button",
            style: "secondary",
            height: "sm",
            action: {
              type: "uri",
              label: "在地商家",
              uri: businessUrl,
            },
          },
        ],
      },
    },
  };
}

/**
 * 單一功能入口卡片（通報 / 商家黃頁）。
 */
export function buildQuickLinkFlexMessage(input: {
  title: string;
  description: string;
  buttonLabel: string;
  url: string;
}): LineFlexMessage {
  return {
    type: "flex",
    altText: `${input.title}：${input.description}`,
    contents: {
      type: "bubble",
      size: "kilo",
      header: {
        type: "box",
        layout: "vertical",
        backgroundColor: PRIMARY_GREEN,
        paddingAll: "14px",
        contents: [
          {
            type: "text",
            text: input.title,
            color: "#FFFFFF",
            weight: "bold",
            size: "md",
          },
        ],
      },
      body: {
        type: "box",
        layout: "vertical",
        contents: [
          {
            type: "text",
            text: input.description,
            size: "sm",
            color: "#374151",
            wrap: true,
          },
        ],
      },
      footer: {
        type: "box",
        layout: "vertical",
        contents: [
          {
            type: "button",
            style: "primary",
            color: PRIMARY_GREEN,
            height: "sm",
            action: {
              type: "uri",
              label: input.buttonLabel,
              uri: input.url,
            },
          },
        ],
      },
    },
  };
}
