/** Typed errors surfaced by the error interceptor instead of raw HttpErrorResponse. */

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** 422 — Laravel validation payload, mapped onto reactive forms by shared/main/form. */
export class ApiValidationError extends ApiError {
  constructor(
    message: string,
    readonly errors: Record<string, string[]>,
  ) {
    super(message, 422);
    this.name = 'ApiValidationError';
  }
}

/** 403 — authenticated but not allowed (permission or subscription gate). */
export class ApiForbiddenError extends ApiError {
  constructor(message: string) {
    super(message, 403);
    this.name = 'ApiForbiddenError';
  }
}

/** 401 — session expired or invalid; the interceptor also clears the session. */
export class ApiUnauthorizedError extends ApiError {
  constructor(message: string) {
    super(message, 401);
    this.name = 'ApiUnauthorizedError';
  }
}
