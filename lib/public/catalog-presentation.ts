const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/** Presentation only. Never infer a zero price from missing or invalid data. */
export function formatPublishedPrice(value: unknown): string | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && !/^\d+(?:\.\d{1,2})?$/.test(value.trim())) return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return money.format(amount);
}

export async function readPublishedCatalog<T>(load: () => Promise<T[]>): Promise<
  { status: "ready"; products: T[] } | { status: "unavailable"; products: [] }
> {
  try {
    const products = await load();
    if (!Array.isArray(products)) return { status: "unavailable", products: [] };
    return { status: "ready", products };
  } catch {
    return { status: "unavailable", products: [] };
  }
}
