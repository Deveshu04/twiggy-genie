export type DomainErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION_ERROR"
  | "CONFLICT"
  | "RESTAURANT_CLOSED"
  | "DIET_VIOLATION"
  | "ALLERGEN_CONFLICT"
  | "CART_EMPTY"
  | "CART_RESTAURANT_MISMATCH"
  | "CONFIRMATION_REQUIRED"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_INVALID"
  | "HIGH_VALUE_CONFIRMATION_REQUIRED"
  | "ORDER_NOT_CANCELLABLE"
  | "RATE_LIMITED";

export class DomainError extends Error {
  public readonly code: DomainErrorCode;
  public readonly httpStatus: number;
  public readonly details?: Record<string, unknown>;

  public constructor(
    code: DomainErrorCode,
    httpStatus: number,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    this.httpStatus = httpStatus;
    if (details !== undefined) {
      this.details = details;
    }
  }
}
