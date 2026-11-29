/* ================================================================
   PWA install helper
   ----------------------------------------------------------------
   - Sólo se muestra en navegadores web móviles.
   - NO se muestra dentro de WebView / Instagram / Facebook / apps.
   - Si el navegador permite instalar, pide el prompt nativo.
   - En iPhone/iPad explica el paso a paso (Safari no tiene prompt).
   - Si el usuario dice "Ahora no", vuelve a insistir más tarde.
   ================================================================ */
(function () {
  const script = document.currentScript;
  const metaApp = document.querySelector('meta[name="application-name"]');
  const APP = (script && script.getAttribute('data-app')) || (metaApp && metaApp.content) || 'Zuma';
  const ICON = (script && script.getAttribute('data-icon')) || 'icon-192.png';
  const DISMISS_KEY = 'pwa_install_snooze_v1';
  const SNOOZE_MS = 6 * 60 * 60 * 1000; // insiste de nuevo en 6 horas
  let deferredPrompt = null;
  let shown = false;

  function isStandalone() {
    try {
      return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
        window.navigator.standalone === true;
    } catch (e) { return false; }
  }

  function isWebView() {
    const ua = navigator.userAgent || '';
    if (window.ReactNativeWebView || window.AndroidBridge || window.Android) return true;
    if (window.webkit && window.webkit.messageHandlers && !window.safari) return true;
    if (/; wv\)/i.test(ua) || /\bWebView\b/i.test(ua)) return true;
    if (/FBAN|FBAV|Instagram|Line\/|Twitter|LinkedInApp|Snapchat/i.test(ua)) return true;
    return false;
  }

  function isMobileWeb() {
    const ua = navigator.userAgent || '';
    const mobileUa = /Android|iPhone|iPad|iPod|Mobile|Opera Mini|IEMobile/i.test(ua);
    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    return mobileUa || (coarse && window.innerWidth <= 900);
  }

  function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent || '') ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function snoozed() {
    try {
      const t = parseInt(localStorage.getItem(DISMISS_KEY) || '0', 10);
      return t && Date.now() - t < SNOOZE_MS;
    } catch (e) { return false; }
  }

  function injectCSS() {
    if (document.getElementById('pwa-install-css')) return;
    const style = document.createElement('style');
    style.id = 'pwa-install-css';
    style.textContent = `
      #pwa-install-bar{position:fixed;left:10px;right:10px;bottom:calc(10px + env(safe-area-inset-bottom,0px));z-index:99990;display:flex;align-items:center;gap:10px;padding:10px 11px;border-radius:16px;background:rgba(15,23,42,.97);color:#fff;box-shadow:0 18px 45px rgba(15,23,42,.35);font-family:inherit;transform:translateY(130%);transition:transform .35s cubic-bezier(.22,1,.36,1);backdrop-filter:blur(14px);}
      #pwa-install-bar.is-visible{transform:translateY(0);}
      #pwa-install-bar .pwa-ico{width:38px;height:38px;border-radius:11px;background:#fff;object-fit:contain;flex:none;}
      #pwa-install-bar .pwa-txt{min-width:0;flex:1;display:flex;flex-direction:column;gap:1px;}
      #pwa-install-bar .pwa-txt b{font-size:12px;font-weight:900;line-height:1.2;}
      #pwa-install-bar .pwa-txt span{font-size:10px;line-height:1.3;color:#CBD5E1;font-weight:600;}
      #pwa-install-bar .pwa-install{border:0;border-radius:10px;background:#2563EB;color:#fff;font-family:inherit;font-size:11px;font-weight:900;padding:9px 11px;white-space:nowrap;cursor:pointer;}
      #pwa-install-bar .pwa-later{border:0;background:rgba(255,255,255,.10);color:#E2E8F0;border-radius:10px;width:27px;height:27px;font-size:13px;cursor:pointer;flex:none;display:grid;place-items:center;}
      #pwa-install-bar .pwa-steps{display:none;font-size:10.5px;line-height:1.45;color:#DBEAFE;position:absolute;left:10px;right:10px;bottom:calc(100% + 8px);background:#0F172A;border:1px solid rgba(147,197,253,.35);border-radius:12px;padding:10px 12px;box-shadow:0 10px 25px rgba(0,0,0,.25);}
      #pwa-install-bar .pwa-steps.is-on{display:block;}
      @media (max-width:600px){#pwa-install-bar{bottom:calc(76px + env(safe-area-inset-bottom,0px));}}
      @media (display-mode:standalone){#pwa-install-bar{display:none!important;}}
    `;
    document.head.appendChild(style);
  }

  function makeBar() {
    if (document.getElementById('pwa-install-bar')) return document.getElementById('pwa-install-bar');
    const el = document.createElement('div');
    el.id = 'pwa-install-bar';
    el.innerHTML =
      '<img class="pwa-ico" src="' + ICON + '" alt="">' +
      '<div class="pwa-txt"><b>Instalá ' + APP + '</b><span>Más rápida, en pantalla completa y sin abrir el navegador.</span></div>' +
      '<button class="pwa-install" type="button">Instalar</button>' +
      '<button class="pwa-later" type="button" aria-label="Ahora no">✕</button>' +
      '<div class="pwa-steps"></div>';
    document.body.appendChild(el);

    const action = el.querySelector('.pwa-install');
    const later = el.querySelector('.pwa-later');
    const steps = el.querySelector('.pwa-steps');

    action.addEventListener('click', async () => {
      if (deferredPrompt) {
        try {
          deferredPrompt.prompt();
          const choice = await deferredPrompt.userChoice;
          if (choice && choice.outcome === 'accepted') hide();
        } catch (e) {}
        deferredPrompt = null;
        return;
      }
      if (isIOS()) {
        steps.innerHTML = '<b>En iPhone/iPad:</b> abrí <b>Safari</b>, tocá <b>Compartir</b> (cuadrado con flecha) y elegí <b>“Agregar a pantalla de inicio”</b>.';
        steps.classList.add('is-on');
        return;
      }
      steps.innerHTML = '<b>Para instalar:</b> abrí el menú del navegador (⋮) y elegí <b>“Instalar app”</b> o <b>“Agregar a pantalla de inicio”</b>.';
      steps.classList.add('is-on');
    });

    later.addEventListener('click', () => {
      try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (e) {}
      hide();
    });
    return el;
  }

  function show() {
    if (shown || isStandalone() || isWebView() || snoozed()) return;
    if (!isMobileWeb() && !deferredPrompt) return;
    shown = true;
    injectCSS();
    const el = makeBar();
    requestAnimationFrame(() => el.classList.add('is-visible'));
  }

  function hide() {
    const el = document.getElementById('pwa-install-bar');
    if (el) {
      el.classList.remove('is-visible');
      setTimeout(() => { try { el.remove(); } catch (e) {} }, 400);
    }
    shown = false;
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    show();
  });
  window.addEventListener('appinstalled', () => {
    try { localStorage.removeItem(DISMISS_KEY); } catch (e) {}
    hide();
  });

  if (isStandalone() || isWebView()) return;
  setTimeout(show, 2800);
})();
