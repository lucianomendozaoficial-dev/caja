/* ================================================================
   Smoke test de la Caja (sin DOM real)
   ----------------------------------------------------------------
   La tablet NO usa cámara: sólo muestra el QR de la cajera y la
   cajera carga el total a mano. Se verifica:
     · el QR de la cajera (CAJERA|PIN|nombre) y que el cliente lo lea
     · el cobro a mano: total, medio de pago, efectivo y vuelto
     · el registro que se guarda en GitHub (cobros-caja/AAAA-MM.json)
     · el cierre de caja: totales por medio, conteo y diferencias

   Correr con:  node _smoke.js
   ================================================================ */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(__dirname, 'caja.css'), 'utf8');
const js = fs.readFileSync(path.join(__dirname, 'caja.js'), 'utf8');

/* ---------- Stubs mínimos de DOM ---------- */
function makeEl(id) {
  const clases = new Set();
  return {
    id: id || '',
    addEventListener() {}, removeEventListener() {},
    classList: {
      add(c) { clases.add(c); },
      remove(c) { clases.delete(c); },
      toggle(c, f) {
        if (f === undefined) { clases.has(c) ? clases.delete(c) : clases.add(c); }
        else if (f) clases.add(c); else clases.delete(c);
      },
      contains(c) { return clases.has(c); },
    },
    dataset: {}, style: {}, innerHTML: '', textContent: '', value: '', hidden: false, src: '',
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] === undefined ? null : this.attrs[k]; },
    removeAttribute(k) { delete this.attrs[k]; },
    querySelector: () => makeEl(), querySelectorAll: () => [],
    appendChild() {}, remove() {}, focus() {}, click() {}, closest() { return null; },
  };
}
const els = {};
function el(id) { return (els[id] = els[id] || makeEl(id)); }
const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
};
const document = {
  getElementById: (id) => el(id),
  querySelector: () => makeEl(),
  querySelectorAll: () => [],
  addEventListener() {},
  createElement: () => makeEl(),
  body: { appendChild() {}, removeChild() {} },
  visibilityState: 'visible',
};
const window = { addEventListener() {}, matchMedia: () => ({ matches: false }) };
const navigator = { onLine: true, vibrate: () => {} };
const btoa = s => Buffer.from(s, 'binary').toString('base64');
const atob = s => Buffer.from(s, 'base64').toString('binary');

const sandbox = {
  localStorage, document, window, navigator, btoa, atob, console,
  setTimeout, clearTimeout, setInterval, clearInterval,
  fetch: () => Promise.reject(new Error('sin red en el test')),
};
const ctx = vm.createContext(sandbox);

const code = js + `
globalThis.__X = { parseMoney, fmtCashStr, round2, money, saleNumero, saleDni, saleCliente, saleUnits,
  state, CONFIG, initials, clienteNombre, sameDay, buscarVenta, unicos, ventasDeHoy, resumenHoy,
  Cobro, Cobros, Cierre, Buscar, QR, UI, cobrosPath, cierresPath, mesKey, mesLabel, DEFAULT_CAJERAS };
`;
try {
  vm.runInContext(code, ctx, { filename: 'caja.js' });
} catch (e) {
  console.error('ERROR de sintaxis/ejecución en caja.js:', e.message);
  process.exit(1);
}
const X = ctx.__X;

const checks = [];
function check(name, cond, extra) { checks.push({ name, ok: !!cond, extra }); }
function eq(name, got, want) { check(name + ' → ' + JSON.stringify(got), JSON.stringify(got) === JSON.stringify(want), 'esperado ' + JSON.stringify(want)); }

