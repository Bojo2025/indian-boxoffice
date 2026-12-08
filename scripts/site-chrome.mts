/**
 * Shared <head>/<body> pieces for every generated page and the homepage prerender.
 * Google AdSense has been removed from the site (Dec 2026). Advertising is Infolinks.
 */

// ── Infolinks ────────────────────────────────────────────────────────────────
// Publisher ID 3450406 (account under review).
// TODO(Kevin): paste the EXACT script from the Infolinks dashboard (Get Code / Integration)
// into INFOLINKS_SNIPPET below. While it is empty, no Infolinks code is printed on any page.
export const INFOLINKS_PUBLISHER_ID = "3450406";
export const INFOLINKS_SNIPPET = ``;
// TODO(Kevin): paste the exact ads.txt line(s) Infolinks gives you, one per array entry.
export const INFOLINKS_ADS_TXT_LINES: string[] = [];

export function adsTxt(): string {
  const lines = [
    "# ads.txt for indian-boxoffice.com",
    "# Authorised digital sellers. Google AdSense was removed in December 2026.",
    ...(INFOLINKS_ADS_TXT_LINES.length
      ? ["# Infolinks", ...INFOLINKS_ADS_TXT_LINES]
      : ["# Infolinks lines go here once the account is approved (see scripts/site-chrome.mts)."]),
  ];
  return `${lines.join("\n")}\n`;
}

// ── Google Tag Manager (Google Analytics only) with Consent Mode v2 ─────────
export const GTM_ID = "GTM-MMJ3SZ7X";
const CONSENT_KEY = "ibo-consent";
export const GTM_HEAD = `<script>
    window.dataLayer = window.dataLayer || [];
    function gtag(){dataLayer.push(arguments);}
    gtag('consent', 'default', {ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'granted'});
    gtag('consent', 'default', {ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'denied',wait_for_update:500,region:['AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU','IS','IE','IT','LV','LI','LT','LU','MT','NL','NO','PL','PT','RO','SK','SI','ES','SE','GB','CH']});
    try { var c = localStorage.getItem('${CONSENT_KEY}'); if (c === 'granted' || c === 'denied') gtag('consent', 'update', {analytics_storage: c}); } catch (e) {}
    gtag('js', new Date());
  </script>
  <script async src="https://www.googletagmanager.com/gtm.js?id=${GTM_ID}"></script>`;
export const GTM_BODY = `<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${GTM_ID}" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>`;

// ── Self-hosted cookie notice (no external service) ──────────────────────────
export const CONSENT_BANNER = `<div id="ibo-consent" role="dialog" aria-live="polite" aria-label="Cookie notice" hidden style="position:fixed;left:12px;right:12px;bottom:12px;z-index:9999;max-width:640px;margin:0 auto;background:#1b1713;color:#f3ece2;border:1px solid #4a3f33;border-radius:10px;padding:14px 16px;font:14px/1.45 'IBM Plex Sans',system-ui,sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.45)">
    <p style="margin:0 0 10px">We use cookies for Google Analytics to see which pages are read, and our advertising partner may use cookies to show ads. You can accept or decline analytics cookies. <a href="/privacy-policy/" style="color:#f0b65a">Privacy policy</a></p>
    <div style="display:flex;gap:8px;justify-content:flex-end">
      <button type="button" data-consent="denied" style="background:transparent;color:#f3ece2;border:1px solid #6b5d4d;border-radius:6px;padding:6px 14px;cursor:pointer">Decline</button>
      <button type="button" data-consent="granted" style="background:#f0b65a;color:#1b1713;border:0;border-radius:6px;padding:6px 14px;font-weight:600;cursor:pointer">Accept</button>
    </div>
  </div>
  <script>
    (function () {
      var box = document.getElementById('ibo-consent');
      if (!box) return;
      var stored = null;
      try { stored = localStorage.getItem('${CONSENT_KEY}'); } catch (e) {}
      function choose(v) {
        try { localStorage.setItem('${CONSENT_KEY}', v); } catch (e) {}
        if (typeof gtag === 'function') gtag('consent', 'update', {analytics_storage: v});
        box.hidden = true;
      }
      box.addEventListener('click', function (ev) {
        var v = ev.target && ev.target.getAttribute && ev.target.getAttribute('data-consent');
        if (v) choose(v);
      });
      window.iboCookieSettings = function () { box.hidden = false; return false; };
      if (stored !== 'granted' && stored !== 'denied') box.hidden = false;
    })();
  </script>`;

/** Everything that goes just before </body> on every page: cookie notice, then Infolinks. */
export function bodyEnd(): string {
  return `<!-- ibo:body-end -->
  ${CONSENT_BANNER}
  ${INFOLINKS_SNIPPET ? `<!-- Infolinks (publisher ${INFOLINKS_PUBLISHER_ID}) -->\n  ${INFOLINKS_SNIPPET}` : `<!-- Infolinks slot (publisher ${INFOLINKS_PUBLISHER_ID}): inactive until INFOLINKS_SNIPPET is set in scripts/site-chrome.mts -->`}
  <!-- /ibo:body-end -->`;
}
