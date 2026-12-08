import { createElement, type ReactNode } from "react";
import { buildManualRescueWhatsAppUrl } from "@/lib/public-access/manual-whatsapp";

// Build only the privacy-minimal manual message, before any HTML is emitted.
// Never expose location, profile names, chip codes or medical data in a link.
export function ManualWhatsAppLink({ phone, className, children }: {
  phone: string | null | undefined;
  className?: string;
  children?: ReactNode;
}) {
  const href = buildManualRescueWhatsAppUrl(phone);
  if (!href) return null;
  return createElement("a", {
    href,
    target: "_blank",
    rel: "noopener noreferrer",
    "data-manual-contact": "whatsapp",
    className,
  }, children);
}
