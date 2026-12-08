"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

const KEY = "prerescue_cookie_preferences";
const VERSION = "1.1";

export default function PublicCookieNotice() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "null");
      setOpen(!(saved?.version === VERSION && saved.necessary === true && saved.analytics === false));
    } catch {
      setOpen(true);
    }
  }, []);

  function acknowledge() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ version: VERSION, necessary: true, analytics: false, timestamp: Date.now() }));
    } catch {
      // The notice is dismissible even when browser storage is unavailable.
    }
    setOpen(false);
  }

  return (
    <div className="mt-6 border-t border-white/10 pt-4">
      {open && (
        <section aria-label="Consentimiento de cookies" className="mb-3 rounded-xl border border-slate-500 bg-[#0c1630] p-4">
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
      <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)} className="min-h-[44px] min-w-[44px] rounded-lg px-2 py-2 text-sm text-slate-200 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Preferencias de cookies</button>
    </div>
  );
}