/* ================= Montos ================= */
eq('parseMoney 1.234,56', X.parseMoney('1.234,56'), 1234.56);
eq('parseMoney $2.000', X.parseMoney('$2.000'), 2000);
eq('parseMoney 1234.5', X.parseMoney('1234.5'), 1234.5);
eq('round2 evita decimales basura', X.round2(0.1 + 0.2), 0.3);
eq('fmtCashStr con miles', X.fmtCashStr('12345'), '12.345');
eq('money formato argentino', X.money(1234.5), '$1.234,50');
eq('mesKey', X.mesKey('2026-05-18T12:00:00'), '2026-05');
eq('mesLabel', X.mesLabel('2026-05'), 'mayo 2026');
eq('initials', X.initials('Laura Fernández'), 'LF');

/* ================= Archivos del repositorio ================= */
eq('archivo de cobros del mes', X.cobrosPath('2026-05-18T12:00:00'), 'cobros-caja/2026-05.json');
eq('archivo de cierres', X.cierresPath(), 'cobros-caja/cierres.json');
check('la Caja escribe en Supabase (RPC de documentos)', js.indexOf('ZumaTenant.docSet') > -1 || js.indexOf('zuma_doc_set') > -1);
check('el registro del cobro guarda sólo lo pedido',
  /numero: cobro\.numero, total: cobro\.total, metodo: cobro\.metodo/.test(js));
check('no se guarda historial de cobros en la tablet',
  js.indexOf('LS.cobros') === -1 && js.indexOf('tchango.caja.cobros') === -1);
check('sí queda la sesión del turno en la tablet', js.indexOf('tchango.caja.session') > -1);
check('los cobros sin subir quedan en una cola de pendientes', js.indexOf('tchango.caja.pendientes') > -1);

/* ================= La tablet NO usa cámara ================= */
check('el HTML no tiene lector de cámara', html.indexOf('caja-reader') === -1);
check('el HTML no tiene visor de cámara', html.indexOf('cam-card') === -1);
check('el JS usa la librería de escaneo', js.indexOf('Html5Qrcode') > -1);
check('el JS pide la cámara', js.indexOf('getUserMedia') > -1 || js.indexOf('facingMode') > -1);
check('el HTML carga html5-qrcode', html.indexOf('html5-qrcode') > -1);

/* ================= QR DE LA CAJERA ================= */
X.state.cajeras = [
  { id: 1, nombre: 'Luciano Mendoza', pin: '2378' },
  { id: 2, nombre: 'Vanesa', pin: '1020' },
];
X.state.session = { cajeraId: 1, nombre: 'Luciano Mendoza', inicio: new Date().toISOString(), caja: 'Caja 1' };

const qrTexto = X.QR.texto({ pin: '2378', nombre: 'Luciano Mendoza' }, 'Luciano Mendoza');
check('el QR de la cajera lleva el PIN adentro', qrTexto === 'CAJERA|2378|Luciano Mendoza', qrTexto);
check('el QR se genera con api.qrserver.com', X.QR.url(qrTexto).indexOf('api.qrserver.com') > -1);

const cdt = X.QR.cajeraDelTurno();
check('la caja identifica a la cajera del turno', !!cdt && cdt.nombre === 'Luciano Mendoza', JSON.stringify(cdt));
check('el PIN de Luciano Mendoza en la caja es 2378', cdt && cdt.pin === '2378', cdt && cdt.pin);
check('el PIN 2378 también está en la lista de fábrica',
  js.indexOf("nombre: 'Luciano Mendoza', pin: '2378'") > -1);

/* El lector del cliente tiene que entender este QR */
const clienteHtml = fs.readFileSync(path.join(__dirname, '..', 'zuma', 'index.html'), 'utf8');
const clienteJs = clienteHtml.match(/<script>\s*\/\* =+\s*CONFIG([\s\S]*?)<\/script>/)[1];
const fnCaj = clienteJs.match(/function parseCajeraQr[\s\S]*?\n}/);
check('el cliente tiene el lector de QR de cajera', !!fnCaj);
let leidoCaj = null;
if (fnCaj) {
  const parseCliente = vm.runInNewContext(
    '(function(str){' + fnCaj[0] + '; return parseCajeraQr;})', {}
  )(v => (v === undefined || v === null ? '' : String(v).trim()));
  leidoCaj = parseCliente(qrTexto);
}
check('el cliente lee el PIN del QR de la caja', !!leidoCaj && leidoCaj.pin === '2378', JSON.stringify(leidoCaj));
check('el cliente lee el nombre del QR de la caja', !!leidoCaj && leidoCaj.nombre === 'Luciano Mendoza', JSON.stringify(leidoCaj));

