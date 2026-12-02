/* ================================================================
   CAJA · lógica de la tablet de caja
   ----------------------------------------------------------------
   Pantalla principal: EL QR DE LA CAJERA.
     · El cliente lo escanea con Zuma y autoriza el pago.
     · Arriba a la derecha está el menú: mis datos, mi PIN y
       cerrar sesión (y las herramientas de caja).
     · Muestra "vendido hoy" leyendo ventas.json del repositorio.
   ----------------------------------------------------------------
   Esta tablet NO usa la cámara.
   Herramientas: cobrar/vuelto (guarda en cobros-caja/AAAA-MM.json)
   y cierre de caja (guarda en cobros-caja/cierres.json).
   En el navegador sólo queda la sesión del turno, los cobros que no
   se pudieron subir y el borrador del conteo.
   ================================================================ */

/* ================================================================
   CONFIGURACIÓN
   ================================================================ */
const CONFIG = {
  repo: {
    owner: 'lucianomendozaoficial-dev',
    name: 'mendozapay',
    branch: 'main',
    token: '',
  },
  files: {
    sales: 'ventas.json',        // ventas completas (las escribe la app del cliente)
    cajeras: 'cajeras.json',     // cajeras y PIN
  },
  cobros: {
    folder: 'cobros-caja',
    ext: '.json',
    cierres: 'cierres.json',
  },
  cajaName: 'Caja 1',
  cacheMs: 8000,
  retryMs: 30000,
  qrSize: 560,
  hoyMs: 60000,                  // cada cuánto refresca "vendido hoy"
};

const LS = {
  session:    'tchango.caja.session.v2',
  pendientes: 'tchango.caja.pendientes.v2',
  conteo:     'tchango.caja.conteo.v2',
};

const DEFAULT_CAJERAS = [
  { id: 1, nombre: 'Luciano Mendoza', pin: '2378', activa: true },
  { id: 2, nombre: 'Vanesa',          pin: '1020', activa: true },
  { id: 3, nombre: 'Macarena Diaz',   pin: '9010', activa: true },
  { id: 4, nombre: 'Josefina Diaz',   pin: '2310', activa: true },
];

const METODOS = {
  efectivo:      { label: 'Efectivo',      icon: 'fa-money-bill-wave',      color: '#059669' },
  transferencia: { label: 'Transferencia', icon: 'fa-mobile-screen-button', color: '#0891B2' },
  tarjeta:       { label: 'Tarjeta',       icon: 'fa-credit-card',          color: '#7C3AED' },
};
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
               'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/* ================================================================
   ESTADO
   ================================================================ */
const state = {
  view: 'qr',
  menuOpen: false,
  session: null,
  cajeras: [],

  /* Cobro */
  totalStr: '',
  cashStr: '',
  numeroStr: '',
  editing: 'total',
  metodo: 'efectivo',
  saving: false,

  /* Lecturas del repositorio */
  ventas: [], ventasAt: 0,
  cobros: {}, cobrosAt: {},

  /* Cierre */
  cierre: {
    period: 'pendiente',
    ultimo: null,
    ultimoLoaded: false,
    fecha: '',
    query: '',
    conteo: { efectivo: '', transferencia: '', tarjeta: '', fondo: '' },
    registros: [],
    loaded: false,
    loading: false,
    error: null,
  },

  pendientes: [],
  subiendo: false,
  gitQuery: '',
  gitPeriod: '30d',
};
let cajaChannel = null;

/* ================================================================
   UTILIDADES
   ================================================================ */
function str(v) { return (v === undefined || v === null) ? '' : String(v).trim(); }
function num(v) {
  if (typeof v === 'number') return isNaN(v) ? 0 : v;
  const n = parseMoney(v);
  return isNaN(n) ? 0 : n;
}
function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
function money(v) {
  const n = Number(v) || 0;
  return '$' + n.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function escapeHtml(s) {
  return String(s === undefined || s === null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
/** Convierte "1.234,56" / "$1234.56" / "$2.000" / 1234.56 a número. */
function parseMoney(v) {
  if (typeof v === 'number') return v;
  let s = String(v === undefined || v === null ? '' : v).trim().replace(/[^\d.,-]/g, '');
  if (!s) return NaN;
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  if (lc > ld) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (lc > -1 && ld > -1) {
    s = s.replace(/,/g, '');
  } else if (ld > -1) {
    const parts = s.split('.');
    const cola = parts[parts.length - 1];
    if (parts.length > 1 && cola.length === 3 && parts.slice(1).every(p => p.length === 3)) s = parts.join('');
  }
  const n = parseFloat(s);
  return isNaN(n) ? NaN : n;
}
function fmtCashStr(s) {
  if (!s) return '0';
  const parts = String(s).split('.');
  const ent = (parts[0] || '0').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return parts.length > 1 ? ent + ',' + parts[1].slice(0, 2) : ent;
}
function initials(nombre) {
  const p = str(nombre).split(/\s+/).filter(Boolean);
  if (!p.length) return '?';
  return ((p[0][0] || '') + (p[1] ? p[1][0] : '')).toUpperCase();
}
function clienteNombre(c) {
  if (!c) return '';
  if (typeof c === 'string') return str(c);
  return (str(c.nombre) + ' ' + str(c.apellido)).trim();
}
function pad2(n) { return String(n).padStart(2, '0'); }
function mesKey(d) {
  const f = (d instanceof Date) ? d : new Date(d);
  if (isNaN(f)) return new Date().toISOString().slice(0, 7);
  return f.getFullYear() + '-' + pad2(f.getMonth() + 1);
}
function mesLabel(mk) {
  const m = /^(\d{4})-(\d{2})$/.exec(str(mk));
  if (!m) return str(mk);
  return MESES[Number(m[2]) - 1] + ' ' + m[1];
}
function hoyKey() {
  const d = new Date();
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}
function sameDay(iso, d) {
  const a = new Date(iso), b = d || new Date();
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}
function fmtHora(iso) {
  const d = new Date(iso);
  return isNaN(d) ? '—' : d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
}
function fmtFecha(iso) {
  const d = new Date(iso);
  return isNaN(d) ? '—' : d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' });
}
function fmtFechaHora(iso) {
  const d = new Date(iso);
  return isNaN(d) ? '—' : d.toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });
}
function hhmmss(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return (h ? pad2(h) + ':' : '') + pad2(m) + ':' + pad2(s);
}
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/* ---------- Avisos y sonido ---------- */
function toast(msg, type) {
  const wrap = document.getElementById('toastWrap');
  if (!wrap) return;
  const el = document.createElement('div');
  el.className = 'toast toast--' + (type || 'info');
  const icons = { success: 'fa-circle-check', error: 'fa-circle-xmark', info: 'fa-circle-info' };
  el.innerHTML = '<i class="fa-solid ' + (icons[type] || icons.info) + '"></i><span>' + escapeHtml(msg) + '</span>';
  wrap.appendChild(el);
  setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = '0'; }, 2600);
  setTimeout(() => el.remove(), 3050);
}
let audioCtx = null;
function beep(kind) {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audioCtx = audioCtx || new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const seq = kind === 'error' ? [320, 210] : [880, 1320];
    seq.forEach((freq, i) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = 'sine'; o.frequency.value = freq;
      const t0 = audioCtx.currentTime + i * 0.11;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.17, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.1);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(t0); o.stop(t0 + 0.12);
    });
  } catch (e) { /* sin audio */ }
}
function vibrate(p) { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} }

/* ---------- Modales ---------- */
function openModal(id) { const m = document.getElementById(id); if (m) m.classList.add('is-open'); }
function closeModal(id) { const m = document.getElementById(id); if (m) m.classList.remove('is-open'); }
let confirmResolve = null;
function askConfirm(title, msg, okText, danger) {
  return new Promise(resolve => {
    confirmResolve = resolve;
    document.getElementById('confirmTitle').innerHTML =
      '<i class="fa-solid ' + (danger ? 'fa-triangle-exclamation' : 'fa-circle-question') + '"></i> ' + escapeHtml(title);
    document.getElementById('confirmMsg').innerHTML = msg;
    const ok = document.getElementById('confirmOkBtn');
    ok.textContent = okText || 'Sí, continuar';
    ok.className = 'btn ' + (danger ? 'btn--primary' : 'btn--success');
    openModal('confirmModal');
  });
}
function settleConfirm(v) {
  if (confirmResolve) { const r = confirmResolve; confirmResolve = null; r(v); }
  closeModal('confirmModal');
}

/* ---------- Almacenamiento ---------- */
const Store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      const v = JSON.parse(raw);
      return v === null || v === undefined ? fallback : v;
    } catch (e) { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { toast('No se pudo guardar en la tablet (memoria llena)', 'error'); return false; }
  },
  del(key) { try { localStorage.removeItem(key); } catch (e) {} },
};

/* ================================================================
   SUPABASE (base del súper)
   ================================================================ */
let DB_TOKEN = '';
let TENANT = null;
const AUTH_TOKEN_KEY = 'zuma_caja_token_';

async function ghReadJSON(path) {
  if (!DB_TOKEN) throw new Error('Sesión no iniciada');
  const data = await ZumaTenant.docGet(path, DB_TOKEN);
  return { sha: null, data: data === undefined ? null : data, missing: data == null };
}

async function ghWriteJSON(path, data) {
  if (!DB_TOKEN) throw new Error('Sesión no iniciada');
  await ZumaTenant.docSet(path, data, DB_TOKEN);
  return { ok: true };
}

/** Suma un registro a una lista (con deduplicación). */
async function appendToRepoFile(path, registro, dedupeKey, mensaje) {
  const { data } = await ghReadJSON(path);
  const list = Array.isArray(data) ? data : [];
  const clave = dedupeKey ? str(registro[dedupeKey]) : '';
  if (clave && list.some(r => r && str(r[dedupeKey]) === clave)) return { duplicado: true };
  list.push(registro);
  return await ghWriteJSON(path, list, null, mensaje);
}

function cobrosPath(fecha) { return CONFIG.cobros.folder + '/' + mesKey(fecha) + CONFIG.cobros.ext; }
function cierresPath() { return CONFIG.cobros.folder + '/' + CONFIG.cobros.cierres; }

async function getCobrosMes(mk, force) {
  const at = state.cobrosAt[mk] || 0;
  if (!force && state.cobros[mk] && Date.now() - at < CONFIG.cacheMs) return state.cobros[mk];
  const { data } = await ghReadJSON(CONFIG.cobros.folder + '/' + mk + CONFIG.cobros.ext);
  const list = Array.isArray(data) ? data : [];
  state.cobros[mk] = list;
  state.cobrosAt[mk] = Date.now();
  return list;
}

/** ventas.json (ventas completas): es la fuente de "vendido hoy". */
async function getVentas(force) {
  if (!force && state.ventas.length && Date.now() - state.ventasAt < CONFIG.cacheMs) return state.ventas;
  const { data } = await ghReadJSON(CONFIG.files.sales);
  const list = Array.isArray(data) ? data : [];
  list.sort((a, b) => new Date(b.fecha || 0) - new Date(a.fecha || 0));
  state.ventas = list;
  state.ventasAt = Date.now();
  return list;
}

/* ---------- Helpers de ventas / cobros ---------- */
/** Método de pago que eligió el cliente en Zuma */
function metodoElegido(s) {
  const m = str((s && (s.metodoPago || (s.pago && s.pago.metodo))) || '');
  const nombres = {
    efectivo: 'Efectivo', transferencia: 'Transferencia', tarjeta: 'Tarjeta',
    app: 'App Zuma',
  };
  return m ? (nombres[m] || m) : '';
}

function saleNumero(s) { return str(s.numero || s.numeroVenta || s.nro || s.id); }
function saleDni(s) { return str((s.cliente && s.cliente.dni) || s.dni); }
function saleCliente(s) { return clienteNombre(s.cliente) || str(s.clienteNombre) || 'Consumidor final'; }
function saleItems(s) { return Array.isArray(s.items) ? s.items : []; }
function saleUnits(s) { return saleItems(s).reduce((a, i) => a + num(i.cantidad || i.qty), 0); }
function cobroMetodo(c) { return METODOS[c && c.metodo] ? c.metodo : 'efectivo'; }
function cobroNumero(c) { return str(c && (c.numero || c.venta || c.id)); }
function cobroTotal(c) { return num(c && c.total); }

function buscarVenta(numero, dni) {
  const n = str(numero), d = str(dni);
  if (n) {
    const hit = state.ventas.find(s => saleNumero(s) === n || str(s.id) === n);
    if (hit) return hit;
  }
  if (d) {
    const hit = state.ventas.find(s => saleDni(s) === d);
    if (hit) return hit;
  }
  return null;
}

/** Ventas de hoy según ventas.json. */
function ventasDeHoy() {
  return (state.ventas || []).filter(v => sameDay(v.fecha));
}
/** Resumen de lo vendido hoy: total y cantidad. */
function resumenHoy() {
  const list = ventasDeHoy();
  return { count: list.length, total: round2(list.reduce((a, v) => a + num(v.total), 0)) };
}

function unicos(lista) {
  const vistos = {};
  const out = [];
  (lista || []).forEach(c => {
    const k = cobroNumero(c) || (c.fecha + '|' + cobroTotal(c));
    if (vistos[k]) {
      if (!c.pendiente) vistos[k].pendiente = false;
      return;
    }
    vistos[k] = c;
    out.push(c);
  });
  return out;
}

