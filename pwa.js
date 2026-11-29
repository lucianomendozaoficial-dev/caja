/* ================================================================
   PWA + permisos del dispositivo
   ----------------------------------------------------------------
   - En navegador web muestra un modal para instalar la PWA.
   - No aparece en WebView / Instagram / Facebook (ahí no se puede instalar).
   - Si ya está instalada (standalone), no muestra el modal de instalación.
   - Después pide sólo los permisos que la app realmente usa:
       data-camera="true"  → cámara
       data-notify="true"  → notificaciones
   - En iOS explica cómo agregarla a la pantalla de inicio.
   ================================================================ */
(function () {
  const script = document.currentScript;
  const metaApp = document.querySelector('meta[name="application-name"]');
  const APP = (script && script.getAttribute('data-app')) || (metaApp && metaApp.content) || 'la app';
  const ICON = (script && script.getAttribute('data-icon')) || 'icon-192.png';
  const NEED_CAMERA = !!(script && script.getAttribute('data-camera') === 'true');
  const NEED_NOTIFY = !!(script && script.getAttribute('data-notify') === 'true');
  const params = new URLSearchParams(location.search);
  const IS_LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  const SKIP_INSTALL = IS_LOCAL && params.get('noinstall') === '1';
  const SKIP_PERMS = IS_LOCAL && params.get('noperms') === '1';
  const SNOOZE_KEY = 'pwa_install_snooze_v2';
  const SNOOZE_MS = 6 * 60 * 60 * 1000;
  let deferredPrompt = null;
  let gateShown = false;
  let permsShown = false;
  let installed = false;

  const $ = (s) => document.querySelector(s);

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
    return /Android|iPhone|iPad|iPod|Mobile|Opera Mini|IEMobile/i.test(ua) ||
      (window.matchMedia && window.matchMedia('(pointer: coarse)').matches && innerWidth <= 1000);
  }

  function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent || '') ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function snoozed() {
    try {
      const t = parseInt(localStorage.getItem(SNOOZE_KEY) || '0', 10);
      return t && Date.now() - t < SNOOZE_MS;
    } catch (e) { return false; }
  }

  function injectCSS() {
    if ($('#zuma-onboarding-css')) return;
    const style = document.createElement('style');
    style.id = 'zuma-onboarding-css';
    style.textContent = `
      .zo-overlay{position:fixed;inset:0;z-index:100000;background:rgba(2,6,23,.72);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);display:flex;align-items:center;justify-content:center;padding:18px;padding-bottom:calc(18px + env(safe-area-inset-bottom));font-family:inherit;animation:zo-in .22s ease-out;}
      @keyframes zo-in{from{opacity:0}to{opacity:1}}
      .zo-card{width:min(430px,100%);max-height:calc(100vh - 36px);max-height:calc(100dvh - 36px);overflow:auto;background:#fff;border-radius:24px;padding:24px 20px 18px;box-shadow:0 28px 80px rgba(2,6,23,.45);text-align:center;position:relative;}
      .zo-appicon{width:74px;height:74px;border-radius:20px;object-fit:contain;background:#EFF6FF;box-shadow:0 10px 24px rgba(37,99,235,.22);padding:6px;margin:0 auto 14px;display:block;}
      .zo-kicker{font-size:9px;letter-spacing:1.2px;text-transform:uppercase;font-weight:900;color:#2563EB;margin-bottom:5px;}
      .zo-title{font-size:22px;line-height:1.15;letter-spacing:-.6px;font-weight:900;color:#0F172A;margin:0 0 8px;}
      .zo-text{font-size:12.5px;line-height:1.5;color:#64748B;font-weight:600;margin:0 auto 16px;max-width:340px;}
      .zo-list{text-align:left;display:flex;flex-direction:column;gap:7px;margin:0 0 17px;padding:0;list-style:none;}
      .zo-list li{display:flex;align-items:center;gap:8px;font-size:11.5px;font-weight:700;color:#334155;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:10px;padding:8px 10px;}
      .zo-list i{color:#2563EB;font-size:12px;width:14px;text-align:center;flex:none;}
      .zo-btn{width:100%;border:0;border-radius:13px;background:#2563EB;color:#fff;font-family:inherit;font-size:14px;font-weight:900;padding:14px 16px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px;box-shadow:0 8px 18px rgba(37,99,235,.25);}
      .zo-btn:active{transform:scale(.985);}
      .zo-btn[disabled]{opacity:.55;cursor:wait;}
      .zo-btn--ghost{background:#F1F5F9;color:#334155;box-shadow:none;margin-top:8px;font-size:12px;padding:11px 14px;}
      .zo-btn--ok{background:#059669;box-shadow:0 8px 18px rgba(5,150,105,.22);}
      .zo-note{font-size:10px;line-height:1.4;color:#94A3B8;font-weight:600;margin-top:11px;}
      .zo-steps{display:none;text-align:left;background:#EFF6FF;border:1px solid #BFDBFE;border-radius:12px;padding:11px 12px;font-size:11px;line-height:1.55;color:#1E3A8A;margin:0 0 12px;}
      .zo-steps.is-on{display:block;}
      .zo-steps b{font-weight:900;}
      .zo-perm-row{display:flex;align-items:center;gap:10px;text-align:left;padding:11px 12px;border:1px solid #E2E8F0;border-radius:13px;margin-bottom:8px;background:#F8FAFC;}
      .zo-perm-row .zo-perm-ico{width:35px;height:35px;border-radius:10px;background:#DBEAFE;color:#1D4ED8;display:grid;place-items:center;flex:none;font-size:15px;}
      .zo-perm-row .zo-perm-txt{flex:1;min-width:0;}
      .zo-perm-row b{display:block;font-size:12px;font-weight:900;color:#0F172A;}
      .zo-perm-row span{display:block;font-size:10px;font-weight:600;color:#64748B;margin-top:1px;}
      .zo-perm-row .zo-perm-state{font-size:9px;font-weight:900;color:#059669;text-transform:uppercase;letter-spacing:.5px;flex:none;}
      .zo-perm-row.is-done{background:#ECFDF5;border-color:#A7F3D0;}
      .zo-perm-row.is-done .zo-perm-ico{background:#D1FAE5;color:#059669;}
      @media (max-width:380px){
        .zo-overlay{padding:12px;}
        .zo-card{padding:20px 15px 15px;border-radius:20px;}
        .zo-title{font-size:20px;}
        .zo-appicon{width:64px;height:64px;}
      }
    `;
    document.head.appendChild(style);
  }

  function overlay(inner) {
    injectCSS();
    const el = document.createElement('div');
    el.className = 'zo-overlay';
    el.innerHTML = '<div class="zo-card">' + inner + '</div>';
    document.body.appendChild(el);
    document.body.classList.add('zo-lock');
    if (!document.getElementById('zo-lock-css')) {
      const s = document.createElement('style');
      s.id = 'zo-lock-css';
      s.textContent = 'body.zo-lock{overflow:hidden!important;}';
      document.head.appendChild(s);
    }
    return el;
  }

  function removeOverlay(el) {
    if (!el) return;
    el.remove();
    if (!document.querySelector('.zo-overlay')) document.body.classList.remove('zo-lock');
  }

  function installGate() {
    if (gateShown || installed || isStandalone() || isWebView() || SKIP_INSTALL) return false;
    if (!isMobileWeb() && !deferredPrompt) return false;
    gateShown = true;

    const el = overlay(
      '<img class="zo-appicon" src="' + ICON + '" alt="">' +
      '<div class="zo-kicker">Aplicación web instalable</div>' +
      '<h2 class="zo-title">Instalá ' + APP + ' para usar</h2>' +
      '<p class="zo-text">Para entrar necesitás instalar la app. Se abre en pantalla completa, sin barra del navegador y queda en tu celular.</p>' +
      '<ul class="zo-list">' +
        '<li><i class="fa-solid fa-bolt"></i> Abre más rápido</li>' +
        '<li><i class="fa-solid fa-expand"></i> Pantalla completa</li>' +
        '<li><i class="fa-solid fa-wifi"></i> Funciona mejor con internet inestable</li>' +
      '</ul>' +
      '<div class="zo-steps" id="zoSteps"></div>' +
      '<button class="zo-btn" type="button" id="zoInstallBtn"><i class="fa-solid fa-download"></i> Instalar app</button>' +
      '<button class="zo-btn zo-btn--ghost" type="button" id="zoIOSDone" style="display:none;">Ya la instalé, abrir</button>' +
      '<button class="zo-btn zo-btn--ghost" type="button" id="zoContinueBrowser" style="display:none;">Seguir en el navegador</button>' +
      '<div class="zo-note">¿No aparece el botón? Abrí el menú del navegador y elegí “Instalar app” o “Agregar a pantalla de inicio”.</div>'
    );
    const btn = $('#zoInstallBtn');
    const steps = $('#zoSteps');
    const iosDone = $('#zoIOSDone');
    const continueBrowser = $('#zoContinueBrowser');

    if (isIOS()) {
      iosDone.style.display = 'flex';
      iosDone.onclick = () => {
        removeOverlay(el);
        gateShown = false;
        showPermissions();
      };
    }

    // Si el navegador no ofrece instalación, no dejamos al usuario encerrado.
    setTimeout(() => {
      if (!deferredPrompt && !installed && !isIOS()) {
        continueBrowser.style.display = 'flex';
      }
    }, 4000);
    continueBrowser.onclick = () => {
      removeOverlay(el);
      gateShown = false;
      showPermissions();
    };

    btn.addEventListener('click', async () => {
      if (deferredPrompt) {
        btn.disabled = true;
        btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Abriendo instalador…';
        try {
          deferredPrompt.prompt();
          const choice = await deferredPrompt.userChoice;
          if (choice && choice.outcome === 'accepted') {
            installed = true;
          }
        } catch (e) {}
        deferredPrompt = null;
        btn.disabled = false;
        if (!installed) {
          btn.innerHTML = '<i class="fa-solid fa-download"></i> Instalar app';
        }
        return;
      }
      steps.classList.add('is-on');
      steps.innerHTML = isIOS()
        ? '<b>En iPhone/iPad:</b> abrí <b>Safari</b>, tocá <b>Compartir</b> (el cuadrado con flecha) y elegí <b>“Agregar a pantalla de inicio”</b>. Después abrí el ícono de ' + APP + '.'
        : '<b>En Android:</b> abrí el menú <b>⋮</b> del navegador y tocá <b>“Instalar app”</b> o <b>“Agregar a pantalla de inicio”</b>.';
    });

    return true;
  }

  function showInstalled() {
    installed = true;
    gateShown = false;
    const el = $('.zo-overlay');
    if (!el) { showPermissions(); return; }
    el.querySelector('.zo-card').innerHTML =
      '<div style="font-size:54px;line-height:1;margin:6px 0 14px;color:#059669;"><i class="fa-solid fa-circle-check"></i></div>' +
      '<h2 class="zo-title">¡' + APP + ' instalada!</h2>' +
      '<p class="zo-text">Ya quedó en tu pantalla de inicio. Abrila desde el ícono para usarla en pantalla completa.</p>' +
      '<button class="zo-btn zo-btn--ok" type="button" id="zoOpenInstalled"><i class="fa-solid fa-arrow-up-right-from-square"></i> Abrir ' + APP + '</button>' +
      '<div class="zo-note">Si no se abre sola, buscá el ícono de ' + APP + ' en tu celular.</div>';
    const open = $('#zoOpenInstalled');
    if (open) open.onclick = () => {
      try { location.assign('./index.html?source=pwa'); } catch (e) {}
    };
    setTimeout(() => {
      removeOverlay(el);
      showPermissions();
    }, 2600);
  }

  async function permissionState(name) {
    try {
      if (!navigator.permissions || !navigator.permissions.query) return 'prompt';
      const r = await navigator.permissions.query({ name: name });
      return r.state || 'prompt';
    } catch (e) { return 'prompt'; }
  }

  async function showPermissions() {
    if (permsShown || SKIP_PERMS) return;
    const needCam = NEED_CAMERA && (await permissionState('camera')) === 'prompt';
    const needNotify = NEED_NOTIFY && !(window.Notification && Notification.permission !== 'default');
    if (!needCam && !needNotify) return;
    permsShown = true;

    const rows = [];
    if (needCam) {
      rows.push('<div class="zo-perm-row" data-perm="camera"><div class="zo-perm-ico"><i class="fa-solid fa-camera"></i></div><div class="zo-perm-txt"><b>Cámara</b><span>Para escanear productos y códigos.</span></div><span class="zo-perm-state">Permitir</span></div>');
    }
    if (needNotify) {
      rows.push('<div class="zo-perm-row" data-perm="notify"><div class="zo-perm-ico"><i class="fa-solid fa-bell"></i></div><div class="zo-perm-txt"><b>Notificaciones</b><span>Para avisarte cuando se confirme una venta.</span></div><span class="zo-perm-state">Permitir</span></div>');
    }

    const el = overlay(
      '<div class="zo-kicker">Permisos necesarios</div>' +
      '<h2 class="zo-title">Permití lo necesario</h2>' +
      '<p class="zo-text">Estos permisos son sólo para que ' + APP + ' funcione. Podés cambiarlos después desde los ajustes del navegador.</p>' +
      rows.join('') +
      '<button class="zo-btn" type="button" id="zoAllowAll"><i class="fa-solid fa-shield-halved"></i> Permitir todo</button>' +
      '<button class="zo-btn zo-btn--ghost" type="button" id="zoLater">Ahora no</button>'
    );

    const markDone = (perm) => {
      const row = el.querySelector('[data-perm="' + perm + '"]');
      if (row) {
        row.classList.add('is-done');
        const st = row.querySelector('.zo-perm-state');
        if (st) st.textContent = 'Listo';
      }
    };

    async function requestCamera() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return false;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
        stream.getTracks().forEach(t => { try { t.stop(); } catch (e) {} });
        markDone('camera');
        return true;
      } catch (e) { return false; }
    }
    async function requestNotify() {
      if (!window.Notification) return false;
      try {
        const r = await Notification.requestPermission();
        if (r === 'granted') markDone('notify');
        return r === 'granted';
      } catch (e) { return false; }
    }

    const allow = async () => {
      const btn = $('#zoAllowAll');
      btn.disabled = true;
      btn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> Pidiendo permisos…';
      if (needCam) await requestCamera();
      if (needNotify) await requestNotify();
      btn.disabled = false;
      btn.innerHTML = '<i class="fa-solid fa-check"></i> Continuar';
      btn.onclick = () => { removeOverlay(el); };
    };
    $('#zoAllowAll').onclick = allow;
    $('#zoLater').onclick = () => { removeOverlay(el); };

    el.querySelectorAll('.zo-perm-row').forEach(row => {
      row.addEventListener('click', async () => {
        const kind = row.getAttribute('data-perm');
        if (kind === 'camera') await requestCamera();
        if (kind === 'notify') await requestNotify();
      });
    });
  }

  function start() {
    if (isStandalone() || isWebView() || SKIP_INSTALL) {
      setTimeout(showPermissions, 900);
      return;
    }
    if (!installGate()) {
      if (!gateShown && !installed) setTimeout(showPermissions, 900);
    }
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    if (!gateShown) installGate();
  });

  window.addEventListener('appinstalled', () => {
    installed = true;
    showInstalled();
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(start, 700));
  } else {
    setTimeout(start, 700);
  }
})();
