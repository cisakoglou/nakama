import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireBetaUser } from "@/lib/auth";
import { getAppOrigin } from "@/lib/app-origin";
import { ConversationError, conversationKindSchema, conversationStore } from "@/lib/conversations";

export async function GET(request: NextRequest) {
  const access = await requireBetaUser(request);
  if (!access.ok) return access.response;
  const page = z.coerce.number().int().min(0).max(10000).safeParse(request.nextUrl.searchParams.get("page") ?? 0);
  if (!page.success) return access.session.json({ error: "Choose a valid chat history page." }, 400);
  const query = z.string().trim().max(80).safeParse(request.nextUrl.searchParams.get("q") ?? "");
  if (!query.success) return access.session.json({ error: "Search chat names with 80 characters or fewer." }, 400);
  // Absent means "all" so clients that predate the Reports list keep seeing every conversation.
  const kind = conversationKindSchema.safeParse(request.nextUrl.searchParams.get("kind") ?? "all");
  if (!kind.success) return access.session.json({ error: "Choose chats, reports or all conversations." }, 400);
  try {
    return access.session.json(await conversationStore(access.session.client, access.user.id).list(page.data, query.data, kind.data));
  } catch (error) {
    if (!(error instanceof ConversationError)) throw error;
    return access.session.json({ error: error.message }, error.status);
  }
}

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== getAppOrigin(request)) {
    return NextResponse.json({ error: "This request must come from Nakama." }, { status: 403 });
  }
  const access = await requireBetaUser(request);
  if (!access.ok) return access.response;
  try {
    return access.session.json({
      conversation: await conversationStore(access.session.client, access.user.id).create(),
    }, 201);
  } catch (error) {
    if (!(error instanceof ConversationError)) throw error;
    return access.session.json({ error: error.message }, error.status);
  }
}
