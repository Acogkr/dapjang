// Runs before module scripts, so a failed initial chunk cannot leave the
// server-rendered controls permanently inert. Never reload an interactive app.
export const clientBootstrapRecovery = String.raw`(() => {
  let scheduled = false;
  window.addEventListener('error', event => {
    const target = event.target;
    if (!target || !['SCRIPT', 'LINK'].includes(target.tagName)) return;
    let url;
    try { url = new URL(target.src || target.href, location.href); } catch { return; }
    if (url.origin !== location.origin || !url.pathname.startsWith('/_next/static/') || !url.pathname.endsWith('.js')) return;
    if (scheduled || document.documentElement.dataset.appReady === 'true') return;
    scheduled = true;
    setTimeout(() => {
      if (document.documentElement.dataset.appReady === 'true') return;
      try {
        const key = 'reply.bootstrap-retry';
        const last = Number(sessionStorage.getItem(key));
        if (last && Date.now() - last < 60000) return;
        sessionStorage.setItem(key, String(Date.now()));
      } catch { return; }
      location.reload();
    }, 1500);
  }, true);
})();`;