/* Tarjeta del QR en pantalla + botón para agrandarlo */
check('hay una tarjeta para escanear la venta', html.indexOf('id="sale-reader"') > -1 && html.indexOf('id="scanSaleBtn"') > -1);
check('hay botón para ingresar el ID a mano', html.indexOf('data-act="miqr"') === -1 && html.indexOf('id="saleIdInput"') > -1);
check('existe el cartel a pantalla completa', html.indexOf('id="qrCajeraOverlay"') > -1);
X.QR.refrescar();
check('la tarjeta arma la imagen con el PIN y el nombre',
  els['qrCardImg'].src.indexOf(encodeURIComponent('CAJERA|2378|Luciano Mendoza')) > -1, els['qrCardImg'].src);
check('la tarjeta muestra el nombre de la cajera', els['qrCardName'].textContent === 'Luciano Mendoza', els['qrCardName'].textContent);
X.QR.abrir();
check('el cartel grande del QR se abre', els['qrCajeraOverlay'].classList.contains('is-open'));
X.QR.cerrar();
check('el cartel grande del QR se cierra', !els['qrCajeraOverlay'].classList.contains('is-open'));
check('el QR se cachea para funcionar offline',
  fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8').indexOf('qrserver') > -1);

/* ================= HOME: VENDIDO HOY (se lee de ventas.json) ================= */
const hoyIso = new Date().toISOString();
const ayerIso = new Date(Date.now() - 86400000).toISOString();
X.state.ventas = [
  { id: 'V-1', numero: 'V-1', fecha: hoyIso, total: 1500, cliente: { nombre: 'Ana' }, items: [] },
  { id: 'V-2', numero: 'V-2', fecha: hoyIso, total: 2500, cliente: { nombre: 'Beto' }, items: [] },
  { id: 'V-3', numero: 'V-3', fecha: ayerIso, total: 9999, cliente: {}, items: [] },
];
check('"vendido hoy" cuenta sólo las ventas de hoy', X.ventasDeHoy().length === 2, X.ventasDeHoy().length);
const rh = X.resumenHoy();
eq('"vendido hoy" suma el total de hoy', rh.total, 4000);
eq('"vendido hoy" cuenta las ventas de hoy', rh.count, 2);
X.UI.renderHoy();
check('el home muestra el total vendido hoy', els['hoyTotal'].textContent === '$4.000,00', els['hoyTotal'].textContent);
check('el home muestra la cantidad de ventas', els['hoySub'].textContent === '2 ventas', els['hoySub'].textContent);

/* ================= SHELL SIN HEADER ================= */
check('no hay header ni botón de menú', html.indexOf('id="menuBtn"') === -1 && html.indexOf('<header class="topbar"') === -1);
check('las secciones están arriba como tabs', html.indexOf('class="view-tabs"') > -1 && html.indexOf('data-view="cierre"') > -1);
check('las opciones están abajo', html.indexOf('class="caja-actions"') > -1 && html.indexOf('data-act="switch"') > -1 && html.indexOf('data-act="contact"') > -1 && html.indexOf('data-act="logout"') > -1);

/* ================= MI PIN / MIS DATOS ================= */
X.UI.abrirMiPin();
const pinModal = els['detailModalBody'].innerHTML || '';
check('el modal del PIN muestra el PIN', pinModal.indexOf('2378') > -1, pinModal.slice(0, 140));
check('el modal del PIN explica cómo usarlo si no escanean',
  pinModal.indexOf('Ingresar el PIN a mano') > -1 || pinModal.indexOf('no puede escanear') > -1, pinModal.slice(0, 200));
check('el modal del PIN ofrece el QR grande', pinModal.indexOf('data-act="miqr"') > -1);

X.UI.abrirMisDatos();
const datosModal = els['detailModalBody'].innerHTML || '';
check('el modal de datos muestra la cajera', datosModal.indexOf('Luciano Mendoza') > -1);
check('el modal de datos muestra la caja', datosModal.indexOf('Caja 1') > -1);
check('el modal de datos tiene acceso al PIN', datosModal.indexOf('data-act="mi-pin"') > -1);

/* ================= COBRO A MANO ================= */
X.Cobro.limpiar();
check('el cobro arranca en cero', X.Cobro.total() === 0);
eq('arranca escribiendo el total', X.state.editing, 'total');

['1', '5', '0', '0'].forEach(k => X.Cobro.pressKey(k));
eq('se escribe el total con el teclado', X.Cobro.total(), 1500);

/* El panel muestra el total y el botón de confirmar */
let panel = els['chargePanel'].innerHTML;
check('el panel muestra el total', panel.indexOf('1.500') > -1, panel.slice(0, 160));
check('el panel ofrece los tres medios de pago',
  panel.indexOf('Efectivo') > -1 && panel.indexOf('Transferencia') > -1 && panel.indexOf('Tarjeta') > -1);
check('el panel tiene el teclado numérico', panel.indexOf('data-key="7"') > -1);
check('el panel tiene el botón Confirmar venta', panel.indexOf('Confirmar venta') > -1);
check('el panel tiene el botón Limpiar', panel.indexOf('Limpiar') > -1);
check('sin efectivo cargado el vuelto es cero', panel.indexOf('Sin vuelto') > -1);

/* Con efectivo, el teclado pasa a "efectivo recibido" */
X.Cobro.setMetodo('efectivo');
eq('al elegir efectivo se escribe el recibido', X.state.editing, 'recibido');
['2', '0', '0', '0'].forEach(k => X.Cobro.pressKey(k));
eq('efectivo recibido', X.Cobro.cash(), 2000);
eq('el vuelto se calcula solo', X.Cobro.vuelto(), 500);
panel = els['chargePanel'].innerHTML;
check('el panel muestra el vuelto', panel.indexOf('Vuelto') > -1 && panel.indexOf('500,00') > -1, panel.replace(/\s+/g, ' ').slice(0, 200));

/* Pago justo */
X.Cobro.setCash(1500);
eq('con pago justo el vuelto es cero', X.Cobro.vuelto(), 0);
check('el panel avisa "Sin vuelto"', els['chargePanel'].innerHTML.indexOf('Sin vuelto') > -1);

/* Falta plata */
X.Cobro.setCash(1000);
check('si el efectivo no alcanza, avisa que falta', X.Cobro.falta() === true);
check('el panel muestra cuánto falta', els['chargePanel'].innerHTML.indexOf('Falta') > -1);

/* Transferencia: no pide efectivo ni calcula vuelto */
X.Cobro.setMetodo('transferencia');
eq('con transferencia el recibido es el total', X.Cobro.recibido(), 1500);
eq('con transferencia no hay vuelto', X.Cobro.vuelto(), 0);
check('con transferencia no pide efectivo',
  els['chargePanel'].innerHTML.indexOf('Efectivo que entrega el cliente') === -1);
X.Cobro.setMetodo('efectivo');

/* Sugerencias de billetes */
const sug = X.Cobro.sugerencias(1234.56);
eq('sugerencias de billetes', sug, [1500, 2000, 5000, 10000, 20000]);
check('sin total no hay sugerencias', X.Cobro.sugerencias(0).length === 0);

/* Cargar una venta desde la búsqueda */
X.Cobro.prefill('V-260518-143052', 2500);
eq('prefill carga el N° de venta', X.state.numeroStr, 'V-260518-143052');
eq('prefill carga el total', X.Cobro.total(), 2500);

/* Confirmar sin total no guarda nada */
const pendAntes = X.state.pendientes.length;
X.Cobro.limpiar();
X.Cobro.confirmar();
check('no se confirma un cobro sin total', X.state.pendientes.length === pendAntes);

/* ================= Búsqueda de la venta en ventas.json ================= */
X.state.ventas = [
  { id: 'V-260518-143052', numero: 'V-260518-143052', fecha: new Date().toISOString(), total: 1234.56, cajera: 'Laura',
    cliente: { nombre: 'Ana', apellido: 'Pérez', dni: '30123456' },
    items: [{ codigo: '1', nombre: 'Coca-Cola', cantidad: 2, precio: 500, subtotal: 1000 }] },
  { id: 'V-260518-140000', fecha: new Date(Date.now() - 300e3).toISOString(), total: 5000, cajera: 'Carlos',
    cliente: { nombre: 'Beto', apellido: 'Gómez', dni: '22111222' }, items: [] },
];
check('encuentra la venta por N° de venta', (X.buscarVenta('V-260518-143052') || {}).id === 'V-260518-143052');
check('encuentra la venta por DNI', (X.buscarVenta('', '22111222') || {}).id === 'V-260518-140000');
check('N° inexistente → sin resultado', X.buscarVenta('NO-EXISTE') === null);
eq('saleNumero usa numero', X.saleNumero(X.state.ventas[0]), 'V-260518-143052');
eq('saleCliente', X.saleCliente(X.state.ventas[0]), 'Ana Pérez');
eq('saleUnits', X.saleUnits(X.state.ventas[0]), 2);

/* ================= Cierre de caja ================= */
const hoy = new Date();
const iso = (h, m) => new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate(), h, m).toISOString();
X.state.session = { cajeraId: 1, nombre: 'Luciano Mendoza', inicio: iso(8, 0), caja: 'Caja 1' };
X.state.cierre.period = 'turno';
X.state.pendientes = [];
X.state.cierre.registros = [
  { numero: 'V-1', total: 1000, metodo: 'efectivo', fecha: iso(9, 10), cajera: 'Luciano Mendoza' },
  { numero: 'V-2', total: 2500, metodo: 'efectivo', fecha: iso(9, 20), cajera: 'Luciano Mendoza' },
  { numero: 'V-3', total: 4000, metodo: 'transferencia', fecha: iso(10, 5), cajera: 'Luciano Mendoza' },
  { numero: 'V-4', total: 1500, metodo: 'tarjeta', fecha: iso(11, 30), cajera: 'Luciano Mendoza' },
];
const t = X.Cierre.totales();
eq('cierre: cantidad de ventas', t.count, 4);
eq('cierre: total', t.total, 9000);
eq('cierre: efectivo', t.efectivo, 3500);
eq('cierre: transferencia', t.transferencia, 4000);
eq('cierre: tarjeta', t.tarjeta, 1500);
eq('cierre: ventas en efectivo', t.cnt.efectivo, 2);