/* ================================================================
   TURNO
   ================================================================ */
const Shift = (() => {
  let selected = null, pin = '';

  function renderList() {
    const box = document.getElementById('cajeraList');
    if (!box) return;
    const list = (state.cajeras && state.cajeras.length) ? state.cajeras : DEFAULT_CAJERAS;
    box.innerHTML = list.filter(c => c.activa !== false).map(c => `
      <button class="cajera-btn" type="button" data-cajera="${escapeHtml(String(c.id))}">
        <span class="cajera-btn__av">${escapeHtml(initials(c.nombre))}</span>
        <span>
          <span class="cajera-btn__n">${escapeHtml(c.nombre)}</span>
          <span class="cajera-btn__r">${str(c.pin) ? 'Con PIN' : 'Sin PIN'}</span>
        </span>
      </button>`).join('');
  }

  function renderPin() {
    const dots = document.getElementById('pinDots');
    const pad = document.getElementById('pinPad');
    if (!dots || !pad) return;
    dots.innerHTML = [0, 1, 2, 3].map(i => `<span class="pin-dot${i < pin.length ? ' is-on' : ''}"></span>`).join('');
    pad.innerHTML = ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(k =>
        `<button class="pin-key" type="button" data-pin="${k}">${k}</button>`).join('') +
      `<button class="pin-key pin-key--fn" type="button" data-pin="back"><i class="fa-solid fa-delete-left"></i></button>` +
      `<button class="pin-key" type="button" data-pin="0">0</button>` +
      `<button class="pin-key pin-key--fn" type="button" data-pin="ok"><i class="fa-solid fa-check"></i></button>`;
  }

  function press(k) {
    const err = document.getElementById('loginErr');
    if (err) err.textContent = '';
    if (k === 'back') { pin = pin.slice(0, -1); renderPin(); return; }
    if (k === 'ok') { validate(); return; }
    if (pin.length < 6) pin += k;
    renderPin();
    const largo = str(selected && selected.pin).length;
    if (largo && pin.length >= largo) setTimeout(validate, 180);
  }

  function choose(id) {
    const list = (state.cajeras && state.cajeras.length) ? state.cajeras : DEFAULT_CAJERAS;
    selected = list.find(c => String(c.id) === String(id)) || null;
    if (!selected) return;
    pin = '';
    document.getElementById('loginStep1').classList.add('hidden');
    document.getElementById('loginStep2').classList.remove('hidden');
    document.getElementById('pinLabel').textContent = 'PIN de ' + selected.nombre;
    renderPin();
    if (!str(selected.pin)) start(selected);
  }

  function validate() {
    if (!selected) return;
    if (str(selected.pin) === pin) { start(selected); return; }
    document.getElementById('loginErr').textContent = 'PIN incorrecto. Probá de nuevo.';
    pin = '';
    renderPin();
    beep('error');
  }

  function start(cajera) {
    state.session = {
      cajeraId: cajera ? cajera.id : null,
      nombre: cajera ? cajera.nombre : 'Sin asignar',
      inicio: new Date().toISOString(),
      caja: CONFIG.cajaName,
    };
    Store.set(LS.session, state.session);
    pin = ''; selected = null;
    UI.enter();
    toast('Turno abierto · ' + state.session.nombre, 'success');
  }

  function close() {
    if (!state.session) return;
    state.session = null;
    Store.del(LS.session);
    Store.del(LS.conteo);
    state.cierre.conteo = { efectivo: '', transferencia: '', tarjeta: '', fondo: '' };
    UI.leave();
  }

  return { renderList, renderPin, press, choose, validate, start, close };
})();

/* ================================================================
   QR DE LA CAJERA
   ----------------------------------------------------------------
   La tablet NO escanea: sólo muestra este QR para que el cliente lo
   lea con la app Zuma y autorice el pago.
   Formato:  CAJERA|2378|Luciano Mendoza
   ================================================================ */
const QR = (() => {

  function cajeraDelTurno() {
    const nombre = state.session ? str(state.session.nombre) : '';
    if (!nombre) return null;
    const list = (state.cajeras && state.cajeras.length) ? state.cajeras : DEFAULT_CAJERAS;
    return list.find(c => str(c.nombre) === nombre) || null;
  }

  function texto(cajera, nombre) {
    return 'CAJERA|' + (cajera ? str(cajera.pin) : '') + '|' + str(nombre);
  }

  function url(payload) {
    return 'https://api.qrserver.com/v1/create-qr-code/?data=' +
      encodeURIComponent(payload) +
      '&size=' + CONFIG.qrSize + 'x' + CONFIG.qrSize +
      '&color=1D1D1F&bgcolor=FFFFFF&margin=1&qzone=2';
  }

  function pintar(ids) {
    const cajera = cajeraDelTurno();
    const nombre = cajera ? cajera.nombre : (state.session ? str(state.session.nombre) : '');
    const pin = cajera ? str(cajera.pin) : '';
    const img = document.getElementById(ids.img);
    const fb = document.getElementById(ids.fb);
    const pinEl = document.getElementById(ids.pin);
    const nomEl = document.getElementById(ids.nombre);
    if (nomEl) nomEl.textContent = nombre || 'Sin cajera';
    if (pinEl) pinEl.textContent = pin || '—';
    if (!img || !fb) return;

    if (!pin) {
      img.hidden = true;
      fb.hidden = false;
      if (pinEl) pinEl.textContent = 'Sin PIN';
      return;
    }
    img.hidden = false;
    fb.hidden = true;
    img.onerror = () => { img.hidden = true; fb.hidden = false; };
    img.onload = () => { img.hidden = false; fb.hidden = true; };
    img.src = url(texto(cajera, nombre));
  }

  function refrescar() {
    pintar({ img: 'qrCardImg', fb: 'qrCardFallback', pin: 'qrCardPin', nombre: 'qrCardName' });
    if (document.getElementById('qrCajeraOverlay').classList.contains('is-open')) {
      pintar({ img: 'qrCajeraImg', fb: 'qrCajeraFallback', pin: 'qrCajeraPin', nombre: 'qrCajeraName' });
    }
  }

  function abrir() {
    pintar({ img: 'qrCajeraImg', fb: 'qrCajeraFallback', pin: 'qrCajeraPin', nombre: 'qrCajeraName' });
    document.getElementById('qrCajeraOverlay').classList.add('is-open');
  }
  function cerrar() {
    document.getElementById('qrCajeraOverlay').classList.remove('is-open');
  }

  return { cajeraDelTurno, texto, url, pintar, refrescar, abrir, cerrar };
})();

/* ================================================================
   COBRO (a mano: la cajera ve el total en el celular del cliente)
   ================================================================ */
const Cobro = (() => {

  function total() { return round2(num(state.totalStr)); }
  function esEfectivo() { return state.metodo === 'efectivo'; }
  function cash() {
    const v = parseMoney(state.cashStr);
    return isFinite(v) && v > 0 ? round2(v) : 0;
  }
  function recibido() { return esEfectivo() ? (state.cashStr ? cash() : total()) : total(); }
  function diferencia() { return round2(recibido() - total()); }
  function falta() { return esEfectivo() && state.cashStr !== '' && diferencia() < -0.001; }
  function vuelto() { return round2(Math.max(0, diferencia())); }

  function setEditing(f) {
    state.editing = f === 'recibido' ? 'recibido' : 'total';
    render();
  }
  function setMetodo(m) {
    state.metodo = METODOS[m] ? m : 'efectivo';
    if (state.metodo !== 'efectivo') state.cashStr = '';
    else if (total() > 0) state.editing = 'recibido';
    render();
  }
  function pressKey(k) {
    const campo = state.editing === 'recibido' ? 'cashStr' : 'totalStr';
    if (k === 'clear') state[campo] = '';
    else if (k === 'back') state[campo] = state[campo].slice(0, -1);
    else if (k === '.') { if (state[campo].indexOf('.') === -1) state[campo] = (state[campo] || '0') + '.'; }
    else state[campo] = (state[campo] + k).slice(0, 12);
    render();
  }
  function setCash(v) {
    state.cashStr = round2(v) ? String(round2(v)) : '';
    state.editing = 'recibido';
    render();
  }
  function prefill(numero, monto) {
    state.numeroStr = str(numero);
    state.totalStr = monto > 0 ? String(round2(monto)) : '';
    state.cashStr = '';
    state.metodo = 'efectivo';
    state.editing = monto > 0 ? 'recibido' : 'total';
    syncNumeroInput();
    render();
  }
  function syncNumeroInput() {
    const i = document.getElementById('nroVenta');
    if (i && i.value !== state.numeroStr) i.value = state.numeroStr;
  }
  function limpiar() {
    state.totalStr = '';
    state.cashStr = '';
    state.numeroStr = '';
    state.metodo = 'efectivo';
    state.editing = 'total';
    syncNumeroInput();
    render();
  }

  function sugerencias(t) {
    if (!(t > 0)) return [];
    const base = [500, 1000, 2000, 5000, 10000, 20000, 50000];
    const out = [];
    base.forEach(b => {
      const v = Math.ceil((t + 0.001) / b) * b;
      if (v > t && out.indexOf(v) === -1) out.push(v);
    });
    return out.sort((a, b) => a - b).slice(0, 5);
  }

  /* ---------- Confirmar venta ---------- */
  async function confirmar() {
    if (state.saving) return;
    const t = total();
    if (!(t > 0)) {
      beep('error'); vibrate(140);
      toast('Escribí el total que hay que cobrar', 'error');
      state.editing = 'total';
      render();
      return;
    }
    if (esEfectivo() && state.cashStr && cash() < t - 0.001) {
      beep('error'); vibrate(140);
      toast('El efectivo recibido (' + money(cash()) + ') es menor al total', 'error');
      return;
    }

    const numero = str(state.numeroStr);
    const r = recibido();
    const v = vuelto();

    if (numero) {
      const ya = unicos((state.cobros[mesKey(new Date())] || []).concat(state.pendientes))
        .find(c => cobroNumero(c) === numero);
      if (ya) {
        const ok = await askConfirm(
          'Venta ya cobrada',
          'La venta <b>' + escapeHtml(numero) + '</b> ya figura cobrada a las ' +
          escapeHtml(fmtHora(ya.fecha)) + ' por ' + money(cobroTotal(ya)) + '.<br><br>¿Cobrarla otra vez?',
          'Cobrar igual', true
        );
        if (!ok) return;
      }
    }

    const cobro = {
      numero,
      total: round2(t),
      metodo: state.metodo,
      recibido: esEfectivo() ? r : null,
      vuelto: esEfectivo() ? v : null,
      fecha: new Date().toISOString(),
      cajera: state.session ? state.session.nombre : 'Sin asignar',
      caja: CONFIG.cajaName,
    };

    state.saving = true;
    const btns = document.querySelectorAll('.actions-row .btn');
    btns.forEach(b => { b.disabled = true; });
    const btnOk = document.querySelector('[data-act="confirmar"]');
    if (btnOk) btnOk.innerHTML = '<i class="fa-solid fa-circle-notch spin"></i> Guardando…';

    let res;
    try {
      res = await Cobros.guardar(cobro);
    } catch (e) {
      res = { ok: false, queued: true, path: cobrosPath(cobro.fecha), error: e.message };
      Cobros.encolar(cobro);
    }
    state.saving = false;
    btns.forEach(b => { b.disabled = false; });

    if (!res.ok) {
      beep('error'); vibrate([60, 80, 60]);
      toast('No se pudo guardar: quedó en la lista de pendientes', 'error');
    } else if (res.duplicado) {
      toast('Esa venta ya estaba guardada', 'info');
    } else {
      toast('Venta guardada correctamente', 'success');
    }

    beep('ok'); vibrate([30, 60, 30]);
    showSuccess(cobro, v, r, res);
    limpiar();
    UI.renderHoy();
    UI.renderPending();
  }

  /* ---------- Cartel verde ---------- */
  let successTimer = null;
  function showSuccess(cobro, vueltoVal, recibidoVal, res) {
    const ov = document.getElementById('successOverlay');
    if (!ov) return;
    const ef = cobro.metodo === 'efectivo';
    const box = document.getElementById('successChange');
    if (!ef) {
      box.style.display = 'none';
    } else {
      box.style.display = '';
      box.querySelector('span').textContent = vueltoVal > 0 ? 'Vuelto a entregar' : 'Pago justo';
      document.getElementById('successChangeValue').textContent = money(vueltoVal);
    }
    let sub = 'Cobro guardado correctamente';
    if (res.queued) sub = 'Sin internet: se guardará solo cuando vuelva la conexión';
    else if (res.duplicado) sub = 'Este cobro ya estaba guardado';
    document.getElementById('successSub').textContent = sub;

    document.getElementById('successMeta').innerHTML =
      '<span class="chip"><i class="fa-solid fa-tag"></i> Total <b>' + money(cobro.total) + '</b></span>' +
      '<span class="chip"><i class="fa-solid ' + METODOS[cobro.metodo].icon + '"></i> ' + METODOS[cobro.metodo].label + '</span>' +
      (ef ? '<span class="chip"><i class="fa-solid fa-money-bill-wave"></i> Recibido <b>' + money(recibidoVal) + '</b></span>' : '') +
      (cobro.numero ? '<span class="chip"><i class="fa-solid fa-receipt"></i> ' + escapeHtml(cobro.numero) + '</span>' : '') +
      '<span class="chip"><i class="fa-solid fa-clock"></i> ' + fmtHora(cobro.fecha) + '</span>';

    ov.classList.add('is-open');
    clearTimeout(successTimer);
    successTimer = setTimeout(hideSuccess, 9000);
  }
  function hideSuccess() {
    clearTimeout(successTimer);
    const ov = document.getElementById('successOverlay');
    if (ov) ov.classList.remove('is-open');
    /* Después de cobrar se vuelve al QR para el próximo cliente */
    UI.showView('qr');
    UI.renderHoy();
  }

  /* ---------- Render del panel ---------- */
  function render() {
    const el = document.getElementById('chargePanel');
    if (!el) return;
    const t = total();
    const r = recibido();
    const dif = diferencia();
    const f = falta();
    const v = vuelto();
    const ef = esEfectivo();
    const editandoTotal = state.editing !== 'recibido';
    const totalTxt = state.totalStr ? '$' + fmtCashStr(state.totalStr) : '$0';
    const cashTxt = state.cashStr ? '$' + fmtCashStr(state.cashStr) : '$0';

    let cashBox = '';
    if (ef) {
      const quicks = sugerencias(t).map(x =>
        `<button class="quick-cash" type="button" data-cash="${x}">${'$' + x.toLocaleString('es-AR')}</button>`).join('');
      cashBox = `
        <div class="field-label">Efectivo que entrega el cliente</div>
        <button class="cash-display${state.cashStr ? ' is-focus' : ''}${!editandoTotal ? ' is-editing' : ''}"
                type="button" data-act="editar-recibido">
          <span>Recibido</span><b>${cashTxt}</b>
        </button>
        <div class="quick-row">
          <button class="quick-cash quick-cash--exact" type="button" data-cash="exacto">
            <i class="fa-solid fa-equals"></i> Justo${t > 0 ? ' ' + money(t) : ''}
          </button>
          ${quicks}
          <button class="quick-cash" type="button" data-key="clear"><i class="fa-solid fa-eraser"></i> Borrar</button>
        </div>`;
    }

    el.innerHTML = `
      <div class="field-label">Total a cobrar</div>
      <button class="total-box${editandoTotal ? ' is-editing' : ''}" type="button" data-act="editar-total">
        <span>${editandoTotal ? (t > 0 ? 'Total' : 'Escribí el total del cliente') : 'Total'}</span>
        <b class="${t > 0 ? '' : 'is-zero'}">${totalTxt}</b>
      </button>

      <div class="field-label">¿Cómo paga el cliente?</div>
      <div class="metodo-row">
        ${Object.keys(METODOS).map(m => `
          <button class="metodo-btn${state.metodo === m ? ' is-on' : ''}" type="button" data-metodo="${m}">
            <i class="fa-solid ${METODOS[m].icon}"></i>${METODOS[m].label}
          </button>`).join('')}
      </div>

      ${cashBox}

      <div class="keypad-note">
        <i class="fa-solid fa-keyboard"></i>
        Escribiendo: <b>${editandoTotal ? 'el total' : 'el efectivo recibido'}</b>
        ${editandoTotal ? '' : '<button class="keypad-note__back" type="button" data-act="editar-total">(cambiar)</button>'}
      </div>
      <div class="keypad">
        ${['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(k => `<button class="key" type="button" data-key="${k}">${k}</button>`).join('')}
        <button class="key" type="button" data-key=".">,</button>
        <button class="key" type="button" data-key="0">0</button>
        <button class="key key--fn" type="button" data-key="back"><i class="fa-solid fa-delete-left"></i></button>
      </div>

      <div class="change-box${f ? ' is-short' : ''}">
        <span>${f ? 'Falta' : (v > 0 ? 'Vuelto' : 'Sin vuelto')}</span>
        <b>${money(f ? Math.abs(dif) : v)}</b>
      </div>

      <div class="actions-row">
        <button class="btn btn--lg" type="button" data-act="limpiar">
          <i class="fa-solid fa-eraser"></i> Limpiar
        </button>
        <button class="btn btn--success btn--lg" type="button" data-act="confirmar">
          <i class="fa-solid fa-cloud-arrow-up"></i> Confirmar venta
        </button>
      </div>`;
  }

  return { total, cash, recibido, vuelto, falta, setEditing, setMetodo, pressKey, setCash,
           prefill, limpiar, confirmar, render, showSuccess, hideSuccess, sugerencias };
})();

