"use client";
import { useEffect, useState } from "react";
import { Intro } from "@/components/intro";
import { Wordmark } from "@/components/shell";
import { ErrorNote, errorText } from "@/components/ui";
import { api } from "@/lib/api-client";

const DEMO_PASSWORD = "SlotSync@123"; // published demo credential from the seed
const DEMOS = [
  { email: "asha@slotsync.test", who: "Asha Menon", role: "Customer, two vehicles" },
  { email: "rohan@slotsync.test", who: "Rohan Das", role: "Customer, one vehicle" },
  { email: "manager@slotsync.test", who: "Neha Kulkarni", role: "Service centre manager" },
];

const GOOGLE_ERRORS: Record<string, string> = {
  no_account: "No SlotSync account uses that Google email address.",
  failed: "Google sign-in did not complete. Try again.",
  unavailable: "Google sign-in is not available.",
};

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [google, setGoogle] = useState(false);

  useEffect(() => {
    api.googleStatus().then((s) => setGoogle(s.enabled)).catch(() => null);
    const outcome = new URLSearchParams(window.location.search).get("google");
    if (outcome) setError(GOOGLE_ERRORS[outcome] ?? GOOGLE_ERRORS.failed);
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const user = await api.login({ email, password });
      window.location.assign(user.role === "MANAGER" ? "/manager" : "/dashboard");
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <main suppressHydrationWarning className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <section className="on-ink flex flex-col justify-between gap-8 bg-ink px-6 py-8 text-panel sm:px-12 lg:py-12">
        <div data-intro-logo suppressHydrationWarning className="self-start"><Wordmark /></div>
        <div className="intro-rise">
          <h1 className="max-w-lg font-display text-5xl font-bold uppercase leading-[0.95] sm:text-7xl">
            Your bay is <span className="text-lime">booked.</span> Not your whole day.
          </h1>
          <p className="mt-5 max-w-md text-panel/75">Pick a real open slot, see the price and finish time up front, and follow your car until it is ready.</p>
        </div>
        <p className="intro-rise hidden text-sm text-panel/60 lg:block">Open daily, 9:00 am to 6:00 pm IST · 3 service bays · 4 technicians</p>
      </section>
      <section className="intro-rise mx-auto w-full max-w-md px-6 py-10 lg:self-center">
        <h2 className="font-display text-3xl font-bold uppercase">Sign in</h2>
        <form onSubmit={submit} className="mt-5 space-y-4">
          <label className="block text-sm font-semibold">Email
            <input className="field mt-1 text-base font-normal" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="block text-sm font-semibold">Password
            <input className="field mt-1 text-base font-normal" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          {error && <ErrorNote message={error} />}
          <button className="btn btn-primary w-full" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        </form>
        {google && (
          <>
            {/* A full navigation to the server, not a client-side route. */}
            <a href="/api/auth/google" className="btn btn-ghost mt-3 w-full">Sign in with Google</a>
            <p className="mt-1 text-sm text-ink-2">For accounts already registered with that email.</p>
          </>
        )}
        <h3 className="mt-8 text-sm font-semibold">Demonstration accounts</h3>
        <p className="text-sm text-ink-2">Choose one to fill in the form, then sign in.</p>
        <ul className="mt-2 divide-y divide-rule border-y border-rule">
          {DEMOS.map((d) => (
            <li key={d.email}>
              <button type="button" onClick={() => { setEmail(d.email); setPassword(DEMO_PASSWORD); setError(""); }}
                aria-pressed={email === d.email}
                className="flex min-h-14 w-full cursor-pointer flex-wrap items-center justify-between gap-x-3 px-2 py-2 text-left hover:bg-panel aria-pressed:bg-lime/30">
                <span><span className="block font-semibold">{d.who}</span><span className="text-sm text-ink-2">{d.role}</span></span>
                <span className="text-sm text-ink-2">{d.email}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <Intro />
    </main>
  );
}
