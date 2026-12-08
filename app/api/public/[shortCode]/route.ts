import { NextRequest, NextResponse } from "next/server";
import { getClientIp } from "@/lib/request-ip";
import { loadPublicEmergencyProfile } from "@/lib/public-access/load-public-emergency-profile";

export const dynamic = "force-dynamic";

const ALLOWED_PUBLIC_ORIGINS = new Set([
  "https://www.prerescatepty.com",
  "https://prerescatepty.com",
  "https://pre-rescate-pty.vercel.app",
]);

function getAllowedOrigin(origin: string | null): string | null {
  if (!origin) return null; // navegación directa / QR / NFC normal no envía Origin en mismo sitio
  return ALLOWED_PUBLIC_ORIGINS.has(origin) ? origin : null;
}

function publicJson(
  req: NextRequest,
  body: unknown,
  init?: ResponseInit
) {
  const response = NextResponse.json(body, init);
  const allowedOrigin = getAllowedOrigin(req.headers.get("origin"));
  response.headers.set("Access-Control-Allow-Methods", "GET, OPTIONS");
  response.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  response.headers.set("Vary", "Origin");
  response.headers.set("Cache-Control", "no-store, max-age=0");
  response.headers.set("Pragma", "no-cache");
  response.headers.set("X-Content-Type-Options", "nosniff");
  if (allowedOrigin) {
    response.headers.set("Access-Control-Allow-Origin", allowedOrigin);
  }
  return response;
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ shortCode: string }> }
) {
  const { shortCode } = await params;
  const result = await loadPublicEmergencyProfile(shortCode, getClientIp(req, "public-profile-view"));
  return publicJson(req, result.profile ? { profile: result.profile } : result.errorBody, {
    status: result.status,
    ...(result.retryAfter ? { headers: { "Retry-After": result.retryAfter } } : {}),
  });
}

export async function OPTIONS(req: NextRequest) {
  const response = new NextResponse(null, { status: 204 });
  const allowedOrigin = getAllowedOrigin(req.headers.get("origin"));
  response.headers.set("Access-Control-Allow-Methods", "GET, OPTIONS");
  response.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  response.headers.set("Vary", "Origin");
  if (allowedOrigin) {
    response.headers.set("Access-Control-Allow-Origin", allowedOrigin);
  }
  return response;
}
