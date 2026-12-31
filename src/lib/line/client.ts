const LINE_API_BASE_URL = "https://api.line.me/v2/bot";
const LINE_API_TIMEOUT_MS = 5000;
const MAX_LINE_MESSAGES_PER_REQUEST = 5;

export interface LineTextMessage {
  type: "text";
  text: string;
}

export interface LineFlexMessage {
  type: "flex";
  altText: string;
  contents: Record<string, unknown>;
}

export type LineMessage = LineTextMessage | LineFlexMessage;

export interface LineBotInfo {
  userId: string;
  basicId?: string;
  premiumId?: string;
  displayName: string;
  pictureUrl?: string;
  chatMode?: string;
  markAsReadMode?: string;
}

export interface LineGroupSummary {
  groupId: string;
  groupName: string;
  pictureUrl?: string;
}

export type LineApiResult<T = void> =
  | {
      ok: true;
      status: number;
      data?: T;
    }
  | {
      ok: false;
      status: number;
      errorCode: string;
      errorMessage: string;
    };

function extractSafeLineError(
  status: number,
  bodyText: string
): { errorCode: string; errorMessage: string } {
  try {
    const parsed = JSON.parse(bodyText) as { message?: string };
    const message =
      typeof parsed.message === "string" && parsed.message.trim().length > 0
        ? parsed.message.trim().slice(0, 200)
        : `LINE API HTTP ${status}`;
    return {
      errorCode: `HTTP_${status}`,
      errorMessage: message,
    };
  } catch {
    return {
      errorCode: `HTTP_${status}`,
      errorMessage: `LINE API HTTP ${status}`,
    };
  }
}

function classifyFetchError(error: unknown): {
  errorCode: string;
  errorMessage: string;
} {
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      return {
        errorCode: "TIMEOUT",
        errorMessage: "LINE API request timed out after 5000ms",
      };
    }
    return {
      errorCode: "NETWORK_ERROR",
      errorMessage: error.message.slice(0, 200),
    };
  }
  return {
    errorCode: "UNKNOWN_ERROR",
    errorMessage: "Unexpected LINE API error",
  };
}

async function callLineApi<T = void>(params: {
  path: string;
  method: "GET" | "POST";
  channelAccessToken: string;
  body?: unknown;
  retryKey?: string;
  parseJson?: boolean;
}): Promise<LineApiResult<T>> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${params.channelAccessToken}`,
  };
  if (params.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (params.retryKey) {
    headers["X-Line-Retry-Key"] = params.retryKey;
  }

  try {
    const response = await fetch(`${LINE_API_BASE_URL}${params.path}`, {
      method: params.method,
      headers,
      body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
      signal: AbortSignal.timeout(LINE_API_TIMEOUT_MS),
    });

    if (!response.ok) {
      const bodyText = await response.text().catch(() => "");
      const { errorCode, errorMessage } = extractSafeLineError(
        response.status,
        bodyText
      );
      console.error("[LINE_API_ERROR]", {
        path: params.path,
        status: response.status,
        errorCode,
      });
      return {
        ok: false,
        status: response.status,
        errorCode,
        errorMessage,
      };
    }

    if (params.parseJson) {
      const data = (await response.json()) as T;
      return { ok: true, status: response.status, data };
    }

    return { ok: true, status: response.status };
  } catch (error) {
    const { errorCode, errorMessage } = classifyFetchError(error);
    // 嚴禁將 channelAccessToken 寫入任何日誌
    console.error("[LINE_API_REQUEST_FAILED]", {
      path: params.path,
      errorCode,
    });
    return {
      ok: false,
      status: 0,
      errorCode,
      errorMessage,
    };
  }
}

/**
 * 呼叫 LINE Messaging API Reply（免費，不計入每月 Push 額度）。
 */
export async function replyLineMessage(
  channelAccessToken: string,
  replyToken: string,
  messages: LineMessage[]
): Promise<LineApiResult> {
  if (!replyToken || messages.length === 0) {
    return {
      ok: false,
      status: 400,
      errorCode: "INVALID_ARGUMENT",
      errorMessage: "Missing replyToken or messages",
    };
  }

  return callLineApi({
    path: "/message/reply",
    method: "POST",
    channelAccessToken,
    body: {
      replyToken,
      messages: messages.slice(0, MAX_LINE_MESSAGES_PER_REQUEST),
    },
  });
}

/**
 * 呼叫 LINE Messaging API Push（計入每月 Push 額度，支援 X-Line-Retry-Key 冪等保護）。
 */
export async function pushLineMessage(
  channelAccessToken: string,
  to: string,
  messages: LineMessage[],
  retryKey?: string
): Promise<LineApiResult> {
  if (!to || messages.length === 0) {
    return {
      ok: false,
      status: 400,
      errorCode: "INVALID_ARGUMENT",
      errorMessage: "Missing recipient userId or messages",
    };
  }

  return callLineApi({
    path: "/message/push",
    method: "POST",
    channelAccessToken,
    retryKey,
    body: {
      to,
      messages: messages.slice(0, MAX_LINE_MESSAGES_PER_REQUEST),
    },
  });
}

/**
 * 呼叫 LINE Messaging API `/v2/bot/info` 驗證 Channel Access Token 並取得官方帳號基本資訊。
 */
export async function getLineBotInfo(
  channelAccessToken: string
): Promise<LineApiResult<LineBotInfo>> {
  return callLineApi<LineBotInfo>({
    path: "/info",
    method: "GET",
    channelAccessToken,
    parseJson: true,
  });
}

/**
 * 呼叫 LINE Messaging API `/v2/bot/group/{groupId}/summary` 取得群組摘要資訊。
 * 失敗時溫和降級回傳 null，絕不中斷綁定流程。
 */
export async function getLineGroupSummary(
  channelAccessToken: string,
  groupId: string
): Promise<LineGroupSummary | null> {
  if (!channelAccessToken || !groupId) {
    return null;
  }

  const result = await callLineApi<LineGroupSummary>({
    path: `/group/${encodeURIComponent(groupId)}/summary`,
    method: "GET",
    channelAccessToken,
    parseJson: true,
  });

  if (!result.ok || !result.data) {
    return null;
  }

  return result.data;
}
