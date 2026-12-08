import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ManualWhatsAppLink } from "@/app/(public)/e/[shortCode]/_components/ManualWhatsAppLink";
import { buildManualRescueWhatsAppUrl } from "@/lib/public-access/manual-whatsapp";

describe("Manual WhatsApp link before hydration", () => {
  it("renders only the existing privacy-minimal URL and protects the opener", () => {
    const html = renderToStaticMarkup(createElement(ManualWhatsAppLink, { phone: "6000-0000", children: "WhatsApp" }));
    expect(html).toContain('href="' + buildManualRescueWhatsAppUrl("6000-0000") + '"');
    expect(html).toContain('data-manual-contact="whatsapp"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toContain("/e/");
    expect(html).not.toContain("maps");
  });
  it.each(["", "123", "invalid", null])("does not render invalid contact %s", (phone) => {
    expect(renderToStaticMarkup(createElement(ManualWhatsAppLink, { phone, children: "WhatsApp" }))).toBe("");
  });
});
