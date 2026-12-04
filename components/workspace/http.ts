export async function api<T>(url: string, body?: unknown): Promise<T> {
  const result = await fetch(url, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const payload = await result.json().catch(() => ({}));
  if (!result.ok) throw new RequestError(result.status, typeof payload.error === "string" ? payload.error : "The request could not be completed. Try again.");
  return payload as T;
}

export class RequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function messageOf(error: unknown) {
  return error instanceof Error ? error.message : "Something interrupted this request. Try again.";
}
