import { z } from "zod";

const errorSchema = z.object({ error: z.string() });

export async function readApiResponse<T>(response: Response, schema: z.ZodType<T, z.ZodTypeDef, unknown>): Promise<T> {
  const body: unknown = await response.json();
  if (!response.ok) {
    const parsed = errorSchema.safeParse(body);
    throw new Error(parsed.success ? parsed.data.error : `Request failed (${response.status}).`);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new Error("Nakama returned an invalid response. Please try again.");
  return parsed.data;
}

export const OFFLINE_MESSAGE = "You're offline. Nakama will try again when you're back online.";

// Chrome, Safari and Firefox word a failed fetch differently, but all reject with a TypeError.
export function isConnectionError(error: Error) {
  return (error instanceof TypeError || error.name === "TypeError")
    && ((typeof navigator !== "undefined" && !navigator.onLine) || /failed to fetch|load failed|networkerror|network connection/i.test(error.message));
}

export function errorMessage(error: Error, offline = OFFLINE_MESSAGE) {
  return isConnectionError(error) ? offline : error.message;
}
