import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DashboardMetric, DashboardAttention } from "@/components/ui/dashboard-metric";

const icon = () => createElement("svg", { "aria-hidden": true });
const metric = { label: "Chips disponibles", value: 0, icon };

describe("dashboard semantic metrics", () => {
  it("renders zero as a real metric without suggesting a system health check", () => {
    const html = renderToStaticMarkup(createElement(DashboardMetric, metric));
    expect(html).toContain("Chips disponibles");
    expect(html).toContain(">0</span>");
    expect(html).not.toContain("Todo al día");
    expect(html).not.toContain("button");
  });
  it("uses one native keyboard-accessible action and explicitly warns for zero inventory", () => {
    const html = renderToStaticMarkup(createElement(DashboardAttention, { ...metric, attention: true, warningLabel: "Sin existencias", actionLabel: "Ir a Inventario", onClick: () => {} }));
    expect(html.match(/<button\b/g)).toHaveLength(1);
    expect(html).toContain('type="button"');
    expect(html).toContain("focus-visible:outline-2");
    expect(html).toContain("Sin existencias");
    expect(html).toContain("Ir a Inventario");
  });
  it("does not present an ordinary positive count as an alert", () => {
    const html = renderToStaticMarkup(createElement(DashboardAttention, { ...metric, value: 4, actionLabel: "Ir a Inventario", onClick: () => {} }));
    expect(html).not.toContain("Requiere atención");
    expect(html).not.toContain("Sin existencias");
  });
});