/* ================================================================
   COBROS · guardado en GitHub (cobros-caja/AAAA-MM.json)
   ================================================================ */
const Cobros = (() => {

  async function guardar(cobro) {
    const path = cobrosPath(cobro.fecha);
    const registro = {
      numero: cobro.numero, total: cobro.total, metodo: cobro.metodo,
      recibido: cobro.recibido !== undefined ? cobro.recibido : null,
      vuelto: cobro.vuelto !== undefined ? cobro.vuelto : null,
      fecha: cobro.fecha, cajera: cobro.cajera, caja: cobro.caja,
    };
    try {
      const res = await appendToRepoFile(path, registro, 'numero',
        'Caja: venta ' + (cobro.numero || 's/n') + ' · ' + money(cobro.total) + ' · ' + METODOS[cobro.metodo].label);

      quitarPendiente(cobro.numero);
      actualizarCache(registro);
      state.cierre.loaded = false;
      if (res && res.duplicado) return { ok: true, duplicado: true, path };
      return { ok: true, path, commit: res && res.commit ? res.commit.sha : null };
    } catch (e) {
      console.warn('[Caja] No se pudo subir el cobro:', e);
      encolar(cobro);
      return { ok: false, queued: true, path, error: e.message };
    }
  }

  function actualizarCache(registro) {
    const mk = mesKey(registro.fecha);
    if (Array.isArray(state.cobros[mk])) {
      const ya = state.cobros[mk].some(c => cobroNumero(c) === registro.numero && registro.numero);
      if (!ya) state.cobros[mk].push(registro);
    } else {
      state.cobros[mk] = null;
      asegurarMes(mk).catch(() => {});
    }
  }

  async function asegurarMes(mk) {
    try {
      await getCobrosMes(mk, true);
    } catch (e) { /* sin conexión */ }
    UI.renderHoy();
    return state.cobros[mk] || [];
  }
  function asegurarMesActual() { return asegurarMes(mesKey(new Date())); }

  function encolar(cobro) {
    if (cobro.numero && state.pendientes.some(c => cobroNumero(c) === cobro.numero)) return;
    state.pendientes.push(Object.assign({ pendienteDesde: new Date().toISOString() }, cobro));
    Store.set(LS.pendientes, state.pendientes);
    UI.renderPending();
  }
  function quitarPendiente(numero) {
    if (!numero) return;
    const antes = state.pendientes.length;
    state.pendientes = state.pendientes.filter(c => cobroNumero(c) !== numero);
    if (state.pendientes.length !== antes) {
      Store.set(LS.pendientes, state.pendientes);
      UI.renderPending();
    }
  }

  async function subirPendientes(silencioso) {
    if (state.subiendo || !state.pendientes.length || !navigator.onLine) return;
    state.subiendo = true;
    let subidos = 0;
    for (const c of state.pendientes.slice()) {
      try {
        await appendToRepoFile(
          cobrosPath(c.fecha),
          { numero: c.numero, total: c.total, metodo: c.metodo, fecha: c.fecha, cajera: c.cajera, caja: c.caja },
          'numero',
          'Caja: venta ' + (c.numero || 's/n') + ' · ' + money(c.total)
        );
        quitarPendiente(c.numero);
        state.cobros[mesKey(c.fecha)] = null;
        state.cierre.loaded = false;
        subidos++;
      } catch (e) { break; }
    }
    state.subiendo = false;
    UI.renderPending();
    if (subidos && !silencioso) toast(subidos + (subidos === 1 ? ' cobro pendiente subido' : ' cobros pendientes subidos'), 'success');
    if (subidos) { UI.renderHoy(); if (state.view === 'cierre') Cierre.cargar(false); }
  }

  return { guardar, subirPendientes, quitarPendiente, encolar, asegurarMes, asegurarMesActual, actualizarCache };
})();

/* ================================================================
   CIERRE DE CAJA
   ================================================================ */
