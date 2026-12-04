import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ActionButton } from "@/components/ui/action-button";

describe("ActionButton design contract", () => {
  it("uses a native non-submit button by default with keyboard focus and touch size", () => {
    const html = renderToStaticMarkup(createElement(ActionButton, null, "Reclamar"));
    expect(html).toContain('type="button"');
    expect(html).toContain("focus-visible:outline-2");
    expect(html).toContain("min-h-11");
    expect(html).toContain("Reclamar");
    expect(html).not.toContain('disabled=""');
  });

  it("disables pending actions and exposes their busy state", () => {
    const html = renderToStaticMarkup(createElement(ActionButton, { busy: true }, "Procesando"));
    expect(html).toContain('disabled=""');
    expect(html).toContain('aria-busy="true"');
  });

  it("retains explicit disabled state and accessible labels", () => {
    const html = renderToStaticMarkup(createElement(ActionButton, { disabled: true, tone: "reward", "aria-label": "Asignar crédito" }));
    expect(html).toContain('disabled=""');
    expect(html).toContain('aria-label="Asignar crédito"');
    expect(html).toContain("bg-violet-700");
  });
});
