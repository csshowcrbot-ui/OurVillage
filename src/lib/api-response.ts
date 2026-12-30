import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { StorageValidationError } from "./storage";

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: unknown;

  constructor(
    code: string,
    message: string,
    status = 400,
    details: unknown = null
  ) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function getRequestId(request?: Request): string {
  const incoming = request?.headers.get("x-request-id")?.trim();
  if (incoming && incoming.length <= 64) {
    return incoming;
  }
  return `req_${crypto.randomUUID()}`;
}

export function ok<T>(
  data: T,
  options?: {
    status?: number;
    pagination?: PaginationMeta;
    requestId?: string;
    headers?: HeadersInit;
  }
): NextResponse {
  const requestId = options?.requestId ?? getRequestId();
  const body = options?.pagination
    ? { data, pagination: options.pagination, requestId }
    : { data, requestId };

  const headers = new Headers(options?.headers);
  headers.set("X-Request-Id", requestId);

  return NextResponse.json(body, {
    status: options?.status ?? 200,
    headers,
  });
}

export function fail(
  code: string,
  message: string,
  options?: {
    status?: number;
    details?: unknown;
    requestId?: string;
    headers?: HeadersInit;
  }
): NextResponse {
  const requestId = options?.requestId ?? getRequestId();
  const headers = new Headers(options?.headers);
  headers.set("X-Request-Id", requestId);

  return NextResponse.json(
    {
      error: {
        code,
        message,
        details: options?.details ?? null,
      },
      requestId,
    },
    {
      status: options?.status ?? 400,
      headers,
    }
  );
}

export function fromZodError(
  error: ZodError,
  requestId?: string
): NextResponse {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join(".") : "_root";
    if (!fieldErrors[key]) {
      fieldErrors[key] = [];
    }
    fieldErrors[key].push(issue.message);
  }

  return fail("VALIDATION_ERROR", "輸入資料格式有誤，請檢查後重試", {
    status: 400,
    details: fieldErrors,
    requestId,
  });
}

export function handleApiError(
  error: unknown,
  requestId?: string
): NextResponse {
  if (error instanceof ApiError) {
    return fail(error.code, error.message, {
      status: error.status,
      details: error.details,
      requestId,
    });
  }

  if (error instanceof StorageValidationError) {
    return fail(error.code, error.message, {
      status: error.status,
      requestId,
    });
  }

  if (error instanceof ZodError) {
    return fromZodError(error, requestId);
  }

  console.error("[API_ERROR]", { requestId, error });
  return fail("INTERNAL_SERVER_ERROR", "系統忙碌中，請稍後再試", {
    status: 500,
    requestId,
  });
}

export function buildPaginationMeta(
  page: number,
  pageSize: number,
  total: number
): PaginationMeta {
  return {
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}
