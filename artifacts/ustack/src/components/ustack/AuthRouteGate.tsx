import { Navigate, useRouterState } from "@tanstack/react-router";
import { useAuth } from "@/lib/context/auth-context";
import { getAuthGateDecision } from "@/lib/web-session";

export function AuthRouteGate({ children }: { children: React.ReactNode }) {
  const { loading, isAuthenticated } = useAuth();
  const { pathname, renderedPathname } = useRouterState({
    select: (state) => ({
      pathname: state.location.pathname,
      renderedPathname: state.matches.at(-1)?.pathname ?? state.location.pathname,
    }),
  });
  const { redirect, hold } = getAuthGateDecision(pathname, renderedPathname, isAuthenticated);
  if (loading || hold) {
    return (
      <div role="status" className="viewport-min-height flex items-center justify-center bg-background text-muted-foreground text-sm">
        Checking your session…
      </div>
    );
  }
  if (redirect) return <Navigate to={redirect} replace />;
  return children;
}
