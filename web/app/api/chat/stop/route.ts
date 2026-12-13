import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireBetaUser } from "@/lib/auth";
import { getAppOrigin } from "@/lib/app-origin";
import { stopChat } from "@/lib/chat-lifecycle";

export const runtime = "nodejs";

const inputSchema = z.object({ conversationId: z.string().uuid() }).strict();

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== getAppOrigin(request)) {
    return NextResponse.json({ error: "This request must come from Nakama." }, { status: 403 });
  }
  const access = await requireBetaUser(request);
  if (!access.ok) return access.response;
  let body: unknown;
  try { body = JSON.parse(await request.text()); }
  catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return access.session.json({ error: "Choose a valid chat." }, 400);
  }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return access.session.json({ error: "Choose a valid chat." }, 400);
  return access.session.json({ stopped: stopChat(access.user.id, parsed.data.conversationId) });
}
