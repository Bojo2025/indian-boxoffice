/**
 * Shared <head>/<body> pieces for every generated page and the homepage prerender.
 * Google AdSense and Infolinks are not used. Advertising is Adsterra.
 */

// ── Adsterra (website ID 6268896, approved 10 Dec 2026) ─────────────────────
// Ad code is pasted verbatim from the Adsterra dashboard (no popunder / social bar on purpose).
// AdSense and Infolinks are NOT used on this site.
export const ADSTERRA_WEBSITE_ID = "6268896";
const AD_NATIVE = String.raw`<script async fetchpriority="high" data-cfasync="false" src="https://bancadeltempoidea.org/21/c6236a559aa2f22b81764f7f041d91b3"></script>
<div id="container-c6236a559aa2f22b81764f7f041d91b3"></div>`;
const AD_728 = String.raw`<script>
  atOptions = {
    'key' : '9980a5f502c4dcbb8d49074b91f76cc1',
    'format' : 'iframe',
    'height' : 90,
    'width' : 728,
    'params' : {}
  };
</script>
<script data-cfasync="false" src="https://bancadeltempoidea.org/22/9980a5f502c4dcbb8d49074b91f76cc1"></script>`;
const AD_300 = String.raw`<script>
  atOptions = {
    'key' : 'de49a7946db3dff644eb6973166ae7da',
    'format' : 'iframe',
    'height' : 250,
    'width' : 300,
    'params' : {}
  };
</script>
<script data-cfasync="false" src="https://bancadeltempoidea.org/22/de49a7946db3dff644eb6973166ae7da"></script>`;
const AD_320 = String.raw`<script>
  atOptions = {
    'key' : 'e84060f79f49e906c897d18e9a99f518',
    'format' : 'iframe',
    'height' : 50,
    'width' : 320,
    'params' : {}
  };
</script>
<script data-cfasync="false" src="https://bancadeltempoidea.org/22/e84060f79f49e906c897d18e9a99f518"></script>`;

// Adsterra did not supply ads.txt lines. If the dashboard shows one, add it here (one string per line).
export const ADSTERRA_ADS_TXT_LINES: string[] = [];

/** AdMob publisher line for the Android app (app-ads.txt). Publisher pub-3635078997966836 (AdMob). */
export const APP_ADS_TXT_LINES: string[] = [
  "google.com, pub-3635078997966836, DIRECT, f08c47fec0942fa0",
];

/** app-ads.txt is required by AdMob for the Android app. Written on every publish. */
export function appAdsTxt(): string {
  return `${APP_ADS_TXT_LINES.join("\n")}\n`;
}

export function adsTxt(): string {
  const lines = [
    "# ads.txt for indian-boxoffice.com",
    "# Google AdSense and Infolinks are not used on this site.",
    ...(ADSTERRA_ADS_TXT_LINES.length
      ? ["# Adsterra", ...ADSTERRA_ADS_TXT_LINES]
      : ["# No ad-network lines are listed: Adsterra supplied none."]),
  ];
  return `${lines.join("\n")}\n`;
}

/** Reserved slot sizes so ads never shift the layout. Inlined (no stylesheet upload needed). */
export const AD_CSS = `<style id="ibo-ad-css">
.ibo-ad{display:flex;justify-content:center;align-items:flex-start;margin:14px auto;max-width:100%;overflow:hidden;clear:both}
.ibo-ad-728{width:728px;min-height:90px}
.ibo-ad-320{width:320px;min-height:50px}
.ibo-ad-300{width:300px;min-height:250px;margin:28px auto}
.ibo-ad-native{width:100%;min-height:160px;margin:32px auto 8px;display:block}
.ibo-ad-top{margin:0 auto}
@media (max-width:767px){.ibo-ad-728{display:none}}
@media (min-width:768px){.ibo-ad-320{display:none}}
</style>`;

/** Inline the verbatim snippet only when the viewport matches, so the hidden variant never loads. */
function gated(media: string, snippet: string): string {
  const js = JSON.stringify(snippet).replace(/<\//g, "<\\/");
  return `<script>if(window.matchMedia("${media}").matches){document.write(${js});}</script>`;
}

/** Just under the header: 728x90 on desktop, 320x50 on mobile. */
export function adTop(): string {
  return `<!-- ibo:ad:top -->
  <div class="ibo-ad ibo-ad-728 ibo-ad-top" aria-label="Advertisement">${gated("(min-width:768px)", AD_728)}</div>
  <div class="ibo-ad ibo-ad-320 ibo-ad-top" aria-label="Advertisement">${gated("(max-width:767px)", AD_320)}</div>
  <!-- /ibo:ad:top -->`;
}
/** 300x250 between sections (the layout has no sidebar). */
export function adBetween(): string {
  return `<!-- ibo:ad:between -->
    <div class="ibo-ad ibo-ad-300" aria-label="Advertisement">${AD_300}</div>
    <!-- /ibo:ad:between -->`;
}
/** Native Banner under the main content. */
export function adNative(): string {
  return `<!-- ibo:ad:native -->
    <div class="ibo-ad ibo-ad-native" aria-label="Advertisement">${AD_NATIVE}</div>
    <!-- /ibo:ad:native -->`;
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

/** Just before </body> on every page: the cookie notice. */
export function bodyEnd(): string {
  return `<!-- ibo:body-end -->
  ${CONSENT_BANNER}
  <!-- /ibo:body-end -->`;
}
