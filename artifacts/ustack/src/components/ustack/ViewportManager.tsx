import { useEffect } from "react";

const KEYBOARD_HEIGHT_THRESHOLD = 120;

export function ViewportManager() {
  useEffect(() => {
    const visualViewport = window.visualViewport;
    let largestUnfocusedHeight = visualViewport?.height ?? window.innerHeight;

    const isEditableFocused = () => {
      const active = document.activeElement;
      return active instanceof HTMLElement && (
        active.isContentEditable ||
        active.matches("input, textarea, select")
      );
    };

    const syncViewport = () => {
      const height = visualViewport?.height ?? window.innerHeight;
      const focused = isEditableFocused();

      if (!focused) largestUnfocusedHeight = Math.max(largestUnfocusedHeight, height);

      document.documentElement.style.setProperty(
        "--ustack-visual-viewport-height",
        `${Math.round(height)}px`,
      );
      document.documentElement.style.setProperty(
        "--ustack-visual-viewport-offset-top",
        `${Math.round(visualViewport?.offsetTop ?? 0)}px`,
      );
      document.documentElement.dataset.virtualKeyboard =
        focused && largestUnfocusedHeight - height > KEYBOARD_HEIGHT_THRESHOLD
          ? "open"
          : "closed";
    };
    const handleFocusOut = () => window.setTimeout(syncViewport, 0);

    syncViewport();
    visualViewport?.addEventListener("resize", syncViewport);
    visualViewport?.addEventListener("scroll", syncViewport);
    window.addEventListener("resize", syncViewport);
    document.addEventListener("focusin", syncViewport);
    document.addEventListener("focusout", handleFocusOut);

    return () => {
      visualViewport?.removeEventListener("resize", syncViewport);
      visualViewport?.removeEventListener("scroll", syncViewport);
      window.removeEventListener("resize", syncViewport);
      document.removeEventListener("focusin", syncViewport);
      document.removeEventListener("focusout", handleFocusOut);
      document.documentElement.style.removeProperty("--ustack-visual-viewport-height");
      document.documentElement.style.removeProperty("--ustack-visual-viewport-offset-top");
      delete document.documentElement.dataset.virtualKeyboard;
    };
  }, []);

  return null;
}