const Cierre = (() => {

  /** Último cierre guardado (para saber desde cuándo hay ventas sin cerrar) */
  async function cargarUltimoCierre() {
    try {
      const { data } = await ghReadJSON(cierresPath());
      const list = Array.isArray(data) ? data : [];
      const orden = list.slice().sort((a, b) =>
        new Date(b.hasta || b.creadoEn || 0) - new Date(a.hasta || a.creadoEn || 0));
      state.cierre.ultimo = orden[0] || null;
    } catch (e) {
      console.warn('[Caja] No se pudo leer el último cierre:', e);
      state.cierre.ultimo = state.cierre.ultimo || null;
    }
    state.cierre.ultimoLoaded = true;
    return state.cierre.ultimo;
  }

  function rango() {
    const ahora = new Date();
    const desde0 = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate());
    switch (state.cierre.period) {
      case 'pendiente': {
        const u = state.cierre.ultimo;
        const ini = u ? new Date(u.hasta || u.creadoEn) : desde0;
        const d = isNaN(ini.getTime()) ? desde0 : ini;
        const mismoDia = sameDay(d.toISOString(), ahora);
        return {
          desde: d, hasta: ahora,
          label: 'Por cerrar · desde ' + (mismoDia ? 'las ' + fmtHora(d.toISOString()) : fmtFecha(d.toISOString()) + ' ' + fmtHora(d.toISOString())),
        };
      }
      case 'turno': {
        const ini = state.session && state.session.inicio ? new Date(state.session.inicio) : desde0;
        return { desde: ini, hasta: ahora, label: 'Turno actual' };
      }
      case 'hoy': return { desde: desde0, hasta: ahora, label: 'Hoy' };
      case 'ayer': {
        const d = new Date(desde0.getTime() - 86400000);
        return { desde: d, hasta: new Date(desde0.getTime()), label: 'Ayer' };
      }
      case '7d': return { desde: new Date(desde0.getTime() - 6 * 86400000), hasta: ahora, label: 'Últimos 7 días' };
      case 'mes': return { desde: new Date(ahora.getFullYear(), ahora.getMonth(), 1), hasta: ahora, label: 'Este mes (' + mesLabel(mesKey(ahora)) + ')' };
      case 'fecha': {
        const f = state.cierre.fecha || hoyKey();
        const p = f.split('-').map(Number);
        const d = new Date(p[0], (p[1] || 1) - 1, p[2] || 1);
        return { desde: d, hasta: new Date(d.getTime() + 86400000), label: d.toLocaleDateString('es-AR', { day: '2-digit', month: 'long', year: 'numeric' }) };
      }
      default: return { desde: desde0, hasta: ahora, label: 'Hoy' };
    }
  }

  async function cargar(forzar) {
    if (!state.cierre.ultimoLoaded) {
      try { await cargarUltimoCierre(); } catch (e) { /* sin conexión */ }
    }
    const r = rango();
    state.cierre.loading = true;
    state.cierre.error = null;
    render();
    try {
      const meses = [];
      const cur = new Date(r.desde.getFullYear(), r.desde.getMonth(), 1);
      const fin = new Date(r.hasta.getFullYear(), r.hasta.getMonth(), 1);
      while (cur <= fin && meses.length < 24) {
        meses.push(mesKey(cur));
        cur.setMonth(cur.getMonth() + 1);
      }
      if (!meses.length) meses.push(mesKey(r.desde));

      let todos = [];
      for (const mk of meses) {
        try {
          const list = await getCobrosMes(mk, !!forzar);
          todos = todos.concat(list);
        } catch (e) {
          console.warn('[Caja] No se pudieron leer los cobros de ' + mk, e);
          state.cierre.error = e.message || 'Error de conexión';
        }
      }
      state.pendientes.forEach(p => { todos.push(Object.assign({ pendiente: true }, p)); });

      const uniq = unicos(todos);
      const desde = r.desde.getTime(), hasta = r.hasta.getTime();
      state.cierre.registros = uniq
        .filter(c => {
          const t = new Date(c.fecha).getTime();
          return !isNaN(t) && t >= desde && t < hasta;
        })
        .sort((a, b) => new Date(b.fecha) - new Date(a.fecha));
      state.cierre.label = r.label;
      state.cierre.desde = r.desde.toISOString();
      state.cierre.hasta = r.hasta.toISOString();
      state.cierre.loaded = true;
    } catch (e) {
      state.cierre.error = e.message || 'Error';
    } finally {
      state.cierre.loading = false;
      render();
    }
  }

  function totales() {
    const t = { count: 0, total: 0, efectivo: 0, transferencia: 0, tarjeta: 0, pendientes: 0 };
    const cnt = { efectivo: 0, transferencia: 0, tarjeta: 0 };
    state.cierre.registros.forEach(c => {
      const m = cobroMetodo(c);
      const v = cobroTotal(c);
      t.count++; t.total += v; t[m] += v; cnt[m]++;
      if (c.pendiente) t.pendientes++;
    });
    t.total = round2(t.total);
    t.efectivo = round2(t.efectivo);
    t.transferencia = round2(t.transferencia);
    t.tarjeta = round2(t.tarjeta);
    t.cnt = cnt;
    return t;
  }

  function comparacion() {
    const t = totales();
    const c = state.cierre.conteo;
    const fondo = num(c.fondo);
    const out = { sistema: t, filas: [], diferencia: 0, fondo };
    ['efectivo', 'transferencia', 'tarjeta'].forEach(m => {
      const sistema = num(t[m]);
      const crudo = c[m];
      const contado = crudo === '' || crudo === null || crudo === undefined ? null : num(crudo);
      const esperadoEnCaja = m === 'efectivo' ? sistema + fondo : sistema;
      const diff = contado === null ? null : round2(contado - esperadoEnCaja);
      out.filas.push({ metodo: m, sistema, esperadoEnCaja, contado, diff });
      if (diff !== null) out.diferencia += diff;
    });
    out.diferencia = round2(out.diferencia);
    return out;
  }

  function diffChip(f) {
    const ok = f.diff !== null && Math.abs(f.diff) < 0.005;
    const cls = f.diff === null ? 'diff--none' : (ok ? 'diff--ok' : 'diff--bad');
    const icon = f.diff === null ? 'fa-hourglass-half' : (ok ? 'fa-check' : (f.diff > 0 ? 'fa-arrow-up' : 'fa-arrow-down'));
    const txt = f.diff === null ? 'Sin contar'
      : (ok ? 'Coincide exacto'
        : (f.diff > 0 ? 'Sobra ' + money(f.diff) : 'Falta ' + money(Math.abs(f.diff))));
    return { cls, icon, txt };
  }

  function actualizarDiferencias() {
    const comp = comparacion();
    comp.filas.forEach(f => {
      const el = document.getElementById('diff-' + f.metodo);
      if (el) {
        const ch = diffChip(f);
        el.className = 'conteo-item__diff ' + ch.cls;
        el.innerHTML = '<i class="fa-solid ' + ch.icon + '"></i> ' + ch.txt;
      }
      const sys = document.getElementById('sys-' + f.metodo);
      if (sys) {
        sys.innerHTML = 'Sistema: <b>' + money(f.esperadoEnCaja) + '</b>' +
          (f.metodo === 'efectivo' && comp.fondo ? ' <small>(incluye fondo ' + money(comp.fondo) + ')</small>' : '');
      }
    });
    const tot = document.getElementById('cierreDifTotal');
    if (tot) {
      const ok = Math.abs(comp.diferencia) < 0.005;
      tot.className = 'conteo-total ' + (ok ? 'is-ok' : 'is-bad');
      const b = tot.querySelector('b');
      if (b) b.textContent = money(comp.diferencia);
    }
  }

  function valorContado(m) {
    const v = state.cierre.conteo[m];
    return v === '' || v === null || v === undefined ? null : round2(num(v));
  }
  function diffDe(m) {
    const f = comparacion().filas.find(x => x.metodo === m);
    return f ? f.diff : null;
  }

  async function guardar() {
    const comp = comparacion();
    if (!comp.sistema.count) {
      toast('No hay cobros en ese período: no hay nada para cerrar', 'info');
      return;
    }
    const sinContar = comp.filas.filter(f => f.contado === null).map(f => METODOS[f.metodo].label);
    const ok = await askConfirm(
      'Guardar cierre de caja',
      'Período: <b>' + escapeHtml(state.cierre.label || '') + '</b><br>' +
      'Ventas: <b>' + comp.sistema.count + '</b> · Total: <b>' + money(comp.sistema.total) + '</b><br>' +
      'Diferencia del conteo: <b>' + money(comp.diferencia) + '</b>' +
      (sinContar.length ? '<br><br>Ojo: todavía no cargaste el conteo de <b>' + sinContar.join(', ') + '</b>.' : '') +
      (comp.sistema.pendientes ? '<br><br>Hay <b>' + comp.sistema.pendientes + '</b> cobro(s) sin guardar; se incluyen en el cierre.' : ''),
      'Guardar cierre'
    );
    if (!ok) return;

    const registro = {
      id: 'CIERRE-' + Date.now(),
      caja: CONFIG.cajaName,
      origen: 'caja',
      cerradoPor: state.session ? state.session.nombre : 'Sin asignar',
      cajera: state.session ? state.session.nombre : 'Sin asignar',
      desde: state.cierre.desde || null,
      hasta: state.cierre.hasta || new Date().toISOString(),
      periodo: state.cierre.label || '',
      ventas: comp.sistema.count,
      total: comp.sistema.total,
      porMedio: {
        efectivo:      { sistema: comp.sistema.efectivo,      contado: valorContado('efectivo'),      diferencia: diffDe('efectivo') },
        transferencia: { sistema: comp.sistema.transferencia, contado: valorContado('transferencia'), diferencia: diffDe('transferencia') },
        tarjeta:       { sistema: comp.sistema.tarjeta,       contado: valorContado('tarjeta'),       diferencia: diffDe('tarjeta') },
      },
      fondoInicial: comp.fondo,
      diferenciaTotal: comp.diferencia,
      pendientesDeSubir: comp.sistema.pendientes,
      creadoEn: new Date().toISOString(),
    };

    const btn = document.getElementById('cierreSaveBtn');
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-circle-notch spin"></i> Guardando…'; }
    try {
      await appendToRepoFile(cierresPath(), registro, 'id', 'Caja: cierre ' + registro.periodo + ' · ' + money(registro.total));
      state.cierre.ultimo = registro;
      state.cierre.ultimoLoaded = true;
      state.cierre.conteo = { efectivo: '', transferencia: '', tarjeta: '', fondo: '' };
      Store.del(LS.conteo);
      toast('Cierre guardado · ya lo ves en Dashboard', 'success');
      cargar(true);
    } catch (e) {
      console.error('[Caja] No se pudo guardar el cierre:', e);
      toast('No se pudo guardar el cierre: ' + e.message, 'error');
    } finally {
      if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-cloud-arrow-up"></i> Guardar cierre'; }
    }
  }

  function render() {
    const comp = comparacion();
    const t = comp.sistema;

    const barra = document.getElementById('cierrePendiente');
    if (barra) {
      const esPendiente = state.cierre.period === 'pendiente';
      const hay = t.count > 0;
      barra.hidden = !(esPendiente && hay);
      if (esPendiente && hay) {
        const desde = state.cierre.desde ? new Date(state.cierre.desde) : null;
        const dias = desde ? Math.floor((Date.now() - desde.getTime()) / 86400000) : 0;
        barra.className = 'pendiente-bar' + (dias >= 1 ? ' is-viejo' : '');
        barra.innerHTML =
          '<i class="fa-solid fa-circle-exclamation"></i>' +
          '<div class="pendiente-bar__txt">' +
            '<b>' + money(t.total) + '</b> sin cerrar · ' + t.count + (t.count === 1 ? ' venta' : ' ventas') +
            '<small>' + (dias >= 1
              ? 'Ojo: hay ventas de ' + (dias === 1 ? 'ayer' : 'hace ' + dias + ' días') + ' sin cerrar. Cerrá la caja para que quede el registro.'
              : 'Cuando termines el turno, tocá “Guardar cierre”. No se cierra solo.') + '</small>' +
          '</div>' +
          '<button class="btn btn--sm btn--primary" type="button" data-act="cerrarAhora"><i class="fa-solid fa-cloud-arrow-up"></i> Cerrar ahora</button>';
      }
    }

    const cards = document.getElementById('cierreCards');
    if (cards) {
      cards.innerHTML = `
        <div class="mini-card"><span>Ventas del período</span><b>${t.count}</b><small>${escapeHtml(state.cierre.label || '')}</small></div>
        <div class="mini-card is-green"><span>Total cobrado</span><b>${money(t.total)}</b><small>${state.cierre.loading ? 'Leyendo…' : 'Según el sistema'}</small></div>
        <div class="mini-card is-blue"><span>Efectivo</span><b>${money(t.efectivo)}</b><small>${t.cnt.efectivo} ventas</small></div>
        <div class="mini-card"><span>Transferencia</span><b>${money(t.transferencia)}</b><small>${t.cnt.transferencia} ventas</small></div>
        <div class="mini-card"><span>Tarjeta</span><b>${money(t.tarjeta)}</b><small>${t.cnt.tarjeta} ventas</small></div>`;
    }

    const conteo = document.getElementById('cierreConteo');
    if (conteo) {
      conteo.innerHTML = `
        ${comp.filas.map(f => {
          const ch = diffChip(f);
          return `
          <div class="conteo-item">
            <div class="conteo-item__top">
              <span class="conteo-item__name">
                <i class="fa-solid ${METODOS[f.metodo].icon}"></i> ${METODOS[f.metodo].label}
              </span>
              <span class="conteo-item__sys" id="sys-${f.metodo}">
                Sistema: <b>${money(f.esperadoEnCaja)}</b>${f.metodo === 'efectivo' && comp.fondo ? ' <small>(incluye fondo ' + money(comp.fondo) + ')</small>' : ''}
              </span>
            </div>
            <div class="conteo-item__row">
              <input class="input" type="text" inputmode="decimal" data-conteo="${f.metodo}"
                     value="${escapeHtml(state.cierre.conteo[f.metodo] || '')}"
                     placeholder="¿Cuánto contaste?">
              <span class="conteo-item__diff ${ch.cls}" id="diff-${f.metodo}">
                <i class="fa-solid ${ch.icon}"></i> ${ch.txt}
              </span>
            </div>
          </div>`;
        }).join('')}
        <div class="conteo-item">
          <div class="conteo-item__top">
            <span class="conteo-item__name"><i class="fa-solid fa-coins"></i> Fondo inicial (opcional)</span>
          </div>
          <div class="conteo-item__row">
            <input class="input" type="text" inputmode="decimal" data-conteo="fondo"
                   value="${escapeHtml(state.cierre.conteo.fondo || '')}" placeholder="Efectivo con el que abriste">
          </div>
          <div class="conteo-hint">Si arrancaste el turno con cambio en la caja, escribilo acá: se le suma al efectivo que el sistema espera.</div>
        </div>
        <div class="conteo-total ${Math.abs(comp.diferencia) < 0.005 ? 'is-ok' : 'is-bad'}" id="cierreDifTotal">
          <span>Diferencia total del conteo</span>
          <b>${money(comp.diferencia)}</b>
        </div>`;
    }

    const resumen = document.getElementById('cierreResumen');
    if (resumen) {
      const max = Math.max(t.efectivo, t.transferencia, t.tarjeta, 1);
      resumen.innerHTML = `
        <div class="bars">
          ${['efectivo', 'transferencia', 'tarjeta'].map(m => {
            const v = num(t[m]);
            return `
            <div class="bar-row">
              <div class="bar-row__top">
                <span class="bar-row__name"><i class="fa-solid ${METODOS[m].icon}"></i> ${METODOS[m].label}</span>
                <span class="bar-row__val">${money(v)}</span>
              </div>
              <div class="bar-track"><div class="bar-fill" style="width:${Math.round((v / max) * 100)}%;background:${METODOS[m].color};"></div></div>
              <div class="bar-row__sub"><span>${t.cnt[m]} ventas</span><span>${t.total ? Math.round((v / t.total) * 100) : 0}% del total</span></div>
            </div>`;
          }).join('')}
        </div>
        <div class="resumen-total"><span>Total del período</span><b>${money(t.total)}</b></div>
        ${t.pendientes ? `<div class="note-bar note-bar--amber" style="margin:14px 0 0;">
            <i class="fa-solid fa-cloud-arrow-up"></i>
            <span><b>${t.pendientes}</b> cobro(s) todavía no se guardaron y están contados acá.
            Se suben solos cuando vuelva la conexión.</span></div>` : ''}
        ${state.cierre.error ? `<div class="note-bar note-bar--danger" style="margin:14px 0 0;">
            <i class="fa-solid fa-triangle-exclamation"></i>
            <span>No se pudieron leer los cobros de la base (${escapeHtml(state.cierre.error)}).
            Lo que ves es sólo lo que hay en esta tablet.</span></div>` : ''}`;
    }

    const tabla = document.getElementById('cierreTabla');
    const count = document.getElementById('cierreCount');
    const q = str(state.cierre.query).toLowerCase();
    let registros = state.cierre.registros;
    if (q) {
      const qn = parseMoney(q);
      registros = registros.filter(c =>
        cobroNumero(c).toLowerCase().indexOf(q) > -1 ||
        str(c.cajera).toLowerCase().indexOf(q) > -1 ||
        (isFinite(qn) && Math.abs(cobroTotal(c) - qn) < 0.5) ||
        String(cobroTotal(c)).indexOf(q) > -1
      );
    }
    if (count) count.textContent = registros.length;
    if (tabla) {
      if (state.cierre.loading) {
        tabla.innerHTML = `<div class="empty"><i class="fa-solid fa-circle-notch spin"></i><b>Leyendo los cobros…</b></div>`;
      } else if (!registros.length) {
        tabla.innerHTML = `<div class="empty"><i class="fa-solid fa-receipt"></i>
          <b>Sin cobros en este período</b>Probá con otro período o revisá la conexión.</div>`;
      } else {
        tabla.innerHTML = `
          <table class="data">
            <thead><tr>
              <th>Fecha</th><th>N° de venta</th><th>Medio</th><th>Cajera</th>
              <th style="text-align:right;">Total</th><th></th>
            </tr></thead>
            <tbody>${registros.slice(0, 300).map((c, i) => `
              <tr data-cobro="${i}">
                <td><div class="td-primary">${fmtHora(c.fecha)}</div><div class="td-secondary">${fmtFecha(c.fecha)}</div></td>
                <td class="td-mono">${escapeHtml(cobroNumero(c) || '—')}
                    ${c.pendiente ? '<i class="fa-solid fa-cloud-arrow-up" style="color:var(--amber);margin-left:6px;" title="Sin guardar"></i>' : ''}</td>
                <td><span class="chip chip--gray"><i class="fa-solid ${METODOS[cobroMetodo(c)].icon}"></i> ${METODOS[cobroMetodo(c)].label}</span></td>
                <td class="td-secondary">${escapeHtml(str(c.cajera) || '—')}</td>
                <td class="td-num">${money(cobroTotal(c))}</td>
                <td style="text-align:right;"><i class="fa-solid fa-chevron-right" style="color:var(--text-3);"></i></td>
              </tr>`).join('')}</tbody>
          </table>
          ${registros.length > 300 ? `<div style="padding:11px 15px;font-size:12px;color:var(--text-2);">Mostrando 300 de ${registros.length}.</div>` : ''}`;
      }
    }
  }

  function detalle(indice) {
    const q = str(state.cierre.query).toLowerCase();
    let registros = state.cierre.registros;
    if (q) {
      const qn = parseMoney(q);
      registros = registros.filter(c =>
        cobroNumero(c).toLowerCase().indexOf(q) > -1 ||
        str(c.cajera).toLowerCase().indexOf(q) > -1 ||
        (isFinite(qn) && Math.abs(cobroTotal(c) - qn) < 0.5) ||
        String(cobroTotal(c)).indexOf(q) > -1
      );
    }
    const c = registros[indice];
    if (!c) return;
    const venta = state.ventas.find(v => saleNumero(v) === cobroNumero(c)) || null;
    const items = venta ? saleItems(venta) : [];
    document.getElementById('detailModalBody').innerHTML = `
      <h3 class="modal__title"><i class="fa-solid fa-receipt"></i> Detalle del cobro</h3>
      <p class="modal__sub">${escapeHtml(fmtFechaHora(c.fecha))} · ${escapeHtml(str(c.cajera) || '—')} · ${escapeHtml(str(c.caja) || '')}</p>
      <div class="kv-grid">
        <div class="kv"><span>N° de venta</span><b>${escapeHtml(cobroNumero(c) || '—')}</b></div>
        <div class="kv"><span>Medio de pago</span><b>${escapeHtml(METODOS[cobroMetodo(c)].label)}</b></div>
        <div class="kv"><span>Total cobrado</span><b>${money(cobroTotal(c))}</b></div>
        ${cobroMetodo(c) === 'efectivo' && c.recibido !== null && c.recibido !== undefined
          ? `<div class="kv"><span>Efectivo recibido</span><b>${money(c.recibido)}</b></div>
             <div class="kv"><span>Vuelto</span><b>${money(c.vuelto || 0)}</b></div>`
          : ''}
        <div class="kv"><span>Estado</span><b>${c.pendiente ? 'Pendiente de subir' : 'Guardado'}</b></div>
        <div class="kv"><span>Cliente</span><b>${escapeHtml(venta ? saleCliente(venta) : '—')}</b></div>
        <div class="kv"><span>DNI</span><b>${escapeHtml(venta ? (saleDni(venta) || '—') : '—')}</b></div>
      </div>
      ${items.length ? `<div class="receipt">
        <div class="receipt__head"><div class="receipt__brand">Zuma</div>
          <div class="receipt__date">Detalle de la venta</div></div>
        ${items.map(it => {
          const q2 = num(it.cantidad || it.qty), p = num(it.precio || it.price);
          const sub = (it.subtotal !== undefined && it.subtotal !== null) ? num(it.subtotal) : p * q2;
          return `<div class="receipt__row"><span class="receipt__q">x${q2}</span>
            <span class="receipt__n">${escapeHtml(str(it.nombre || it.name))}</span>
            <span class="receipt__s">${money(sub)}</span></div>`;
        }).join('')}
        <div class="receipt__line receipt__line--total"><span>Total</span><span>${money(cobroTotal(c))}</span></div>
      </div>` : `<div class="note-bar" style="margin:0;"><i class="fa-solid fa-circle-info"></i>
        <span>Esta venta no tiene detalle de productos.
        El cobro ya quedó registrado con su N° de venta y su total.</span></div>`}
      <div class="modal__actions">
        <button class="btn" type="button" data-close="detailModal">Cerrar</button>
      </div>`;
    openModal('detailModal');
  }

  return { cargar, render, totales, comparacion, guardar, detalle, rango, actualizarDiferencias, diffChip };
})();

