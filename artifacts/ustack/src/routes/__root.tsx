import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { ThemeProvider } from "@/lib/theme-context";
import { AuthProvider } from "@/lib/context/auth-context";
import { AuthRouteGate } from "@/components/ustack/AuthRouteGate";
import { CurrencyProvider } from "@/lib/currency-context";
import { ViewportManager } from "@/components/ustack/ViewportManager";

import appCss from "../styles.css?url";

function NotFoundComponent() {
  return (
    <main className="flex min-h-screen min-h-[100dvh] items-center justify-center bg-background px-5 py-8 text-foreground">
      <section className="w-full max-w-md rounded-3xl border border-border bg-card p-6 text-center shadow-float sm:p-8">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex min-h-12 w-full items-center justify-center rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 sm:w-auto"
          >
            Go home
          </Link>
        </div>
      </section>
    </main>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();

  return (
    <main className="flex min-h-screen min-h-[100dvh] items-center justify-center bg-background px-5 py-8 text-foreground">
      <section role="alert" className="w-full max-w-md rounded-3xl border border-border bg-card p-6 text-center shadow-float sm:p-8">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          This screen couldn’t load. Your account and funds have not been changed by this error.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex min-h-12 flex-1 items-center justify-center rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 sm:flex-none"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex min-h-12 flex-1 items-center justify-center rounded-2xl border border-input bg-background px-5 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-accent sm:flex-none"
          >
            Go home
          </a>
        </div>
      </section>
    </main>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" },
      { title: "UStack — Stack Bitcoin. Stay Disciplined." },
      { name: "description", content: "Save Bitcoin with goal-based Vaults, clear contribution plans, and secure payment flows." },
      { name: "author", content: "UStack" },
      { property: "og:title", content: "UStack — Stack Bitcoin. Stay Disciplined." },
      { property: "og:description", content: "Save Bitcoin with goal-based Vaults, clear contribution plans, and secure payment flows." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:site", content: "@Lovable" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      {
        rel: "icon",
        type: "image/png",
        href: "/brand/ustack-mark.png",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <ThemeProvider>
      <CurrencyProvider>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <ViewportManager />
            <AuthRouteGate><Outlet /></AuthRouteGate>
          </AuthProvider>
        </QueryClientProvider>
      </CurrencyProvider>
    </ThemeProvider>
  );
}