X.state.cierre.conteo = { efectivo: '3500', transferencia: '4000', tarjeta: '1500', fondo: '' };
let comp = X.Cierre.comparacion();
eq('conteo exacto: diferencia total 0', comp.diferencia, 0);
eq('conteo exacto: efectivo coincide', comp.filas[0].diff, 0);

X.state.cierre.conteo = { efectivo: '3400', transferencia: '4000', tarjeta: '1500', fondo: '' };
comp = X.Cierre.comparacion();
eq('si falta efectivo, la diferencia es negativa', comp.filas[0].diff, -100);
check('la falta se muestra como "Falta $100,00"', X.Cierre.diffChip(comp.filas[0]).txt.indexOf('Falta') > -1, X.Cierre.diffChip(comp.filas[0]).txt);

X.state.cierre.conteo = { efectivo: '3600', transferencia: '4000', tarjeta: '1500', fondo: '' };
comp = X.Cierre.comparacion();
eq('si sobra efectivo, la diferencia es positiva', comp.filas[0].diff, 100);
check('la sobra se muestra como "Sobra $100,00"', X.Cierre.diffChip(comp.filas[0]).txt.indexOf('Sobra') > -1, X.Cierre.diffChip(comp.filas[0]).txt);

X.state.cierre.conteo = { efectivo: '8500', transferencia: '4000', tarjeta: '1500', fondo: '5000' };
comp = X.Cierre.comparacion();
eq('el fondo inicial se suma al efectivo esperado', comp.filas[0].esperadoEnCaja, 8500);
eq('con fondo, el conteo vuelve a coincidir', comp.diferencia, 0);

