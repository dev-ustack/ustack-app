---
name: Web session navigation and away logout
description: User-approved signed-in navigation and 15-minute absence policy.
---

Authenticated web users must not see the login or signup pages through browser Back, refresh, or a direct visit. Redirect them to the app without disabling normal browser navigation or trapping them on the website.

Require sign-in again after 15 minutes away from the site. Shorter absences should preserve the session and the existing PIN lock behavior.

**Why:** The user explicitly requested protection against returning to login with Back and logout after the site has been closed; they selected 15 minutes.

**How to apply:** Browsers cannot reliably distinguish closure from a hidden or suspended tab. Count hidden/closed time as absence, check expiry before restoring or refreshing a saved session, and do not let hidden tabs keep sessions alive. Coordinate login/logout across tabs and prevent late authentication responses from restoring logged-out users.

Authentication redirects must protect the page actually being rendered, not only the destination URL.

**Why:** During TanStack Router transitions, the destination can change before the previous page is replaced. Guarding only the destination briefly exposed the login form to signed-in users.

**How to apply:** Hold a neutral loading state until both the requested and rendered pages are allowed for the current authentication state. Cover this intermediate state in regression tests.
