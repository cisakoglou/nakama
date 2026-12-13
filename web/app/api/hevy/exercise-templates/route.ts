import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireBetaUser } from "@/lib/auth";
import { HevyConnectionError } from "@/lib/hevy-connection";
import { createHevyClient, HevyRequestError } from "@/lib/hevy-client";
import { templateIdSchema } from "@/lib/exercise-series";

const idsSchema = z.array(templateIdSchema).min(1).max(30);
const templateSchema = z.object({ id: z.string(), title: z.string().min(1) });

/** Exercise names for a proposed routine's preview; reads only. */
export async function GET(request: NextRequest) {
  const access = await requireBetaUser(request);
  if (!access.ok) return access.response;
  const respond = (body: unknown, status = 200) => {
    const response = access.session.json(body, status);
    response.headers.set("Cache-Control", status === 200 ? "private, max-age=3600" : "private, no-store");
    return response;
  };

  const ids = idsSchema.safeParse([...new Set((request.nextUrl.searchParams.get("ids") ?? "").split(",").filter(Boolean))]);
  if (!ids.success) return respond({ error: "Invalid exercise list." }, 400);

  try {
    const hevy = await createHevyClient(access.user.id, request.signal);
    const titles: Record<string, string> = {};
    await Promise.all(ids.data.map(async (id) => {
      try {
        const parsed = templateSchema.safeParse(await hevy.request(`/exercise_templates/${encodeURIComponent(id)}`));
        if (parsed.success && parsed.data.id === id) titles[id] = parsed.data.title;
      } catch (error) {
        // One unknown exercise falls back to a generic label instead of hiding every name.
        if (!(error instanceof HevyRequestError)) throw error;
      }
    }));
    return respond({ titles });
  } catch (error) {
    if (!(error instanceof HevyConnectionError)) throw error;
    return respond({ error: error.message }, error.status);
  }
}
