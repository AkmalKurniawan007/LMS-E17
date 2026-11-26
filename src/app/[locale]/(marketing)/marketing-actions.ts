"use server";

import { createClient } from "@/utils/supabase/server";
import { cookies, headers } from "next/headers";
import { v4 as uuidv4 } from "uuid";
import { allowPageView, isLikelyBot, isValidSessionId, normalizeTrackedPath } from "@/lib/page-view-guard";

const PER_SESSION_PER_MINUTE = 30;
const PER_IP_PER_MINUTE = 120;

export async function recordPageView(path: string) {
  try {
    // Hanya path halaman marketing yang valid; query string dan hash dibuang.
    const cleanPath = normalizeTrackedPath(path);
    if (!cleanPath) return;

    const headerStore = await headers();
    if (isLikelyBot(headerStore.get("user-agent"))) return;

    const cookieStore = await cookies();

    // Get or create session ID (nilai cookie yang bukan UUID diganti baru)
    let sessionId = cookieStore.get("e17_session_id")?.value;
    if (!isValidSessionId(sessionId)) {
      sessionId = uuidv4();
      cookieStore.set("e17_session_id", sessionId, {
        maxAge: 60 * 60 * 24 * 365, // 1 year
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
      });
    }

    // Batas laju: per sesi (plus buang duplikat cepat) dan per IP.
    const ip = headerStore.get("x-forwarded-for")?.split(",")[0]?.trim() || headerStore.get("x-real-ip") || "";
    if (!allowPageView(`s:${sessionId}`, cleanPath, PER_SESSION_PER_MINUTE, true)) return;
    if (ip && !allowPageView(`ip:${ip}`, cleanPath, PER_IP_PER_MINUTE, false)) return;

    const supabase = await createClient();

    // Try to get user if logged in
    const { data: { user } } = await supabase.auth.getUser();

    // Insert to marketing_page_views
    // Fail silently if table doesn't exist yet
    await supabase.from("marketing_page_views").insert({
      path: cleanPath,
      user_id: user?.id || null,
      session_id: sessionId,
    });
  } catch (error) {
    // Fail silently for tracking errors
    console.error("Failed to record page view:", error);
  }
}
