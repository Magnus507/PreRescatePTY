import { test, expect } from "@playwright/test";

test("public contact validates required fields, prevents duplicate submits and preserves failed messages", async ({ page }) => {
  await page.goto("/contacto");
  const consent = page.getByRole("region", { name: /Consentimiento de cookies/i });
  if (await consent.isVisible().catch(() => false)) {
    await consent.getByRole("button", { name: /Solo necesarias/i }).click();
    await expect(consent).toBeHidden();
  }
  const form = page.getByRole("form", { name: "Formulario de contacto" });
  const name = form.getByLabel("Nombre", { exact: true });
  const email = form.getByLabel("Correo", { exact: true });
  const phone = form.getByLabel("WhatsApp", { exact: true });
  const message = form.getByLabel("Mensaje", { exact: true });
  const submit = form.getByRole("button", { name: "Enviar mensaje", exact: true });
  await expect(phone).toHaveAttribute("required", "");
  await name.fill("Synthetic browser test");
  await email.fill("contact@example.test");
  await phone.fill("60000000");
  await message.fill("Synthetic message; do not send.");
  let posts = 0;
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  // Test only client behavior: no message is persisted or sent.
  await page.route("**/api/contacts/public", async route => {
    posts++;
    if (posts === 1) {
      await hold;
      await route.fulfill({ status: 503, json: { error: "Fallo de prueba" } });
    } else {
      await route.fulfill({ status: 200, json: { success: true, message: "Mensaje recibido de prueba." } });
    }
  });
  try {
    await submit.evaluate(button => { button.click(); button.click(); });
    await expect.poll(() => posts).toBe(1);
    await expect(name).toBeDisabled();
    await expect(form.getByRole("button", { name: "Enviando…", exact: true })).toBeDisabled();
  } finally { release(); }
  await expect(form.getByRole("alert")).toHaveText("Fallo de prueba");
  await expect(message).toHaveValue("Synthetic message; do not send.");
  await submit.click();
  await expect(form.getByRole("status")).toHaveText("Mensaje recibido de prueba.");
  await expect(message).toHaveValue("");
  expect(posts).toBe(2);
});
