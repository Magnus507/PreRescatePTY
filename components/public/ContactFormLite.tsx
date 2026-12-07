"use client";

import { useRef, useState } from "react";
import { normalizeWhatsAppPhone } from "@/lib/support/whatsapp";
import { ActionButton } from "@/components/ui/action-button";

type Status =
  | { type: "idle"; message: "" }
  | { type: "success" | "error"; message: string };

export default function ContactFormLite() {
  const [form, setForm] = useState({
    name: "",
    email: "",
    whatsappPhone: "",
    message: "",
  });
  const [sending, setSending] = useState(false);
  const inFlight = useRef(false);
  const [status, setStatus] = useState<Status>({ type: "idle", message: "" });

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    if (!form.name.trim() || !form.message.trim() || !normalizeWhatsAppPhone(form.whatsappPhone)) {
      setStatus({ type: "error", message: "Completa tu nombre, mensaje y un número de WhatsApp válido." });
      return;
    }

    inFlight.current = true;
    setSending(true);
    setStatus({ type: "idle", message: "" });

    try {
      const response = await fetch("/api/contacts/public", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok || data.success !== true) {
        setStatus({
          type: "error",
          message: typeof data.error === "string" ? data.error : "No pudimos confirmar la recepción del mensaje. Verifica antes de volver a enviarlo.",
        });
        return;
      }

      setForm({ name: "", email: "", whatsappPhone: "", message: "" });
      setStatus({
        type: "success",
        message: data.message || "Mensaje enviado. Te responderemos por los canales disponibles.",
      });
    } catch {
      setStatus({
        type: "error",
        message: "No pudimos confirmar si el servidor recibió tu mensaje. Evita enviarlo repetidamente.",
      });
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  return (
    <form onSubmit={submit} aria-label="Formulario de contacto" aria-busy={sending || undefined} className="rounded-[1.5rem] border border-slate-200 bg-white p-5 sm:p-7">
      <p className="mb-4 text-sm leading-6 text-slate-600">Todos los campos son obligatorios. No incluyas contraseñas, códigos de activación ni información médica sensible.</p>
      <fieldset disabled={sending} className="grid min-w-0 gap-4 sm:grid-cols-2">
        <label className="grid gap-1.5 text-sm font-bold text-slate-700">
          <span id="contact-name-label">Nombre</span>
          <input
            id="contact-name"
            aria-labelledby="contact-name-label"
            required
            maxLength={200}
            autoComplete="name"
            value={form.name}
            onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
            className="min-h-12 rounded-xl border border-slate-500 bg-white px-4 placeholder:text-slate-500 font-normal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            placeholder="Tu nombre"
          />
        </label>

        <label className="grid gap-1.5 text-sm font-bold text-slate-700">
          <span id="contact-email-label">Correo</span>
          <input
            id="contact-email"
            aria-labelledby="contact-email-label"
            required
            type="email"
            maxLength={320}
            autoComplete="email"
            value={form.email}
            onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))}
            className="min-h-12 rounded-xl border border-slate-500 bg-white px-4 placeholder:text-slate-500 font-normal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            placeholder="nombre@ejemplo.com"
          />
        </label>

        <label className="grid gap-1.5 text-sm font-bold text-slate-700 sm:col-span-2">
          <span id="contact-whatsapp-label">WhatsApp</span>
          <input
            required
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            id="contact-whatsapp"
            aria-labelledby="contact-whatsapp-label"
            aria-describedby="contact-phone-help"
            value={form.whatsappPhone}
            onChange={(event) =>
              setForm((current) => ({ ...current, whatsappPhone: event.target.value }))
            }
            className="min-h-12 rounded-xl border border-slate-500 bg-white px-4 placeholder:text-slate-500 font-normal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            placeholder="+507 6000-0000"
          />
          <span id="contact-phone-help" className="text-xs font-normal text-slate-600">Ocho dígitos en Panamá o número internacional con código de país.</span>
        </label>

        <label className="grid gap-1.5 text-sm font-bold text-slate-700 sm:col-span-2">
          <span id="contact-message-label">Mensaje</span>
          <textarea
            id="contact-message"
            aria-labelledby="contact-message-label"
            required
            rows={6}
            maxLength={5000}
            value={form.message}
            onChange={(event) => setForm((current) => ({ ...current, message: event.target.value }))}
            className="rounded-xl border border-slate-500 bg-white px-4 placeholder:text-slate-500 py-3 font-normal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
            placeholder="Cuéntanos cómo podemos ayudarte"
          />
        </label>
      </fieldset>

      {status.type !== "idle" ? (
        <p
          role={status.type === "error" ? "alert" : "status"}
          className={`mt-4 rounded-xl px-4 py-3 text-sm font-semibold ${
            status.type === "success"
              ? "bg-emerald-50 text-emerald-800"
              : "bg-rose-50 text-rose-800"
          }`}
        >
          {status.message}
        </p>
      ) : null}

      <ActionButton type="submit" busy={sending} className="mt-5 min-h-12 w-full">
        {sending ? "Enviando…" : "Enviar mensaje"}
      </ActionButton>
    </form>
  );
}
