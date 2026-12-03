import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { motion, AnimatePresence } from "framer-motion";
import { useEffect, useState } from "react";
import { ShieldCheck, Bitcoin, ArrowLeft, Fingerprint, ChevronRight } from "lucide-react";
import { PhoneFrame } from "@/components/ustack/PhoneFrame";
import { Logo } from "@/components/ustack/Logo";
import { ErrorNotice } from "@/components/ustack/ErrorNotice";
import { requestOtp, verifyOtp } from "@/lib/api/auth.functions";
import { useAuth } from "@/lib/context/auth-context";
import { clearPendingLogin, readPendingLogin, savePendingLogin } from "@/lib/pending-login";
import { updateOtpInput } from "@/lib/otp-input";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Log in - UStack" },
      { name: "description", content: "Log back in to your UStack account." },
    ],
  }),
  component: Auth,
});

function Auth() {
  const nav = useNavigate();
  const { login } = useAuth();
  const [step, setStep] = useState<"email" | "otp" | "done">("email");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState(["", "", "", "", "", ""]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [restored, setRestored] = useState(false);

  useEffect(() => {
    // Browsers can discard a background tab while the user checks email.
    // Restore only the destination and step, never the emailed code.
    try {
      const pending = readPendingLogin(window.sessionStorage);
      if (pending) {
        setEmail(pending.email);
        setStep("otp");
      }
    } catch { /* Continue normally if browser storage is unavailable. */ }
    setRestored(true);
  }, []);

  const clearRecovery = () => {
    try { clearPendingLogin(window.sessionStorage); } catch { /* Storage disabled. */ }
  };

  const handleSendOtp = async () => {
    if (!email.trim() || loading) return;
    setError(""); setLoading(true);
    try {
      const destination = email.trim();
      // Start the client recovery window before the request, so network delays
      // cannot extend it beyond the server's five-minute code lifetime.
      const requestedAt = Date.now();
      await requestOtp({ data: { email: destination } });
      try { savePendingLogin(window.sessionStorage, destination, requestedAt); } catch { /* Storage disabled. */ }
      setEmail(destination);
      setOtp(["", "", "", "", "", ""]);
      setStep("otp");
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to send code");
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async () => {
    const code = otp.join("");
    if (code.length < 6 || loading) return;
    setError(""); setLoading(true);
    try {
      const res = await verifyOtp({ data: { email, code } });
      clearRecovery();
      login(res.accessToken, res.refreshToken, res.user);
      setStep("done");
      nav({ to: "/app", replace: true });
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Invalid or expired code");
    } finally {
      setLoading(false);
    }
  };

  if (!restored) {
    return <PhoneFrame><div role="status" className="viewport-min-height flex items-center justify-center text-muted-foreground">Restoring sign-in…</div></PhoneFrame>;
  }

  if (step === "done") {
    return (
      <PhoneFrame>
        <div className="viewport-min-height flex flex-col items-center justify-center gap-6 bg-background">
          <motion.div initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 200, damping: 16 }}>
            <div className="w-24 h-24 rounded-full bg-card border border-white/8 flex items-center justify-center" style={{ color: "oklch(0.82 0.17 140)" }}>
              <ShieldCheck className="w-12 h-12" />
            </div>
          </motion.div>
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="text-center">
            <div className="text-2xl font-semibold">Welcome back</div>
            <div className="text-sm text-muted-foreground mt-1">Loading your stack…</div>
          </motion.div>
        </div>
      </PhoneFrame>
    );
  }

  return (
    <PhoneFrame>
        <div className="viewport-height flex flex-col bg-background">
        <div className="auth-page-content flex min-h-0 flex-1 flex-col px-5 sm:px-7 pt-5 sm:pt-7 pb-[max(env(safe-area-inset-bottom),1rem)]">
          <button
            aria-label={step === "otp" ? "Change email address" : "Back"}
            onClick={() => step === "otp" ? (clearRecovery(), setStep("email"), setError(""), setOtp(["","","","","",""])) : nav({ to: "/welcome" })}
            className="w-10 h-10 rounded-full glass flex items-center justify-center self-start"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div className="auth-brand flex items-center gap-3">
            <Logo size={36} showText />
          </div>
          <p className="auth-tagline mt-2 text-xs font-semibold tracking-wide text-primary">
            USTACK. Because Money Matters.
          </p>

          <AnimatePresence mode="wait">
            {step === "email" && (
              <motion.div key="email" initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }} transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }} className="flex min-h-0 flex-1 flex-col">
                <div className="auth-login-intro mt-5">
                  <h1 className="text-[2rem] font-semibold tracking-tight leading-tight">Welcome back</h1>
                  <p className="mt-2 text-muted-foreground text-sm">Log in to your Bitcoin savings vault.</p>
                </div>

                <div className="mt-6 flex flex-col gap-4">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Email address</span>
                    <input
                      autoFocus
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && handleSendOtp()}
                      placeholder="you@example.com"
                      className="bg-card border border-border rounded-2xl px-4 py-4 text-base focus:border-primary focus:outline-none transition"
                    />
                  </label>
                </div>

                <div className="auth-feature-highlights mt-6 grid grid-cols-3 gap-2">
                  {[
                    { icon: ShieldCheck, label: "Safe" },
                    { icon: Bitcoin, label: "Bitcoin only" },
                    { icon: Fingerprint, label: "Secure" },
                  ].map(({ icon: Icon, label }) => (
                    <div key={label} className="glass rounded-2xl p-3 flex flex-col items-center gap-1.5">
                      <Icon className="w-4 h-4 text-[oklch(0.78_0.14_190)]" />
                      <span className="text-[10px] text-muted-foreground text-center leading-tight">{label}</span>
                    </div>
                  ))}
                </div>

                {error && <ErrorNotice message={error} className="mt-3" />}
                <div className="auth-login-spacer mt-auto" />

                <button
                  onClick={handleSendOtp}
                  disabled={!email || loading}
                  className="bg-primary text-primary-foreground font-semibold py-4 rounded-2xl active:scale-[0.98] transition disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {loading ? <Spinner /> : "Continue"}
                </button>

                <p className="auth-login-link mt-5 text-center text-sm text-muted-foreground">
                  No account?{" "}
                  <Link to="/onboarding" className="text-[oklch(0.82_0.13_190)] font-medium">Get started free</Link>
                </p>
              </motion.div>
            )}

            {step === "otp" && (
              <motion.div key="otp" initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -30 }} transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }} className="flex min-h-0 flex-1 flex-col">
                <div className="auth-otp-intro mt-7">
                  <h1 className="text-[2rem] font-semibold tracking-tight leading-tight">Check your<br />email</h1>
                  <p className="mt-2 text-muted-foreground text-sm">We sent a 6-digit code to <span className="text-foreground font-medium">{email}</span></p>
                  <p className="mt-2 text-xs text-muted-foreground">You can switch to your email app and return here. Your code is valid for 5 minutes.</p>
                </div>

                <div className="auth-otp-fields mt-8 flex justify-center gap-1.5 sm:gap-2">
                  {otp.map((v, idx) => (
                    <input
                      key={idx}
                      id={`login-otp-${idx}`}
                      aria-label={`Code digit ${idx + 1}`}
                      autoComplete={idx === 0 ? "one-time-code" : "off"}
                      inputMode="numeric"
                      maxLength={idx === 0 ? 6 : 1}
                      value={v}
                      autoFocus={idx === 0}
                      onChange={(e) => {
                        const result = updateOtpInput(otp, idx, e.target.value);
                        setOtp(result.values);
                        if (result.focusIndex !== idx) {
                          (document.getElementById(`login-otp-${result.focusIndex}`) as HTMLInputElement)?.focus();
                        }
                      }}
                      onPaste={(e) => {
                        const digits = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
                        if (!digits) return;
                        e.preventDefault();
                        setOtp(Array.from({ length: 6 }, (_, i) => digits[i] ?? ""));
                        (document.getElementById(`login-otp-${Math.min(digits.length, 5)}`) as HTMLInputElement)?.focus();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Backspace" && !v && idx > 0) {
                          (document.getElementById(`login-otp-${idx - 1}`) as HTMLInputElement)?.focus();
                        }
                      }}
                      className="h-13 w-[clamp(2.25rem,12vw,3rem)] rounded-2xl border border-border bg-card text-center text-xl font-semibold transition focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/25"
                    />
                  ))}
                </div>

                {error && <ErrorNotice message={error} className="mt-4" />}

                <div className="auth-otp-actions mt-auto pt-8">
                  <div className="mb-3 text-center">
                    <button onClick={handleSendOtp} disabled={loading} className="min-h-11 px-4 text-sm font-semibold text-[oklch(0.82_0.13_190)] disabled:opacity-40">
                      Resend code
                    </button>
                  </div>
                  <button
                    onClick={handleVerify}
                    disabled={otp.some((v) => !v) || loading}
                    className="min-h-14 w-full rounded-2xl bg-primary py-4 font-semibold text-primary-foreground active:scale-[0.98] transition disabled:opacity-40 flex items-center justify-center gap-2"
                  >
                    {loading ? <Spinner /> : <><span>Log In</span><ChevronRight className="w-4 h-4" /></>}
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </PhoneFrame>
  );
}

function Spinner() {
  return (
    <motion.div
      animate={{ rotate: 360 }}
      transition={{ duration: 0.8, repeat: Infinity, ease: "linear" }}
      className="w-5 h-5 rounded-full border-2 border-white/30 border-t-white"
    />
  );
}