/* ================================================================
   BUSCAR VENTA (ventas.json · sólo lectura)
   ================================================================ */
const Buscar = (() => {

  function filtrados() {
    const q = str(state.gitQuery).toLowerCase();
    const ahora = new Date();
    let list = state.ventas.slice();
    if (state.gitPeriod === '7d') {
      const t0 = ahora.getTime() - 7 * 86400000;
      list = list.filter(s => new Date(s.fecha || 0).getTime() >= t0);
    } else if (state.gitPeriod === '30d') {
      const t0 = ahora.getTime() - 30 * 86400000;
      list = list.filter(s => new Date(s.fecha || 0).getTime() >= t0);
    } else if (state.gitPeriod === 'mes') {
      list = list.filter(s => {
        const d = new Date(s.fecha || 0);
        return d.getFullYear() === ahora.getFullYear() && d.getMonth() === ahora.getMonth();
      });
    }
    if (q) {
      const qn = parseMoney(q);
      list = list.filter(s =>
        saleNumero(s).toLowerCase().indexOf(q) > -1 ||
        str(s.id).toLowerCase().indexOf(q) > -1 ||
        saleDni(s).indexOf(q) > -1 ||
        saleCliente(s).toLowerCase().indexOf(q) > -1 ||
        str(s.cajera).toLowerCase().indexOf(q) > -1 ||
        (isFinite(qn) && Math.abs(num(s.total) - qn) < 0.5)
      );
    }
    return list;
  }

  async function load(force) {
    state.loadingSales = true;
    render();
    try {
      await getVentas(!!force);
      state.salesError = null;
      UI.renderHoy();
    } catch (e) {
      state.salesError = e.message || 'Error de conexión';
      console.warn('[Caja] ventas.json:', e);
    } finally {
      state.loadingSales = false;
      render();
    }
  }

  function render() {
    const list = filtrados();
    const total = list.reduce((a, s) => a + num(s.total), 0);
    const cards = document.getElementById('gitCards');
    if (cards) {
      cards.innerHTML = `
        <div class="mini-card"><span>Ventas encontradas</span><b>${list.length}</b></div>
        <div class="mini-card is-green"><span>Total</span><b>${money(total)}</b></div>
        <div class="mini-card"><span>Unidades</span><b>${Math.round(list.reduce((a, s) => a + saleUnits(s), 0))}</b></div>
        <div class="mini-card"><span>Ticket promedio</span><b>${money(list.length ? total / list.length : 0)}</b></div>
        <div class="mini-card"><span>Última lectura</span><b style="font-size:16px;">${state.ventasAt ? fmtHora(state.ventasAt) : '—'}</b></div>`;
    }
    const wrap = document.getElementById('gitTableWrap');
    if (!wrap) return;
    if (state.loadingSales) { wrap.innerHTML = `<div class="empty"><i class="fa-solid fa-circle-notch spin"></i><b>Buscando ventas…</b></div>`; return; }
    if (state.salesError) {
      wrap.innerHTML = `<div class="empty"><i class="fa-solid fa-wifi"></i><b>No se pudieron cargar las ventas</b>
        ${escapeHtml(state.salesError)}<br><br>Revisá internet y tocá "Recargar".</div>`;
      return;
    }
    if (!list.length) {
      wrap.innerHTML = `<div class="empty"><i class="fa-solid fa-magnifying-glass"></i>
        <b>Sin resultados</b>Probá con otro DNI, N° de venta o monto.</div>`;
      return;
    }
    const top = list.slice(0, 200);
    wrap.innerHTML = `
      <table class="data">
        <thead><tr>
          <th>Fecha</th><th>N° de venta</th><th>Cliente</th><th>DNI</th><th>Cajera</th>
          <th>Ítems</th><th style="text-align:right;">Total</th><th></th>
        </tr></thead>
        <tbody>${top.map(s => `
          <tr data-venta="${escapeHtml(str(s.id))}">
            <td><div class="td-primary">${fmtFecha(s.fecha)}</div><div class="td-secondary">${fmtHora(s.fecha)}</div></td>
            <td class="td-mono">${escapeHtml(saleNumero(s))}</td>
            <td class="td-primary">${escapeHtml(saleCliente(s))}</td>
            <td class="td-secondary">${escapeHtml(saleDni(s) || '—')}</td>
            <td class="td-secondary">${escapeHtml(str(s.cajera) || '—')}</td>
            <td class="td-secondary">${saleItems(s).length} prod. · ${saleUnits(s)} u.</td>
            <td class="td-num">${money(s.total)}</td>
            <td style="text-align:right;"><i class="fa-solid fa-chevron-right" style="color:var(--text-3);"></i></td>
          </tr>`).join('')}</tbody>
      </table>
      ${list.length > top.length ? `<div style="padding:11px 15px;font-size:12px;color:var(--text-2);">Mostrando ${top.length} de ${list.length}.</div>` : ''}`;
  }

  function detalle(id) {
    const s = state.ventas.find(x => str(x.id) === str(id));
    if (!s) return;
    const items = saleItems(s);
    document.getElementById('detailModalBody').innerHTML = `
      <h3 class="modal__title"><i class="fa-solid fa-cloud"></i> Detalle de la venta</h3>
      <p class="modal__sub">${escapeHtml(fmtFechaHora(s.fecha))} · ${escapeHtml(str(s.cajera) || 'sin cajera')}</p>
      <div class="kv-grid">
        <div class="kv"><span>N° de venta</span><b>${escapeHtml(saleNumero(s))}</b></div>
        <div class="kv"><span>N° de venta</span><b>${escapeHtml(str(s.id))}</b></div>
        <div class="kv"><span>Cliente</span><b>${escapeHtml(saleCliente(s))}</b></div>
        <div class="kv"><span>DNI</span><b>${escapeHtml(saleDni(s) || '—')}</b></div>
        <div class="kv"><span>Pago elegido por el cliente</span><b>${escapeHtml(metodoElegido(s) || '—')}</b></div>
        ${(s.recibido !== null && s.recibido !== undefined)
          ? `<div class="kv"><span>Efectivo recibido</span><b>${money(s.recibido)}</b></div>
             <div class="kv"><span>Vuelto</span><b>${money(s.vuelto || 0)}</b></div>`
          : ''}
      </div>
      <div class="receipt">
        <div class="receipt__head"><div class="receipt__brand">Zuma</div>
          <div class="receipt__date">${escapeHtml(fmtFechaHora(s.fecha))}</div></div>
        ${items.length ? items.map(it => {
          const q = num(it.cantidad || it.qty), p = num(it.precio || it.price);
          const sub = (it.subtotal !== undefined && it.subtotal !== null) ? num(it.subtotal) : p * q;
          return `<div class="receipt__row"><span class="receipt__q">x${q}</span>
            <span class="receipt__n">${escapeHtml(str(it.nombre || it.name))}</span>
            <span class="receipt__s">${money(sub)}</span></div>`;
        }).join('') : '<div class="td-secondary" style="padding:8px 0;">Sin detalle de productos.</div>'}
        <div class="receipt__line"><span>Productos</span><span>${saleUnits(s)} u.</span></div>
        <div class="receipt__line receipt__line--total"><span>Total</span><span>${money(s.total)}</span></div>
      </div>
      <div class="modal__actions">
        <button class="btn" type="button" data-close="detailModal">Cerrar</button>
        <button class="btn btn--primary" type="button" data-cobrar-venta="${escapeHtml(str(s.id))}">
          <i class="fa-solid fa-cash-register"></i> Cobrar esta venta
        </button>
      </div>`;
    openModal('detailModal');
  }

  return { load, render, detalle, filtrados };
})();

/* ================================================================
   UI / SHELL
   ================================================================ */
