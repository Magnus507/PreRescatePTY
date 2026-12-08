import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getClientIp } from "@/lib/request-ip";
import { rateLimit } from "@/lib/rateLimit";
import { resolvePublicProfileByChipShortCode } from "@/lib/public-access/resolve-public-profile-by-chip";
import { getManagedProfilePhotoPath } from "@/lib/public-access/profile-photo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "CDN-Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex, noimageindex, noarchive",
};

function unavailable(status = 404) {
  return NextResponse.json({ error: "Imagen no disponible" }, { status, headers });
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ shortCode: string }> }) {
  try {
    const shortCode = (await params).shortCode.toUpperCase().trim();
    const limiter = await rateLimit("public-profile-photo", getClientIp(req, "public-profile-photo"), {
      limit: 120, windowMs: 60_000, productionFailureMode: "memory",
    });
    if (!limiter.allowed) return unavailable(429);
    if (!shortCode || shortCode.length > 128) return unavailable();

    const resolution = await resolvePublicProfileByChipShortCode(shortCode);
    if (!resolution.ok) return unavailable();
    const path = getManagedProfilePhotoPath(resolution.profile.photoUrl);
    if (!path) return unavailable();

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) return unavailable(503);
    const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await client.storage.from("profile-photos").download(path);
    if (error || !data) return unavailable();

    // Recheck after I/O to reduce the window for concurrent revocation or replacement.
    const current = await resolvePublicProfileByChipShortCode(shortCode);
    if (!current.ok || current.profile.id !== resolution.profile.id
      || getManagedProfilePhotoPath(current.profile.photoUrl) !== path) return unavailable();

    const extension = path.split(".").pop()?.toLowerCase();
    const contentType = extension === "png" ? "image/png" : extension === "webp" ? "image/webp" : "image/jpeg";
    return new NextResponse(await data.arrayBuffer(), { headers: { ...headers, "Content-Type": contentType } });
  } catch {
    return unavailable(503);
  }
}
