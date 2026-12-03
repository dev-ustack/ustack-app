import { ReactNode } from "react";

export function PhoneFrame({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-[100dvh] w-full bg-background flex items-start justify-center relative">
      <div className="relative h-[100dvh] w-full max-w-[34rem] overflow-y-auto bg-background md:border-x md:border-white/8">
        <div className="h-full min-h-0">{children}</div>
      </div>
    </div>
  );
}
