import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireBetaUser } from "@/lib/auth";
import { getAppOrigin } from "@/lib/app-origin";

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (request.headers.get("origin") !== getAppOrigin(request)) {
    return NextResponse.json({ error: "This request must come from Nakama." }, { status: 403 });
  }
  const access = await requireBetaUser(request);
  if (!access.ok) return access.response;
  const id = z.string().uuid().safeParse((await params).id);
  if (!id.success) return access.session.json({ error: "That memory could not be found." }, 404);
  const { data, error } = await access.session.client.from("user_memories").delete()
    .eq("user_id", access.user.id).eq("id", id.data).select("id").maybeSingle();
  if (error) {
    console.error("Unable to delete memory", { code: error.code });
    return access.session.json({ error: "That memory could not be removed. Please try again." }, 503);
  }
  if (!data) return access.session.json({ error: "That memory could not be found." }, 404);
  return access.session.json({ deleted: data.id });
}
