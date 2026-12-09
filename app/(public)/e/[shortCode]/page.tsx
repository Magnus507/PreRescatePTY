import type { Metadata } from "next";
import { headers } from "next/headers";
import { getClientIp } from "@/lib/request-ip";
import { loadPublicEmergencyProfile } from "@/lib/public-access/load-public-emergency-profile";

export const dynamic = "force-dynamic";
export const revalidate = 0;
import EmergencyProfileClient from "./client";
import ManualContactHardening from "./_components/ManualContactHardening";

export const metadata: Metadata = {
  title: "PreRescatePTY — Perfil de emergencia",
  description:
    "Perfil público de emergencia de PreRescatePTY para identificación y contacto manual.",
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    title: "PreRescatePTY — Perfil de emergencia",
    description:
      "Perfil público de emergencia de PreRescatePTY para identificación y contacto manual.",
    type: "website",
    locale: "es_PA",
  },
  twitter: {
    card: "summary",
    title: "PreRescatePTY — Perfil de emergencia",
    description:
      "Perfil público de emergencia de PreRescatePTY para identificación y contacto manual.",
  },
};

export default async function EmergencyProfilePage({ params, searchParams }: {
  params: Promise<{ shortCode: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ shortCode }, query, requestHeaders] = await Promise.all([params, searchParams, headers()]);
  const normalizedSource = query.source === "nfc" ? "nfc" : "qr";
  const initialView = query.view === "citizen" || query.view === "paramedic" ? query.view : "unknown";
  const isCanonicalDemo = shortCode === "DEMO-ADMIN-VIP" && query.demo === "true";
  const result = await loadPublicEmergencyProfile(shortCode, getClientIp({
    headers: Object.fromEntries(requestHeaders.entries()),
  }, "public-profile-view"));
  const scanTime = new Date().toLocaleString("es-PA", {
    timeZone: "America/Panama", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "short",
  });

  return (
    <div data-manual-contact-only>
      <ManualContactHardening />
      <EmergencyProfileClient
        key={`${shortCode}:${normalizedSource}:${initialView}:${isCanonicalDemo}`}
        shortCode={shortCode}
        normalizedSource={normalizedSource}
        profile={result.profile}
        isUnactivated={result.errorBody?.status === "inactive"}
        unavailable={result.status === 429 || result.status >= 500}
        initialView={initialView}
        isCanonicalDemo={isCanonicalDemo}
        scanTime={scanTime}
      />
    </div>
  );
}
