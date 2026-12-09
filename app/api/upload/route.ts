import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { optimizeAndUploadImage } from "@/lib/storage-utils";
import { rateLimit } from "@/lib/rateLimit";
import { getClientIp } from "@/lib/request-ip";
import { persistProfilePhoto } from "@/lib/profile-photo-upload";
import { requireFreshSession, GENERAL_ADMIN_ROLES, requiresAdminMfa } from "@/lib/rbac";
import { prisma } from "@/lib/prisma";

const ALLOWED_BUCKETS = new Set(["general", "profile-photos"]);
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

function detectImageMagicBytes(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";

  const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buffer.slice(0, 8).equals(pngSignature)) return "image/png";

  if (buffer.slice(0, 4).toString("ascii") === "RIFF" && buffer.slice(8, 12).toString("ascii") === "WEBP") {
    return "image/webp";
  }

  return null;
}

async function parseMultipartFormData(req: NextRequest): Promise<FormData> {
  const contentType = req.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    throw new Error("INVALID_MULTIPART_CONTENT_TYPE");
  }

  // Always rebuild the multipart request from its raw body. Some browsers/proxies
  // can deliver a malformed or empty boundary parameter even though the payload
  // itself contains a valid boundary. Calling req.formData() directly in that case
  // throws "no boundary found" before we get a chance to recover.
  const body = await req.arrayBuffer();
  const bodyBuffer = Buffer.from(body);

  const headerBoundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  let boundary = String(headerBoundaryMatch?.[1] || headerBoundaryMatch?.[2] || "").trim();

  if (!boundary) {
    const firstLineEnd = bodyBuffer.indexOf(Buffer.from("\r\n"));
    if (firstLineEnd <= 2) throw new Error("MULTIPART_BOUNDARY_NOT_FOUND");

    const firstLine = bodyBuffer.subarray(0, firstLineEnd).toString("utf8");
    if (!firstLine.startsWith("--") || firstLine.length > 200) {
      throw new Error("MULTIPART_BOUNDARY_NOT_FOUND");
    }
    boundary = firstLine.slice(2);
  }

  if (!/^[0-9A-Za-z'()+_,\-.\/:=?]{1,180}$/.test(boundary)) {
    throw new Error("INVALID_MULTIPART_BOUNDARY");
  }

  const headers = new Headers(req.headers);
  headers.set("content-type", `multipart/form-data; boundary=${boundary}`);
  return new Request(req.url, { method: "POST", headers, body }).formData();
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const userId = session.user.id;
  let bucketName = "general";

  try {
    const ip = getClientIp(req, `upload:${userId}`);
    const limiter = await rateLimit("upload", `${userId}:${ip}`, { limit: 20, windowMs: 60_000 * 15 });
    if (!limiter.allowed) return NextResponse.json({ error: "Demasiadas cargas. Intenta más tarde." }, { status: 429 });

    const rawProfileUpload = req.headers.get("x-prerescate-upload") === "raw-profile-photo";

    let type = "";
    let targetProfileId = "";
    let fileType = "";
    let fileSize = 0;
    let buffer: Buffer;

    if (rawProfileUpload) {
      type = "profile";
      bucketName = "profile-photos";
      targetProfileId = String(req.headers.get("x-profile-id") || "").trim();
      fileType = String(req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      buffer = Buffer.from(await req.arrayBuffer());
      fileSize = buffer.length;
    } else {
      const formData = await parseMultipartFormData(req);
      const file = formData.get("file");
      type = String(formData.get("type") || "");
      bucketName = type === "profile" ? "profile-photos" : String(formData.get("bucket") || "general");
      targetProfileId = String(formData.get("profileId") || "").trim();

      if (!(file instanceof File) || file.size <= 0) {
        return NextResponse.json({ error: "No se proporcionó ningún archivo" }, { status: 400 });
      }

      fileType = file.type;
      fileSize = file.size;
      buffer = Buffer.from(await file.arrayBuffer());
    }

    if (fileSize <= 0) return NextResponse.json({ error: "No se proporcionó ningún archivo" }, { status: 400 });
    if (!ALLOWED_BUCKETS.has(bucketName)) return NextResponse.json({ error: "Destino de carga inválido" }, { status: 400 });
    if (!ALLOWED_IMAGE_TYPES.has(fileType)) return NextResponse.json({ error: "Solo se permiten imágenes JPG, PNG o WebP" }, { status: 400 });
    if (fileSize > MAX_UPLOAD_BYTES) return NextResponse.json({ error: "El archivo supera el límite de 5MB" }, { status: 400 });

    const detectedMime = detectImageMagicBytes(buffer);
    if (!detectedMime || detectedMime !== fileType) {
      return NextResponse.json({ error: "El contenido no corresponde a una imagen permitida" }, { status: 400 });
    }

    if (type === "profile") {
      return await persistProfilePhoto(userId, targetProfileId, buffer);
    }

    // The public bucket is for commercial media, not arbitrary personal files.
    // Corporate owners retain the explicit logo-upload flow.
    if (bucketName === "general") {
      const auth = await requireFreshSession();
      if (!auth.authorized) return auth.response;
      const current = auth.current;
      if (current.id !== userId) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
      const generalAdmin = current.isAdmin && GENERAL_ADMIN_ROLES.includes(current.adminRole || "admin");
      if (generalAdmin) {
        if (requiresAdminMfa(current.isAdmin, current.mfaEnabled)) {
          return NextResponse.json({ error: "MFA administrativo requerido", code: "ADMIN_MFA_REQUIRED" }, { status: 403 });
        }
      } else {
        if (type !== "logo" || current.role !== "owner" || !current.accountId) {
          return NextResponse.json({ error: "Destino de carga no autorizado" }, { status: 403 });
        }
        const organization = await prisma.organization.findFirst({
          where: { accountId: current.accountId },
          select: { id: true },
        });
        if (!organization) return NextResponse.json({ error: "Destino de carga no autorizado" }, { status: 403 });
      }
    }

    const publicUrl = await optimizeAndUploadImage(buffer, bucketName, `${userId}/${Date.now()}`, { width: 800, quality: 75 });

    const url = publicUrl.includes("?") ? `${publicUrl}&_t=${Date.now()}` : `${publicUrl}?_t=${Date.now()}`;
    return NextResponse.json({ url });
  } catch (error) {
    console.error("UPLOAD_HANDLER_ERROR", error);
    const message = error instanceof Error ? error.message : "";
    if (["INVALID_MULTIPART_CONTENT_TYPE", "MULTIPART_BOUNDARY_NOT_FOUND", "INVALID_MULTIPART_BOUNDARY"].includes(message)) {
      return NextResponse.json({ error: "Solicitud de archivo inválida. Recarga la página e intenta nuevamente." }, { status: 400 });
    }
    return NextResponse.json({ error: "No se pudo procesar la imagen" }, { status: 500 });
  }
}