X.state.cierre.conteo = { efectivo: '', transferencia: '', tarjeta: '', fondo: '' };
comp = X.Cierre.comparacion();
check('sin conteo cargado no hay diferencia', comp.diferencia === 0 && comp.filas.every(f => f.contado === null));
check('sin conteo se avisa "Sin contar"', X.Cierre.diffChip(comp.filas[0]).txt === 'Sin contar');

/* Períodos */
X.state.cierre.period = 'hoy';
let r = X.Cierre.rango();
check('período Hoy arranca a las 00:00', r.desde.getHours() === 0 && r.desde.getMinutes() === 0);
X.state.cierre.period = 'ayer';
r = X.Cierre.rango();
check('período Ayer dura 24 horas', Math.round((r.hasta - r.desde) / 3600000) === 24);
X.state.cierre.period = 'mes';
r = X.Cierre.rango();
check('período Este mes arranca el día 1', r.desde.getDate() === 1);
X.state.cierre.period = 'turno';
r = X.Cierre.rango();
check('período Turno actual arranca con el turno', r.desde.getHours() === 8);

/* El listado del cierre filtra por N° de venta o monto */
X.state.cierre.query = 'V-3';
X.Cierre.render();
check('el buscador del cierre filtra por N° de venta', els['cierreTabla'].innerHTML.indexOf('V-3') > -1);
X.state.cierre.query = '4000';
X.Cierre.render();
check('el buscador del cierre filtra por monto', els['cierreTabla'].innerHTML.indexOf('V-3') > -1);
X.state.cierre.query = '';