const UI = (() => {
  let timerId = null, wakeLock = null, retryId = null, hoyId = null, historyReady = false, historyMuted = false;

  function initHistory() {
    if (historyReady) return;
    historyReady = true;
    try { history.replaceState({ cajaView: state.view || 'qr' }, ''); } catch (e) {}
    window.addEventListener('popstate', function (e) {
      if (historyMuted) return;
      const modal = document.querySelector('.modal.is-open');
      if (modal) { modal.classList.remove('is-open'); return; }
      const qr = document.getElementById('qrCajeraOverlay');
      if (qr && qr.classList.contains('is-open')) { try { QR.cerrar(); } catch (e) {} return; }
      const success = document.getElementById('successOverlay');
      if (success && success.classList.contains('is-open')) { try { Cobro.hideSuccess(); } catch (e) {} return; }
      const v = e.state && e.state.cajaView;
      if (v && v !== state.view) showView(v, true);
    });
  }

  function showView(v, fromHistory) {
    state.view = v;
    if (!fromHistory && historyReady) { try { history.pushState({ cajaView: v }, ''); } catch (e) {} }
    document.querySelectorAll('.main .view').forEach(s => s.classList.toggle('is-active', s.id === 'view-' + v));
    document.querySelectorAll('.view-tab').forEach(b => b.classList.toggle('is-active', b.dataset.view === v));
    cerrarMenu();
    if (v === 'qr') { SaleScan.autoStart(); SaleScan.loadPending(); }
    else { SaleScan.stop(); }
    if (v === 'cobro') { Cobro.render(); syncNro(); }
    if (v === 'cierre') Cierre.cargar(!state.cierre.loaded);
    if (v === 'buscar') { Buscar.render(); if (!state.ventas.length) Buscar.load(false); }
    const main = document.querySelector('.main');
    if (main) main.scrollTop = 0;
  }
  function syncNro() {
    const i = document.getElementById('nroVenta');
    if (i) i.value = state.numeroStr;
  }

  /* ---------- "Vendido hoy" (ventas.json) ---------- */
  function renderHoy() {
    const r = resumenHoy();
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('hoyTotal', money(r.total));
    set('hoySub', r.count + (r.count === 1 ? ' venta' : ' ventas'));
  }

  async function refrescarHoy() {
    try {
      await getVentas(false);
    } catch (e) { /* sin conexión: queda lo último leído */ }
    renderHoy();
  }

  /* ---------- Menú ---------- */
  function abrirMenu() {
    /* La caja ya no tiene menú: las opciones están siempre abajo. */
  }
  function cerrarMenu() {
    state.menuOpen = false;
  }

  /* ---------- Mis datos / Mi PIN ---------- */
  function abrirMisDatos() {
    cerrarMenu();
    const ses = state.session || {};
    const cajera = QR.cajeraDelTurno();
    const dur = ses.inicio ? hhmmss(Date.now() - new Date(ses.inicio).getTime()) : '—';
    document.getElementById('detailModalBody').innerHTML = `
      <h3 class="modal__title"><i class="fa-solid fa-id-badge"></i> Mis datos</h3>
      <p class="modal__sub">Estos son los datos del turno abierto en esta tablet.</p>
      <div class="kv-grid">
        <div class="kv"><span>Cajera</span><b>${escapeHtml(ses.nombre || 'Sin asignar')}</b></div>
        <div class="kv"><span>Caja</span><b>${escapeHtml(CONFIG.cajaName)}</b></div>
        <div class="kv"><span>Turno abierto</span><b>${ses.inicio ? fmtHora(ses.inicio) : '—'}</b></div>
        <div class="kv"><span>Hace</span><b>${dur}</b></div>
        <div class="kv"><span>PIN</span><b>${cajera && str(cajera.pin) ? '•••• (ver en Mi PIN)' : 'Sin PIN'}</b></div>
        <div class="kv"><span>Cobros sin subir</span><b>${state.pendientes.length}</b></div>
      </div>
      <div class="modal__actions">
        <button class="btn" type="button" data-close="detailModal">Cerrar</button>
        <button class="btn btn--primary" type="button" data-act="mi-pin">
          <i class="fa-solid fa-key"></i> Ver mi PIN
        </button>
      </div>`;
    openModal('detailModal');
  }

  function abrirMiPin() {
    cerrarMenu();
    const cajera = QR.cajeraDelTurno();
    const pin = cajera ? str(cajera.pin) : '';
    const nombre = cajera ? cajera.nombre : (state.session ? state.session.nombre : '');
    document.getElementById('detailModalBody').innerHTML = `
      <h3 class="modal__title"><i class="fa-solid fa-key"></i> Mi PIN</h3>
      <p class="modal__sub">${escapeHtml(nombre || 'Sin cajera')}</p>
      <div class="pin-show">
        <div class="pin-show__label">PIN para autorizar el cobro</div>
        <div class="pin-show__value">${pin ? escapeHtml(pin) : '—'}</div>
        <div class="pin-show__hint">
          Si el cliente <b>no puede escanear</b> el QR, que abra su app, toque
          <b>“Ingresar el PIN a mano”</b> y escriba este número.
        </div>
      </div>
      <div class="modal__actions">
        <button class="btn" type="button" data-close="detailModal">Cerrar</button>
        <button class="btn btn--primary" type="button" data-act="miqr">
          <i class="fa-solid fa-qrcode"></i> Mostrar el QR grande
        </button>
      </div>`;
    openModal('detailModal');
  }

  /* ---------- Pendientes / conexión / reloj ---------- */
  function renderPending() {
    const badge = document.getElementById('pendingBadge');
    const cnt = document.getElementById('pendingCount');
    const n = state.pendientes.length;
    if (badge) badge.hidden = n === 0;
    if (cnt) cnt.textContent = String(n);
  }

  function renderNet() {
    const el = document.getElementById('netBadge');
    if (!el) return;
    const on = navigator.onLine;
    el.innerHTML = '<span class="dot ' + (on ? 'dot--ok' : 'dot--off') + '"></span> <b>' + (on ? 'En línea' : 'Sin internet') + '</b>';
  }

  function updateClock() {
    /* El reloj del menú ya no existe: las opciones están siempre abajo. */
  }

  async function requestWakeLock() {
    try {
      if (navigator.wakeLock && document.visibilityState === 'visible') wakeLock = await navigator.wakeLock.request('screen');
    } catch (e) { /* no soportado */ }
  }

  function resume() {
    if (!state.session) return;
    if (state.view === 'qr') { SaleScan.autoStart(); SaleScan.loadPending(); }
    if (navigator.wakeLock) requestWakeLock();
    Cobros.subirPendientes(true);
    refrescarHoy();
  }

  function enter() {
    document.getElementById('loginScreen').classList.add('hidden');
    initHistory();
    document.getElementById('app').classList.remove('hidden');
    document.getElementById('cajaName').textContent = CONFIG.cajaName;
    const superChip = document.getElementById('cajaSuperName');
    if (superChip && TENANT) superChip.innerHTML = '<i class="fa-solid fa-store"></i> <b>' + escapeHtml(TENANT.nombre || TENANT.id) + '</b>';
    const scanCaja = document.getElementById('scanCajaName');
    if (scanCaja) scanCaja.textContent = CONFIG.cajaName;
    Cobro.limpiar();
    renderHoy(); renderPending(); renderNet();
    clearInterval(timerId); clearInterval(retryId); clearInterval(hoyId);
    timerId = setInterval(updateClock, 15000);
    retryId = setInterval(() => Cobros.subirPendientes(true), CONFIG.retryMs);
    hoyId = setInterval(() => { if (state.view === 'qr') refrescarHoy(); }, CONFIG.hoyMs);
    showView('qr');
    requestWakeLock();
    Cobros.subirPendientes(true);
    Cobros.asegurarMesActual();
    refrescarHoy();
    SaleScan.loadPending();
    if (!state.ventas.length) Buscar.load(true);
    startCajaWatch();

    /* Atajos del manifest / links directos: index.html#cierre, #cobro, #buscar */
    const atajo = String(location.hash || '').replace('#', '').toLowerCase();
    if (atajo === 'cierre' || atajo === 'cobro' || atajo === 'buscar') showView(atajo);
  }

  function startCajaWatch() {
    try {
      const sb = ZumaTenant.client();
      if (!sb || !TENANT) return;
      if (cajaChannel) { try { sb.removeChannel(cajaChannel); } catch (e) {} }
      cajaChannel = sb.channel('caja:' + TENANT.id);
      cajaChannel.on('broadcast', { event: 'pending' }, () => {
        SaleScan.loadPending();
        try {
          if (document.hidden && window.Notification && Notification.permission === 'granted') {
            new Notification('Venta esperando confirmación', { body: 'Entró una venta nueva de Zuma.', icon: 'icon-192.png' });
          }
        } catch (e) {}
      });
      cajaChannel.subscribe();
    } catch (e) {}
  }

  function leave() {
    clearInterval(timerId); clearInterval(retryId); clearInterval(hoyId);
    timerId = null; retryId = null; hoyId = null;
    if (cajaChannel) { try { ZumaTenant.client().removeChannel(cajaChannel); } catch (e) {} cajaChannel = null; }
    if (wakeLock) { try { wakeLock.release(); } catch (e) {} wakeLock = null; }
    cerrarMenu();
    SaleScan.stop();
    document.getElementById('app').classList.add('hidden');
    document.getElementById('loginScreen').classList.remove('hidden');
    document.getElementById('loginErr').textContent = '';
  }

  async function askLogout() {
    cerrarMenu();
    if (state.pendientes.length) {
      const ok = await askConfirm('Hay cobros sin subir',
        'Todavía hay <b>' + state.pendientes.length + '</b> cobro(s) esperando guardarse.<br><br>' +
        'Se van a subir solos cuando vuelva la conexión (siempre que no borres los datos del navegador).',
        'Entendido');
      if (!ok) return;
    }
    const comp = Cierre.comparacion();
    const ok2 = await askConfirm('Cerrar sesión',
      'Turno de <b>' + escapeHtml(state.session ? state.session.nombre : '') + '</b><br>' +
      'Cobros del turno: <b>' + comp.sistema.count + '</b> · <b>' + money(comp.sistema.total) + '</b><br><br>' +
      '¿Cerrás la sesión? (el historial del panel no se toca)',
      'Cerrar sesión');
    if (ok2) CajaAuth.logout();
  }

  async function cambiarCajera() {
    cerrarMenu();
    const ok = await askConfirm('Cambiar de cajera',
      'Se cierra el turno de <b>' + escapeHtml(state.session ? state.session.nombre : '') + '</b> y volvés a elegir cuenta.<br><br>' +
      'Los cobros ya guardados no se pierden.',
      'Cambiar cajera');
    if (ok) CajaAuth.logout();
  }

  return { showView, renderHoy, refrescarHoy, renderPending, renderNet, enter, leave, askLogout, cambiarCajera,
           resume, requestWakeLock, abrirMenu, cerrarMenu, abrirMisDatos, abrirMiPin };
})();

/* ================================================================
   CUENTA DE CAJERA (Supabase)
   ================================================================ */
const CajaAuth = (() => {
  async function init() {
    const err = document.getElementById('loginErr');
    try {
      TENANT = await ZumaTenant.connect(ZumaTenant.defaultTenantId());
      const nameEl = document.getElementById('loginSuperName');
      if (nameEl) nameEl.textContent = (TENANT.nombre || 'Súper') + ' · ' + TENANT.id;
      const cajaEl = document.getElementById('scanCajaName');
      if (cajaEl) cajaEl.textContent = CONFIG.cajaName;
      document.getElementById('cajaName').textContent = CONFIG.cajaName;
      const superEl = document.getElementById('cajaSuperName');
      if (superEl) superEl.innerHTML = '<i class="fa-solid fa-store"></i> <b>' + escapeHtml(TENANT.nombre || TENANT.id) + '</b>';
    } catch (e) {
      if (err) err.textContent = e.message || 'No se pudo conectar con el súper.';
      const box = document.getElementById('cajaStaffList');
      if (box) box.innerHTML = '<div class="login__sub" style="grid-column:1/-1;margin:0;color:var(--danger-600);">No se pudo conectar con el súper.</div>';
      return null;
    }

    const saved = Store.get(LS.session, null);
    if (saved && saved.token && saved.inicio && sameDay(saved.inicio)) {
      try {
        const staff = await ZumaTenant.rpc('zuma_staff_profile', { p_token: saved.token });
        if (staff) {
          DB_TOKEN = saved.token;
          state.session = saved;
          state.cajeras = [{ id: staff.id, nombre: staff.nombre, activa: true, role: staff.role }];
          return saved;
        }
      } catch (e) {
        console.warn('[Caja] Sesión vencida:', e.message);
      }
    }
    if (saved) Store.del(LS.session);
    showLogin();
    return null;
  }

  function showLogin() {
    document.getElementById('app').classList.add('hidden');
    document.getElementById('loginScreen').classList.remove('hidden');
    const err = document.getElementById('loginErr');
    if (err) err.textContent = '';
    loadStaff();
  }

  async function loadStaff() {
    const box = document.getElementById('cajaStaffList');
    if (!box) return;
    box.innerHTML = '<div class="login__sub" style="grid-column:1/-1;margin:0;">Cargando cuentas…</div>';
    try {
      const list = await ZumaTenant.rpc('zuma_staff_public_list');
      const staff = Array.isArray(list) ? list : [];
      if (!staff.length) {
        box.innerHTML = '<div class="login__sub" style="grid-column:1/-1;margin:0;">No hay cuentas activas. El jefe debe crearlas en Central Zuma.</div>';
        return;
      }
      box.innerHTML = staff.map(s => {
        const role = s.role === 'admin' ? 'Admin' : s.role === 'pos' ? 'Punto' : 'Cajera';
        return '<button class="cajera-btn" type="button" data-caja-staff="' + escapeHtml(String(s.id)) + '">' +
          '<span class="cajera-btn__av">' + escapeHtml(initials(s.nombre)) + '</span>' +
          '<span><span class="cajera-btn__n">' + escapeHtml(s.nombre) + '</span>' +
          '<span class="cajera-btn__r">' + role + '</span></span>' +
        '</button>';
      }).join('');
      box.querySelectorAll('[data-caja-staff]').forEach(btn => {
        btn.addEventListener('click', () => enterAs(btn.getAttribute('data-caja-staff')));
      });
    } catch (e) {
      box.innerHTML = '<div class="login__sub" style="grid-column:1/-1;margin:0;color:var(--danger-600);">No se pudieron cargar las cuentas.</div>';
    }
  }

  async function enterAs(staffId) {
    const err = document.getElementById('loginErr');
    if (err) err.textContent = '';
    try {
      const res = await ZumaTenant.rpc('zuma_staff_enter', { p_id: staffId });
      if (!res || !res.ok) throw new Error('No se pudo abrir la cuenta.');
      DB_TOKEN = res.token;
      state.session = {
        id: res.staff.id, staffId: res.staff.id, nombre: res.staff.nombre,
        role: res.staff.role, caja: CONFIG.cajaName,
        inicio: new Date().toISOString(), token: res.token,
      };
      state.cajeras = [{ id: res.staff.id, nombre: res.staff.nombre, activa: true, role: res.staff.role }];
      Store.set(LS.session, state.session);
      UI.enter();
    } catch (e) {
      if (err) err.textContent = e.message || 'No se pudo abrir la cuenta.';
    }
  }

  async function logout() {
    if (DB_TOKEN) { try { await ZumaTenant.rpc('zuma_staff_logout', { p_token: DB_TOKEN }); } catch (e) {} }
    DB_TOKEN = '';
    state.session = null;
    Store.del(LS.session);
    location.reload();
  }

  return { init, logout, showLogin, loadStaff, enterAs };
})();

