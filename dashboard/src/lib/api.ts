// The only place that talks to the server. Requests go to the same origin; the session cookie is HttpOnly.
export class ApiError extends Error {
  status: number
  code: string

  constructor(status: number, code: string) {
    super(messageFor(status, code))
    this.name = "ApiError"
    this.status = status
    this.code = code
  }
}

export type Params = Record<
  string,
  string | number | boolean | null | undefined
>

// The server's own messages are for its terminal. The UI has its own short English text per code or status.
const BY_CODE: Record<string, string> = {
  LOGIN_FAILED: "Email or password is wrong.",
  LAST_OWNER: "The last active owner cannot be removed or disabled.",
  CSRF_FAILED: "This page is out of date. Reload it and try again.",
  QUERY_TOO_SLOW: "This took too long. Narrow the filters and try again.",
  OFFLINE: "The dashboard server cannot be reached.",
}
const BY_STATUS: Record<number, string> = {
  400: "Some values are not valid.",
  401: "Your session has ended. Please sign in again.",
  403: "You do not have access to this.",
  404: "Not found.",
  409: "This was changed by someone else. Reload and try again.",
  429: "Too many attempts. Please try again later.",
  503: "The service is not available right now.",
}
const messageFor = (status: number, code: string) =>
  BY_CODE[code] ?? BY_STATUS[status] ?? "Something went wrong on the server."

let csrf = ""
export const setCsrfToken = (token: string) => {
  csrf = token
}

// Called when the server no longer accepts the session, so the app can show the login.
let onSignedOut = () => {}
export const setSignedOutHandler = (handler: () => void) => {
  onSignedOut = handler
}

export function withParams(path: string, params?: Params) {
  const query = new URLSearchParams()
  for (const [name, value] of Object.entries(params ?? {}))
    if (value !== undefined && value !== null && value !== "")
      query.set(name, String(value))
  const text = query.toString()
  return text ? `${path}?${text}` : path
}

async function request<T>(
  method: "GET" | "POST" | "PATCH",
  path: string,
  { body, signal }: { body?: unknown; signal?: AbortSignal } = {}
): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, {
      method,
      signal,
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        ...(method !== "GET" && {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrf,
        }),
      },
      body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
    })
  } catch (e) {
    if (signal?.aborted) throw e
    throw new ApiError(0, "OFFLINE")
  }
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const code = data?.error?.code ?? "UNKNOWN"
    if (response.status === 401 && code !== "LOGIN_FAILED") onSignedOut()
    throw new ApiError(response.status, code)
  }
  return data as T
}

export const api = {
  get: <T>(path: string, params?: Params, signal?: AbortSignal) =>
    request<T>("GET", withParams(path, params), { signal }),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, { body }),
  patch: <T>(path: string, body: unknown) =>
    request<T>("PATCH", path, { body }),
}
