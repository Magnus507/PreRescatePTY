import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { rateLimit } from "@/lib/rateLimit";
import { getClientIp } from "@/lib/request-ip";
import { requireFreshSession, requiresAdminMfa, GENERAL_ADMIN_ROLES } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";
import { getManagedProfilePhotoPath } from "@/lib/public-access/profile-photo";

export const dynamic = "force-dynamic";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const PUBLIC_BUCKETS = new Set(["general"]);
const PROFILE_BUCKET = "profile-photos";
const AUTHENTICATED_BUCKETS = new Set(["payment-proofs"]);
const SAFE_PATH_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9/_.,=-]{0,240}\.(?:jpg|jpeg|png|webp)$/i;

function getFrontendCorsOrigin(req: NextRequest) {
  const requestOrigin = req.headers.get("origin");
  const appOrigin = process.env.NEXT_PUBLIC_APP_URL;
  const currentOrigin = req.nextUrl.origin;

  if (requestOrigin && (requestOrigin === appOrigin || requestOrigin === currentOrigin)) {
    return requestOrigin;
  }

  return appOrigin || currentOrigin;
}

/**
 * PROXY ENDPOINT: Sirve imágenes de Supabase Storage
 * Evita problemas de CORS y cachea correctamente
 * 
 * Uso: /api/image-proxy?bucket=profile-photos&path=userId/filename
 */
export async function GET(req: NextRequest) {
  try {
    // Rate limit: 200 req/min per IP for image proxy (mitigates egress cost attacks)
    const ip = getClientIp(req, "image-proxy");
    const rl = await rateLimit("image-proxy", ip, {
      limit: 200,
      windowMs: 60_000,
      productionFailureMode: "memory",
    });
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Demasiadas solicitudes. Intenta nuevamente." },
        { status: 429 }
      );
    }

    const { searchParams } = new URL(req.url);
    const bucket = searchParams.get("bucket");
    const path = searchParams.get("path");

    if (!bucket || !path) {
      return NextResponse.json(
        { error: "Missing bucket or path parameter" },
        { status: 400 }
      );
    }

    if (!PUBLIC_BUCKETS.has(bucket) && bucket !== PROFILE_BUCKET && !AUTHENTICATED_BUCKETS.has(bucket)) {
      return NextResponse.json(
        { error: "Bucket not allowed" },
        { status: 403 }
      );
    }

    if (
      path.includes("..") ||
      path.startsWith("/") ||
      path.includes("\\") ||
      !SAFE_PATH_PATTERN.test(path)
    ) {
      return NextResponse.json(
        { error: "Invalid path" },
        { status: 400 }
      );
    }

    // Public rescue photos now use /api/public/[shortCode]/photo. The
    // legacy object URL is only for authenticated, currently linked profiles.
    if (bucket === PROFILE_BUCKET) {
      const deny = (status: number) => NextResponse.json(
        { error: "Imagen no disponible" },
        { status, headers: { "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" } },
      );
      const auth = await requireFreshSession();
      if (!auth.authorized) return deny(401);
      const current = auth.current;
      const admin = current.isAdmin && GENERAL_ADMIN_ROLES.includes(current.adminRole || "admin");
      if (admin && requiresAdminMfa(current.isAdmin, current.mfaEnabled)) return deny(403);
      if (!admin && !current.accountId) return deny(403);

      // Match canonical and historical references, not user-supplied object
      // paths alone. Parse the matched references before authorizing.
      const canonical = `/api/image-proxy?bucket=profile-photos&path=${encodeURIComponent(path)}`;
      const literal = `/api/image-proxy?bucket=profile-photos&path=${path}`;
      const direct = supabaseUrl ? `${supabaseUrl.replace(/\/$/, "")}/storage/v1/object/public/profile-photos/${path.split("/").map(encodeURIComponent).join("/")}` : null;
      const candidates = [...new Set([canonical, literal])];
      const references = await prisma.profile.findMany({
        where: {
          ...(admin ? {} : { accountId: current.accountId }),
          OR: [
            ...candidates.flatMap(value => [{ photoUrl: value }, { photoUrl: { startsWith: value + "&" } }]),
            ...(direct ? [{ photoUrl: direct }, { photoUrl: { startsWith: direct + "?" } }] : []),
          ],
        },
        select: { photoUrl: true },
      });
      if (!references.some(ref => getManagedProfilePhotoPath(ref.photoUrl) === path)) return deny(404);
    }

    if (AUTHENTICATED_BUCKETS.has(bucket)) {
      const deny = (status: number) => NextResponse.json(
        { error: "No autorizado" },
        { status, headers: { "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" } },
      );
      const auth = await requireFreshSession();
      if (!auth.authorized) return deny(auth.response.status);
      const current = auth.current;
      const isAdmin = current.isAdmin && GENERAL_ADMIN_ROLES.includes(current.adminRole || "admin");
      if (isAdmin && requiresAdminMfa(current.isAdmin, current.mfaEnabled)) return deny(403);
      const userId = current.id;
      const isOwnPaymentProof =
        bucket === "payment-proofs" &&
        (path.startsWith(`payments/${userId}/`) || path.startsWith(`payments/${userId}_`));

      if (!isAdmin && !isOwnPaymentProof) return deny(403);
    }

    if (!supabaseUrl || !supabaseKey) {
      return NextResponse.json(
        { error: "Storage configuration missing" },
        { status: 500 }
      );
    }

    const supabase = createClient(supabaseUrl, supabaseKey);

    // Download file from Supabase
    const { data, error } = await supabase.storage
      .from(bucket)
      .download(path);

    if (error || !data) {
      console.error("[IMAGE_PROXY] Storage download failed");
      return NextResponse.json(
        { error: "File not found" },
        { status: 404 }
      );
    }

    // Convert blob to buffer
    const buffer = Buffer.from(await data.arrayBuffer());

    // Determine content type based on bucket
    let contentType = data.type || "image/webp";
    if (path.endsWith(".png")) contentType = "image/png";
    if (path.endsWith(".jpg") || path.endsWith(".jpeg")) contentType = "image/jpeg";
    if (path.endsWith(".webp")) contentType = "image/webp";
    const headers: Record<string, string> = {
      "Content-Type": contentType,
      // Profile images may be publicly visible during an emergency, but their
      // visibility can change. Do not persist them in browser or shared caches.
      // Only non-sensitive catalog assets retain immutable caching.
      "Cache-Control": bucket === "general"
        ? "public, max-age=31536000, immutable"
        : "private, no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    };

    if (AUTHENTICATED_BUCKETS.has(bucket) || bucket === PROFILE_BUCKET) {
      headers["Access-Control-Allow-Origin"] = getFrontendCorsOrigin(req);
      headers["Vary"] = "Origin";
    } else {
      headers["Access-Control-Allow-Origin"] = "*";
    }

    return new NextResponse(buffer, {
      headers,
    });
  } catch (err: unknown) {
    void err;
    console.error("[IMAGE_PROXY] Request failed");
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