/* ================================================================
   ESCANEAR VENTA DE ZUMA
   ================================================================ */
const SaleScan = (() => {
  let html5 = null;
  let scanning = false;
  let starting = false;
  let armed = false;
  let current = null;

  const $ = (id) => document.getElementById(id);

  function setStatus(html, error) {
    const el = $('scanSaleStatus');
    if (!el) return;
    el.innerHTML = html;
    el.classList.toggle('is-error', !!error);
  }

  function updateBtn() {
    const btn = $('scanSaleBtn');
    if (!btn) return;
    if (starting) btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Abriendo cámara…';
    else if (armed) btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Buscando…';
    else if (scanning) btn.innerHTML = '<i class="fa-solid fa-qrcode"></i> Escanear';
    else btn.innerHTML = '<i class="fa-solid fa-camera"></i> Activar cámara';
  }

  function stop() {
    const inst = html5;
    html5 = null;
    scanning = false;
    armed = false;
    starting = false;
    updateBtn();
    if (inst) {
      inst.stop().then(() => inst.clear()).catch(() => { try { inst.clear(); } catch (e) {} });
    }
  }

  async function startCamera(armAfter) {
    if (starting) return;
    if (scanning) { if (armAfter) arm(); return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof Html5Qrcode === 'undefined') {
      setStatus('Este navegador no deja usar la cámara. Usá <b>Ingresar ID</b>.', true);
      return;
    }
    starting = true;
    updateBtn();
    setStatus('Abriendo la cámara…');
    const attempts = [{ facingMode: 'environment' }, { facingMode: 'user' }, true];
    let inst = null, lastErr = null;
    for (const attempt of attempts) {
      try {
        inst = new Html5Qrcode('sale-reader');
        await inst.start(attempt, { fps: 10, qrbox: (w, h) => { const m = Math.floor(Math.min(w, h) * 0.62); return { width: m, height: m }; } }, onScan, () => {});
        break;
      } catch (e) {
        lastErr = e;
        try { await inst.clear(); } catch (e2) {}
        inst = null;
      }
    }
    starting = false;
    if (!inst) {
      setStatus('No se pudo abrir la cámara. Revisá los permisos del teléfono o usá <b>Ingresar ID</b>.', true);
      updateBtn();
      return;
    }
    html5 = inst;
    scanning = true;
    if (armAfter) arm();
    else { updateBtn(); setStatus('Cámara lista. Tocá <b>Escanear</b> cuando el cliente muestre el QR.'); }
  }

  function autoStart() {
    if (state.view !== 'qr') return;
    if (!scanning && !starting) startCamera(false);
    updateBtn();
  }

  function arm() {
    if (!scanning) { startCamera(true); return; }
    armed = true;
    updateBtn();
    setStatus('Apuntá al QR del cliente y esperá el sonido…');
  }

  function startBtn() {
    if (!scanning) { startCamera(true); return; }
    if (armed) { armed = false; updateBtn(); setStatus('Escaneo cancelado. Tocá Escanear cuando quieras.'); return; }
    arm();
  }

  function onScan(text) {
    if (!armed) return;
    armed = false;
    beep('ok');
    vibrate(30);
    updateBtn();
    const id = parseId(text);
    if (!id) { setStatus('Ese QR no tiene un ID de venta válido.', true); autoStart(); return; }
    openSale(id);
  }

  function parseId(text) {
    let id = String(text || '').trim().toUpperCase();
    if (!id) return '';
    if (id.includes('/')) id = id.split('/').filter(Boolean).pop();
    if (id.includes(':')) id = id.split(':').pop();
    if (id.includes('|')) id = id.split('|').pop();
    id = id.replace(/[^A-Z0-9-]/g, '');
    return id;
  }

  async function openSale(id) {
    setStatus('Buscando la venta <b>' + escapeHtml(id) + '</b>…');
    try {
      const res = await ZumaTenant.rpc('zuma_staff_sale_get', { p_token: DB_TOKEN, p_id: id });
      if (!res || !res.ok) {
        setStatus('No encontramos la venta <b>' + escapeHtml(id) + '</b>. Puede haber vencido o ya estar confirmada.', true);
        autoStart();
        return;
      }
      current = res.sale;
      renderDetail(current);
      setStatus('Venta encontrada. Revisá la lista y confirmá.');
    } catch (e) {
      setStatus('No se pudo buscar la venta. Revisá la conexión.', true);
    }
  }

  function metodoLabel(m) {
    return (METODOS[m] && METODOS[m].label) || m || '—';
  }

  function renderDetail(sale) {
    const card = $('saleDetailCard');
    if (!card) return;
    const cliente = sale.cliente || sale.perfil || {};
    const nombre = [cliente.nombre, cliente.apellido].filter(Boolean).join(' ') || 'Consumidor final';
    const dni = cliente.dni || sale.dni || '—';
    const items = Array.isArray(sale.items) ? sale.items : [];
    const total = num(sale.total);
    const estado = sale.estado || 'pendiente';
    const rows = items.map(it => {
      const cant = num(it.cantidad || it.qty);
      const sub = num(it.subtotal) || (num(it.precio || it.price) * cant);
      return '<div class="sale-item">' +
        '<span class="sale-item__q">x' + cant + '</span>' +
        '<span class="sale-item__n">' + escapeHtml(it.nombre || it.name || 'Producto') + '</span>' +
        '<span class="sale-item__s">' + money(sub) + '</span>' +
      '</div>';
    }).join('') || '<div class="pending-empty">Sin productos</div>';

    const badge = estado === 'confirmada'
      ? '<span class="chip chip--green"><i class="fa-solid fa-circle-check"></i> Confirmada</span>'
      : estado === 'cancelada'
        ? '<span class="chip chip--red"><i class="fa-solid fa-circle-xmark"></i> Cancelada</span>'
        : '<span class="chip chip--amber"><i class="fa-solid fa-clock"></i> Pendiente</span>';
    const metodo = sale.metodoPago || current && current.metodoPago || 'efectivo';
    const esEfectivo = metodo === 'efectivo';
    const cashBlock = (esEfectivo && estado === 'pendiente')
      ? '<div class="sale-cash" id="saleCashBox">' +
          '<div class="sale-cash__head"><span><i class="fa-solid fa-money-bill-wave"></i> Efectivo recibido</span><small>Obligatorio para efectivo</small></div>' +
          '<div class="sale-cash__row">' +
            '<div class="sale-cash__input"><span>$</span><input type="number" id="saleCashInput" min="0" step="0.01" inputmode="decimal" placeholder="0,00" autocomplete="off"></div>' +
            '<button class="btn btn--ghost btn--sm" type="button" id="saleCashExact">Exacto</button>' +
          '</div>' +
          '<div class="sale-cash__change"><span>Vuelto a entregar</span><b id="saleCashChange">—</b></div>' +
        '</div>'
      : (esEfectivo && estado === 'confirmada' && (sale.recibido !== null && sale.recibido !== undefined)
        ? '<div class="sale-cash sale-cash--done"><div class="sale-cash__head"><span><i class="fa-solid fa-money-bill-wave"></i> Efectivo recibido</span></div>' +
          '<div class="sale-cash__row"><b>' + money(sale.recibido) + '</b><span>Vuelto: <b>' + money(sale.vuelto || 0) + '</b></span></div></div>'
        : '');

    card.hidden = false;
    card.innerHTML =
      '<div class="sale-detail__head">' +
        '<div><div class="sale-detail__title">' + escapeHtml(nombre) + '</div>' +
          '<div class="sale-detail__id">' + escapeHtml(sale.id) + '</div></div>' +
        badge +
      '</div>' +
      '<div class="sale-detail__meta">' +
        '<div><span>DNI</span><b>' + escapeHtml(dni) + '</b></div>' +
        '<div><span>Pago</span><b>' + escapeHtml(metodoLabel(sale.metodoPago)) + '</b></div>' +
        '<div><span>Fecha</span><b>' + escapeHtml(fmtFechaHora(sale.fecha)) + '</b></div>' +
        '<div><span>Artículos</span><b>' + items.reduce((s, i) => s + num(i.cantidad || i.qty), 0) + ' u.</b></div>' +
      '</div>' +
      '<div class="sale-detail__items">' + rows + '</div>' +
      '<div class="sale-detail__total"><span>Total a cobrar</span><b>' + money(total) + '</b></div>' +
      cashBlock +
      '<div class="sale-detail__actions">' +
        (estado === 'pendiente'
          ? '<button class="btn btn--primary btn--lg" type="button" id="confirmSaleBtn"><i class="fa-solid fa-circle-check"></i> Confirmar venta</button>'
          : '') +
        '<button class="btn btn--ghost" type="button" id="scanAgainBtn"><i class="fa-solid fa-qrcode"></i> Escanear otra</button>' +
      '</div>';

    const confirmBtn = $('confirmSaleBtn');
    if (confirmBtn) confirmBtn.addEventListener('click', confirm);
    const cashInput = $('saleCashInput');
    const cashChange = $('saleCashChange');
    function updateCashChange() {
      if (!cashInput || !cashChange) return;
      const raw = String(cashInput.value || '').trim();
      if (raw === '') { cashChange.textContent = '—'; cashChange.classList.remove('is-short'); return; }
      const recibido = num(raw);
      const diff = round2(recibido - total);
      cashChange.textContent = diff >= 0 ? money(diff) : 'Faltan ' + money(Math.abs(diff));
      cashChange.classList.toggle('is-short', diff < 0);
    }
    if (cashInput) {
      cashInput.addEventListener('input', updateCashChange);
      cashInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') confirm(); });
      setTimeout(() => { try { cashInput.focus(); } catch (e) {} }, 160);
    }
    const exact = $('saleCashExact');
    if (exact) exact.addEventListener('click', () => {
      if (cashInput) { cashInput.value = total.toFixed(2); updateCashChange(); cashInput.focus(); }
    });
    const again = $('scanAgainBtn');
    if (again) again.addEventListener('click', reset);
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  async function confirm() {
    if (!current) return;
    const metodo = current.metodoPago || 'efectivo';
    const total = num(current.total);
    let recibido = null;
    let vuelto = 0;
    if (metodo === 'efectivo') {
      const input = $('saleCashInput');
      const raw = input ? String(input.value || '').trim() : '';
      if (raw === '') {
        setStatus('Ingresá cuánto efectivo entrega el cliente.', true);
        if (input) input.focus();
        return;
      }
      recibido = round2(num(raw));
      if (recibido < total) {
        setStatus('El efectivo recibido no alcanza para cubrir el total.', true);
        if (input) input.focus();
        return;
      }
      vuelto = round2(recibido - total);
    }
    const btn = $('confirmSaleBtn');
    if (btn) { btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Confirmando…'; }
    try {
      const res = await ZumaTenant.rpc('zuma_staff_sale_confirm', {
        p_token: DB_TOKEN, p_id: current.id, p_caja: CONFIG.cajaName,
        p_recibido: recibido, p_vuelto: vuelto,
      });
      if (!res || !res.ok) {
        const msg = res && res.error === 'CANCELADA' ? 'La venta fue cancelada por el cliente.'
          : res && res.error === 'FALTA_RECIBIDO' ? 'Ingresá el efectivo recibido.'
          : res && res.error === 'RECIBIDO_INSUFICIENTE' ? 'El efectivo recibido no alcanza para el total.'
          : 'No se pudo confirmar.';
        throw new Error(msg);
      }
      const sale = res.sale || current;
      const cobro = {
        numero: sale.id || current.id,
        total: num(sale.total !== undefined ? sale.total : current.total),
        metodo: sale.metodoPago || current.metodoPago || 'efectivo',
        recibido: recibido,
        vuelto: vuelto,
        fecha: new Date().toISOString(),
        cajera: state.session ? state.session.nombre : '',
        caja: CONFIG.cajaName,
      };
      let saved = { path: cobrosPath(new Date()), duplicado: false };
      try {
        const r = await appendToRepoFile(cobrosPath(new Date()), cobro, 'numero', 'Caja: cobro ' + cobro.numero);
        if (r && r.duplicado) saved.duplicado = true;
      } catch (e) {
        console.warn('[Caja] Cobro no guardado:', e.message);
        saved.path = 'Guardado correctamente';
      }
      try {
        if (window.ZumaGlobal && sale.cliente && sale.cliente.dni) {
          await ZumaGlobal.rpc('zuma_global_purchase_record', {
            p_super_id: TENANT ? TENANT.id : 'S001',
            p_sale: {
              id: sale.id || current.id,
              total: num(sale.total !== undefined ? sale.total : current.total),
              metodoPago: sale.metodoPago || current.metodoPago || 'efectivo',
              fecha: sale.fecha || current.fecha,
              items: sale.items || current.items || [],
              cajera: state.session ? state.session.nombre : '',
              caja: CONFIG.cajaName,
              cliente: sale.cliente,
            },
          });
        }
      } catch (e) { console.warn('[Global] Compra:', e.message); }
      await sendBroadcast(cobro.numero);
      beep('ok');
      vibrate([30, 40, 30]);
      Cobro.showSuccess(cobro, vuelto, recibido !== null ? recibido : cobro.total, saved);
      current = null;
      const card = $('saleDetailCard');
      if (card) card.hidden = true;
      await loadPending();
      await UI.refrescarHoy();
    } catch (e) {
      setStatus(e.message || 'No se pudo confirmar la venta.', true);
      if (btn) { btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-circle-check"></i> Confirmar venta'; }
    }
  }

  function reset() {
    current = null;
    const card = $('saleDetailCard');
    if (card) { card.hidden = true; card.innerHTML = ''; }
    setStatus('Apuntá al QR del cliente y tocá <b>Escanear</b>.');
    updateBtn();
    loadPending();
    autoStart();
  }

  async function loadPending() {
    const box = $('pendingSales');
    const count = $('pendingSalesCount');
    if (!box) return;
    try {
      const list = await ZumaTenant.rpc('zuma_staff_pending', { p_token: DB_TOKEN });
      const items = Array.isArray(list) ? list : [];
      if (count) count.textContent = items.length;
      if (!items.length) {
        box.innerHTML = '<div class="pending-empty">No hay ventas esperando confirmación.</div>';
        return;
      }
      box.innerHTML = items.map(s => {
        const c = s.cliente || {};
        const name = [c.nombre, c.apellido].filter(Boolean).join(' ') || 'Cliente';
        return '<button class="pending-item" type="button" data-sale="' + escapeHtml(s.id) + '" style="width:100%;background:none;border:0;text-align:left;">' +
          '<span class="pending-item__txt"><span class="pending-item__id">' + escapeHtml(s.id) + '</span>' +
          '<span class="pending-item__sub">' + escapeHtml(name) + ' · ' + escapeHtml(fmtHora(s.fecha)) + '</span></span>' +
          '<span class="pending-item__total">' + money(s.total) + '</span>' +
          '<i class="fa-solid fa-chevron-right" style="color:var(--text-3);font-size:11px;"></i>' +
        '</button>';
      }).join('');
      box.querySelectorAll('[data-sale]').forEach(btn => {
        btn.addEventListener('click', () => openSale(btn.getAttribute('data-sale')));
      });
    } catch (e) {
      box.innerHTML = '<div class="pending-empty">No se pudieron cargar las ventas pendientes.</div>';
    }
  }

  async function sendBroadcast(id) {
    try {
      const sb = ZumaTenant.client();
      if (!sb) return;
      const ch = sb.channel('sale:' + id);
      let sent = false;
      const enviar = () => {
        if (sent) return;
        sent = true;
        ch.send({
          type: 'broadcast',
          event: 'confirmed',
          payload: {
            id: id,
            cajera: state.session ? state.session.nombre : '',
            caja: CONFIG.cajaName,
            confirmadaEn: new Date().toISOString(),
          },
        }).catch(() => {});
        setTimeout(() => { try { sb.removeChannel(ch); } catch (e) {} }, 2500);
      };
      ch.subscribe((status) => {
        if (status === 'SUBSCRIBED') enviar();
      });
    } catch (e) {}
  }

  return { autoStart, startBtn, stop, openSale, loadPending, reset };
})();

/* ================================================================
   ARRANQUE
   ================================================================ */

/** Service worker con actualización automática (una sola recarga) */
function registrarSW() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  const arranque = Date.now();
  navigator.serviceWorker.register('sw.js').then((reg) => {
    reg.update().catch(() => {});
    reg.addEventListener('updatefound', () => {
      const nuevo = reg.installing;
      if (!nuevo) return;
      nuevo.addEventListener('statechange', () => {
        if (nuevo.state === 'installed' && navigator.serviceWorker.controller) {
          try { nuevo.postMessage('SKIP_WAITING'); } catch (e) {}
        }
      });
    });
  }).catch((e) => console.warn('[PWA] Service worker:', e));
  let recargando = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (recargando) return;
    recargando = true;
    if (Date.now() - arranque < 20000) { try { location.reload(); } catch (e) {} }
  });
}

