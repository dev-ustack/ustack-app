---
name: Email login continuity
description: Why switching to email must preserve verification without weakening OTP security.
---

Users must be able to switch from the browser to their email app and return to the same verification step.

**Why:** The user explicitly requested this mobile-web sign-in behavior. Mobile browsers may discard background tabs, so retaining only component state cannot reliably meet it.

**How to apply:** Preserve the pending verification destination and original request time per tab, while keeping OTP digits out of persistent storage. Restore the step after browser-initiated reloads without automatically requesting a replacement code. Recovery must not extend the server's code validity, and switching email or completing sign-in must clear it. A website cannot prevent operating-system tab disposal.