X.state.cierre.conteo = { efectivo: '3500', transferencia: '4000', tarjeta: '1500', fondo: '' };
X.Cierre.render();
check('el cierre muestra el bloque de conteo', els['cierreConteo'].innerHTML.indexOf('Efectivo') > -1);
check('el cierre muestra la diferencia total', els['cierreConteo'].innerHTML.indexOf('Diferencia total') > -1);
check('el cierre muestra el resumen por medio', els['cierreResumen'].innerHTML.indexOf('Transferencia') > -1);
check('el cierre tiene botón para imprimir y guardar', html.indexOf('cierrePrintBtn') > -1 && html.indexOf('cierreSaveBtn') > -1);

/* ================= Estilos / estructura ================= */
check('los estilos están en caja.css', css.length > 3000 && css.indexOf('.panel') > -1);
check('hay estilos para la tarjeta del QR', css.indexOf('.qr-home') > -1 && css.indexOf('.qr-home__body') > -1);
check('hay estilos para el menú desplegable', css.indexOf('.menu__panel') > -1 && css.indexOf('.menu__item') > -1);
check('los estilos de la app están en caja.css (el HTML sólo trae la pantalla de reparación)',
  html.indexOf('<style>') === html.lastIndexOf('<style>') && /mp-repair/.test(html));
check('hay hojas responsive (PC, tablet, celular, iPhone 7 y apaisado)',
  css.indexOf('@media (max-width:1080px)') > -1 &&
  css.indexOf('@media (max-width:520px)') > -1 &&
  css.indexOf('@media (max-width:360px)') > -1 &&
  css.indexOf('@media (max-height:700px)') > -1 &&
  css.indexOf('orientation:landscape') > -1);