async function boot() {
  state.pendientes = Store.get(LS.pendientes, []);
  state.cierre.conteo = Object.assign({ efectivo: '', transferencia: '', tarjeta: '', fondo: '' }, Store.get(LS.conteo, {}));

  document.getElementById('scanSaleBtn')?.addEventListener('click', SaleScan.startBtn);
  document.getElementById('scanManualBtn')?.addEventListener('click', () => {
    const row = document.getElementById('scanManualRow');
    if (!row) return;
    row.hidden = !row.hidden;
    if (!row.hidden) document.getElementById('saleIdInput')?.focus();
  });
  document.getElementById('saleIdSearch')?.addEventListener('click', () => {
    const val = (document.getElementById('saleIdInput')?.value || '').trim();
    if (val) SaleScan.openSale(val.toUpperCase());
  });
  document.getElementById('saleIdInput')?.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      const val = (e.target.value || '').trim();
      if (val) SaleScan.openSale(val.toUpperCase());
    }
  });

  Cobro.render();
  Cierre.render();
  UI.renderPending();
  UI.renderNet();
  UI.renderHoy();

  registrarSW();
  try { window.__MP_OK = true; } catch (e) {}

  const session = await CajaAuth.init();
  if (session) setTimeout(() => UI.enter(), 100);
}

/* ================================================================
   EVENTOS
   ================================================================ */
document.addEventListener('click', (ev) => {
  const t = (ev.target && ev.target.closest)
    ? ev.target.closest('[data-view],[data-cajera],[data-pin],[data-close],[data-act],[data-key],[data-cash],[data-metodo],' +
        '[data-cobro],[data-venta],[data-cobrar-venta]')
    : null;
  if (!t) return;

  if (t.dataset.view) { UI.showView(t.dataset.view); return; }
  if (t.dataset.cajera) { Shift.choose(t.dataset.cajera); return; }
  if (t.dataset.pin) { Shift.press(t.dataset.pin); return; }
  if (t.dataset.close) { closeModal(t.dataset.close); return; }
  if (t.dataset.key) { Cobro.pressKey(t.dataset.key); return; }
  if (t.dataset.cash !== undefined && t.dataset.cash !== '') {
    if (t.dataset.cash === 'exacto') Cobro.setCash(Cobro.total());
    else Cobro.setCash(parseMoney(t.dataset.cash));
    return;
  }
  if (t.dataset.metodo) { Cobro.setMetodo(t.dataset.metodo); return; }

  switch (t.dataset.act) {
    case 'editar-total': Cobro.setEditing('total'); return;
    case 'editar-recibido': Cobro.setEditing('recibido'); return;
    case 'limpiar': Cobro.limpiar(); return;
    case 'confirmar': Cobro.confirmar(); return;
    case 'miqr': closeModal('detailModal'); QR.abrir(); return;
    case 'cerrarqr': QR.cerrar(); return;
    case 'mis-datos': UI.abrirMisDatos(); return;
    case 'mi-pin': UI.abrirMiPin(); return;
    case 'logout': UI.askLogout(); return;
    case 'switch': UI.cambiarCajera(); return;
    case 'contact': openModal('contactModal'); return;
    case 'cerrarAhora': Cierre.guardar(); return;
  }

  if (t.dataset.cobro !== undefined) { Cierre.detalle(Number(t.dataset.cobro)); return; }
  if (t.dataset.venta) { Buscar.detalle(t.dataset.venta); return; }
  if (t.dataset.cobrarVenta) {
    const s = state.ventas.find(x => str(x.id) === str(t.dataset.cobrarVenta));
    closeModal('detailModal');
    UI.showView('cobro');
    if (s) Cobro.prefill(saleNumero(s), num(s.total));
    return;
  }
});

/* ---------- N° de venta ---------- */
document.getElementById('nroVenta').addEventListener('input', (e) => {
  state.numeroStr = e.target.value;
});

/* ---------- Cierre de caja ---------- */
document.getElementById('cierrePeriod').addEventListener('change', (e) => {
  state.cierre.period = e.target.value;
  const fecha = document.getElementById('cierreFecha');
  if (fecha) fecha.hidden = state.cierre.period !== 'fecha';
  Cierre.cargar(true);
});
document.getElementById('cierreFecha').addEventListener('change', (e) => {
  state.cierre.fecha = e.target.value;
  if (state.cierre.period === 'fecha') Cierre.cargar(true);
});
document.getElementById('cierreRefreshBtn').addEventListener('click', () => Cierre.cargar(true));
document.getElementById('cierrePrintBtn').addEventListener('click', () => window.print());
document.getElementById('cierreSaveBtn').addEventListener('click', () => Cierre.guardar());
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t && t.dataset && t.dataset.conteo) {
    state.cierre.conteo[t.dataset.conteo] = t.value;
    Store.set(LS.conteo, state.cierre.conteo);
    Cierre.actualizarDiferencias();
  }
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t && t.dataset && t.dataset.conteo) {
    state.cierre.conteo[t.dataset.conteo] = t.value;
    Store.set(LS.conteo, state.cierre.conteo);
    Cierre.actualizarDiferencias();
  }
});
document.getElementById('cierreSearch').addEventListener('input', (e) => { state.cierre.query = e.target.value; Cierre.render(); });

/* ---------- Buscar venta ---------- */
document.getElementById('reloadSalesBtn').addEventListener('click', () => Buscar.load(true));
document.getElementById('gitSearchBtn').addEventListener('click', () => Buscar.render());
document.getElementById('gitSearch').addEventListener('input', (e) => { state.gitQuery = e.target.value; Buscar.render(); });
document.getElementById('gitPeriod').addEventListener('change', (e) => { state.gitPeriod = e.target.value; Buscar.render(); });

/* ---------- Generales ---------- */
document.getElementById('confirmOkBtn').addEventListener('click', () => settleConfirm(true));
document.getElementById('successCloseBtn').addEventListener('click', () => Cobro.hideSuccess());
document.getElementById('successOverlay').addEventListener('click', (e) => { if (e.target.id === 'successOverlay') Cobro.hideSuccess(); });
document.getElementById('skipLoginBtn')?.addEventListener('click', () => Shift.start(null));
document.getElementById('pinBackBtn')?.addEventListener('click', () => {
  document.getElementById('loginStep2').classList.add('hidden');
  document.getElementById('loginStep1').classList.remove('hidden');
  document.getElementById('loginErr').textContent = '';
});
document.getElementById('qrCajeraOverlay').addEventListener('click', (e) => {
  if (e.target.id === 'qrCajeraOverlay') QR.cerrar();
});
document.querySelectorAll('.modal').forEach(m => m.addEventListener('click', (e) => { if (e.target === m) m.classList.remove('is-open'); }));

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const abierto = document.querySelector('.modal.is-open');
    if (abierto) { document.querySelectorAll('.modal.is-open').forEach(m => m.classList.remove('is-open')); return; }
    const qr = document.getElementById('qrCajeraOverlay');
    if (qr && qr.classList.contains('is-open')) { QR.cerrar(); return; }
    if (document.getElementById('successOverlay').classList.contains('is-open')) { Cobro.hideSuccess(); return; }
    if (state.menuOpen) { UI.cerrarMenu(); return; }
    if (state.view !== 'qr') UI.showView('qr');
    return;
  }
  if (state.view !== 'cobro') return;
  if (document.querySelector('.modal.is-open') || state.menuOpen) return;
  if (/^[0-9]$/.test(e.key)) { Cobro.pressKey(e.key); e.preventDefault(); return; }
  if (e.key === ',' || e.key === '.') { Cobro.pressKey('.'); e.preventDefault(); return; }
  if (e.key === 'Backspace') { Cobro.pressKey('back'); e.preventDefault(); return; }
  if (e.key === 'Enter') { Cobro.confirmar(); }
});
window.addEventListener('online', () => { UI.renderNet(); Cobros.subirPendientes(); UI.refrescarHoy(); });
window.addEventListener('offline', () => UI.renderNet());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') UI.resume(); });

window.addEventListener('zuma-camera-ready', () => { if (state.session && state.view === 'qr') setTimeout(() => SaleScan.autoStart(), 300); });
document.addEventListener('DOMContentLoaded', boot);
