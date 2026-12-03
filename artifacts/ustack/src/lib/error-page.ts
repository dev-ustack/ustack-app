export function renderErrorPage(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>This page didn't load</title>
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="theme-color" content="#102040" />
    <style>
      * { box-sizing: border-box; }
      body { font: 15px/1.5 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #102040; color: #f5f7fb; display: grid; place-items: center; min-height: 100vh; min-height: 100dvh; margin: 0; padding: max(1.25rem, env(safe-area-inset-top)) max(1.25rem, env(safe-area-inset-right)) max(1.25rem, env(safe-area-inset-bottom)) max(1.25rem, env(safe-area-inset-left)); }
      .card { max-width: 28rem; width: 100%; text-align: center; padding: 2rem 1.5rem; border: 1px solid rgba(255,255,255,.12); border-radius: 1.5rem; background: #0b2945; }
      .mark { display: block; width: 3rem; height: 3rem; object-fit: contain; margin: 0 auto 1rem; }
      h1 { font-size: 1.25rem; margin: 0 0 0.5rem; }
      p { color: #b9c7d9; margin: 0 0 1.5rem; }
      .actions { display: flex; gap: 0.75rem; justify-content: center; flex-wrap: wrap; }
      a, button { min-height: 3rem; padding: 0.7rem 1.1rem; border-radius: 0.9rem; font: inherit; font-weight: 650; cursor: pointer; text-decoration: none; border: 1px solid transparent; flex: 1 1 8rem; }
      a:focus-visible, button:focus-visible { outline: 2px solid #f57400; outline-offset: 3px; }
      .primary { background: #f36c00; color: #102040; }
      .secondary { background: transparent; color: #f5f7fb; border-color: rgba(255,255,255,.18); }
    </style>
  </head>
  <body>
    <main class="card" role="alert">
      <img class="mark" src="/brand/ustack-mark.png" alt="UStack" />
      <h1>This page didn't load</h1>
      <p>This screen couldn’t load. Your account and funds have not been changed by this error.</p>
      <div class="actions">
        <button class="primary" onclick="location.reload()">Try again</button>
        <a class="secondary" href="/">Go home</a>
      </div>
    </main>
  </body>
</html>`;
}
