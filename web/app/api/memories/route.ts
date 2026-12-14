import { NextRequest, NextResponse } from "next/server";
import { requireBetaUser } from "@/lib/auth";
import { getAppOrigin } from "@/lib/app-origin";
import { loadMemories, MemoryError } from "@/lib/memory-tools";

export async function GET(request: NextRequest) {
  const access = await requireBetaUser(request);
  if (!access.ok) return access.response;
  try {
    return access.session.json({ memories: await loadMemories(access.session.client, access.user.id) });
  } catch (error) {
    if (!(error instanceof MemoryError)) throw error;
    return access.session.json({ error: error.message }, 503);
  }
}

export async function DELETE(request: NextRequest) {
  if (request.headers.get("origin") !== getAppOrigin(request)) {
    return NextResponse.json({ error: "This request must come from Nakama." }, { status: 403 });
  }
  const access = await requireBetaUser(request);
  if (!access.ok) return access.response;
  const { error } = await access.session.client.from("user_memories").delete().eq("user_id", access.user.id);
  if (error) {
    console.error("Unable to clear memories", { code: error.code });
    return access.session.json({ error: "Your memories could not be cleared. Please try again." }, 503);
  }
  return access.session.json({ memories: [] });
}
