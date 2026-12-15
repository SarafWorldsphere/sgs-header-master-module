import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  HEADMASTER_SSO_COOKIE_NAME,
  verifyHeadmasterSessionToken,
} from "@/lib/plannerProxy.mjs";

export async function GET() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(HEADMASTER_SSO_COOKIE_NAME)?.value;
    const secret = process.env.AUTH_SECRET;

    const profile = verifyHeadmasterSessionToken(token, secret);

    if (!profile) {
      return NextResponse.json(
        { error: "Unauthorized" },
        { status: 401 }
      );
    }

    return NextResponse.json({
      name: profile.name || "",
      full_name: profile.name || "",
      role: profile.role,
    });
  } catch (error) {
    console.error("Headmaster profile API error:", error);
    return NextResponse.json(
      { error: "Unable to retrieve profile" },
      { status: 500 }
    );
  }
}
