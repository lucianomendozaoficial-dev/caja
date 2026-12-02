# Caja · Zuma Suite

Tablet de caja del súper. La cajera **elige su cuenta** de la lista y entra; no escribe contraseña.
Las cuentas las crea el dueño desde **Central Zuma → Cajeras**. Después escanea el **QR de la venta
de Zuma**, revisa la compra y confirma el cobro. El cliente recibe la confirmación al instante.

## El circuito

1. **Abrir turno**: elegí tu nombre de la lista de cuentas activas.
2. **Home: escanear venta**. La cámara queda encendida, pero **sólo lee cuando tocás Escanear**.
   - También podés tocar **Ingresar ID** y escribir el código (por ejemplo `Z-BF3714FAC2`).
   - Abajo aparecen las **ventas esperando confirmación**; tocás una para abrirla.
3. **Revisar**: cliente, DNI, productos, total y medio de pago. Si es **efectivo**, ingresá
   cuánto entrega el cliente y la pantalla calcula el **vuelto**. Si es transferencia o tarjeta,
   no se pide efectivo.
4. **Confirmada**: se guarda la venta con el efectivo recibido y el vuelto (si corresponde), se
   genera el cobro en `cobros-caja/AAAA-MM.json` y el cliente recibe la confirmación. Suena el aviso
   y queda el comprobante en pantalla.
5. **Cierre de caja**: conteo por medio, diferencias, imprimir y guardar.

## Qué NO hace

- No muestra el QR de la cajera.
- No usa PIN.
- No da ni suma puntos.
- No escribe datos de clientes en GitHub: todo va a **Supabase**.

## Navegación

La caja no tiene header ni menú desplegable:

- Arriba: **Escanear · Cobrar · Cierre · Buscar**.
- Abajo, siempre visibles: **Contactar · Cambiar cajera · Cerrar sesión**.

| Opción inferior | Qué hace |
|---|---|
| **Contactar** | Abre WhatsApp e Instagram del desarrollador |
| **Cambiar cajera** | Cierra el turno actual y vuelve al selector de cuentas |
| **Cerrar sesión** | Cierra el turno y vuelve al login |

## Archivos

| Archivo | Para qué |
|---|---|
| `index.html` | Login, home del escáner, vistas de cobro/cierre/búsqueda |
| `caja.css` | Estilos responsive e impresión |
| `caja.js` | Cuenta, escáner, confirmación, cobros, cierre y búsqueda |
| `tenant.js` | Resuelve el súper y conecta su Supabase |
| `manifest.json` / `sw.js` | PWA y caché (nunca cachea Supabase) |
| `_icons.py` | Regenera los íconos |

## Si la cámara no abre

- La cámara necesita **HTTPS** (o `localhost`). Si abrís el archivo directo o por `http://`, el
  navegador la bloquea.
- Aceptá el permiso de cámara cuando lo pida.
- Si no hay cámara o está ocupada, usá **Ingresar ID**.

## Datos

- Ventas y cobros: `ventas.json` y `cobros-caja/AAAA-MM.json` dentro de la base del súper.
- Cierre: `cobros-caja/cierres.json`.
- La cuenta de la cajera se guarda en `staff_auth` (hash bcrypt), no en un JSON público.