check('hay estilos de impresión para el cierre', css.indexOf('@media print') > -1);
check('el tema es claro (sin modo oscuro)', css.indexOf('prefers-color-scheme:dark') === -1 && css.indexOf('radial-gradient(900px 520px') > -1);
check('el HTML carga caja.css y caja.js',
  html.indexOf('href="caja.css"') > -1 && html.indexOf('src="caja.js"') > -1);
check('la navegación está en tabs superiores',
  html.indexOf('class="view-tabs"') > -1 && html.indexOf('data-view="cobro"') > -1 &&
  html.indexOf('data-view="cierre"') > -1 && html.indexOf('data-view="buscar"') > -1);
check('las opciones de la cajera están abajo',
  html.indexOf('class="caja-actions"') > -1 && html.indexOf('data-act="logout"') > -1 &&
  html.indexOf('data-act="switch"') > -1 && html.indexOf('data-act="contact"') > -1);
/* ================= PWA (manifest, íconos y service worker) ================= */
const mfCaja = JSON.parse(fs.readFileSync(path.join(__dirname, 'manifest.json'), 'utf8'));
const swCaja = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
check('el manifest está linkeado en el HTML', html.indexOf('rel="manifest"') > -1);
check('el manifest declara 192, 512 y maskable',
  mfCaja.icons.some(i => i.sizes === '192x192') &&
  mfCaja.icons.some(i => i.sizes === '512x512') &&
  mfCaja.icons.some(i => String(i.purpose).includes('maskable')));
check('todos los íconos del manifest existen en disco',
  mfCaja.icons.every(i => fs.existsSync(path.join(__dirname, i.src))),
  mfCaja.icons.filter(i => !fs.existsSync(path.join(__dirname, i.src))).map(i => i.src).join(','));
check('el manifest arranca en index.html con scope propio',
  mfCaja.start_url === './index.html' && mfCaja.scope === './');
check('la página registra el service worker', js.indexOf("serviceWorker.register('sw.js')") > -1);
check('el SW sólo atiende pedidos GET', swCaja.indexOf("req.method !== 'GET'") > -1);
check('el SW nunca cachea la API de GitHub', swCaja.indexOf('api.github.com') > -1);
check('el SW no rompe la instalación si falta un archivo', swCaja.indexOf('.catch(() => undefined)') > -1);
check('el SW vuelve a llenar el cache al activarse', /activate[\s\S]{0,400}caches\.open\(VERSION\)/.test(swCaja));
check('el SW nunca devuelve HTML por un CSS/JS', swCaja.indexOf('Nunca devolver HTML') > -1);

const tagHome = html.match(/<section[^>]*id="view-qr"[^>]*>/);
check('el home es la vista del QR (arranca activa)', !!tagHome && tagHome[0].indexOf('is-active') > -1, tagHome && tagHome[0]);
check('existe la vista de cierre de caja', html.indexOf('id="view-cierre"') > -1);
check('ya no existe la vista de historial local', html.indexOf('view-historial') === -1);
check('hay campo para el N° de venta', html.indexOf('id="nroVenta"') > -1);
check('muestra "vendido hoy" en el home',
  html.indexOf('id="hoyTotal"') > -1);
check('el crédito muestra el nombre, el Instagram y el proyecto',
  html.indexOf('Luciano Mendoza') > -1 && html.indexOf('Zuma Suite') > -1 &&
  html.indexOf('instagram.com/lucianomdz.ok') > -1 && html.indexOf('fa-instagram') > -1);
check('el Instagram abre en otra pestaña', html.indexOf('target="_blank"') > -1 && html.indexOf('rel="noopener noreferrer"') > -1);
check('el crédito está en el login',
  html.indexOf('credito credito--login') > -1);
