// The refusals the backend answers with a code, and the sentence a shopper reads for each (ADR
// 0075). The backend's error handler answers a coded refusal with this table's status and words.
// The Medusa JS SDK's error keeps only an answer's status and message, so the storefront reads the
// code back from those two. The words never name a service. A code joins the table in the lesson
// that first needs it, as the old store's table has them.
export const ERROR_CODES = {
  // Medusa's own check refuses a cart that would hold more of a piece than the stall has.
  insufficient_inventory: {
    status: 400,
    message: "We don't have that many of this piece. Try a smaller number.",
  },
  // Register's answer for an email whose sign-in already names an account. A shopper's account and
  // an Admin user's get the same words, so the answer doesn't say which (ADR 0089).
  account_exists: {
    status: 409,
    message: "There's already an account with this email. Sign in, or set a new password.",
  },
  // Sign in's one answer for a wrong password and for an email with no account, so the words don't
  // say which of the two was wrong.
  invalid_credentials: {
    status: 401,
    message: "That email and password don't match. Try again, or set a new password.",
  },
  // Sign in's answer for the Admin's email and password: the shop and Admin share one sign-in per
  // email, and a shopper's account is never made on the Admin's (ADR 0093). It comes only after
  // the password matched, so a wrong guess still gets invalid_credentials.
  admin_email: {
    status: 403,
    message: "This email signs in to Admin. Use another email to shop.",
  },
  // A limit on tries refused it (ADR 0091). Register and Sign in show their own words for how long.
  rate_limited: {
    status: 429,
    message: "That's a lot of tries. Wait a moment, then try again.",
  },
} as const satisfies Record<string, Readonly<{ status: number; message: string }>>

export type ErrorCode = keyof typeof ERROR_CODES

/** The body the backend answers a coded refusal with: Medusa's `type`, the code and its words. */
export type ErrorBody = Readonly<{ type: string; code: ErrorCode; message: string }>

/** Whether a value is one of the table's codes. A name every object has, such as "toString", isn't. */
export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === "string" && Object.hasOwn(ERROR_CODES, value)
}

/** The sentence a shopper reads for a code. */
export function customerMessage(code: ErrorCode): string {
  return ERROR_CODES[code].message
}

/**
 * The code of a refusal, read back from its status and its message. The backend answers every
 * coded refusal with the table's words as its message, so the pair names the code. Any other
 * answer, Medusa's own wording included, names none.
 */
export function errorCodeOf(status: number, message: string): ErrorCode | undefined {
  return (Object.keys(ERROR_CODES) as ErrorCode[]).find(
    (code) => ERROR_CODES[code].status === status && ERROR_CODES[code].message === message
  )
}
