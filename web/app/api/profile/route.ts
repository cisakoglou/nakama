import { NextRequest, NextResponse } from "next/server";
import { requireBetaUser } from "@/lib/auth";
import { ABOUT_ME_MAX, profileInputSchema } from "@/lib/profile";
import { memorySettingsSchema } from "@/lib/memory";
import { getAppOrigin } from "@/lib/app-origin";

async function authorize(request: NextRequest) {
  if (request.headers.get("origin") !== getAppOrigin(request)) {
    return { ok: false, response: NextResponse.json({ error: "This request must come from Nakama." }, { status: 403 }) } as const;
  }
  const access = await requireBetaUser(request);
  if (!access.ok) return { ok: false, response: access.response } as const;
  let body: unknown;
  try {
    body = await request.json();
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    return { ok: false, response: access.session.json({ error: "Send a valid profile." }, 400) } as const;
  }
  return { ok: true, access, body } as const;
}

export async function PUT(request: NextRequest): Promise<Response> {
  const authorized = await authorize(request);
  if (!authorized.ok) return authorized.response;
  const { access, body } = authorized;

  const result = profileInputSchema.safeParse(body);
  if (!result.success) {
    return access.session.json({
      error: `Choose a goal, experience level, equipment, units, tone, between 1 and 7 training days, and up to ${ABOUT_ME_MAX} characters about you.`,
    }, 400);
  }

  const { data: profile, error } = await access.session.client
    .from("profiles")
    .upsert({ ...result.data, user_id: access.user.id }, { onConflict: "user_id" })
    .select("*")
    .single();

  if (error) {
    console.error("Unable to save training profile", { code: error.code });
    return access.session.json({ error: "Your profile could not be saved. Please try again." }, 503);
  }
  return access.session.json({ profile });
}

export async function PATCH(request: NextRequest): Promise<Response> {
  const authorized = await authorize(request);
  if (!authorized.ok) return authorized.response;
  const { access, body } = authorized;

  const result = memorySettingsSchema.safeParse(body);
  if (!result.success) return access.session.json({ error: "Send a valid memory setting." }, 400);

  const { data: profile, error } = await access.session.client
    .from("profiles")
    .update(result.data)
    .eq("user_id", access.user.id)
    .select("*")
    .maybeSingle();

  if (error) {
    console.error("Unable to save memory setting", { code: error.code });
    return access.session.json({ error: "Your memory setting could not be saved. Please try again." }, 503);
  }
  if (!profile) return access.session.json({ error: "Complete your training preferences first." }, 409);
  return access.session.json({ profile });
}
