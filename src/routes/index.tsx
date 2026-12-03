import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { useEffect } from "react";
import { PhoneFrame } from "@/components/ustack/PhoneFrame";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "UStack: Stack Bitcoin. Stay Disciplined." },
      { name: "description", content: "Save Bitcoin the smart way with UStack. Vault-based savings built for discipline, not trading." },
      { property: "og:title", content: "UStack: Stack Bitcoin. Stay Disciplined." },
      { property: "og:description", content: "Save Bitcoin the smart way with UStack. Vault-based savings built for discipline, not trading." },
    ],
  }),
  component: Splash,
});

function Splash() {
  const nav = useNavigate();
  useEffect(() => {
    const t = setTimeout(() => nav({ to: "/welcome" }), 3200);
    return () => clearTimeout(t);
  }, [nav]);

  return (
    <PhoneFrame>
      <div className="h-full min-h-screen md:min-h-[860px] flex flex-col items-center justify-center gap-8 bg-background">
        <motion.img
          src="/brand/ustack-logo-animation-transparent.webp"
          alt="UStack logo animation"
          width={640}
          height={360}
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5 }}
          className="w-full max-w-[360px] object-contain"
        />
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.6, duration: 0.8 }}
          className="text-center px-6"
        >
          <div className="mt-2 text-sm text-muted-foreground">Stack Bitcoin. Stay Disciplined.</div>
        </motion.div>
      </div>
    </PhoneFrame>
  );
}
