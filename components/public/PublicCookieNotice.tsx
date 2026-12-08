"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

const KEY = "prerescue_cookie_preferences";
const VERSION = "1.1";

export default function PublicCookieNotice() {
  // Render the necessary-only notice on the server too; never depend on storage to show it.
  const [open, setOpen] = useState(true);
  const [ready, setReady] = useState(false);
  const preferencesButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "null");
      setOpen(!(saved?.version === VERSION && saved.necessary === true && saved.analytics === false));
    } catch {
      setOpen(true);
    } finally {
      setReady(true);
    }
  }, []);

  function acknowledge() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ version: VERSION, necessary: true, analytics: false, timestamp: Date.now() }));
    } catch {
      // The notice is dismissible even when browser storage is unavailable.
    }
    setOpen(false);
    preferencesButton.current?.focus();
  }

  return (
    <div data-cookie-notice-ready={ready ? "true" : "false"} className="mt-6 border-t border-white/10 pt-4">
      {open && (
        <section id="public-cookie-notice" role="region" aria-label="Consentimiento de cookies" className="mb-3 rounded-xl border border-slate-500 bg-[#0c1630] p-4">
          <h2 className="font-bold text-white">Cookies y privacidad</h2>
          <p className="mt-2 text-sm leading-6 text-slate-300">
            Usamos almacenamiento necesario para el funcionamiento y la seguridad. La analítica opcional está desactivada.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" onClick={acknowledge} className="min-h-[44px] min-w-[44px] rounded-lg bg-[#da1a21] px-4 py-2 text-sm font-bold text-white hover:bg-[#b3131a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Solo necesarias</button>
            <Link href="/legal/cookies" className="flex min-h-[44px] min-w-[44px] items-center rounded-lg px-3 text-sm font-semibold text-slate-200 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Política de cookies</Link>
          </div>
        </section>
      )}
      <button ref={preferencesButton} type="button" aria-expanded={open} aria-controls={open ? "public-cookie-notice" : undefined} onClick={() => setOpen(value => !value)} className="min-h-[44px] min-w-[44px] rounded-lg px-2 py-2 text-sm text-slate-200 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Preferencias de cookies</button>
    </div>
  );
}
