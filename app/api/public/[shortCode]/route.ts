import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { ConfigRepository } from "@/domains/shared/repositories/config.repository";
import { decrypt } from "@/lib/encryption";
import { rateLimit } from "@/lib/rateLimit";
import { getClientIp } from "@/lib/request-ip";
import { getManagedProfilePhotoPath } from "@/lib/public-access/profile-photo";
import { resolvePublicProfileByChipShortCode } from "@/lib/public-access/resolve-public-profile-by-chip";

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

function parseEncryptedModule(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  const decrypted = decrypt(raw);
  if (!decrypted.trim()) return null;
  try {
    const parsed = JSON.parse(decrypted) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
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
  try {
    const paramsAwaited = await params;
    const shortCode = paramsAwaited.shortCode.toUpperCase().trim();

    const ip = getClientIp(req, "public-profile-view");
    const rl = await rateLimit("profile_view", `${ip}:${shortCode}`, {
      limit: 30,
      windowMs: 60_000,
      productionFailureMode: "memory",
    });
    if (!rl.allowed) {
      return publicJson(
        req,
        { error: "Demasiadas solicitudes. Intenta más tarde." },
        {
          status: 429,
          headers: { "Retry-After": String(Math.ceil((rl.resetAt - Date.now()) / 1000)) },
        }
      );
    }

    // ----- FAST TRACK FOR DEMO PROFILES -----
    const DEMO_SHORT_CODE = "DEMO-ADMIN-VIP";
    const isDemoCode = shortCode === DEMO_SHORT_CODE;
    if (isDemoCode) {
      const demoProfile = {
        firstName: "Carlos",
        lastName: "Rodriguez",
        displayName: "Carlos R. (VIP Admin)",
        sex: "M",
        age: 38,
        bloodType: "O+",
        allergies: "PENICILINA (CRÍTICO), Nueces",
        chronicConditions: "Hipertensión controlada",
        medications: "Lisinopril 10mg",
        photoUrl: "https://fikidmfquaxhlayxctsa.supabase.co/storage/v1/object/public/profile-photos/demo-admin.png",
        isVerifiedAdmin: false,
        isDemo: true,
        emergencyContacts: [
          { fullName: "María de Rodriguez", relationship: "Esposa", phone: "+507 6612-3456" },
          { fullName: "Dr. Mendoza (Cardiólogo)", relationship: "Médico Cabecera", phone: "+507 6677-8899" }
        ],
      };
      return publicJson(req, { profile: demoProfile });
    }

    const resolution = await resolvePublicProfileByChipShortCode(shortCode);
    if (!resolution.ok) {
      const responseMap: Record<string, { status: number; body: Record<string, string> }> = {
        chip_not_found: { status: 404, body: { error: "Código no encontrado en el sistema.", status: "not_found" } },
        chip_not_active: { status: 403, body: { error: "Chip aún no activo", status: "inactive" } },
        chip_unassigned: { status: 409, body: { error: "Chip sin perfil asignado", status: "unassigned" } },
        profile_not_found: { status: 404, body: { error: "Perfil no encontrado", status: "not_found" } },
        profile_not_public: { status: 403, body: { error: "Perfil desactivado temporalmente", status: "hidden" } },
        unsupported_context: { status: 400, body: { error: "Contexto no soportado", status: "unsupported_context" } },
      };
      const mapped = responseMap[resolution.reason];
      return publicJson(req, mapped.body, { status: mapped.status });
    }

    const { profile } = resolution;

    // Public rescue access is governed only by the physical chip lifecycle and
    // profile visibility in resolvePublicProfileByChipShortCode(). Commercial
    // package duration, historical serviceEndDate values, billing state and
    // corporate entitlement state must never suppress an already-active rescue
    // profile. Entitlements are enforced when a chip is purchased/activated.
    type OrgMemberMinimal = {
      organization?: { legalName?: string | null; displayName?: string | null } | null;
      location?: { name?: string; address?: string | null; city?: string | null } | null;
      departmentRel?: { name?: string } | null;
      corporateStatus?: string | null;
    } | null;

    let orgMember: OrgMemberMinimal = profile.organizationMembers?.[0] || null;

    // Corporate organization metadata is best-effort enrichment only. A stale
    // or removed organization relationship must not hide rescue information.
    if (profile.profileType === "corporate") {
      const corporateMember = await prisma.organizationMember.findFirst({
        where: { corporateProfileId: profile.id },
        select: {
          corporateStatus: true,
          organization: { select: { displayName: true, legalName: true } },
          location: {
            select: { name: true, address: true, city: true },
          },
          departmentRel: { select: { name: true } },
        },
      });

      if (corporateMember) {
        orgMember = {
          organization: corporateMember.organization ?? null,
          location: corporateMember.location ?? null,
          departmentRel: corporateMember.departmentRel ?? null,
          corporateStatus: corporateMember.corporateStatus ?? null,
        };
      } else {
        orgMember = null;
      }
    }

    // Decrypt sensitive fields
    const decryptedAllergies = decrypt(profile.allergies || "");
    const decryptedConditions = decrypt(profile.chronicConditions || "");
    const decryptedBloodType = profile.bloodType === "Pendiente"
      ? "Pendiente"
      : decrypt(profile.bloodType || "");
    const decryptedInsuranceProvider = decrypt(profile.insuranceProvider || "");
    const decryptedPreferredHospital = decrypt(profile.preferredHospital || "");
    const decryptedPrimaryDoctorName = decrypt(profile.primaryDoctorName || "");
    const decryptedPrimaryDoctorPhone = decrypt(profile.primaryDoctorPhone || "");
    const decryptedAdditionalNotes = decrypt(profile.additionalNotes || "");

    // Helper to calculate age
    const calculateAge = (birthDate: Date | null) => {
      if (!birthDate) return null;
      const today = new Date();
      let age = today.getFullYear() - birthDate.getFullYear();
      const m = today.getMonth() - birthDate.getMonth();
      if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
        age--;
      }
      return age;
    };

    // Check if this is the Verified Admin Demo
    const demoShortCode = await ConfigRepository.get("demo_profile_shortcode");
    const isDemo = demoShortCode === shortCode || shortCode === "DEMO-ADMIN-VIP";

    // Calculate isMinor from birthDate (never stored in DB)
    const calculatedAge = calculateAge(profile.birthDate);
    const isMinor = calculatedAge !== null && calculatedAge < 18;

    // Decrypt v2 fields
    const decryptedCommunicationAssistance = decrypt(profile.communicationAssistance || "");
    const decryptedSafeReturnInstructions = decrypt(profile.safeReturnInstructions || "");
    const decryptedSafeReturnLocationName = decrypt(profile.safeReturnLocationName || "");
    const decryptedSafeReturnAddress = decrypt(profile.safeReturnAddress || "");
    const decryptedSafeReturnContactName = decrypt(profile.safeReturnContactName || "");
    const decryptedSafeReturnContactPhone = decrypt(profile.safeReturnContactPhone || "");

    const minorModule = profile.minorModuleEnabled ? parseEncryptedModule(profile.minorModuleData) : null;
    const elderModule = profile.elderModuleEnabled ? parseEncryptedModule(profile.elderModuleData) : null;
    const specialNeedsModule = profile.specialNeedsModuleEnabled ? parseEncryptedModule(profile.specialNeedsModuleData) : null;
    const petModule = profile.petModuleEnabled ? parseEncryptedModule(profile.petModuleData) : null;
    const safeReturnModule = profile.safeReturnModuleEnabled ? parseEncryptedModule(profile.safeReturnModuleData) : null;
    const workModule = profile.workModuleEnabled ? parseEncryptedModule(profile.workModuleData) : null;
    const isSafeReturnItemProfile = Boolean(safeReturnModule);

    // Build public-safe response (NO email, NO birthdate, NO internal IDs)
    const publicProfile = {
      firstName: profile.firstName,
      lastName: profile.lastName,
      displayName: profile.displayNamePublic || `${profile.firstName} ${profile.lastName.charAt(0)}.`,
      sex: profile.sex || "No reportado",
      age: calculatedAge,
      isMinor, // Always computed, never stored
      profileType: profile.profileType,
      bloodType: isSafeReturnItemProfile ? "No aplica" : decryptedBloodType,
      allergies: isSafeReturnItemProfile ? "No aplica" : (decryptedAllergies || "No reportadas"),
      chronicConditions: isSafeReturnItemProfile ? "No aplica" : (decryptedConditions || "No reportadas"),
      medications: isSafeReturnItemProfile ? "No aplica" : (decrypt(profile.medications || "") || "No reportados"),
      photoUrl: getManagedProfilePhotoPath(profile.photoUrl)
        ? `/api/public/${encodeURIComponent(shortCode)}/photo`
        : profile.photoUrl || null,
      isVerifiedAdmin: isDemo,

      // Public-safe organization context. Internal protocols, employee IDs,
      // occupational risks and corporate response buttons are intentionally
      // not exposed from the public emergency profile.
      organization: orgMember && profile.profileType === "corporate" ? {
        name: orgMember.organization?.legalName || null,
        location: orgMember.location
          ? `${orgMember.location.name}${orgMember.location.city ? `, ${orgMember.location.city}` : ""}`
          : null,
        department: orgMember.departmentRel?.name || null,
      } : null,

      emergencyContacts: profile.contacts.map((pc: { contact: { fullName: string; phone: string }; relationship: string }) => ({
        fullName: pc.contact.fullName,
        relationship: pc.relationship,
        phone: pc.contact.phone,
      })),

      publicMedicalExtras: isSafeReturnItemProfile ? {
        insuranceProvider: null,
        preferredHospital: null,
        primaryDoctorName: null,
        primaryDoctorPhone: null,
        emergencyInstructions: null,
      } : {
        insuranceProvider: profile.showInsuranceProviderPublic ? (decryptedInsuranceProvider || null) : null,
        preferredHospital: profile.showPreferredHospitalPublic ? (decryptedPreferredHospital || null) : null,
        primaryDoctorName: profile.showPrimaryDoctorPublic ? (decryptedPrimaryDoctorName || null) : null,
        primaryDoctorPhone: profile.showPrimaryDoctorPhonePublic ? (decryptedPrimaryDoctorPhone || null) : null,
        emergencyInstructions: profile.showAdditionalNotesPublic ? (decryptedAdditionalNotes || null) : null,
      },

      ...(profile.profileType !== "corporate" && {
        contextModules: {
          minor: minorModule,
          elder: elderModule,
          specialNeeds: specialNeedsModule,
          pet: petModule,
          safeReturnItem: safeReturnModule,
          work: workModule,
        },
      }),

      // v2 — Vulnerability status (only shown based on privacy toggles)
      // Corporate profiles are excluded from these fields
      ...(profile.profileType !== "corporate" && {
        vulnerabilityStatus: !isSafeReturnItemProfile && profile.showVulnerabilityStatusPublic ? {
          hasCognitiveImpairment: profile.hasCognitiveImpairment,
          hasWanderingRisk: profile.hasWanderingRisk,
          isNonVerbal: profile.showCommunicationStatusPublic ? profile.isNonVerbal : null,
          communicationAssistance: profile.showCommunicationStatusPublic ? (decryptedCommunicationAssistance || null) : null,
        } : null,
        safeReturn: !isSafeReturnItemProfile && profile.showSafeReturnPublic ? {
          instructions: decryptedSafeReturnInstructions || null,
          ...(profile.showSafeReturnLocationPublic ? {
            locationName: decryptedSafeReturnLocationName || null,
            address: decryptedSafeReturnAddress || null,
            lat: profile.safeReturnLat,
            lng: profile.safeReturnLng,
            contactName: decryptedSafeReturnContactName || null,
            contactPhone: decryptedSafeReturnContactPhone || null,
          } : {}),
        } : null,
      }),
    };

    return publicJson(req, { profile: publicProfile });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.error("Public profile error:", errorMessage);
    return publicJson(
      req,
      { error: "Error interno" },
      { status: 500 }
    );
  }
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