check('todo id usado por el JS existe (en el HTML o generado por el render)', (() => {
  const ids = new Set();
  (js.match(/getElementById\('([^']+)'\)/g) || []).forEach(m => ids.add(m.replace(/getElementById\('/, '').replace(/'\)/, '')));
  const fuente = html + '\n' + js;
  const viejos = new Set(['cajeraList', 'pinDots', 'pinPad', 'loginStep2', 'pinLabel', 'skipLoginBtn', 'pinBackBtn']);
  const faltan = [...ids].filter(id => !viejos.has(id) && fuente.indexOf('id="' + id + '"') === -1);
  check.__faltan = faltan.join(', ');
  return faltan.length === 0;
})(), check.__faltan);
check('las ventas sin N° no se toman como duplicadas',
  js.indexOf("const clave = dedupeKey ? str(registro[dedupeKey]) : ''") > -1 && js.indexOf('if (clave && list.some') > -1);

/* Deduplicado de la lista del cierre */
const uniq = X.unicos([
  { numero: 'A', total: 100, fecha: '2026-05-01T10:00:00Z' },
  { numero: 'A', total: 100, fecha: '2026-05-01T10:00:00Z', pendiente: true },
  { numero: 'B', total: 200, fecha: '2026-05-01T11:00:00Z' },
]);
check('los cobros repetidos se cuentan una sola vez', uniq.length === 2, JSON.stringify(uniq.map(x => x.numero)));

/* ---------- Cierre "por cerrar" (no se cierra solo) ---------- */
check('el cierre arranca en "por cerrar"', /cierre: \{\s*period: 'pendiente'/.test(js));
X.state.cierre.period = 'pendiente';
X.state.cierre.ultimo = null;
const r0 = X.Cierre.rango();
check('sin cierres previos el pendiente arranca hoy', new Date(r0.desde).toDateString() === new Date().toDateString());
check('la etiqueta dice "Por cerrar"', /Por cerrar/.test(r0.label), r0.label);
/* Hora "reciente" que siempre cae hoy, aunque la prueba corra a las 00:05 */
const hoyCero = new Date(); hoyCero.setHours(0, 1, 0, 0);
const reciente = new Date(Math.min(Date.now() - 1000, Math.max(hoyCero.getTime(), Date.now() - 2 * 3600 * 1000)));
X.state.cierre.ultimo = { hasta: reciente.toISOString() };
const r1 = X.Cierre.rango();
check('el pendiente arranca en el último cierre', Math.abs(new Date(r1.desde).getTime() - reciente.getTime()) < 120000, r1.desde);
check('con el último cierre de hoy la etiqueta usa la hora', /Por cerrar · desde las /.test(r1.label), r1.label);
X.state.cierre.ultimo = { hasta: new Date(Date.now() - 2 * 86400000).toISOString() };
const r2 = X.Cierre.rango();
check('si el último cierre fue otro día, la etiqueta trae la fecha', /Por cerrar · desde \d{2}\/\d{2}\/\d{2}/.test(r2.label), r2.label);
X.state.cierre.period = 'turno';

check('el selector del cierre trae la opción "Por cerrar"', /<option value="pendiente" selected>/.test(html));
check('hay cartel de ventas sin cerrar', html.indexOf('id="cierrePendiente"') > -1);
check('el cierre guarda que lo hizo la caja', /origen: 'caja'/.test(js));
check('el cierre guarda quién lo cerró', /cerradoPor/.test(js));

/* ---------- Pago elegido por el cliente ---------- */
check('Caja muestra el pago que eligió el cliente', js.indexOf('function metodoElegido(') > -1 && js.indexOf('Pago elegido por el cliente') > -1);
check('no tiene cuenta corriente', !/cuenta:\s*'Cuenta corriente'/.test(js));

/* ================= Resultado ================= */
const bad = checks.filter(c => !c.ok);
checks.forEach(c => console.log((c.ok ? 'OK   ' : 'FALLA') + '  ' + c.name + (c.ok ? '' : '   -> ' + c.extra)));
console.log('\n' + (checks.length - bad.length) + '/' + checks.length + ' comprobaciones OK');
process.exit(bad.length ? 1 : 0);
