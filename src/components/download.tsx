"use client";
import { useState } from "react";
import { Download } from "lucide-react";
import { ErrorNote } from "./ui";

/** A link to a server-generated file. It checks the response first, so a refusal shows as a message, not a broken file. */
export function DownloadLink({ href, label, fallbackName }: { href: string; label: string; fallbackName: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  async function save(e: React.MouseEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setDone("");
    try {
      const res = await fetch(href, { cache: "no-store" });
      if (res.status === 401) return window.location.assign("/login");
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error?.message ?? "The file could not be prepared. Try again.");
      const name = /filename="?([^";]+)"?/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? fallbackName;
      const url = URL.createObjectURL(await res.blob());
      Object.assign(document.createElement("a"), { href: url, download: name }).click();
      URL.revokeObjectURL(url);
      setDone(`Downloaded ${name}.`);
    } catch (err) {
      setError(err instanceof TypeError ? "Could not reach SlotSync. Check your connection and try again." : (err as Error).message);
    }
    setBusy(false);
  }

  return (
    <div className="space-y-2">
      <a href={href} onClick={save} aria-busy={busy} className="btn btn-ghost"><Download size={16} aria-hidden /> {busy ? "Preparing…" : label}</a>
      <p role="status" className={done ? "text-sm font-medium text-ready" : "sr-only"}>{done}</p>
      {error && <ErrorNote message={error} />}
    </div>
  );
}
