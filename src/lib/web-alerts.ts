import type { Notif } from "./ustack-data";

// Dismissal only controls the web pop-up, never the underlying reminder,
// contribution status, PriceShield setting, or any balance.
export function getNextWebAlert(notifications: Notif[], dismissedIds: readonly string[]): Notif | undefined {
  const dismissed = new Set(dismissedIds);
  return notifications.find(notification =>
    notification.unread && !dismissed.has(notification.id) &&
    (notification.kind === "price_shield" ||
      (notification.kind === "stack_reminder" && notification.contributionActionable)),
  );
}
