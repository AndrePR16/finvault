// ============================================================================
// CONFIGURACIÓN SUPABASE
// ============================================================================
// SUPABASE_URL y SUPABASE_ANON_KEY vienen de assets/js/config.js
const sb = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ============================================================================
// CUENTAS EN DÓLARES: el monto de cada movimiento se guarda en soles (reportes)
// y, si toca una cuenta en US$, también su monto en dólares (monto_cuenta) y el
// tipo de cambio usado. Todo insert/update de transacciones pasa por aquí.
// ============================================================================
const FV_TC_DEFECTO = 3.75;
function fvMonedaDisponible() { return cuentasCache.some(c => 'moneda' in c); }
function cuentaEsUSD(id) { return !!id && fvCuenta(id)?.moneda === 'USD'; }
// Busca una cuenta personal o del negocio
function fvCuenta(id) { return id ? (cuentasCache.find(c => c.id === id) || negCuentasCache.find(c => c.id === id)) : null; }
function fvUltimoTC() {
  const v = parseFloat(localStorage.getItem('fv-tc'));
  return v > 0 ? v : FV_TC_DEFECTO;
}
function fvGuardarTC(tc) { if (tc > 0) localStorage.setItem('fv-tc', String(tc)); }
function fvRedondear(n) { return Math.round((Number(n) || 0) * 100) / 100; }
function fvMonedaPayload(p, esUpdate = false) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return p;
  const usd = cuentaEsUSD(p.cuenta_id) || cuentaEsUSD(p.cuenta_destino_id);
  if (usd) {
    if (p.monto != null && p.monto_cuenta == null) {
      const tc = Number(p.tipo_cambio) || fvUltimoTC();
      return { ...p, tipo_cambio: tc, monto_cuenta: fvRedondear(Number(p.monto) / tc) };
    }
    return p;
  }
  // Movimiento editado que dejó de tocar una cuenta en dólares: se limpian esos campos.
  if (esUpdate && 'cuenta_id' in p && fvMonedaDisponible()) return { ...p, monto_cuenta: null, tipo_cambio: null };
  return p;
}
{
  const desde = sb.from.bind(sb);
  sb.from = (tabla) => {
    const q = desde(tabla);
    if (tabla !== 'transacciones') return q;
    const ins = q.insert.bind(q);
    const upd = q.update.bind(q);
    q.insert = (filas, ...resto) => ins(Array.isArray(filas) ? filas.map(f => fvMonedaPayload(f)) : fvMonedaPayload(filas), ...resto);
    q.update = (valores, ...resto) => upd(fvMonedaPayload(valores, true), ...resto);
    return q;
  };
}
// Monto de un movimiento en la moneda de una cuenta (US$ si la cuenta es en dólares)
function montoEnCuenta(tx, cuenta) {
  const m = Number(tx.monto) || 0;
  if (cuenta?.moneda !== 'USD') return m;
  if (tx.monto_cuenta != null) return Number(tx.monto_cuenta) || 0;
  return fvRedondear(m / (Number(tx.tipo_cambio) || fvUltimoTC()));
}
// Pasa a soles un monto expresado en la moneda de la cuenta
function fvASoles(n, cuenta) { return cuenta?.moneda === 'USD' ? (Number(n) || 0) * fvUltimoTC() : (Number(n) || 0); }
function moneyUSD(n) {
  return `US$ ${(Number(n) || 0).toLocaleString(FV_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function moneyC(n, cuenta) { return cuenta?.moneda === 'USD' ? moneyUSD(n) : money(n); }
function moneyHC(n, cuenta) { return `<span class="fv-amount">${moneyC(n, cuenta)}</span>`; }

// Bloque "cuenta en dólares" de los formularios (prefijo 'tx' o 'tr')
function fvCuentasDelForm(prefijo) {
  return prefijo === 'tx'
    ? [document.getElementById('tx-medio-pago')?.value]
    : [document.getElementById('tr-origen')?.value, document.getElementById('tr-destino')?.value];
}
function actualizarBloqueUSD(prefijo) {
  const box = document.getElementById(`${prefijo}-usd-box`);
  if (!box) return;
  const ids = fvCuentasDelForm(prefijo).filter(Boolean);
  const usd = ids.find(cuentaEsUSD);
  box.classList.toggle('hidden', !usd);
  if (!usd) return;
  const tcEl = document.getElementById(`${prefijo}-tc`);
  if (!(parseFloat(tcEl.value) > 0)) tcEl.value = fvUltimoTC();
  const nota = document.getElementById(`${prefijo}-usd-nota`);
  if (nota) nota.textContent = `"${getCuentaNombre(usd)}" está en dólares. Escribe el monto en soles; se descuenta en US$ con este tipo de cambio. Si el banco cobró otro monto en dólares, corrígelo aquí.`;
  usdDesdeSoles(prefijo);
}
function usdDesdeSoles(prefijo) {
  const box = document.getElementById(`${prefijo}-usd-box`);
  if (!box || box.classList.contains('hidden')) return;
  const soles = parseFloat(document.getElementById(`${prefijo}-monto`).value);
  const tc = parseFloat(document.getElementById(`${prefijo}-tc`).value);
  document.getElementById(`${prefijo}-usd`).value = soles > 0 && tc > 0 ? fvRedondear(soles / tc).toFixed(2) : '';
}
function tcDesdeUsd(prefijo) {
  const soles = parseFloat(document.getElementById(`${prefijo}-monto`).value);
  const usd = parseFloat(document.getElementById(`${prefijo}-usd`).value);
  if (soles > 0 && usd > 0) document.getElementById(`${prefijo}-tc`).value = (soles / usd).toFixed(4);
}
// Campos de moneda para el payload (solo si el bloque está visible)
function monedaDesdeForm(prefijo) {
  const box = document.getElementById(`${prefijo}-usd-box`);
  if (!box || box.classList.contains('hidden')) return {};
  const tc = parseFloat(document.getElementById(`${prefijo}-tc`).value);
  const usd = parseFloat(document.getElementById(`${prefijo}-usd`).value);
  if (!(tc > 0) || !(usd > 0)) return {};
  fvGuardarTC(tc);
  return { tipo_cambio: Number(tc.toFixed(4)), monto_cuenta: fvRedondear(usd) };
}

// ============================================================================
// ESTADO GLOBAL Y CATÁLOGOS
// ============================================================================
let currentUserProfile = null;
let monthTransactions = [];
let recurrentesCache = [];
let deudasCache = [];
let garantiasCache = [];
let usersCache = [];
let chartCatInstance = null;
let chartClasifInstance = null;
let chartIngresosTipoInstance = null;
let previousMonthsCarryover = 0;
let historialCurrentPage = 1;
let movCurrentPage = 1;
let recCurrentPage = 1;
let deudaCurrentPage = 1;
let cuentasCache = [];        // solo cuentas personales (las del negocio van en negCuentasCache)
let negCuentasCache = [];     // cuentas y tarjetas de los negocios        // cuentas/tarjetas activas y archivadas
let cuentasEstado = {};       // id -> { saldo, usado, porPagar, ciclo, ... }

const CATALOGO_MOVIMIENTOS = {
  Egreso: {
    'Abastecimiento / Compras': ['Mercado', 'Supermercado', 'Tienda / Bodega', 'Carnicería / Frutería'],
    'Gasto Fijo': ['Servicios Básicos', 'Internet / Telefonía', 'Mantenimiento / Vivienda', 'Suscripciones / Streaming', 'Gimnasio / Deporte', 'Seguros', 'Educación'],
    'Gasto Fuerte': ['Equipamiento / Hogar', 'Salud / Emergencias', 'Viajes / Eventos', 'Ropa / Calzado'],
    'Gasto Hormiga': ['Snacks / Café', 'Pasajes / Taxi corto', 'Antojos / Delivery menor', 'Deporte / Cancha'],
    'Cuota Deuda': ['Préstamo Bancario', 'Préstamo Familiar / Directo', 'Tarjeta de Crédito', 'Crédito Hipotecario', 'Cuota de junta']
  },
  Ingreso: {
    'Ingreso Fijo': ['Sueldo / Planilla', 'Honorarios / Recibo'],
    'Ingreso Variable': ['Bono / Gratificación', 'Freelance / Extra', 'Alquiler', 'Reembolso / Otros']
  }
};

// Lo que entra a una cuenta Pozo no es tu ingreso: tiene sus propias categorías.
const CATALOGO_POZO_INGRESO = {
  'Entrada al pozo': ['Aporte de pareja / familiar', 'Alquiler', 'Cobro de junta', 'Otros aportes']
};

// El Superadmin puede cambiar el catálogo desde "Mantenimiento de Categorías" (tabla catalogo_categorias).
// Las listas de arriba son el respaldo si la tabla aún no existe.
// Estas las usa la app por su nombre: se pueden ocultar, pero no renombrar ni eliminar.
const CATALOGO_PROTEGIDO = {
  clasificaciones: ['Gasto Hormiga', 'Cuota Deuda', 'Gasto Fijo', 'Gasto Fuerte', 'Abastecimiento / Compras', 'Ingreso Variable', 'Entrada al pozo'],
  categorias: ['Reembolso / Otros', 'Antojos / Delivery menor', 'Tienda / Bodega']
};
let catalogoFilas = [];        // filas de catalogo_categorias (incluye ocultas)
let catalogoDisponible = false; // false si la tabla aún no existe

async function loadCatalogo() {
  const { data, error } = await sb.from('catalogo_categorias').select('*')
    .order('orden', { ascending: true }).order('id', { ascending: true });
  catalogoDisponible = !error;
  catalogoFilas = error ? [] : (data || []);
  aplicarCatalogo(catalogoFilas);
}

function aplicarCatalogo(filas) {
  const activas = filas.filter(f => f.activo);
  const armar = tipo => {
    const o = {};
    activas.filter(f => f.tipo === tipo).forEach(f => { (o[f.clasificacion] ||= []).push(f.categoria); });
    return o;
  };
  const reemplazar = (destino, nuevo) => {
    if (!Object.keys(nuevo).length) return; // sin filas: se queda la lista del código
    Object.keys(destino).forEach(k => delete destino[k]);
    Object.assign(destino, nuevo);
  };
  reemplazar(CATALOGO_MOVIMIENTOS.Egreso, armar('Egreso'));
  reemplazar(CATALOGO_MOVIMIENTOS.Ingreso, armar('Ingreso'));
  reemplazar(CATALOGO_POZO_INGRESO, armar('Pozo'));
  llenarCategoriasDeuda();
}

// Las categorías de Deudas salen de Egreso > Cuota Deuda (así lo que agrega el Superadmin aparece también aquí).
function llenarCategoriasDeuda() {
  const cats = CATALOGO_MOVIMIENTOS.Egreso['Cuota Deuda'] || [];
  const opciones = cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  const form = document.getElementById('deuda-categoria');
  if (form) form.innerHTML = opciones;
  const filtro = document.getElementById('deuda-filter-cat');
  if (filtro) {
    const elegido = filtro.value;
    filtro.innerHTML = '<option value="Todas">Todas</option>' + opciones;
    filtro.value = [...filtro.options].some(o => o.value === elegido) ? elegido : 'Todas';
  }
}

// Si un registro antiguo usa una categoría oculta o renombrada, se agrega a la lista para no perderla al editar.
function fvAsegurarOpcion(selectId, valor) {
  const sel = document.getElementById(selectId);
  if (!sel || !valor || [...sel.options].some(o => o.value === valor)) return;
  sel.insertAdjacentHTML('beforeend', `<option value="${escapeHtml(valor)}">${escapeHtml(valor)}</option>`);
}

function catalogoTx(tipo) {
  if (tipo === 'Ingreso' && esPozo(document.getElementById('tx-medio-pago')?.value)) return CATALOGO_POZO_INGRESO;
  return CATALOGO_MOVIMIENTOS[tipo] || {};
}

const CATEGORIAS_CON_ITEMS = ['Mercado', 'Supermercado', 'Tienda / Bodega', 'Carnicería / Frutería'];

// ============================================================================
// UTILIDADES DE FECHA LOCAL (PERÚ) Y MODALES DE NOTIFICACIÓN / CONFIRMACIÓN
// ============================================================================
function getLocalTodayISO() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getLocalCurrentYM() {
  return getLocalTodayISO().slice(0, 7);
}

function initDefaultDates() {
  const todayLocal = getLocalTodayISO();
  ['tx-fecha', 'pp-fecha-pago', 'war-compra', 'rec-vencimiento', 'deuda-vencimiento'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = todayLocal;
  });
}

// ============================================================================
// ICONOS DE LÍNEA (reemplazan a los emojis en menús y botones)
// ============================================================================
const FV_ICONOS = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h3"/>',
  more: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
  chart: '<path d="M4 20V11M10 20V4M16 20v-7M2 20h20"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  swap: '<path d="M4 8h14l-4-4M20 16H6l4 4"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  piggy: '<path d="M19 9.5c1 .5 2 1.5 2 2.5h-2c-.5 1.5-1.5 2.6-3 3.3V18h-3v-2h-2v2H8v-2.7A6 6 0 0 1 11 5h3a6 6 0 0 1 5 4.5z"/><path d="M15 9.5h.01"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><path d="M16 4.5a3 3 0 0 1 0 6M18 14.5c2 .6 3 2.4 3 5.5"/>',
  repeat: '<path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12"/><path d="M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/>',
  idcard: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="11" r="2.5"/><path d="M5.5 17c.6-1.8 2-2.8 3.5-2.8s2.9 1 3.5 2.8M15 10h3M15 14h3"/>',
  tag: '<path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9z"/><circle cx="8" cy="8" r="1.5"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  'eye-off': '<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7c1.8 0 3.4-.5 4.8-1.3"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  down: '<path d="M12 5v14M5 12l7 7 7-7"/>',
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  share: '<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 13h18"/>'
};

function fvIcon(nombre, tam = 16) {
  return `<svg class="fv-svg" width="${tam}" height="${tam}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${FV_ICONOS[nombre] || ''}</svg>`;
}

// Pinta los <span data-ico="..."> del HTML (menú, cabecera, barra inferior).
function fvPintarIconos(raiz = document) {
  raiz.querySelectorAll('[data-ico]').forEach(el => {
    if (el.dataset.icoPintado === el.dataset.ico) return;
    el.innerHTML = fvIcon(el.dataset.ico, Number(el.dataset.icoSize) || 16);
    el.dataset.icoPintado = el.dataset.ico;
  });
}
fvPintarIconos();

// Accesos rápidos del Resumen
function accionRapida(tipo) {
  if (tipo === 'Transferencia') return openTransferModal();
  if (tipo === 'Dividir') return openDividirModal();
  openNewMovementModal();
  const sel = document.getElementById('tx-tipo');
  if (sel && sel.value !== tipo) { sel.value = tipo; onTxTipoChange(); }
}

// Aviso breve abajo de la pantalla
let fvToastTimer = null;
function showToast(mensaje, accion = null) {
  const box = document.getElementById('fv-toast');
  const msg = document.getElementById('fv-toast-msg');
  const btn = document.getElementById('fv-toast-btn');
  if (!box || !msg) return false;
  msg.textContent = mensaje;
  if (btn) {
    btn.classList.toggle('hidden', !accion);
    btn.textContent = accion?.texto || '';
    btn.onclick = accion ? () => { box.classList.add('hidden'); accion.fn(); } : null;
  }
  box.classList.remove('hidden');
  clearTimeout(fvToastTimer);
  fvToastTimer = setTimeout(() => box.classList.add('hidden'), accion ? 6000 : 3200);
  return true;
}

// Mensaje de lista vacía con un botón que dice qué hacer
function fvVacio(texto, boton = '', accion = '', extra = '') {
  return `<div class="fv-vacio ${extra}">
    <p class="text-xs text-slate-400">${texto}</p>
    ${boton ? `<button type="button" onclick="${accion}" class="fv-btn-primary">${boton}</button>` : ''}
  </div>`;
}

// ---- Primeros pasos (usuarios nuevos): cuenta, primer movimiento y presupuesto ----
let fvTieneMovimientos = null;
function fvClavePasos() { return `fv-pasos-ocultos-${currentUserProfile?.user_id || ''}`; }
function ocultarPrimerosPasos() {
  localStorage.setItem(fvClavePasos(), '1');
  document.getElementById('primeros-pasos')?.classList.add('hidden');
}
async function renderPrimerosPasos() {
  const box = document.getElementById('primeros-pasos');
  if (!box || !currentUserProfile) return;
  if (currentUserProfile.rol === 'Superadmin' || localStorage.getItem(fvClavePasos())) { box.classList.add('hidden'); return; }
  if (monthTransactions.length) fvTieneMovimientos = true;
  if (fvTieneMovimientos === null) {
    const { data } = await sb.from('transacciones').select('id').limit(1);
    fvTieneMovimientos = !!(data && data.length);
  }
  const pasos = [
    { ok: cuentasCache.some(c => c.activa), titulo: 'Agrega tu primera cuenta', texto: 'Banco, tarjeta, Yape o efectivo, con su saldo de hoy.', boton: 'Agregar cuenta', accion: "switchModule('mod-tarjetas'); openCuentaModal()" },
    { ok: fvTieneMovimientos, titulo: 'Registra tu primer gasto', texto: 'O un ingreso. También puedes escribirlo en Registro rápido.', boton: 'Registrar', accion: 'openNewMovementModal()' },
    { ok: presupuestosCache.length > 0, titulo: 'Ponte un presupuesto del mes', texto: 'Te avisamos al llegar al 80% y al 100%.', boton: 'Crear presupuesto', accion: "switchModule('mod-presupuestos'); openPresupuestoModal()" }
  ];
  const hechos = pasos.filter(p => p.ok).length;
  if (hechos === pasos.length) { box.classList.add('hidden'); return; }
  const siguiente = pasos.findIndex(p => !p.ok);
  box.innerHTML = `
    <div class="flex items-start justify-between gap-3">
      <div>
        <p class="text-[11px] font-semibold text-blue-400">PRIMEROS PASOS · ${hechos} DE ${pasos.length}</p>
        <h3 class="text-base font-bold text-white mt-0.5">Configura FinVault en 3 pasos</h3>
      </div>
      <button type="button" onclick="ocultarPrimerosPasos()" class="text-xs text-slate-400 hover:text-white">Ocultar</button>
    </div>
    <div class="space-y-2 mt-3">
      ${pasos.map((p, i) => `
        <div class="fv-paso ${p.ok ? 'fv-paso-ok' : ''}">
          <span class="fv-paso-num">${p.ok ? fvIcon('check', 14) : i + 1}</span>
          <div class="flex-1 min-w-0">
            <p class="text-sm font-medium text-white">${p.titulo}</p>
            <p class="text-[11px] text-slate-400">${p.texto}</p>
          </div>
          ${!p.ok && i === siguiente ? `<button type="button" onclick="${p.accion}" class="fv-btn-primary shrink-0">${p.boton}</button>` : ''}
        </div>`).join('')}
    </div>`;
  box.classList.remove('hidden');
}

function showNotifyModal(message, title = 'Listo', type = 'success') {
  // Mensajes de éxito cortos: aviso breve en vez de ventana que hay que cerrar
  if (type !== 'error' && message.length <= 90 && !message.includes('\n') && showToast(message)) return;
  const iconBox = document.getElementById('notify-icon-box');
  const titleEl = document.getElementById('notify-title');
  const msgEl = document.getElementById('notify-message');

  if (!iconBox || !titleEl || !msgEl) {
    alert(message);
    return;
  }

  titleEl.textContent = title;
  msgEl.textContent = message;

  if (type === 'error') {
    iconBox.className = 'w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400 mx-auto text-xl font-bold';
    iconBox.textContent = '!';
  } else {
    iconBox.className = 'w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 mx-auto text-xl font-bold';
    iconBox.textContent = '✓';
  }

  openModal('notify-modal');
  setTimeout(() => document.getElementById('notify-accept-btn')?.focus(), 50);
}

function showConfirmModal(message, onConfirmCallback, title = 'Confirmar eliminación') {
  const modal = document.getElementById('confirm-modal');
  if (!modal) {
    if (confirm(message)) onConfirmCallback();
    return;
  }

  document.getElementById('confirm-title').textContent = title;
  document.getElementById('confirm-message').textContent = message;
  const okBtn = document.getElementById('confirm-ok-btn');

  const newBtn = okBtn.cloneNode(true);
  okBtn.parentNode.replaceChild(newBtn, okBtn);

  newBtn.addEventListener('click', async () => {
    closeModal('confirm-modal');
    await onConfirmCallback();
  });

  openModal('confirm-modal');
}

// ============================================================================
// INICIALIZACIÓN Y SESIÓN
// ============================================================================
document.addEventListener('DOMContentLoaded', () => {
  const monthInput = document.getElementById('month-selector');
  if (monthInput) {
    monthInput.value = getLocalCurrentYM();
    monthInput.addEventListener('change', () => {
      historialCurrentPage = 1;
      movCurrentPage = 1;
      recCurrentPage = 1;
      deudaCurrentPage = 1;
      loadMonthTransactions();
      renderRecurrentesBandeja();
      renderDeudasBandeja();
    });
  }

  initDefaultDates();
  checkSession();
});

function togglePasswordVisibility() {
  const input = document.getElementById('login-password');
  const btn = document.getElementById('toggle-password-btn');
  const showIcon = document.getElementById('eye-icon-show');
  const hideIcon = document.getElementById('eye-icon-hide');

  const isPass = input.type === 'password';
  input.type = isPass ? 'text' : 'password';
  showIcon.classList.toggle('hidden', isPass);
  hideIcon.classList.toggle('hidden', !isPass);
  btn.setAttribute('aria-pressed', String(isPass));
  input.focus();
}

// Algunos navegadores y gestores de contraseñas envían el login solos al autocompletar.
// Solo se ingresa si la persona pulsó "Ingresar" o presionó Enter después de escribir algo a mano.
const loginIntento = { clicEn: 0, escribioAMano: false };
(() => {
  const form = document.getElementById('login-form');
  const btn = form?.querySelector('button[type="submit"]');
  if (!form || !btn) return;
  btn.addEventListener('pointerdown', e => { if (e.isTrusted) loginIntento.clicEn = Date.now(); });
  btn.addEventListener('keydown', e => {
    if (e.isTrusted && (e.key === 'Enter' || e.key === ' ')) loginIntento.clicEn = Date.now();
  });
  form.addEventListener('input', e => {
    // Autocompletar no trae inputType de escritura; teclear o borrar sí.
    if (e.isTrusted && /^(insert(Text|FromPaste|CompositionText)|delete)/.test(e.inputType || '')) loginIntento.escribioAMano = true;
  });
  form.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.isTrusted && loginIntento.escribioAMano) loginIntento.clicEn = Date.now();
  });
})();

document.getElementById('login-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const intencional = Date.now() - loginIntento.clicEn < 3000;
  loginIntento.clicEn = 0;
  if (!intencional) return; // envío automático del navegador: se espera a que pulse Ingresar
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  const errEl = document.getElementById('login-error');
  errEl.classList.add('hidden');
  document.getElementById('login-ok')?.classList.add('hidden');

  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) {
    const sinConfirmar = error.code === 'email_not_confirmed' || /not confirmed/i.test(error.message || '');
    errEl.textContent = sinConfirmar
      ? 'Tu correo aún no está confirmado. Pide al administrador que active tu cuenta.'
      : 'Correo o contraseña incorrectos.';
    errEl.classList.remove('hidden');
    return;
  }
  sessionStorage.setItem('fv-pin-saltar', '1'); // recién entró con su contraseña
  marcarActividad(true); // la sesión recién empieza: no cuenta como inactiva
  await checkSession();
});

async function logout() {
  localStorage.removeItem(FV_ACTIVIDAD_KEY);
  ocultarBloqueoPin();
  stopSessionTracking();
  detenerTiempoReal();
  await sb.auth.signOut();
  currentUserProfile = null;
  await checkSession();
}

function ocultarPantallaCarga() {
  document.getElementById('boot-screen')?.classList.add('hidden');
}

// --- Cierre de sesión por inactividad ---------------------------------------
// Si la app no se usa durante este tiempo (cerrada o en segundo plano), al volver pide contraseña.
const FV_INACTIVIDAD_MIN = 30;
const FV_ACTIVIDAD_KEY = 'fv-ultima-actividad';
let fvActividadGuardada = 0;

function marcarActividad(forzar = false) {
  const ahora = Date.now();
  if (!forzar && ahora - fvActividadGuardada < 15000) return; // como mucho cada 15 s
  fvActividadGuardada = ahora;
  localStorage.setItem(FV_ACTIVIDAD_KEY, String(ahora));
}

function sesionVencidaPorInactividad() {
  const ultima = Number(localStorage.getItem(FV_ACTIVIDAD_KEY)) || 0;
  return ultima > 0 && Date.now() - ultima > FV_INACTIVIDAD_MIN * 60000;
}

async function cerrarSesionPorInactividad() {
  localStorage.removeItem(FV_ACTIVIDAD_KEY);
  ocultarBloqueoPin();
  stopSessionTracking();
  detenerTiempoReal();
  await sb.auth.signOut();
  currentUserProfile = null;
  await checkSession();
  const ok = document.getElementById('login-ok');
  if (ok) { ok.textContent = 'Tu sesión se cerró por inactividad. Vuelve a ingresar.'; ok.classList.remove('hidden'); }
}

['pointerdown', 'keydown', 'touchstart', 'scroll'].forEach(ev =>
  document.addEventListener(ev, () => {
    if (!document.getElementById('app-screen')?.classList.contains('hidden')) marcarActividad();
  }, { passive: true, capture: true }));

document.addEventListener('visibilitychange', async () => {
  const enApp = !document.getElementById('app-screen')?.classList.contains('hidden');
  if (!enApp) return;
  if (document.hidden) { marcarActividad(true); return; }
  if (sesionVencidaPorInactividad()) await cerrarSesionPorInactividad();
});

// Con la app abierta pero sin tocarla, también se cierra.
setInterval(() => {
  const enApp = !document.getElementById('app-screen')?.classList.contains('hidden');
  if (enApp && !document.hidden && sesionVencidaPorInactividad()) cerrarSesionPorInactividad();
}, 60000);

async function checkSession() {
  const { data: { session } } = await sb.auth.getSession();
  if (session && sesionVencidaPorInactividad()) {
    await cerrarSesionPorInactividad(); // vuelve a llamar a checkSession, ya sin sesión
    return;
  }
  if (session) marcarActividad(true);
  if (session) {
    // Primero se lee el perfil: si tiene clave temporal, la app nunca se muestra
    await loadUserProfile(session);
    ocultarPantallaCarga();
    if (currentUserProfile?.debe_cambiar_clave) {
      document.getElementById('app-screen').classList.add('hidden');
      document.getElementById('auth-screen').classList.remove('hidden');
      openForcePassModal();
      return;
    }
    document.getElementById('auth-screen').classList.add('hidden');
    document.getElementById('app-screen').classList.remove('hidden');
    if (sessionStorage.getItem('fv-pin-saltar')) sessionStorage.removeItem('fv-pin-saltar');
    else if (getPinConf()) mostrarBloqueoPin();
    const isSuperadmin = currentUserProfile?.rol === 'Superadmin';
    negCargado = false; negocioActivo = null; negMovCache = []; // otro usuario pudo entrar antes
    aplicarEspacio(getEspacio());
    if (isSuperadmin) document.getElementById('fv-bnav-personal')?.classList.add('hidden');

    document.getElementById('nav-usuarios')?.classList.toggle('hidden', !isSuperadmin);
    document.getElementById('nav-catalogo')?.classList.toggle('hidden', !isSuperadmin);
    await loadCatalogo(); // categorías del catálogo (las cambia el Superadmin)
    document.getElementById('month-selector')?.classList.toggle('hidden', isSuperadmin);

    ['mod-resumen', 'mod-calendario', 'mod-movimientos', 'mod-tarjetas', 'mod-presupuestos', 'mod-metas', 'mod-prestamos', 'mod-negocio', 'mod-recurrentes', 'mod-garantias'].forEach(mod => {
      // Todos los botones del módulo: menú lateral y barra inferior del celular
      document.querySelectorAll(`[data-module="${mod}"]`).forEach(el => el.classList.toggle('hidden', isSuperadmin));
    });

    if (isSuperadmin) {
      switchModule('mod-usuarios');
      await Promise.all([loadUsersList(), loadAuditMetrics()]);
    } else {
      // Si se recargó por cambio de idioma o moneda, vuelve al módulo en el que estabas.
      const modPrevio = sessionStorage.getItem('fv-modulo');
      sessionStorage.removeItem('fv-modulo');
      const navPrevio = modPrevio && document.querySelector(`[data-module="${modPrevio}"]`);
      const inicio = getEspacio() === 'negocio' ? 'mod-negocio' : 'mod-resumen';
      const previoValido = navPrevio && !navPrevio.classList.contains('hidden') &&
        modPrevio.startsWith('mod-neg') === (getEspacio() === 'negocio');
      switchModule(previoValido ? modPrevio : inicio);
      onTxTipoChange();
      startSessionTracking(); // el registro de la sesión no bloquea la carga
      iniciarTiempoReal();    // cambios desde otros dispositivos al instante
      sincronizarAvisos();    // avisos de pagos en este dispositivo (si los activó)
      // Primero lo que necesita el resumen (presupuestos y préstamos), en paralelo; luego el resto, también en paralelo.
      await Promise.all([loadPresupuestos(), loadPrestamos()]);
      loadMetas();
      await Promise.all([loadMonthTransactions(), loadRecurrentes(), loadDeudas(), loadGarantias()]);
      renderProximosPagos();
      renderCalendario(); // ya con recurrentes y deudas cargados
    }
  } else {
    stopSessionTracking();
    ocultarPantallaCarga();
    document.getElementById('auth-screen').classList.remove('hidden');
    document.getElementById('app-screen').classList.add('hidden');
  }
}

async function loadUserProfile(session) {
  const { data } = await sb.from('perfiles').select('*').eq('user_id', session.user.id).maybeSingle();
  currentUserProfile = data || {
    user_id: session.user.id,
    email: session.user.email,
    primer_nombre: session.user.email.split('@')[0],
    apellido: '',
    rol: 'Usuario'
  };

  const fullName = getActiveUserName();
  document.getElementById('header-user-name').textContent = fullName;
  document.getElementById('mobile-user-name').textContent = fullName;
}

function getActiveUserName() {
  if (!currentUserProfile) return 'Usuario';
  return `${currentUserProfile.primer_nombre} ${currentUserProfile.apellido}`.trim();
}

// ============================================================================
// NAVEGACIÓN SIDEBAR COLAPSABLE Y MODALES
// ============================================================================
function toggleSidebar(forceState) {
  const sidebar = document.getElementById('app-sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const isMobile = window.innerWidth < 768;

  if (isMobile) {
    const isClosed = sidebar.classList.contains('-translate-x-full');
    const shouldOpen = typeof forceState === 'boolean' ? forceState : isClosed;
    sidebar.classList.toggle('-translate-x-full', !shouldOpen);
    backdrop.classList.toggle('hidden', !shouldOpen);
  } else {
    sidebar.classList.toggle('md:hidden');
  }
}

function switchModule(moduleId) {
  document.querySelectorAll('.module-view').forEach(sec => sec.classList.add('hidden'));
  document.getElementById(moduleId)?.classList.remove('hidden');

  document.querySelectorAll('.nav-item, .fv-bnav-item[data-module]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.module === moduleId);
  });

  if (window.innerWidth < 768) {
    toggleSidebar(false);
  }
  if (moduleId.startsWith('mod-neg')) negAsegurarCarga();
}

// Menú del usuario (nombre en la cabecera): Cambiar clave y Cerrar sesión
function toggleUserMenu(e) {
  e?.stopPropagation();
  document.getElementById('user-menu')?.classList.toggle('hidden');
}

function closeUserMenu() {
  document.getElementById('user-menu')?.classList.add('hidden');
}

document.addEventListener('click', e => {
  if (!e.target.closest('#user-menu') && !e.target.closest('#user-menu-btn')) closeUserMenu();
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeUserMenu(); });

function openModal(id) {
  document.getElementById(id)?.classList.remove('hidden');
}

function closeModal(id) {
  document.getElementById(id)?.classList.add('hidden');
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));
}

function stripEmojis(input) {
  input.value = input.value.replace(/[\p{Emoji_Presentation}\p{Extended_Pictographic}]/gu, '');
}

function updateFileLabel(input, labelId) {
  const label = document.getElementById(labelId);
  if (label && input.files && input.files[0]) {
    label.textContent = input.files[0].name;
  }
}

async function uploadFileToStorage(fileInputId, folder) {
  const input = document.getElementById(fileInputId);
  if (!input || !input.files || !input.files[0]) return '';

  const file = input.files[0];
  const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
  // Cada usuario guarda en su propia carpeta: <id de usuario>/<tipo>/<archivo>
  const { data: { session } } = await sb.auth.getSession();
  const uid = session?.user?.id || currentUserProfile?.user_id || 'sin-usuario';
  const filePath = `${uid}/${folder}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;

  const { error } = await sb.storage.from('comprobantes').upload(filePath, file);
  if (error) {
    console.error('Error subiendo archivo:', error.message);
    showNotifyModal('No se pudo subir el archivo: ' + error.message, 'Error', 'error');
    return '';
  }
  // Se guarda la ruta (no un enlace público): para verlo se pide un enlace temporal
  return filePath;
}

// Acepta la ruta nueva o el enlace antiguo (…/comprobantes/<ruta>) y devuelve la ruta
function rutaComprobante(valor) {
  const v = String(valor || '').trim();
  if (!v) return '';
  const m = v.match(/\/comprobantes\/([^?#]+)/);
  return m ? decodeURIComponent(m[1]) : v;
}

function linkComprobante(valor, texto, clase, titulo = '') {
  if (!valor) return '';
  return `<a href="#" data-comp="${escapeHtml(valor)}" onclick="abrirComprobante(this.dataset.comp); return false;"` +
    `${titulo ? ` title="${escapeHtml(titulo)}"` : ''} class="${clase}">${texto}</a>`;
}

async function abrirComprobante(valor) {
  const ruta = rutaComprobante(valor);
  if (!ruta) return;
  // La pestaña se abre al instante (si no, el navegador la bloquea) y luego se carga el archivo
  const win = window.open('', '_blank');
  const { data, error } = await sb.storage.from('comprobantes').createSignedUrl(ruta, 300);
  if (error || !data?.signedUrl) {
    if (win) win.close();
    showNotifyModal('No se pudo abrir el comprobante. Puede que haya sido eliminado o que no tengas permiso para verlo.', 'Comprobante', 'error');
    return;
  }
  if (win) win.location.href = data.signedUrl;
  else window.location.href = data.signedUrl;
}

// ============================================================================
// MÓDULO 1 Y 2: TRANSACCIONES, RESUMEN, REPORTES Y PAGINACIÓN
// ============================================================================
function onTxTipoChange() {
  const tipo = document.getElementById('tx-tipo').value;
  const clasifSelect = document.getElementById('tx-clasificacion');
  const clasificaciones = Object.keys(catalogoTx(tipo));
  clasifSelect.innerHTML = clasificaciones.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  onTxClasificacionChange();
}

function onTxClasificacionChange() {
  const tipo = document.getElementById('tx-tipo').value;
  const clasif = document.getElementById('tx-clasificacion').value;
  const catSelect = document.getElementById('tx-categoria');
  const categorias = catalogoTx(tipo)[clasif] || ['General'];
  catSelect.innerHTML = categorias.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  onTxCategoriaChange();
}

function onTxCategoriaChange() {
  const cat = document.getElementById('tx-categoria').value;
  const showItems = CATEGORIAS_CON_ITEMS.includes(cat);
  document.getElementById('tx-items-wrapper')?.classList.toggle('hidden', !showItems);
}

function openNewMovementModal() {
  document.getElementById('tx-form').reset();
  document.getElementById('tx-edit-id').value = '';
  document.getElementById('tx-voucher-existing').value = '';
  document.getElementById('tx-voucher-label').textContent = 'Seleccionar o cambiar archivo...';
  document.getElementById('tx-modal-title').textContent = 'Registrar Ingreso o Egreso';
  initDefaultDates();
  onTxTipoChange();
  fillCuentaSelect('tx-medio-pago', { allowNone: true });
  document.getElementById('tx-cuotas').value = 1;
  onTxCuentaChange();
  openModal('tx-modal');
}

function openEditMovementModal(txId) {
  const tx = monthTransactions.find(t => t.id === txId);
  if (!tx) return;

  document.getElementById('tx-edit-id').value = tx.id;
  document.getElementById('tx-modal-title').textContent = 'Editar Movimiento';
  document.getElementById('tx-tipo').value = tx.tipo;
  onTxTipoChange();
  fvAsegurarOpcion('tx-clasificacion', tx.clasificacion);
  document.getElementById('tx-clasificacion').value = tx.clasificacion;
  onTxClasificacionChange();
  fvAsegurarOpcion('tx-categoria', tx.categoria);
  document.getElementById('tx-categoria').value = tx.categoria;
  onTxCategoriaChange();

  document.getElementById('tx-fecha').value = tx.fecha;
  document.getElementById('tx-detalle-items').value = tx.detalle_items || '';
  document.getElementById('tx-monto').value = tx.monto;
  fillCuentaSelect('tx-medio-pago', { allowNone: true, includeId: tx.cuenta_id });
  document.getElementById('tx-medio-pago').value = tx.cuenta_id || '';
  document.getElementById('tx-cuotas').value = tx.cuotas || 1;
  document.getElementById('tx-cuota-monto').value = tx.cuota_monto ?? '';
  document.getElementById('tx-tc').value = tx.tipo_cambio ?? '';
  onTxCuentaChange();
  if (tx.monto_cuenta != null && cuentaEsUSD(tx.cuenta_id)) document.getElementById('tx-usd').value = Number(tx.monto_cuenta).toFixed(2);
  document.getElementById('tx-num-operacion').value = tx.num_operacion || '';
  document.getElementById('tx-aplicar-presupuesto').checked = tx.aplicar_presupuesto;
  document.getElementById('tx-nota').value = tx.nota || '';
  document.getElementById('tx-voucher-existing').value = tx.voucher_url || '';
  document.getElementById('tx-voucher-label').textContent = tx.voucher_url ? 'Voucher adjunto (clic para cambiar)' : 'Seleccionar o cambiar archivo...';

  openModal('tx-modal');
}

document.getElementById('tx-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const editId = document.getElementById('tx-edit-id').value;
  const tipo = document.getElementById('tx-tipo').value;
  const fecha = document.getElementById('tx-fecha').value;
  const clasificacion = document.getElementById('tx-clasificacion').value;
  const categoria = document.getElementById('tx-categoria').value;
  const detalle_items = CATEGORIAS_CON_ITEMS.includes(categoria)
    ? document.getElementById('tx-detalle-items').value.trim()
    : '';
  const monto = parseFloat(document.getElementById('tx-monto').value);
  const cuenta_id = document.getElementById('tx-medio-pago').value || null;
  const medio_pago = getCuentaNombre(cuenta_id);
  const cuentaSel = cuentasCache.find(c => c.id === cuenta_id);
  const usaCuotas = tipo === 'Egreso' && cuentaSel?.tipo === 'Crédito';
  const cuotas = usaCuotas ? Math.max(1, parseInt(document.getElementById('tx-cuotas').value, 10) || 1) : 1;
  const cuotaMontoVal = parseFloat(document.getElementById('tx-cuota-monto').value);
  const cuota_monto = cuotas > 1 && cuotaMontoVal > 0 ? cuotaMontoVal : null;
  if (cuota_monto && cuota_monto * cuotas < monto - 0.005) {
    showNotifyModal(`La cuota del banco (${money(cuota_monto)}) × ${cuotas} cuotas da ${money(cuota_monto * cuotas)}, menos que el precio de ${money(monto)}. Revisa la cuota: debe ser lo que pagas cada mes.`, 'Revisa la cuota', 'error');
    return;
  }
  const moneda = monedaDesdeForm('tx');
  if (tipo === 'Egreso') {
    const totalSoles = totalCompraCredito({ monto, cuotas, cuota_monto });
    const errSaldo = validarSaldo(cuenta_id, totalSoles, editId, moneda.monto_cuenta ? moneda.monto_cuenta * totalSoles / monto : null);
    if (errSaldo) {
      showNotifyModal(errSaldo, 'Saldo insuficiente', 'error');
      return;
    }
  }
  const presAntes = snapshotPresupuestos();
  const num_operacion = document.getElementById('tx-num-operacion').value.trim().toUpperCase();
  const aplicar_presupuesto = document.getElementById('tx-aplicar-presupuesto').checked;
  const nota = document.getElementById('tx-nota').value.trim();

  const uploadedUrl = await uploadFileToStorage('tx-voucher-file', 'vouchers');
  const voucher_url = uploadedUrl || document.getElementById('tx-voucher-existing').value || '';

  const payload = {
    tipo,
    clasificacion,
    categoria,
    detalle_items,
    monto,
    fecha,
    mes_fiscal: fecha.slice(0, 7),
    aplicar_presupuesto,
    medio_pago,
    cuenta_id,
    ...moneda,
    ...((cuotas > 1 || monthTransactions.find(t => t.id === editId)?.cuotas > 1) ? { cuotas, cuota_monto } : {}),
    num_operacion,
    voucher_url,
    nota,
    responsable: getActiveUserName(),
    origen: 'Movimiento'
  };

  const payloadFinal = ajustarPozo(payload);
  const { error } = editId
    ? await sb.from('transacciones').update(payloadFinal).eq('id', editId)
    : await sb.from('transacciones').insert([payloadFinal]);

  if (error) {
    showNotifyModal('Error al guardar movimiento: ' + error.message, 'Error', 'error');
    return;
  }

  closeModal('tx-modal');
  await loadMonthTransactions();
  showNotifyModal(
    (editId ? 'Se editó el movimiento correctamente.' : 'Se registró movimiento correctamente.') + avisoPresupuestos(presAntes),
    editId ? 'Movimiento Actualizado' : 'Movimiento Registrado'
  );
});

async function restaurarTransaccion(copia) {
  const { error } = await sb.from('transacciones').insert([copia]);
  if (error) { showNotifyModal('No se pudo deshacer: ' + error.message, 'Error', 'error'); return; }
  Promise.all([loadMonthTransactions(), loadDeudas(), loadPrestamos()]);
  showToast('Registro restaurado.');
}

function deleteTransaction(id) {
  showConfirmModal(
    '¿Estás seguro de eliminar este registro? Si corresponde a una cuota de deuda, se revertirá el saldo pagado.',
    async () => {
      // Se guarda una copia para poder deshacer
      const { data: copia } = await sb.from('transacciones').select('*').eq('id', id).maybeSingle();
      const { error } = await sb.from('transacciones').delete().eq('id', id);
      if (error) {
        showNotifyModal('Error al eliminar: ' + error.message, 'Error', 'error');
        return;
      }
      Promise.all([loadMonthTransactions(), loadDeudas(), loadPrestamos()]);
      const deshacer = copia ? { texto: 'Deshacer', fn: () => restaurarTransaccion(copia) } : null;
      if (!showToast('Registro eliminado.', deshacer)) showNotifyModal('Se eliminó el registro correctamente.', 'Registro Eliminado');
    }
  );
}

async function loadMonthTransactions() {
  const mes = document.getElementById('month-selector').value;

  // Todas las consultas van en paralelo (antes iban una tras otra y la app tardaba más en responder).
  const [{ data: currentData, error }, { data: prevData }] = await Promise.all([
    sb.from('transacciones')
      .select('*')
      .eq('mes_fiscal', mes)
      .order('fecha', { ascending: false })
      .order('created_at', { ascending: false }),
    sb.from('transacciones')
      .select('tipo, monto')
      .lt('mes_fiscal', mes),
    loadPrevMonthTotals(mes),
    loadCuentas() // las cuentas, para mostrar sus nombres en las listas
  ]);

  if (error) return;
  monthTransactions = currentData || [];

  // Las transferencias (p. ej. pago de tarjeta) solo mueven dinero entre cuentas: no suman ni restan.

  previousMonthsCarryover = (prevData || []).reduce((acc, tx) => {
    const m = Number(tx.monto) || 0;
    if (tx.tipo === 'Ingreso') return acc + m;
    if (tx.tipo === 'Egreso') return acc - m;
    return acc;
  }, 0);

  renderResumenKPIs();
  renderResumenCharts();
  renderResumenHistorial();
  renderMovimientosBandeja();
  renderRecurrentesBandeja();
  renderDeudasBandeja();
  renderPresupuestos();
  renderMetricas();
  renderPrestamos(); // nombres de cuentas al día
  renderCalendario();
}

function renderResumenKPIs() {
  renderPrimerosPasos();
  let ingresos = 0;
  let egresos = 0;
  let hormiga = 0;

  monthTransactions.forEach(tx => {
    const m = Number(tx.monto) || 0;
    if (tx.tipo === 'Ingreso') {
      ingresos += m;
    } else if (tx.tipo === 'Egreso') {
      // Todo egreso (incluyendo Gasto Hormiga) se suma al total de egresos y se resta del balance
      egresos += m;
      if (tx.clasificacion === 'Gasto Hormiga') {
        hormiga += m;
      }
    }
  });

  const balanceReal = previousMonthsCarryover + ingresos - egresos;
  const baseDisponible = previousMonthsCarryover + ingresos;
  const pctAhorro = baseDisponible > 0 ? ((balanceReal / baseDisponible) * 100).toFixed(1) : '0.0';
  const pctHormiga = egresos > 0 ? ((hormiga / egresos) * 100).toFixed(1) : '0.0';

  document.getElementById('kpi-ingresos').textContent = `${money(ingresos)}`;
  document.getElementById('kpi-ingresos-sub').textContent = `${monthTransactions.filter(t => t.tipo === 'Ingreso').length} registros del mes`;

  document.getElementById('kpi-egresos').textContent = `${money(egresos)}`;
  document.getElementById('kpi-egresos-sub').textContent = `Incluye ${money(hormiga)} en gastos hormiga`;

  // Dinero disponible = saldo real de tus cuentas hoy (incluye los saldos iniciales).
  // Flujo del mes = ingresos − egresos del mes: puede ser negativo sin que te falte dinero.
  const flujoMes = ingresos - egresos;
  const { propias, total: dinero } = calcDineroEnCuentas();
  const hayCuentas = propias.length > 0;
  const valorPrincipal = hayCuentas ? dinero : balanceReal;

  document.getElementById('kpi-balance-titulo').textContent = hayCuentas ? 'Dinero disponible' : 'Balance Disponible Real';
  const balEl = document.getElementById('kpi-balance');
  balEl.textContent = `${money(valorPrincipal)}`;
  balEl.className = `fv-amount fv-hero-monto mt-1 ${valorPrincipal >= 0 ? 'fv-kpi-dinero' : 'text-rose-400'}`;

  const flujoEl = document.getElementById('kpi-flujo');
  flujoEl.textContent = `Flujo del mes: ${flujoMes < 0 ? '−' : '+'}${money(Math.abs(flujoMes))}`;
  flujoEl.className = `fv-amount text-[11px] mt-1 ${flujoMes < 0 ? 'text-rose-400' : 'text-emerald-400'}`;

  const subSaldo = hayCuentas
    ? `Hoy, en ${propias.length} cuenta(s) • Tasa de ahorro: ${pctAhorro}%`
    : previousMonthsCarryover !== 0
      ? `Incluye ${money(previousMonthsCarryover)} de saldo anterior (${pctAhorro}% disp.)`
      : `Tasa de ahorro: ${pctAhorro}%`;
  document.getElementById('kpi-ahorro-pct').textContent = subSaldo;

  document.getElementById('kpi-hormiga').textContent = `${money(hormiga)}`;
  document.getElementById('kpi-hormiga-sub').textContent = `${pctHormiga}% de los egresos (descontado del balance)`;
}

// Vuelve los filtros a su valor inicial (fechas vacías, listas en su primera opción) y refresca la lista.
function limpiarFiltros(ids, alTerminar) {
  ids.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    if (el.tagName === 'SELECT') el.selectedIndex = 0;
    else el.value = '';
  });
  if (typeof alTerminar === 'function') alTerminar();
}

function resetHistorialPage() {
  historialCurrentPage = 1;
  renderResumenHistorial();
}

function changeHistorialPage(delta) {
  historialCurrentPage += delta;
  renderResumenHistorial();
}

function renderResumenHistorial() {
  const origenFilter = document.getElementById('resumen-filter-origen').value;
  const pageSize = parseInt(document.getElementById('resumen-page-size')?.value || '10', 10);

  const filtered = monthTransactions.filter(t => origenFilter === 'Todos' || t.origen === origenFilter);
  const totalItems = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

  if (historialCurrentPage > totalPages) historialCurrentPage = totalPages;
  if (historialCurrentPage < 1) historialCurrentPage = 1;

  const startIdx = (historialCurrentPage - 1) * pageSize;
  const endIdx = Math.min(startIdx + pageSize, totalItems);
  const pageItems = filtered.slice(startIdx, endIdx);

  const pageInfoEl = document.getElementById('resumen-page-info');
  if (pageInfoEl) {
    pageInfoEl.textContent = totalItems
      ? `Mostrando ${startIdx + 1}–${endIdx} de ${totalItems} registros`
      : 'Mostrando 0 de 0 registros';
  }

  const pageIndEl = document.getElementById('resumen-page-indicator');
  if (pageIndEl) pageIndEl.textContent = `Página ${historialCurrentPage} de ${totalPages}`;

  const prevBtn = document.getElementById('btn-prev-page');
  const nextBtn = document.getElementById('btn-next-page');
  if (prevBtn) prevBtn.disabled = historialCurrentPage <= 1;
  if (nextBtn) nextBtn.disabled = historialCurrentPage >= totalPages;

  const container = document.getElementById('resumen-historial-list');
  if (!pageItems.length) {
    container.innerHTML = fvVacio('No hay registros en este periodo.', '+ Registrar movimiento', 'openNewMovementModal()');
    return;
  }

  container.innerHTML = pageItems.map(tx => {
    const isIngreso = tx.tipo === 'Ingreso';
    const isTransfer = tx.tipo === 'Transferencia';
    const badgeColor = tx.origen === 'Deuda'
      ? 'bg-amber-500/20 text-amber-300'
      : tx.origen === 'Recurrente'
        ? 'bg-blue-500/20 text-blue-300'
        : 'bg-slate-700 text-slate-300';

    return `
      <div class="py-2.5 flex items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="flex items-center gap-2">
            <span class="text-sm font-medium text-white truncate">${escapeHtml(tx.categoria)}</span>
            <span class="text-[10px] px-2 py-0.5 rounded-full ${isTransfer ? 'bg-violet-500/20 text-violet-300' : badgeColor}">${isTransfer ? 'Transferencia' : escapeHtml(tx.origen)}</span>
            ${linkComprobante(tx.voucher_url, '📎', 'text-xs text-emerald-400 hover:underline', 'Ver voucher')}
          </div>
          <p class="text-[11px] text-slate-400 truncate">
            ${escapeHtml(tx.fecha)} • ${escapeHtml(tx.responsable)} • ${escapeHtml(describeCuentaTx(tx))}${tx.num_operacion ? ` (Op: ${escapeHtml(tx.num_operacion)})` : ''}${tx.detalle_items ? ` • Ítems: ${escapeHtml(tx.detalle_items)}` : ''}${tx.nota ? ` • ${escapeHtml(tx.nota)}` : ''}
          </p>
        </div>
        <span class="fv-amount text-sm font-semibold shrink-0 whitespace-nowrap ${isTransfer ? 'text-violet-300' : isIngreso ? 'text-emerald-400' : 'text-rose-400'}">
          ${isTransfer ? '⇄' : isIngreso ? '+' : '-'} ${money(Number(tx.monto))}
        </span>
      </div>
    `;
  }).join('');
}

function resetMovPage() {
  movCurrentPage = 1;
  renderMovimientosBandeja();
}

function changeMovPage(delta) {
  movCurrentPage += delta;
  renderMovimientosBandeja();
}

function renderMovimientosBandeja() {
  const tipoFilter = document.getElementById('mov-filter-tipo').value;
  const pageSize = parseInt(document.getElementById('mov-page-size')?.value || '10', 10);

  const filtered = monthTransactions.filter(t => tipoFilter === 'Todos' || t.tipo === tipoFilter);
  const totalItems = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));

  if (movCurrentPage > totalPages) movCurrentPage = totalPages;
  if (movCurrentPage < 1) movCurrentPage = 1;

  const startIdx = (movCurrentPage - 1) * pageSize;
  const endIdx = Math.min(startIdx + pageSize, totalItems);
  const pageItems = filtered.slice(startIdx, endIdx);

  const movInfoEl = document.getElementById('mov-page-info');
  if (movInfoEl) {
    movInfoEl.textContent = totalItems
      ? `Mostrando ${startIdx + 1}–${endIdx} de ${totalItems} registros`
      : 'Mostrando 0 de 0 registros';
  }
  const movIndEl = document.getElementById('mov-page-indicator');
  if (movIndEl) movIndEl.textContent = `Página ${movCurrentPage} de ${totalPages}`;
  const movPrev = document.getElementById('mov-prev-btn');
  const movNext = document.getElementById('mov-next-btn');
  if (movPrev) movPrev.disabled = movCurrentPage <= 1;
  if (movNext) movNext.disabled = movCurrentPage >= totalPages;

  const container = document.getElementById('movimientos-bandeja');
  if (!pageItems.length) {
    container.innerHTML = fvVacio('No hay movimientos registrados para el filtro seleccionado.', '+ Registrar movimiento', 'openNewMovementModal()');
    return;
  }

  container.innerHTML = pageItems.map(tx => {
    const isIngreso = tx.tipo === 'Ingreso';
    const isTransfer = tx.tipo === 'Transferencia';
    return `
      <div class="py-3 flex items-center justify-between gap-3">
        <div class="min-w-0 space-y-0.5">
          <div class="flex items-center gap-2">
            <span class="text-sm font-semibold text-white truncate">${escapeHtml(tx.categoria)}</span>
            <span class="hidden sm:inline text-[11px] text-slate-400 shrink-0">(${escapeHtml(tx.clasificacion)})</span>
            ${linkComprobante(tx.voucher_url, '📎 Voucher', 'text-xs text-emerald-400 hover:underline', 'Ver Voucher')}
          </div>
          <p class="text-[11px] text-slate-400 truncate">
            ${escapeHtml(tx.fecha)} • ${escapeHtml(describeCuentaTx(tx))}${tx.num_operacion ? ` • Op: ${escapeHtml(tx.num_operacion)}` : ''} • Por: <span class="text-emerald-400">${escapeHtml(tx.responsable)}</span>
          </p>
          ${tx.detalle_items ? `<p class="text-[11px] text-amber-300/90 truncate">Compras: ${escapeHtml(tx.detalle_items)}</p>` : ''}
          ${tx.nota ? `<p class="text-[11px] text-slate-500 truncate">Nota: ${escapeHtml(tx.nota)}</p>` : ''}
        </div>

        <div class="flex flex-col sm:flex-row items-end sm:items-center gap-1.5 sm:gap-2.5 shrink-0">
          <span class="fv-amount text-sm font-bold whitespace-nowrap ${isTransfer ? 'text-violet-300' : isIngreso ? 'text-emerald-400' : 'text-rose-400'}">
            ${isTransfer ? '⇄' : isIngreso ? '+' : '-'} ${money(Number(tx.monto))}
          </span>
          <div class="flex items-center gap-1.5">
          ${tx.origen === 'Movimiento' && !isTransfer && !tx.prestamo_id ? `
            <button type="button" onclick="openEditMovementModal('${tx.id}')" title="Editar" class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs">${fvIcon('edit')}</button>
          ` : ''}
          <button type="button" onclick="deleteTransaction('${tx.id}')" title="Eliminar" class="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 text-xs">${fvIcon('trash')}</button>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function renderResumenCharts() {
  const egresosCat = {};
  const egresosClasif = {};
  const ingresosTipo = {};

  monthTransactions.forEach(tx => {
    const m = Number(tx.monto) || 0;
    if (tx.tipo === 'Egreso') {
      egresosCat[tx.categoria] = (egresosCat[tx.categoria] || 0) + m;
      egresosClasif[tx.clasificacion] = (egresosClasif[tx.clasificacion] || 0) + m;
    } else if (tx.tipo === 'Ingreso') {
      ingresosTipo[tx.categoria] = (ingresosTipo[tx.categoria] || 0) + m;
    }
  });

  if (chartCatInstance) chartCatInstance.destroy();
  if (chartClasifInstance) chartClasifInstance.destroy();
  if (chartIngresosTipoInstance) chartIngresosTipoInstance.destroy();

  const ctxCat = document.getElementById('chart-categorias')?.getContext('2d');
  if (ctxCat) {
    chartCatInstance = new Chart(ctxCat, {
      type: 'doughnut',
      data: {
        labels: Object.keys(egresosCat).map(k => t(k)),
        datasets: [{
          data: Object.values(egresosCat),
          backgroundColor: ['#10B981', '#3B82F6', '#F59E0B', '#EF4444', '#8B5CF6', '#14B8A6', '#EC4899'],
          borderWidth: 0
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom', labels: { color: chartTextColor(), font: { size: 10 } } } }
      }
    });
  }

  const ctxClasif = document.getElementById('chart-clasificacion')?.getContext('2d');
  if (ctxClasif) {
    chartClasifInstance = new Chart(ctxClasif, {
      type: 'bar',
      data: {
        labels: Object.keys(egresosClasif).map(k => t(k)),
        datasets: [{
          label: t('Egresos (S/)'),
          data: Object.values(egresosClasif),
          backgroundColor: '#3B82F6',
          borderRadius: 6
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: { ticks: { color: chartTickColor(), font: { size: 10 } }, grid: { display: false } },
          y: { ticks: { color: chartTickColor() }, grid: { color: chartGridColor() } }
        },
        plugins: { legend: { display: false } }
      }
    });
  }

  const ctxIng = document.getElementById('chart-ingresos-tipo')?.getContext('2d');
  if (ctxIng) {
    chartIngresosTipoInstance = new Chart(ctxIng, {
      type: 'doughnut',
      data: {
        labels: Object.keys(ingresosTipo).map(k => t(k)),
        datasets: [{
          data: Object.values(ingresosTipo),
          backgroundColor: ['#10B981', '#34D399', '#059669', '#0EA5E9', '#6366F1'],
          borderWidth: 0
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom', labels: { color: chartTextColor(), font: { size: 10 } } } }
      }
    });
  }
}

function exportHistorialExcel() {
  if (!monthTransactions.length) {
    showNotifyModal('No hay movimientos registrados en este mes para exportar.', 'Sin datos', 'error');
    return;
  }

  const rows = monthTransactions.map(tx => ({
    [t('Fecha')]: tx.fecha,
    [t('Origen')]: t(tx.origen),
    [t('Tipo')]: t(tx.tipo),
    [t('Clasificación')]: t(tx.clasificacion),
    [t('Categoría')]: t(tx.categoria),
    [t('Detalle Compra')]: tx.detalle_items || '',
    [t('Medio de Pago')]: tx.medio_pago,
    [t('Cuenta destino')]: tx.cuenta_destino_id ? getCuentaNombre(tx.cuenta_destino_id) : '',
    [t('N° Operación')]: tx.num_operacion || '',
    [t('Nota')]: tx.nota || '',
    [t('Usuario')]: tx.responsable,
    [t('Monto (S/)')]: Number(tx.monto)
  }));

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Resumen_FinVault');
  const mes = document.getElementById('month-selector').value;
  XLSX.writeFile(wb, `FinVault_${mes}.xlsx`);
  showNotifyModal(`Se exportaron ${rows.length} registros a Excel correctamente.`, 'Exportación Lista');
}

// ============================================================================
// MÓDULO 3: PAGOS RECURRENTES Y DEUDAS (TABS, FILTROS, PAGINACIÓN Y PROCESAR)
// ============================================================================
function switchRecurrentesTab(tab) {
  const isRec = tab === 'recurrentes';
  document.getElementById('tab-panel-recurrentes').classList.toggle('hidden', !isRec);
  document.getElementById('tab-panel-deudas').classList.toggle('hidden', isRec);

  document.getElementById('tab-btn-recurrentes').className = `pb-2.5 text-xs font-semibold border-b-2 transition ${isRec ? 'border-emerald-400 text-emerald-400' : 'border-transparent text-slate-400'}`;
  document.getElementById('tab-btn-deudas').className = `pb-2.5 text-xs font-semibold border-b-2 transition ${!isRec ? 'border-emerald-400 text-emerald-400' : 'border-transparent text-slate-400'}`;
}

function projectDateToMonth(baseDateStr, targetYM) {
  if (!baseDateStr || !targetYM) return baseDateStr || '';
  const day = parseInt(baseDateStr.split('-')[2], 10) || 1;
  const [y, m] = targetYM.split('-').map(Number);
  const lastDayOfTarget = new Date(y, m, 0).getDate();
  const clampedDay = Math.min(day, lastDayOfTarget);
  return `${targetYM}-${String(clampedDay).padStart(2, '0')}`;
}

// --- TAB 1: PAGOS RECURRENTES ---
async function loadRecurrentes() {
  const { data, error } = await sb.from('conceptos_recurrentes').select('*').order('fecha_vencimiento', { ascending: true });
  if (error) return;
  recurrentesCache = data || [];

  const cats = [...new Set(recurrentesCache.map(r => r.categoria))];
  const catSelect = document.getElementById('rec-filter-cat');
  if (catSelect) {
    catSelect.innerHTML = '<option value="Todas">Todas</option>' + cats.map(c => `<option value="${c}">${c}</option>`).join('');
  }

  renderRecurrentesBandeja();
}

// Clasificación y categoría del pago recurrente: mismas listas que en Registrar Movimiento.
function recOpciones(sel, valores, actual) {
  const lista = actual && !valores.includes(actual) ? [...valores, actual] : valores; // conserva valores antiguos
  sel.innerHTML = lista.map(v => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('');
  if (actual) sel.value = actual;
}

function recTipoChange(clasif = '', cat = '') {
  const tipo = document.getElementById('rec-tipo').value;
  recOpciones(document.getElementById('rec-clasificacion'), Object.keys(CATALOGO_MOVIMIENTOS[tipo] || {}), clasif);
  recClasifChange(cat);
}

function recClasifChange(cat = '') {
  const tipo = document.getElementById('rec-tipo').value;
  const clasif = document.getElementById('rec-clasificacion').value;
  recOpciones(document.getElementById('rec-categoria'), (CATALOGO_MOVIMIENTOS[tipo] || {})[clasif] || ['General'], cat);
}

function openRecurrenteModal(editId = '') {
  document.getElementById('rec-form').reset();
  document.getElementById('rec-edit-id').value = editId;
  recTipoChange('Gasto Fijo');

  if (editId) {
    const item = recurrentesCache.find(r => r.id === editId);
    if (!item) return;
    document.getElementById('rec-modal-title').textContent = 'Editar Pago Recurrente';
    document.getElementById('rec-nombre').value = item.nombre;
    document.getElementById('rec-tipo').value = item.tipo;
    recTipoChange(item.clasificacion, item.categoria);
    document.getElementById('rec-monto').value = item.monto_estimado;
    document.getElementById('rec-vencimiento').value = item.fecha_vencimiento;
  } else {
    document.getElementById('rec-modal-title').textContent = 'Nuevo Pago Recurrente';
    initDefaultDates();
  }
  openModal('rec-modal');
}

document.getElementById('rec-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const editId = document.getElementById('rec-edit-id').value;
  const payload = {
    nombre: document.getElementById('rec-nombre').value.trim(),
    tipo: document.getElementById('rec-tipo').value,
    clasificacion: document.getElementById('rec-clasificacion').value,
    categoria: document.getElementById('rec-categoria').value,
    monto_estimado: parseFloat(document.getElementById('rec-monto').value),
    fecha_vencimiento: document.getElementById('rec-vencimiento').value,
    responsable: getActiveUserName()
  };

  const { error } = editId
    ? await sb.from('conceptos_recurrentes').update(payload).eq('id', editId)
    : await sb.from('conceptos_recurrentes').insert([payload]);

  if (error) {
    showNotifyModal('Error al guardar pago recurrente: ' + error.message, 'Error', 'error');
    return;
  }

  closeModal('rec-modal');
  loadRecurrentes();
  showNotifyModal(
    editId ? 'Se editó el pago recurrente correctamente.' : 'Se registró pago recurrente correctamente.',
    editId ? 'Pago Recurrente Actualizado' : 'Pago Recurrente Registrado'
  );
});

function resetRecPage() {
  recCurrentPage = 1;
  renderRecurrentesBandeja();
}

function changeRecPage(delta) {
  recCurrentPage += delta;
  renderRecurrentesBandeja();
}

function renderRecurrentesBandeja() {
  const desde = document.getElementById('rec-filter-desde').value;
  const hasta = document.getElementById('rec-filter-hasta').value;
  const tipo = document.getElementById('rec-filter-tipo').value;
  const cat = document.getElementById('rec-filter-cat').value;
  const pageSize = parseInt(document.getElementById('rec-page-size')?.value || '10', 10);
  const mesActivo = document.getElementById('month-selector').value;

  const projected = recurrentesCache
    .filter(r => {
      const startYM = (r.fecha_vencimiento || '').slice(0, 7);
      return !startYM || mesActivo >= startYM;
    })
    .map(r => {
      const vencMes = projectDateToMonth(r.fecha_vencimiento, mesActivo);
      const pagadoMes = monthTransactions.some(tx => tx.origen === 'Recurrente' && tx.recurrente_id === r.id);
      return { ...r, vencMes, pagadoMes };
    });

  const filtered = projected.filter(r => {
    if (desde && r.vencMes < desde) return false;
    if (hasta && r.vencMes > hasta) return false;
    if (tipo !== 'Todos' && r.tipo !== tipo) return false;
    if (cat !== 'Todas' && r.categoria !== cat) return false;
    return true;
  });

  const totalItems = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (recCurrentPage > totalPages) recCurrentPage = totalPages;
  if (recCurrentPage < 1) recCurrentPage = 1;

  const startIdx = (recCurrentPage - 1) * pageSize;
  const endIdx = Math.min(startIdx + pageSize, totalItems);
  const pageItems = filtered.slice(startIdx, endIdx);

  const recInfoEl = document.getElementById('rec-page-info');
  if (recInfoEl) {
    recInfoEl.textContent = totalItems
      ? `Mostrando ${startIdx + 1}–${endIdx} de ${totalItems} registros`
      : 'Mostrando 0 de 0 registros';
  }
  const recIndEl = document.getElementById('rec-page-indicator');
  if (recIndEl) recIndEl.textContent = `Página ${recCurrentPage} de ${totalPages}`;
  const recPrev = document.getElementById('rec-prev-btn');
  const recNext = document.getElementById('rec-next-btn');
  if (recPrev) recPrev.disabled = recCurrentPage <= 1;
  if (recNext) recNext.disabled = recCurrentPage >= totalPages;

  const container = document.getElementById('recurrentes-bandeja');
  if (!pageItems.length) {
    container.innerHTML = fvVacio('No hay pagos recurrentes que coincidan con el filtro.', '+ Nuevo pago recurrente', 'openRecurrenteModal()');
    return;
  }

  container.innerHTML = pageItems.map(r => `
    <div class="p-3 rounded-xl bg-slate-800/60 border border-slate-700/60 flex flex-wrap items-center justify-between gap-3">
      <div>
        <div class="flex items-center gap-2">
          <span class="text-sm font-semibold text-white">${r.nombre}</span>
          <span class="text-[10px] px-2 py-0.5 rounded-full bg-slate-700 text-slate-300">${r.categoria}</span>
        </div>
        <p class="text-[11px] text-slate-400">Vence: ${r.vencMes} • ${r.clasificacion} • Monto: <strong class="fv-amount text-slate-200">${money(Number(r.monto_estimado))}</strong></p>
      </div>

      <div class="flex items-center gap-2">
        ${r.pagadoMes
          ? '<span class="px-2.5 py-1 text-xs rounded-lg bg-emerald-500/20 text-emerald-300 font-medium">Pagado este mes ✓</span>'
          : `<button type="button" onclick="openProcesarPagoModal('Recurrente', '${r.id}', '${r.vencMes}')" class="fv-btn-primary py-1.5 px-3">Pagar</button>`
        }
        <button type="button" onclick="openRecurrenteModal('${r.id}')" title="Editar recurrente" class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs">${fvIcon('edit')}</button>
      </div>
    </div>
  `).join('');
}

// --- TAB 2: DEUDAS ---
function calcCuotasPendientes() {
  const tot = parseInt(document.getElementById('deuda-cuotas-totales').value, 10) || 0;
  const pag = parseInt(document.getElementById('deuda-cuotas-pagadas').value, 10) || 0;
  document.getElementById('deuda-cuotas-pendientes').value = Math.max(0, tot - pag);
}

async function loadDeudas() {
  const { data, error } = await sb.from('deudas_cuotas').select('*').order('fecha_vencimiento', { ascending: true });
  if (error) return;
  deudasCache = data || [];
  renderDeudasGlobalProgress();
  renderDeudasBandeja();
}

function renderDeudasGlobalProgress() {
  const totalGlobal = deudasCache.reduce((acc, d) => acc + Number(d.monto_total), 0);
  const pagadoGlobal = deudasCache.reduce((acc, d) => acc + Number(d.monto_pagado), 0);
  const pct = totalGlobal > 0 ? Math.min(100, (pagadoGlobal / totalGlobal) * 100).toFixed(1) : '0.0';

  document.getElementById('deudas-global-pct').textContent = `${pct}%`;
  document.getElementById('deudas-global-bar').style.width = `${pct}%`;
  document.getElementById('deudas-global-texto').textContent = `Pagado ${money(pagadoGlobal)} de ${money(totalGlobal)}`;
}

function openDeudaModal(editId = '') {
  document.getElementById('deuda-form').reset();
  llenarCategoriasDeuda();
  document.getElementById('deuda-edit-id').value = editId;

  if (editId) {
    const d = deudasCache.find(item => item.id === editId);
    if (!d) return;
    document.getElementById('deuda-modal-title').textContent = 'Editar Deuda';
    document.getElementById('deuda-nombre').value = d.nombre;
    fvAsegurarOpcion('deuda-categoria', d.categoria);
    document.getElementById('deuda-categoria').value = d.categoria;
    document.getElementById('deuda-vencimiento').value = d.fecha_vencimiento || '';
    document.getElementById('deuda-total').value = d.monto_total;
    document.getElementById('deuda-pagado').value = d.monto_pagado;
    document.getElementById('deuda-cuotas-totales').value = d.cuotas_totales;
    document.getElementById('deuda-cuotas-pagadas').value = d.cuotas_pagadas;
    document.getElementById('deuda-mensual').value = d.monto_mensual;
    calcCuotasPendientes();
  } else {
    document.getElementById('deuda-modal-title').textContent = 'Registrar Deuda';
    initDefaultDates();
    calcCuotasPendientes();
  }
  openModal('deuda-modal');
}

document.getElementById('deuda-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const editId = document.getElementById('deuda-edit-id').value;
  const monto_total = parseFloat(document.getElementById('deuda-total').value);
  const monto_pagado = parseFloat(document.getElementById('deuda-pagado').value) || 0;

  const payload = {
    nombre: document.getElementById('deuda-nombre').value.trim(),
    tipo: 'Egreso',
    clasificacion: 'Cuota Deuda',
    categoria: document.getElementById('deuda-categoria').value,
    fecha_vencimiento: document.getElementById('deuda-vencimiento').value,
    monto_total,
    monto_pagado,
    cuotas_totales: parseInt(document.getElementById('deuda-cuotas-totales').value, 10) || 1,
    cuotas_pagadas: parseInt(document.getElementById('deuda-cuotas-pagadas').value, 10) || 0,
    monto_mensual: parseFloat(document.getElementById('deuda-mensual').value),
    estado: monto_pagado >= monto_total ? 'Pagada' : 'Activa'
  };

  const { error } = editId
    ? await sb.from('deudas_cuotas').update(payload).eq('id', editId)
    : await sb.from('deudas_cuotas').insert([payload]);

  if (error) {
    showNotifyModal('Error al guardar deuda: ' + error.message, 'Error', 'error');
    return;
  }

  closeModal('deuda-modal');
  loadDeudas();
  showNotifyModal(
    editId ? 'Se editó la deuda correctamente.' : 'Se registró la deuda correctamente.',
    editId ? 'Deuda Actualizada' : 'Deuda Registrada'
  );
});

function resetDeudaPage() {
  deudaCurrentPage = 1;
  renderDeudasBandeja();
}

function changeDeudaPage(delta) {
  deudaCurrentPage += delta;
  renderDeudasBandeja();
}

function renderDeudasBandeja() {
  const desde = document.getElementById('deuda-filter-desde').value;
  const hasta = document.getElementById('deuda-filter-hasta').value;
  const estado = document.getElementById('deuda-filter-estado').value;
  const cat = document.getElementById('deuda-filter-cat').value;
  const pageSize = parseInt(document.getElementById('deuda-page-size')?.value || '10', 10);
  const mesActivo = document.getElementById('month-selector').value;

  const projected = deudasCache.map(d => {
    const pendientes = Math.max(0, d.cuotas_totales - d.cuotas_pagadas);
    const baseYM = (d.fecha_vencimiento || mesActivo).slice(0, 7);

    const [bY, bM] = baseYM.split('-').map(Number);
    const [tY, tM] = mesActivo.split('-').map(Number);
    const monthDiff = (tY - bY) * 12 + (tM - bM);

    const pagadaEnMesActivo = monthTransactions.some(tx => tx.origen === 'Deuda' && tx.deuda_id === d.id);
    const vencMostrado = monthDiff > 0 ? projectDateToMonth(d.fecha_vencimiento, mesActivo) : (d.fecha_vencimiento || '');
    const dentroDeVigencia = d.estado === 'Pagada' || monthDiff <= pendientes;

    return { ...d, pendientes, vencMostrado, pagadaEnMesActivo, dentroDeVigencia };
  }).filter(d => d.dentroDeVigencia);

  const filtered = projected.filter(d => {
    if (desde && d.vencMostrado && d.vencMostrado < desde) return false;
    if (hasta && d.vencMostrado && d.vencMostrado > hasta) return false;
    if (estado !== 'Todos' && d.estado !== estado) return false;
    if (cat !== 'Todas' && d.categoria !== cat) return false;
    return true;
  });

  const totalItems = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (deudaCurrentPage > totalPages) deudaCurrentPage = totalPages;
  if (deudaCurrentPage < 1) deudaCurrentPage = 1;

  const startIdx = (deudaCurrentPage - 1) * pageSize;
  const endIdx = Math.min(startIdx + pageSize, totalItems);
  const pageItems = filtered.slice(startIdx, endIdx);

  const deudaInfoEl = document.getElementById('deuda-page-info');
  if (deudaInfoEl) {
    deudaInfoEl.textContent = totalItems
      ? `Mostrando ${startIdx + 1}–${endIdx} de ${totalItems} registros`
      : 'Mostrando 0 de 0 registros';
  }
  const deudaIndEl = document.getElementById('deuda-page-indicator');
  if (deudaIndEl) deudaIndEl.textContent = `Página ${deudaCurrentPage} de ${totalPages}`;
  const deudaPrev = document.getElementById('deuda-prev-btn');
  const deudaNext = document.getElementById('deuda-next-btn');
  if (deudaPrev) deudaPrev.disabled = deudaCurrentPage <= 1;
  if (deudaNext) deudaNext.disabled = deudaCurrentPage >= totalPages;

  const container = document.getElementById('deudas-bandeja');
  if (!pageItems.length) {
    container.innerHTML = fvVacio('No hay deudas registradas para el filtro seleccionado.', '+ Nueva deuda', 'openDeudaModal()');
    return;
  }

  container.innerHTML = pageItems.map(d => {
    const pct = d.monto_total > 0 ? Math.min(100, (Number(d.monto_pagado) / Number(d.monto_total)) * 100).toFixed(1) : '0.0';

    return `
      <div class="p-3.5 rounded-xl bg-slate-800/60 border border-slate-700/60 space-y-2.5">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div class="flex items-center gap-2">
              <span class="text-sm font-semibold text-white">${d.nombre}</span>
              <span class="text-[10px] px-2 py-0.5 rounded-full bg-slate-700 text-slate-300">${d.categoria}</span>
            </div>
            <p class="text-[11px] text-slate-400 mt-0.5">
              Pagado: <strong class="fv-amount text-emerald-400">${money(Number(d.monto_pagado))}</strong> / <span class="fv-amount">${money(Number(d.monto_total))}</span> • Cuota fija: <strong class="fv-amount">${money(Number(d.monto_mensual))}</strong>
            </p>
            <p class="text-[11px] text-slate-400">
              Cuotas: ${d.cuotas_pagadas}/${d.cuotas_totales} (Pendientes: ${d.pendientes}) • Próximo vencimiento: <strong class="text-slate-200">${d.vencMostrado || 'N/A'}</strong>
            </p>
          </div>

          <div class="flex items-center gap-2">
            ${d.estado === 'Pagada'
              ? '<span class="px-2.5 py-1 text-xs rounded-lg bg-emerald-500/20 text-emerald-300 font-medium">Liquidada ✓</span>'
              : d.pagadaEnMesActivo
                ? '<span class="px-2.5 py-1 text-xs rounded-lg bg-emerald-500/20 text-emerald-300 font-medium">Cuota pagada este mes ✓</span>'
                : `<button type="button" onclick="openProcesarPagoModal('Deuda', '${d.id}', '${d.vencMostrado}')" class="fv-btn-primary py-1.5 px-3">Pagar</button>`
            }
            <button type="button" onclick="openDeudaModal('${d.id}')" title="Editar deuda" class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs">${fvIcon('edit')}</button>
          </div>
        </div>

        <div class="w-full h-1.5 bg-slate-900 rounded-full overflow-hidden">
          <div class="h-full bg-emerald-500" style="width: ${pct}%"></div>
        </div>
      </div>
    `;
  }).join('');
}

// --- MODAL COMPARTIDO: PROCESAR PAGO (PRECARGA, BANCO Y EXCEPCIÓN DE MONTO) ---
function openProcesarPagoModal(origen, refId, projectedVenc = '') {
  document.getElementById('procesar-pago-form').reset();
  document.getElementById('pp-origen').value = origen;
  document.getElementById('pp-ref-id').value = refId;
  document.getElementById('pp-voucher-label').textContent = 'Adjuntar comprobante...';

  const montoInput = document.getElementById('pp-monto');
  const checkEdit = document.getElementById('pp-enable-monto');
  checkEdit.checked = false;
  montoInput.readOnly = true;
  montoInput.classList.add('opacity-70', 'cursor-not-allowed');

  if (origen === 'Recurrente') {
    const item = recurrentesCache.find(r => r.id === refId);
    if (!item) return;
    document.getElementById('pp-modal-title').textContent = `Procesar Pago: ${item.nombre}`;
    document.getElementById('pp-concepto').value = item.nombre;
    document.getElementById('pp-tipo').value = item.tipo;
    document.getElementById('pp-clasificacion').value = item.clasificacion;
    document.getElementById('pp-categoria').value = item.categoria;
    document.getElementById('pp-vencimiento').value = projectedVenc || item.fecha_vencimiento;
    montoInput.value = item.monto_estimado;
  } else {
    const item = deudasCache.find(d => d.id === refId);
    if (!item) return;
    document.getElementById('pp-modal-title').textContent = `Procesar Cuota: ${item.nombre}`;
    document.getElementById('pp-concepto').value = item.nombre;
    document.getElementById('pp-tipo').value = item.tipo;
    document.getElementById('pp-clasificacion').value = item.clasificacion;
    document.getElementById('pp-categoria').value = item.categoria;
    document.getElementById('pp-vencimiento').value = projectedVenc || item.fecha_vencimiento || '';
    montoInput.value = item.monto_mensual;
  }

  initDefaultDates();
  fillCuentaSelect('pp-medio-pago', { allowNone: true });
  openModal('procesar-pago-modal');
}

function toggleMontoEdit(checkbox) {
  const montoInput = document.getElementById('pp-monto');
  montoInput.readOnly = !checkbox.checked;
  montoInput.classList.toggle('opacity-70', !checkbox.checked);
  montoInput.classList.toggle('cursor-not-allowed', !checkbox.checked);
  if (checkbox.checked) montoInput.focus();
}

document.getElementById('procesar-pago-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const origen = document.getElementById('pp-origen').value;
  const refId = document.getElementById('pp-ref-id').value;
  const concepto = document.getElementById('pp-concepto').value;
  const tipo = document.getElementById('pp-tipo').value;
  const clasificacion = document.getElementById('pp-clasificacion').value;
  const categoria = document.getElementById('pp-categoria').value;
  const monto = parseFloat(document.getElementById('pp-monto').value);
  const fechaPago = document.getElementById('pp-fecha-pago').value;
  const presAntes = snapshotPresupuestos();
  const ppCuentaId = document.getElementById('pp-medio-pago').value || null;
  const medioPago = getCuentaNombre(ppCuentaId);
  if (tipo === 'Egreso') {
    const errSaldo = validarSaldo(ppCuentaId, monto);
    if (errSaldo) {
      showNotifyModal(errSaldo, 'Saldo insuficiente', 'error');
      return;
    }
  }
  const numOperacion = document.getElementById('pp-num-operacion').value.trim().toUpperCase();
  const aplicarPresupuesto = document.getElementById('pp-aplicar-presupuesto').checked;
  const notaUser = document.getElementById('pp-nota').value.trim();
  const voucherUrl = await uploadFileToStorage('pp-voucher-file', 'vouchers');

  const txPayload = {
    tipo,
    clasificacion,
    categoria,
    detalle_items: '',
    monto,
    fecha: fechaPago,
    mes_fiscal: fechaPago.slice(0, 7),
    aplicar_presupuesto: aplicarPresupuesto,
    medio_pago: medioPago,
    cuenta_id: ppCuentaId,
    num_operacion: numOperacion,
    voucher_url: voucherUrl,
    nota: notaUser ? `${concepto} - ${notaUser}` : concepto,
    responsable: getActiveUserName(),
    origen,
    recurrente_id: origen === 'Recurrente' ? refId : null,
    deuda_id: origen === 'Deuda' ? refId : null
  };

  const { error } = await sb.from('transacciones').insert([ajustarPozo(txPayload)]);
  if (error) {
    showNotifyModal('Error al procesar pago: ' + error.message, 'Error', 'error');
    return;
  }

  closeModal('procesar-pago-modal');
  Promise.all([loadMonthTransactions(), loadRecurrentes(), loadDeudas()]);
  showNotifyModal(
    (origen === 'Deuda'
      ? 'Cuota procesada correctamente. El próximo vencimiento se actualizó al mes siguiente.'
      : 'Pago recurrente procesado y registrado en el historial correctamente.') + avisoPresupuestos(presAntes),
    'Pago Procesado'
  );
});

// ============================================================================
// MÓDULO: PRESUPUESTOS (TOTAL, CLASIFICACIÓN Y CATEGORÍA, CON AVISOS 80% / 100%)
// ============================================================================
let presupuestosCache = [];
const PRESUPUESTO_UMBRALES = [80, 100];

async function loadPresupuestos() {
  const { data, error } = await sb.from('presupuestos').select('*').order('created_at', { ascending: true });
  presupuestosCache = error ? [] : (data || []); // sin tabla todavía: la app sigue sin presupuestos
  renderPresupuestos();
  renderPrimerosPasos(); // al crear el primer presupuesto, se marca el paso 3
}

function txCuentaParaPresupuesto(tx, p) {
  if (tx.tipo !== 'Egreso' || tx.aplicar_presupuesto === false) return false;
  if (p.nivel === 'Total') return true;
  if (p.nivel === 'Clasificación') return tx.clasificacion === p.clave;
  return tx.categoria === p.clave;
}

// Avance de cada presupuesto activo sobre una lista de movimientos del mes.
function calcAvancePresupuestos(txs = monthTransactions) {
  const orden = { 'Total': 0, 'Clasificación': 1, 'Categoría': 2 };
  return presupuestosCache
    .filter(p => p.activo)
    .map(p => {
      const gastado = txs.reduce((a, tx) => a + (txCuentaParaPresupuesto(tx, p) ? Number(tx.monto) || 0 : 0), 0);
      const limite = Number(p.monto_limite) || 0;
      const pct = limite ? (gastado / limite) * 100 : 0;
      return { ...p, gastado, limite, pct, restante: limite - gastado };
    })
    .sort((a, b) => orden[a.nivel] - orden[b.nivel] || b.pct - a.pct);
}

function presupuestoNombre(p) {
  return p.nivel === 'Total' ? 'Todo el mes' : p.clave;
}

function presupuestoColor(pct) {
  if (pct >= 100) return { bar: 'bg-rose-500', text: 'text-rose-400' };
  if (pct >= 80) return { bar: 'bg-amber-400', text: 'text-amber-300' };
  return { bar: 'bg-emerald-500', text: 'text-emerald-400' };
}

function presupuestoFilaHtml(p, conAcciones) {
  const c = presupuestoColor(p.pct);
  return `
    <div class="space-y-1.5">
      <div class="flex items-center justify-between gap-2">
        <div class="min-w-0">
          <p class="text-sm font-medium text-white truncate">${escapeHtml(presupuestoNombre(p))}
            <span class="text-[10px] px-1.5 py-0.5 rounded-full bg-slate-700 text-slate-300 ml-1">${escapeHtml(p.nivel)}</span></p>
          <p class="text-[11px] text-slate-400">${moneyH(p.gastado)} de ${moneyH(p.limite)} ·
            ${p.restante >= 0 ? `quedan ${moneyH(p.restante)}` : `<span class="text-rose-400">excedido por ${moneyH(-p.restante)}</span>`}</p>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <span class="text-sm font-bold ${c.text}">${p.pct.toFixed(0)}%</span>
          ${conAcciones ? `<button type="button" onclick="openPresupuestoModal('${p.id}')" title="Editar" class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs">${fvIcon('edit')}</button>` : ''}
        </div>
      </div>
      <div class="h-1.5 rounded-full bg-slate-800 overflow-hidden"><div class="h-full ${c.bar}" style="width:${Math.min(100, p.pct)}%"></div></div>
    </div>`;
}

function renderPresupuestos() {
  const avance = calcAvancePresupuestos();
  const vacio = fvVacio('Aún no tienes presupuestos. Te avisaremos al llegar al 80% y al 100%.', '+ Nuevo presupuesto', 'openPresupuestoModal()');

  const lista = document.getElementById('presupuestos-list');
  if (lista) lista.innerHTML = avance.length ? avance.map(p => presupuestoFilaHtml(p, true)).join('') : vacio;

  const inactivos = presupuestosCache.filter(p => !p.activo);
  const inactEl = document.getElementById('presupuestos-inactivos');
  if (inactEl) {
    inactEl.innerHTML = inactivos.length
      ? `<p class="text-[11px] text-slate-500">Desactivados: ${inactivos.map(p =>
          `<button type="button" onclick="openPresupuestoModal('${p.id}')" class="underline hover:text-slate-300">${escapeHtml(presupuestoNombre(p))}</button>`).join(', ')}</p>`
      : '';
  }

  // Bloque compacto en el Resumen: los 4 más avanzados
  const resumen = document.getElementById('resumen-presupuestos');
  const card = document.getElementById('resumen-presupuestos-card');
  if (resumen && card) {
    card.classList.toggle('hidden', !avance.length);
    const top = [...avance].sort((a, b) => b.pct - a.pct).slice(0, 4);
    resumen.innerHTML = top.map(p => presupuestoFilaHtml(p, false)).join('');
    const alertas = avance.filter(p => p.pct >= 80).length;
    document.getElementById('resumen-presupuestos-alertas').textContent =
      alertas ? `${alertas} en alerta` : 'Todo en orden';
  }
}

// Foto del % de cada presupuesto antes de guardar un gasto, para avisar si cruza 80% o 100%.
function snapshotPresupuestos() {
  const snap = {};
  calcAvancePresupuestos().forEach(p => { snap[p.id] = p.pct; });
  return snap;
}

function avisoPresupuestos(antes) {
  if (!antes) return '';
  const avisos = [];
  calcAvancePresupuestos().forEach(p => {
    const prev = antes[p.id] ?? 0;
    const cruzado = [...PRESUPUESTO_UMBRALES].reverse().find(u => prev < u && p.pct >= u);
    if (cruzado === 100) avisos.push(`Llegaste al 100% de "${presupuestoNombre(p)}" (${money(p.gastado)} de ${money(p.limite)}).`);
    else if (cruzado === 80) avisos.push(`Vas en ${p.pct.toFixed(0)}% de "${presupuestoNombre(p)}": te quedan ${money(p.restante)}.`);
  });
  return avisos.length ? ' ⚠️ ' + avisos.join(' ') : '';
}

// --- Crear / editar presupuesto ---
function onPresNivelChange() {
  const nivel = document.getElementById('pres-nivel').value;
  const wrap = document.getElementById('pres-clave-wrapper');
  const sel = document.getElementById('pres-clave');
  wrap.classList.toggle('hidden', nivel === 'Total');
  sel.required = nivel !== 'Total';
  const egresos = CATALOGO_MOVIMIENTOS.Egreso;
  if (nivel === 'Clasificación') {
    sel.innerHTML = Object.keys(egresos).map(k => `<option value="${escapeHtml(k)}">${escapeHtml(k)}</option>`).join('');
  } else if (nivel === 'Categoría') {
    sel.innerHTML = Object.entries(egresos).map(([clas, cats]) =>
      `<optgroup label="${escapeHtml(clas)}">${cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}</optgroup>`
    ).join('');
  } else {
    sel.innerHTML = '';
  }
}

function openPresupuestoModal(editId = '') {
  document.getElementById('presupuesto-form').reset();
  document.getElementById('pres-edit-id').value = editId;
  const p = editId ? presupuestosCache.find(x => x.id === editId) : null;
  document.getElementById('pres-modal-title').textContent = p ? 'Editar presupuesto' : 'Nuevo presupuesto';
  document.getElementById('pres-eliminar-btn').classList.toggle('hidden', !p);
  document.getElementById('pres-nivel').disabled = !!p;
  document.getElementById('pres-clave').disabled = !!p;
  if (p) document.getElementById('pres-nivel').value = p.nivel;
  onPresNivelChange();
  if (p) {
    document.getElementById('pres-clave').value = p.clave;
    document.getElementById('pres-monto').value = p.monto_limite;
    document.getElementById('pres-activo').checked = p.activo;
  }
  openModal('presupuesto-modal');
}

document.getElementById('presupuesto-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const editId = document.getElementById('pres-edit-id').value;
  const nivel = document.getElementById('pres-nivel').value;
  const clave = nivel === 'Total' ? '' : document.getElementById('pres-clave').value;
  const monto_limite = parseFloat(document.getElementById('pres-monto').value);
  const activo = document.getElementById('pres-activo').checked;

  if (!editId && presupuestosCache.some(p => p.nivel === nivel && p.clave === clave)) {
    showNotifyModal('Ya tienes un presupuesto para eso. Edítalo desde la lista.', 'Ya existe', 'error');
    return;
  }

  const { error } = editId
    ? await sb.from('presupuestos').update({ monto_limite, activo }).eq('id', editId)
    : await sb.from('presupuestos').insert([{ nivel, clave, monto_limite, activo }]);
  if (error) {
    showNotifyModal('Error al guardar el presupuesto: ' + error.message, 'Error', 'error');
    return;
  }
  closeModal('presupuesto-modal');
  loadPresupuestos();
  showNotifyModal(editId ? 'Presupuesto actualizado.' : 'Presupuesto creado.', 'Listo');
});

function eliminarPresupuesto() {
  const id = document.getElementById('pres-edit-id').value;
  if (!id) return;
  showConfirmModal('¿Eliminar este presupuesto? Tus movimientos no se tocan.', async () => {
    const { error } = await sb.from('presupuestos').delete().eq('id', id);
    if (error) {
      showNotifyModal('Error al eliminar: ' + error.message, 'Error', 'error');
      return;
    }
    closeModal('presupuesto-modal');
    loadPresupuestos();
    showNotifyModal('Presupuesto eliminado.', 'Listo');
  });
}

// ============================================================================
// MÓDULO: TARJETAS Y CUENTAS (SALDOS, CRÉDITO USADO, PRÓXIMO PAGO, TRANSFERENCIAS)
// ============================================================================
const CUENTA_TIPO_ICON = { 'Crédito': '💳', 'Débito': '🏦', 'Billetera': '📱', 'Efectivo': '💵', 'Ahorro': '🐷', 'Pozo': '🤝' };

// Cuenta "Pozo" (dinero compartido, p. ej. con tu pareja): lo que entra y sale de ella
// no cuenta como tu ingreso ni tu gasto. Se guarda como transferencia sin la otra cuenta.
function esPozo(id) {
  return !!id && cuentasCache.find(c => c.id === id)?.tipo === 'Pozo';
}

function ajustarPozo(p) {
  if (p.tipo === 'Transferencia' || !esPozo(p.cuenta_id)) return p;
  const entra = p.tipo === 'Ingreso';
  return {
    ...p,
    tipo: 'Transferencia',
    clasificacion: 'Pozo',
    aplicar_presupuesto: false,
    cuenta_id: entra ? null : p.cuenta_id,
    cuenta_destino_id: entra ? p.cuenta_id : null
  };
}

function money(n) {
  return `${FV_SIMBOLO} ${(Number(n) || 0).toLocaleString(FV_LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function getCuentaNombre(id) {
  if (!id) return 'Sin cuenta';
  return cuentasCache.find(c => c.id === id)?.nombre || 'Cuenta eliminada';
}

function describeCuentaTx(tx) {
  const nombre = id => cuentasCache.find(c => c.id === id)?.nombre;
  if (tx.prestamo_id) {
    const persona = getPrestamoPersona(tx.prestamo_id) || 'otra persona';
    const pr = prestamosCache.find(x => x.id === tx.prestamo_id);
    if (pr?.sentido === 'Debo') return `${nombre(tx.cuenta_id) || 'Sin cuenta'} → pago a ${persona}`;
    if (tx.tipo === 'Egreso') return `Préstamo a ${persona} (perdido)`;
    if (tx.cuenta_id) return `${nombre(tx.cuenta_id) || 'Cuenta'} → préstamo a ${persona}`;
    return `${persona} → ${nombre(tx.cuenta_destino_id) || 'sin cuenta'}`;
  }
  if (tx.tipo === 'Transferencia') {
    if (tx.clasificacion === 'Pozo') {
      return tx.cuenta_destino_id ? `Entra al pozo → ${nombre(tx.cuenta_destino_id) || 'Pozo'}` : `${nombre(tx.cuenta_id) || 'Pozo'} → pago desde el pozo`;
    }
    return `${nombre(tx.cuenta_id) || tx.medio_pago || 'Cuenta'} → ${nombre(tx.cuenta_destino_id) || 'otra cuenta'}`;
  }
  if (tx.tipo === 'Egreso' && tx.cuenta_destino_id) return `${nombre(tx.cuenta_id) || 'Cuenta'} → ${nombre(tx.cuenta_destino_id) || 'Pozo'}`;
  return nombre(tx.cuenta_id) || tx.medio_pago || 'Sin cuenta';
}

// Llena un <select> con las cuentas activas. includeId fuerza a mostrar una cuenta archivada.
function fillCuentaSelect(selectId, { allowNone = false, includeId = null, excludeId = null } = {}) {
  const sel = document.getElementById(selectId);
  if (!sel) return;
  const previous = sel.value;
  const lista = cuentasCache.filter(c => (c.activa || c.id === includeId) && c.id !== excludeId);
  const groups = ['Crédito', 'Débito', 'Billetera', 'Efectivo', 'Ahorro', 'Pozo'].map(tipo => {
    const items = lista.filter(c => c.tipo === tipo);
    if (!items.length) return '';
    return `<optgroup label="${escapeHtml(tipo)}">${items.map(c =>
      `<option value="${escapeHtml(c.id)}">${escapeHtml(c.nombre)}</option>`).join('')}</optgroup>`;
  }).join('');
  const none = allowNone || !lista.length
    ? `<option value="">${lista.length ? '— Sin cuenta —' : 'Sin cuentas: créalas en Tarjetas y Cuentas'}</option>`
    : '';
  sel.innerHTML = groups + none;
  if (previous && [...sel.options].some(o => o.value === previous)) sel.value = previous;
}

function clampDay(year, monthIdx, day) {
  const last = new Date(year, monthIdx + 1, 0).getDate();
  return new Date(year, monthIdx, Math.min(day, last));
}

function toISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Último corte en o antes de hoy y la fecha de pago que le corresponde.
function calcCicloTarjeta(cuenta, today) {
  if (!cuenta.dia_corte) return null;
  let corte = clampDay(today.getFullYear(), today.getMonth(), cuenta.dia_corte);
  if (corte > today) corte = clampDay(today.getFullYear(), today.getMonth() - 1, cuenta.dia_corte);
  let pago = null;
  if (cuenta.dia_pago) {
    const mesPago = cuenta.dia_pago > cuenta.dia_corte ? corte.getMonth() : corte.getMonth() + 1;
    pago = clampDay(corte.getFullYear(), mesPago, cuenta.dia_pago);
  }
  return { corte: toISO(corte), pago: pago ? toISO(pago) : null };
}

async function loadCuentas() {
  const base = 'id, tipo, monto, fecha, clasificacion, categoria, nota, cuenta_id, cuenta_destino_id';
  let [{ data: cuentas, error }, { data: movs, error: movErr }, { data: negMovs, error: negErr }] = await Promise.all([
    sb.from('cuentas').select('*').order('created_at', { ascending: true }),
    sb.from('transacciones').select(base + ', cuotas, cuota_monto, monto_cuenta, tipo_cambio'),
    sb.from('negocio_movimientos').select('id, tipo, monto, fecha, cuenta_id, cuenta_destino_id, monto_cuenta, tipo_cambio')
      .or('cuenta_id.not.is.null,cuenta_destino_id.not.is.null')
  ]);
  if (movErr) {
    // Aún no se corrió el script 17 (dólares): se lee sin esas columnas.
    ({ data: movs, error: movErr } = await sb.from('transacciones').select(base + ', cuotas, cuota_monto'));
  }
  if (movErr) {
    // Aún no se corrió el script de cuotas: se lee sin esas columnas.
    ({ data: movs } = await sb.from('transacciones').select(base));
  }
  historialMovs = movs || [];
  // Movimientos del negocio que tocan una cuenta (del negocio o personal): mueven
  // su saldo como un movimiento más, pero no entran a los reportes personales.
  const TIPO_EFECTO = { Cobro: 'Ingreso', Gasto: 'Egreso', 'Inversión': 'Egreso', Retiro: 'Egreso', Aporte: 'Transferencia', Transferencia: 'Transferencia' };
  const movsNegocio = (negErr ? [] : (negMovs || [])).filter(m => TIPO_EFECTO[m.tipo]).map(m => ({
    ...m, tipo: TIPO_EFECTO[m.tipo], tipoNegocio: m.tipo,
    // Retiro: la cuenta personal recibe el dinero con su propio Ingreso (transacciones)
    cuenta_destino_id: m.tipo === 'Retiro' ? null : m.cuenta_destino_id
  }));
  movs = [...(movs || []), ...movsNegocio];
  if (error) {
    // La tabla aún no existe (falta correr el script SQL): la app sigue funcionando sin cuentas.
    cuentasCache = [];
  } else {
    cuentasCache = cuentas || [];
  }

  const today = new Date(getLocalTodayISO() + 'T00:00:00');
  cuentasEstado = {};
  comprasEnCuotas = [];
  cuentasCache.forEach(c => {
    const ciclo = c.tipo === 'Crédito' ? calcCicloTarjeta(c, today) : null;
    // Crédito: el monto inicial se cobra en el próximo cierre, salvo la parte que ya estaba facturada.
    // Si la tarjeta se registró antes del último cierre, todo su monto inicial ya entró a ese cierre.
    const inicial = Number(c.saldo_inicial) || 0;
    const facturado = c.saldo_facturado == null ? inicial : Math.min(inicial, Number(c.saldo_facturado) || 0);
    const registrada = c.created_at ? toISO(new Date(c.created_at)) : '';
    const inicialAlCorte = ciclo && registrada > ciclo.corte ? facturado : inicial;
    cuentasEstado[c.id] = {
      saldo: inicial,   // para crédito: monto usado
      usadoAlCorte: inicialAlCorte,
      pagosDespuesCorte: 0,
      movs: 0,
      ciclo
    };
  });

  // Billetera vinculada (ej. Yape usa el saldo de BCP): sus movimientos mueven la cuenta vinculada.
  const cuentaReal = id => {
    const c = cuentasCache.find(x => x.id === id);
    const v = c?.cuenta_vinculada_id;
    return v && v !== id && cuentasEstado[v] ? v : id;
  };

  (movs || []).forEach(tx => {
    [tx.cuenta_id, tx.cuenta_destino_id].forEach(id => { if (id && cuentasEstado[id]) cuentasEstado[id].movs++; });
    const cuentaTx = cuentasCache.find(c => c.id === tx.cuenta_id);
    // Compra en cuotas con tarjeta de crédito: se maneja aparte.
    if (tx.tipo === 'Egreso' && cuentaTx?.tipo === 'Crédito' && Number(tx.cuotas) > 1) {
      let txC = tx;
      if (cuentaTx.moneda === 'USD') {
        // Tarjeta en dólares: la compra en cuotas se lleva en US$
        const m = Number(tx.monto) || 0;
        const usd = montoEnCuenta(tx, cuentaTx);
        const f = m ? usd / m : 1;
        txC = { ...tx, monto: usd, cuota_monto: tx.cuota_monto != null ? Number(tx.cuota_monto) * f : tx.cuota_monto };
      }
      registrarCompraEnCuotas(txC, cuentaTx, cuentasEstado[cuentaTx.id], today);
      return;
    }
    const m = Number(tx.monto) || 0;
    // efecto sobre el "dinero" de la cuenta: +entra, -sale
    const efectos = [];
    if (tx.tipo === 'Ingreso' && tx.cuenta_id) efectos.push([tx.cuenta_id, +m]);
    if (tx.tipo === 'Egreso' && tx.cuenta_id) efectos.push([tx.cuenta_id, -m]);
    if (tx.tipo === 'Egreso' && tx.cuenta_destino_id) efectos.push([tx.cuenta_destino_id, +m]); // aporte a un pozo
    if (tx.tipo === 'Transferencia') {
      if (tx.cuenta_id) efectos.push([tx.cuenta_id, -m]);
      if (tx.cuenta_destino_id) efectos.push([tx.cuenta_destino_id, +m]);
    }
    efectos.forEach(([idOriginal, deltaSoles]) => {
      const id = cuentaReal(idOriginal);
      const est = cuentasEstado[id];
      const cuenta = cuentasCache.find(c => c.id === id);
      if (!est || !cuenta) return;
      // Cuenta en dólares: el movimiento se aplica en US$
      const delta = cuenta.moneda === 'USD' ? Math.sign(deltaSoles) * montoEnCuenta(tx, cuenta) : deltaSoles;
      if (cuenta.tipo === 'Crédito') {
        // En crédito, gastar sube lo usado y pagar lo baja.
        est.saldo -= delta;
        if (est.ciclo) {
          if (tx.fecha <= est.ciclo.corte) est.usadoAlCorte -= delta;
          else if (delta > 0) est.pagosDespuesCorte += delta;
        }
      } else {
        est.saldo += delta;
      }
    });
  });

  // La billetera vinculada muestra (y valida con) el saldo de su cuenta.
  cuentasCache.forEach(c => {
    const real = cuentaReal(c.id);
    if (real !== c.id) {
      cuentasEstado[c.id].saldo = cuentasEstado[real].saldo;
      cuentasEstado[c.id].vinculadaA = real;
    }
  });

  cuentasCache.forEach(c => {
    const est = cuentasEstado[c.id];
    if (c.tipo !== 'Crédito') return;
    est.usado = Math.max(0, est.saldo);
    est.disponible = c.limite_credito != null ? Number(c.limite_credito) - est.saldo : null;
    est.porPagar = est.ciclo
      ? Math.max(0, est.usadoAlCorte - est.pagosDespuesCorte)
      : est.usado;
  });

  // Desde aquí, lo personal solo ve sus cuentas; las del negocio quedan aparte.
  negCuentasCache = cuentasCache.filter(c => c.negocio_id);
  cuentasCache = cuentasCache.filter(c => !c.negocio_id);

  ['tx-medio-pago', 'pp-medio-pago'].forEach(id => fillCuentaSelect(id, { allowNone: true }));
  if (typeof negCargado !== 'undefined' && negCargado) renderNegocio();
  renderTarjetasModulo();
  renderProximosPagos();
  renderMetas();
  renderResumenKPIs(); // "Dinero disponible" del Resumen usa estos saldos
}

// --- Compras en cuotas ---
let comprasEnCuotas = [];

function onTxCuentaChange() {
  // Si cambias a (o desde) una cuenta Pozo en un ingreso, cambian las categorías disponibles.
  const clasifSel = document.getElementById('tx-clasificacion');
  if (clasifSel && document.getElementById('tx-tipo').value === 'Ingreso') {
    const esperadas = Object.keys(catalogoTx('Ingreso'));
    if (!esperadas.includes(clasifSel.value)) onTxTipoChange();
  }
  const wrap = document.getElementById('tx-cuotas-wrapper');
  if (!wrap) return;
  const cuenta = cuentasCache.find(c => c.id === document.getElementById('tx-medio-pago').value);
  const mostrar = document.getElementById('tx-tipo').value === 'Egreso' && cuenta?.tipo === 'Crédito';
  wrap.classList.toggle('hidden', !mostrar);
  if (!mostrar) document.getElementById('tx-cuotas').value = 1;
  updateCuotasHint();
  actualizarBloqueUSD('tx');
}

function updateCuotasHint() {
  const hint = document.getElementById('tx-cuotas-hint');
  if (!hint) return;
  const monto = parseFloat(document.getElementById('tx-monto').value) || 0;
  const n = parseInt(document.getElementById('tx-cuotas').value, 10) || 1;
  const cuotaBanco = parseFloat(document.getElementById('tx-cuota-monto').value) || 0;
  document.getElementById('tx-cuota-monto-wrap').classList.toggle('hidden', n <= 1);
  if (n <= 1 || !monto) { hint.textContent = ''; return; }
  if (cuotaBanco > 0 && cuotaBanco * n < monto - 0.005) {
    hint.textContent = `Ojo: ${n} × ${money(cuotaBanco)} = ${money(cuotaBanco * n)}, menos que el precio. La cuota debe ser lo que pagas cada mes.`;
    return;
  }
  const cuota = cuotaBanco > 0 ? cuotaBanco : monto / n;
  const intereses = cuotaBanco > 0 ? cuotaBanco * n - monto : 0;
  hint.textContent = `${n} cuotas de ${money(cuota)}` + (intereses > 0.005 ? ` · intereses ${money(intereses)} (total ${money(cuota * n)})` : ' · sin intereses');
}

['tx-medio-pago', 'tx-tipo'].forEach(id => document.getElementById(id)?.addEventListener('change', onTxCuentaChange));
['tx-monto', 'tx-cuotas', 'tx-cuota-monto'].forEach(id => document.getElementById(id)?.addEventListener('input', updateCuotasHint));

function totalCompraCredito(tx) {
  const n = Number(tx.cuotas) || 1;
  const c = Number(tx.cuota_monto) || 0;
  return n > 1 && c > 0 ? c * n : Number(tx.monto) || 0;
}

// Cuántos cortes (estados de cuenta) hubo desde la compra hasta el último corte.
function cortesDesde(fechaISO, cuenta, ultimoCorteISO) {
  if (!cuenta.dia_corte || !ultimoCorteISO || fechaISO > ultimoCorteISO) return 0;
  const [y, m] = fechaISO.split('-').map(Number);
  let count = 0;
  for (let i = 0; i < 72; i++) {
    const corte = toISO(clampDay(y, m - 1 + i, cuenta.dia_corte));
    if (corte > ultimoCorteISO) break;
    if (corte >= fechaISO) count++;
  }
  return count;
}

function registrarCompraEnCuotas(tx, cuenta, est, today) {
  if (!est) return;
  const n = Number(tx.cuotas);
  const total = totalCompraCredito(tx);
  const cuota = total / n;
  const facturadas = est.ciclo ? Math.min(n, cortesDesde(tx.fecha, cuenta, est.ciclo.corte)) : 0;
  est.saldo += total;                       // el banco bloquea el total de la línea
  if (est.ciclo) est.usadoAlCorte += cuota * facturadas; // a pagar: solo las cuotas ya facturadas
  comprasEnCuotas.push({
    id: tx.id,
    cuentaId: cuenta.id,
    cuentaNombre: cuenta.nombre,
    concepto: tx.nota || tx.categoria || 'Compra',
    fecha: tx.fecha,
    n,
    cuota,
    total,
    precio: Number(tx.monto) || 0,
    intereses: Math.max(0, total - (Number(tx.monto) || 0)),
    facturadas,
    faltaPagar: cuota * (n - facturadas),
    sinCorte: !est.ciclo
  });
}

// Devuelve un mensaje si la cuenta no alcanza para el monto; null si está bien.
// Al editar, se descuenta el monto original del mismo movimiento.
function validarSaldo(cuentaId, monto, editTxId = '', montoCuenta = null) {
  const cuenta = cuentasCache.find(c => c.id === cuentaId);
  const est = cuentasEstado[cuentaId];
  if (!cuenta || !est || !(monto > 0)) return null;
  if (cuenta.moneda === 'USD') {
    // Se compara en dólares
    monto = montoCuenta > 0 ? montoCuenta : fvRedondear(monto / fvUltimoTC());
  }
  const money = n => moneyC(n, cuenta);
  let devolver = 0;
  if (editTxId) {
    const orig = monthTransactions.find(t => t.id === editTxId);
    if (orig && orig.cuenta_id === cuentaId && orig.tipo === 'Egreso') {
      devolver = cuenta.tipo === 'Crédito' ? totalCompraCredito(orig) : Number(orig.monto) || 0;
      if (cuenta.moneda === 'USD') devolver = Number(orig.monto) ? devolver * montoEnCuenta(orig, cuenta) / Number(orig.monto) : 0;
    }
  }
  const ayuda = ' Si ese saldo no es real, corrígelo con ⚖️ en Tarjetas y Cuentas.';
  if (cuenta.tipo === 'Crédito') {
    if (cuenta.limite_credito == null) return null;
    const disponible = Number(cuenta.limite_credito) - est.saldo + devolver;
    if (monto > disponible + 0.005) {
      return `La tarjeta "${cuenta.nombre}" solo tiene ${money(Math.max(0, disponible))} de crédito disponible y el monto es ${money(monto)}.` + ayuda;
    }
    return null;
  }
  const disponible = est.saldo + devolver;
  if (monto > disponible + 0.005) {
    return `"${cuenta.nombre}" solo tiene ${money(Math.max(0, disponible))} disponible y el monto es ${money(monto)}. Elige otra cuenta o registra primero el ingreso.` + ayuda;
  }
  return null;
}

function diasHasta(iso) {
  const hoy = new Date(getLocalTodayISO() + 'T00:00:00');
  return Math.round((new Date(iso + 'T00:00:00') - hoy) / 86400000);
}

function formatFechaCorta(iso) {
  return new Date(iso + 'T00:00:00').toLocaleDateString(FV_LOCALE, { day: 'numeric', month: 'short' });
}

// Dinero real de hoy: débito, billetera y efectivo (sin crédito, metas ni pozos).
// Las billeteras vinculadas (ej. Yape → BCP) no se cuentan dos veces: su saldo ya está en la cuenta de banco.
function calcDineroEnCuentas() {
  const propias = cuentasCache.filter(c =>
    c.activa && !['Crédito', 'Ahorro', 'Pozo'].includes(c.tipo) && cuentasEstado[c.id] && !cuentasEstado[c.id].vinculadaA);
  const total = propias.reduce((a, c) => a + fvASoles(cuentasEstado[c.id].saldo, c), 0);
  return { propias, total };
}

function renderTarjetasModulo() {
  const resumenEl = document.getElementById('tarjetas-resumen');
  const creditoEl = document.getElementById('tarjetas-credito-list');
  const cuentasEl = document.getElementById('cuentas-list');
  if (!resumenEl || !creditoEl || !cuentasEl) return;

  const activas = cuentasCache.filter(c => c.activa);
  const creditos = activas.filter(c => c.tipo === 'Crédito');
  const otras = activas.filter(c => c.tipo !== 'Crédito' && c.tipo !== 'Ahorro');

  const { propias, total: totalDinero } = calcDineroEnCuentas();
  const totalUsado = creditos.reduce((a, c) => a + fvASoles(cuentasEstado[c.id].usado, c), 0);
  const totalLimite = creditos.reduce((a, c) => a + fvASoles(Number(c.limite_credito) || 0, c), 0);
  const proximos = creditos
    .filter(c => cuentasEstado[c.id].ciclo?.pago && cuentasEstado[c.id].porPagar > 0)
    .sort((a, b) => cuentasEstado[a.id].ciclo.pago.localeCompare(cuentasEstado[b.id].ciclo.pago));
  const prox = proximos[0];

  const tile = (label, value, sub = '', color = 'text-white') => `
    <div class="fv-card p-4">
      <p class="text-xs text-slate-400">${label}</p>
      <p class="text-xl font-bold ${color} mt-1">${value}</p>
      ${sub ? `<p class="text-[11px] text-slate-400 mt-1">${sub}</p>` : ''}
    </div>`;

  resumenEl.innerHTML = [
    tile('Dinero en cuentas', moneyH(totalDinero), `${propias.length} cuenta(s) de débito, billetera y efectivo`, 'text-emerald-400'),
    tile('Crédito usado', moneyH(totalUsado), totalLimite ? `${((totalUsado / totalLimite) * 100).toFixed(0)}% de ${moneyH(totalLimite)}` : '', 'text-rose-400'),
    tile('Crédito disponible', totalLimite ? moneyH(totalLimite - totalUsado) : '—', `${creditos.length} tarjeta(s)`),
    prox
      ? tile('Próximo pago', moneyHC(cuentasEstado[prox.id].porPagar, prox),
          `${escapeHtml(prox.nombre)} · ${formatFechaCorta(cuentasEstado[prox.id].ciclo.pago)} (${describeDias(diasHasta(cuentasEstado[prox.id].ciclo.pago))})`, 'text-amber-400')
      : tile('Próximo pago', '—', 'Sin pagos pendientes')
  ].join('');

  if (!cuentasCache.length) {
    const msg = fvVacio('Aún no tienes cuentas. Agrega tus tarjetas, cuentas de banco, billeteras o efectivo.', '+ Nueva cuenta', 'openCuentaModal()', 'col-span-full');
    creditoEl.innerHTML = msg;
    cuentasEl.innerHTML = '';
    return;
  }

  creditoEl.innerHTML = creditos.length ? creditos.map(c => {
    const est = cuentasEstado[c.id];
    const limite = Number(c.limite_credito) || 0;
    const pct = limite ? Math.min(100, (est.usado / limite) * 100) : 0;
    const dias = est.ciclo?.pago ? diasHasta(est.ciclo.pago) : null;
    const urgente = dias != null && dias <= 5 && est.porPagar > 0;
    return `
      <div class="rounded-2xl p-4 border border-slate-700/70 space-y-3" style="background: linear-gradient(135deg, ${escapeHtml(c.color || '#334155')}33, var(--fv-card-end));">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="text-[10px] uppercase tracking-wider text-slate-400">Crédito${c.moneda === 'USD' ? ' · US$' : ''}${c.banco ? ' · ' + escapeHtml(c.banco) : ''}</p>
            <p class="text-sm font-semibold text-white truncate">${escapeHtml(c.nombre)}</p>
          </div>
          <div class="flex gap-1 shrink-0">
            <button type="button" onclick="openAjusteModal('${c.id}')" title="Ajustar usado" class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs">⚖️</button>
            <button type="button" onclick="openCuentaModal('${c.id}')" title="Editar" class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs">${fvIcon('edit')}</button>
            <button type="button" onclick="eliminarCuenta('${c.id}')" title="Eliminar" class="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-xs">${fvIcon('trash')}</button>
          </div>
        </div>
        <div class="flex justify-between text-xs">
          <div><p class="text-slate-400">Disponible</p><p class="text-base font-bold text-white">${est.disponible != null ? moneyHC(est.disponible, c) : '—'}</p></div>
          <div class="text-right"><p class="text-slate-400">Usado ${limite ? pct.toFixed(0) + '%' : ''}</p><p class="text-base font-bold text-rose-400">${moneyHC(est.usado, c)}</p>${limite ? `<p class="text-[11px] text-slate-400">Línea de crédito: <span class="font-semibold text-slate-300">${moneyHC(limite, c)}</span></p>` : ''}</div>
        </div>
        ${limite ? `<div class="h-1.5 rounded-full bg-slate-800 overflow-hidden"><div class="h-full ${pct > 80 ? 'bg-rose-500' : pct > 50 ? 'bg-amber-400' : 'bg-emerald-500'}" style="width:${pct}%"></div></div>` : ''}
        <div class="flex items-center justify-between gap-2 pt-1 border-t border-slate-700/60">
          <div class="text-[11px] text-slate-400">
            ${est.ciclo ? `Corte ${formatFechaCorta(est.ciclo.corte)}${est.ciclo.pago ? ` · Pagar antes del ${formatFechaCorta(est.ciclo.pago)}` : ''}` : 'Agrega día de corte y de pago para ver tu fecha límite'}
            ${dias != null && est.porPagar > 0 ? `<span class="ml-1 px-1.5 py-0.5 rounded-full whitespace-nowrap ${urgente ? 'bg-rose-500/20 text-rose-300' : 'bg-slate-700 text-slate-300'}">${describeDias(dias)}</span>` : ''}
          </div>
          <div class="text-right shrink-0">
            <p class="text-[10px] text-slate-400">A pagar</p>
            <p class="text-sm font-bold ${est.porPagar > 0 ? 'text-amber-300' : 'text-emerald-400'}">${est.porPagar > 0 ? moneyHC(est.porPagar, c) : 'Pagada'}</p>
          </div>
        </div>
        ${est.porPagar > 0 ? `<button type="button" onclick="openTransferModal('${c.id}', ${est.porPagar.toFixed(2)})" class="w-full py-2 rounded-lg bg-emerald-500/15 text-emerald-300 text-xs font-semibold border border-emerald-500/30 hover:bg-emerald-500/25">Registrar pago</button>` : ''}
      </div>`;
  }).join('') : '<p class="text-xs text-slate-400 col-span-full">No tienes tarjetas de crédito registradas.</p>';

  const negativas = propias.filter(c => cuentasEstado[c.id].saldo < 0);
  const avisoNeg = negativas.length
    ? `<p class="col-span-full text-[11px] px-3 py-2 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/30">
        ${negativas.length} cuenta(s) en negativo. Si se crearon al migrar tus movimientos antiguos empezaron en S/ 0: pulsa ⚖️ y escribe el saldo real que ves en tu banco.</p>`
    : '';
  const cuotasEl = document.getElementById('compras-cuotas-list');
  const cuotasCard = document.getElementById('compras-cuotas-card');
  const activasCuotas = comprasEnCuotas.filter(q => q.facturadas < q.n && cuentasCache.find(c => c.id === q.cuentaId)?.activa);
  if (cuotasEl && cuotasCard) {
    cuotasCard.classList.toggle('hidden', !activasCuotas.length);
    const ctaDe = q => cuentasCache.find(c => c.id === q.cuentaId);
    const totalFalta = activasCuotas.reduce((a, q) => a + fvASoles(q.faltaPagar, ctaDe(q)), 0);
    const totalMes = activasCuotas.reduce((a, q) => a + fvASoles(q.cuota, ctaDe(q)), 0);
    document.getElementById('compras-cuotas-total').innerHTML =
      `Cuotas por mes: ${moneyH(totalMes)} · Falta pagar: ${moneyH(totalFalta)}`;
    cuotasEl.innerHTML = activasCuotas.map(q => {
      const pct = (q.facturadas / q.n) * 100;
      return `
        <div class="py-3 space-y-1.5">
          <div class="flex items-center justify-between gap-3">
            <div class="min-w-0">
              <p class="text-sm font-medium text-white truncate">${escapeHtml(q.concepto)}</p>
              <p class="text-[11px] text-slate-400">${escapeHtml(q.cuentaNombre)} · ${escapeHtml(q.fecha)} · precio ${moneyHC(q.precio, ctaDe(q))}${q.intereses > 0.005 ? ` · intereses ${moneyHC(q.intereses, ctaDe(q))}` : ' · sin intereses'}</p>
            </div>
            <div class="text-right shrink-0">
              <p class="text-sm font-bold text-white">${moneyHC(q.cuota, ctaDe(q))}<span class="text-[11px] font-normal text-slate-400">/mes</span></p>
              <p class="text-[11px] text-slate-400">${q.sinCorte ? 'Agrega día de corte a la tarjeta' : `Cuota ${q.facturadas} de ${q.n}`} · falta ${moneyHC(q.faltaPagar, ctaDe(q))}</p>
            </div>
          </div>
          <div class="h-1.5 rounded-full bg-slate-800 overflow-hidden"><div class="h-full bg-blue-500" style="width:${pct}%"></div></div>
        </div>`;
    }).join('');
  }

  cuentasEl.innerHTML = avisoNeg + (otras.length ? otras.map(c => {
    const est = cuentasEstado[c.id];
    return `
      <div class="rounded-2xl p-4 border border-slate-700/70 bg-slate-900/40 flex items-center justify-between gap-2" style="border-left: 4px solid ${escapeHtml(c.color || '#10B981')};">
        <div class="min-w-0">
          <p class="text-[10px] uppercase tracking-wider text-slate-400">${CUENTA_TIPO_ICON[c.tipo] || ''} ${escapeHtml(c.tipo)}${c.banco ? ' · ' + escapeHtml(c.banco) : ''}</p>
          <p class="text-sm font-semibold text-white truncate">${escapeHtml(c.nombre)}</p>
          <p class="text-lg font-bold ${est.saldo < 0 ? 'text-rose-400' : 'text-emerald-400'}">${moneyHC(est.saldo, c)}</p>
          ${est.vinculadaA ? `<p class="text-[11px] text-slate-400">🔗 Usa el saldo de ${escapeHtml(getCuentaNombre(est.vinculadaA))}</p>` : ''}
          ${c.tipo === 'Pozo' ? '<p class="text-[11px] text-slate-400">Fuera de tus reportes</p>' : ''}
        </div>
        <div class="flex flex-col gap-1 shrink-0">
          ${est.vinculadaA ? '' : `<button type="button" onclick="openAjusteModal('${c.id}')" title="Ajustar saldo" class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs">⚖️</button>`}
          <button type="button" onclick="openCuentaModal('${c.id}')" title="Editar" class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs">${fvIcon('edit')}</button>
            <button type="button" onclick="eliminarCuenta('${c.id}')" title="Eliminar" class="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-xs">${fvIcon('trash')}</button>
        </div>
      </div>`;
  }).join('') : '<p class="text-xs text-slate-400 col-span-full">No tienes cuentas de débito, billeteras ni efectivo registradas.</p>');
}

function describeDias(d) {
  if (d < 0) return `vencido hace ${-d} día(s)`;
  if (d === 0) return 'vence hoy';
  if (d === 1) return 'vence mañana';
  return `vence en ${d} días`;
}

// --- Crear / editar / archivar cuenta ---
// Cambia "(S/)" por "(US$)" en las etiquetas del formulario de cuenta
function fvEtiquetasMonedaCuenta() {
  const usd = document.getElementById('cuenta-moneda')?.value === 'USD';
  ['cuenta-saldo-label', 'cuenta-limite-label', 'cuenta-facturado-label'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.textContent = el.textContent.replace(/\((S\/|US\$)\)/, usd ? '(US$)' : '(S/)');
  });
}

function onCuentaTipoChange() {
  const tipo = document.getElementById('cuenta-tipo').value;
  const esCredito = tipo === 'Crédito';
  document.getElementById('cuenta-credito-fields').classList.toggle('hidden', !esCredito);
  // Solo una billetera puede usar el saldo de otra cuenta (débito o efectivo).
  const editId = document.getElementById('cuenta-edit-id').value;
  const wrapV = document.getElementById('cuenta-vinculo-wrap');
  const selV = document.getElementById('cuenta-vinculada');
  if (wrapV && selV) {
    const previo = selV.value;
    const delNegocio = !!document.getElementById('cuenta-negocio-id')?.value;
    const opciones = [...cuentasCache, ...(delNegocio ? negCuentasCache : [])]
      .filter(c => c.activa && c.id !== editId && (c.tipo === 'Débito' || c.tipo === 'Efectivo') && !c.cuenta_vinculada_id);
    selV.innerHTML = '<option value="">— Tiene su propio saldo —</option>' +
      opciones.map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.nombre)}</option>`).join('');
    if (previo && opciones.some(c => c.id === previo)) selV.value = previo;
    wrapV.classList.toggle('hidden', tipo !== 'Billetera');
    if (tipo !== 'Billetera') selV.value = '';
  }
  onCuentaVinculoChange();
  document.getElementById('cuenta-saldo-label').textContent = esCredito ? 'Monto usado hoy (S/)' : 'Saldo actual (S/)';
  fvEtiquetasMonedaCuenta();
  document.getElementById('cuenta-saldo-help').textContent = esCredito
    ? 'Lo que ya debes en la tarjeta hoy, antes de registrar nuevas compras.'
    : tipo === 'Pozo'
      ? 'Lo que hay hoy en el pozo. Lo que entra (aportes de otros, alquiler) y lo que pagas desde aquí no cuenta como tu ingreso ni gasto. Tu aporte desde tus cuentas (con Transferir) sí cuenta como tu gasto.'
      : 'Lo que tienes hoy en esta cuenta. Desde aquí FinVault suma y resta tus movimientos.';
}

function onCuentaVinculoChange() {
  const sel = document.getElementById('cuenta-vinculada');
  const vinculada = !!sel?.value && document.getElementById('cuenta-tipo').value === 'Billetera';
  document.getElementById('cuenta-saldo-wrap')?.classList.toggle('hidden', vinculada);
}

function openCuentaModal(editId = '', paraNegocio = false) {
  document.getElementById('cuenta-form').reset();
  document.getElementById('cuenta-edit-id').value = editId;
  const c = editId ? fvCuenta(editId) : null;
  // Cuenta del negocio: se guarda con negocio_id y no ofrece Ahorro ni Pozo
  const negocioId = c ? (c.negocio_id || '') : (paraNegocio && negocioActivo ? negocioActivo.id : '');
  document.getElementById('cuenta-negocio-id').value = negocioId;
  [...document.getElementById('cuenta-tipo').options].forEach(o => {
    o.hidden = o.disabled = !!negocioId && (o.value === 'Ahorro' || o.value === 'Pozo');
  });
  document.getElementById('cuenta-modal-title').textContent = c ? 'Editar cuenta' : (negocioId ? 'Nueva cuenta del negocio' : 'Nueva cuenta');
  document.getElementById('cuenta-archivar-btn').classList.toggle('hidden', !c);
  if (c) {
    document.getElementById('cuenta-tipo').value = c.tipo;
    document.getElementById('cuenta-moneda').value = c.moneda || 'PEN';
    document.getElementById('cuenta-color').value = c.color || '#10B981';
    document.getElementById('cuenta-nombre').value = c.nombre;
    document.getElementById('cuenta-banco').value = c.banco || '';
    document.getElementById('cuenta-saldo-inicial').value = c.saldo_inicial ?? 0;
    document.getElementById('cuenta-limite').value = c.limite_credito ?? '';
    document.getElementById('cuenta-dia-corte').value = c.dia_corte ?? '';
    document.getElementById('cuenta-dia-pago').value = c.dia_pago ?? '';
    // Tarjetas creadas antes de este campo: todo su monto inicial se tomaba como ya facturado.
    document.getElementById('cuenta-facturado').value = c.saldo_facturado ?? (c.tipo === 'Crédito' ? (c.saldo_inicial ?? 0) : 0);
  }
  onCuentaTipoChange();
  if (c?.cuenta_vinculada_id) {
    document.getElementById('cuenta-vinculada').value = c.cuenta_vinculada_id;
    onCuentaVinculoChange();
  }
  openModal('cuenta-modal');
}

document.getElementById('cuenta-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const editId = document.getElementById('cuenta-edit-id').value;
  const tipo = document.getElementById('cuenta-tipo').value;
  const esCredito = tipo === 'Crédito';
  const numOrNull = id => {
    const v = document.getElementById(id).value;
    return v === '' ? null : Number(v);
  };
  const payload = {
    tipo,
    nombre: document.getElementById('cuenta-nombre').value.trim(),
    banco: document.getElementById('cuenta-banco').value.trim(),
    color: document.getElementById('cuenta-color').value,
    saldo_inicial: Number(document.getElementById('cuenta-saldo-inicial').value) || 0,
    limite_credito: esCredito ? numOrNull('cuenta-limite') : null,
    dia_corte: esCredito ? numOrNull('cuenta-dia-corte') : null,
    dia_pago: esCredito ? numOrNull('cuenta-dia-pago') : null
  };
  // Moneda: solo se envía si es US$ o si la base ya tiene la columna (script 17)
  const moneda = document.getElementById('cuenta-moneda').value;
  if (moneda === 'USD' || fvMonedaDisponible()) payload.moneda = moneda;
  // Vínculo de billetera: solo se envía si se usa (así funciona aunque falte el script 07).
  const vinculo = tipo === 'Billetera' ? (document.getElementById('cuenta-vinculada').value || null) : null;
  const tenia = editId ? fvCuenta(editId)?.cuenta_vinculada_id : null;
  const negocioId = document.getElementById('cuenta-negocio-id').value;
  if (negocioId && !editId) payload.negocio_id = negocioId;
  if (vinculo || tenia) payload.cuenta_vinculada_id = vinculo;
  // Tarjeta de crédito: parte del monto usado que ya está en el estado de cuenta (por pagar).
  if (esCredito) {
    const facturado = Math.max(0, Number(document.getElementById('cuenta-facturado').value) || 0);
    payload.saldo_facturado = Math.min(facturado, Math.max(0, payload.saldo_inicial));
  }

  const { error } = editId
    ? await sb.from('cuentas').update(payload).eq('id', editId)
    : await sb.from('cuentas').insert([payload]);
  if (error) {
    if (/cuenta_vinculada_id/.test(error.message)) {
      showNotifyModal('Para vincular una billetera primero corre el script 07_billetera_vinculada.sql en Supabase.', 'Falta un paso', 'error');
      return;
    }
    if (/saldo_facturado/.test(error.message)) {
      showNotifyModal('Para guardar tarjetas de crédito primero corre el script 16_saldo_facturado.sql en Supabase.', 'Falta un paso', 'error');
      return;
    }
    if (/moneda/.test(error.message)) {
      showNotifyModal('Para usar cuentas en dólares primero corre el script 17_cuentas_en_dolares.sql en Supabase.', 'Falta un paso', 'error');
      return;
    }
    if (/negocio_id/.test(error.message)) {
      showNotifyModal('Para crear cuentas del negocio primero corre el script 21_cuentas_negocio.sql en Supabase.', 'Falta un paso', 'error');
      return;
    }
    showNotifyModal('Error al guardar la cuenta: ' + error.message, 'Error', 'error');
    return;
  }
  closeModal('cuenta-modal');
  loadCuentas();
  showNotifyModal(editId ? 'Se actualizó la cuenta.' : 'Se creó la cuenta.', 'Cuenta guardada');
});

function archivarCuenta() {
  const id = document.getElementById('cuenta-edit-id').value;
  if (!id) return;
  showConfirmModal(
    'La cuenta dejará de aparecer en las listas. Sus movimientos se conservan en el historial.',
    async () => {
      const { error } = await sb.from('cuentas').update({ activa: false }).eq('id', id);
      if (error) {
        showNotifyModal('Error al archivar: ' + error.message, 'Error', 'error');
        return;
      }
      closeModal('cuenta-modal');
      loadCuentas();
      showNotifyModal('La cuenta se archivó.', 'Cuenta archivada');
    },
    'Archivar cuenta'
  );
}

// --- Ajustar saldo (cuando el banco no cuadra) ---
function openAjusteModal(id) {
  const c = fvCuenta(id);
  if (!c) return;
  const est = cuentasEstado[id];
  const esCredito = c.tipo === 'Crédito';
  document.getElementById('ajuste-cuenta-id').value = id;
  document.getElementById('ajuste-modal-title').textContent = `Ajustar ${c.nombre}`;
  const sim = c.moneda === 'USD' ? 'US$' : 'S/';
  document.getElementById('ajuste-label').textContent = esCredito ? `Monto usado real hoy (${sim})` : `Saldo real hoy (${sim})`;
  document.getElementById('ajuste-help').textContent =
    `FinVault calcula ${esCredito ? 'un usado' : 'un saldo'} de ${moneyC(est.saldo, c)}. Escribe lo que muestra tu banco y se corrige sin crear un movimiento.`;
  document.getElementById('ajuste-valor').value = est.saldo.toFixed(2);
  openModal('ajuste-modal');
}

document.getElementById('ajuste-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('ajuste-cuenta-id').value;
  const c = fvCuenta(id);
  if (!c) return;
  const objetivo = Number(document.getElementById('ajuste-valor').value) || 0;
  const diferencia = objetivo - cuentasEstado[id].saldo;
  const nuevoInicial = Math.round(((Number(c.saldo_inicial) || 0) + diferencia) * 100) / 100;
  const { error } = await sb.from('cuentas').update({ saldo_inicial: nuevoInicial }).eq('id', id);
  if (error) {
    showNotifyModal('Error al ajustar: ' + error.message, 'Error', 'error');
    return;
  }
  closeModal('ajuste-modal');
  loadCuentas();
  showNotifyModal('Saldo ajustado.', 'Listo');
});

// --- Pagar tarjeta / transferir entre cuentas ---
function openTransferModal(destinoId = '', monto = '') {
  if (cuentasCache.filter(c => c.activa).length < 2) {
    showNotifyModal('Necesitas al menos dos cuentas para registrar un pago de tarjeta o una transferencia.', 'Faltan cuentas', 'error');
    return;
  }
  document.getElementById('transfer-form').reset();
  fillCuentaSelect('tr-origen');
  fillCuentaSelect('tr-destino');
  const origenSel = document.getElementById('tr-origen');
  const destinoSel = document.getElementById('tr-destino');
  if (destinoId) {
    destinoSel.value = destinoId;
    const primeraNoCredito = cuentasCache.find(c => c.activa && c.tipo !== 'Crédito' && c.tipo !== 'Ahorro' && c.id !== destinoId);
    if (primeraNoCredito) origenSel.value = primeraNoCredito.id;
  }
  if (monto) {
    if (cuentaEsUSD(destinoId)) {
      // Pago de tarjeta en dólares: el monto a pagar viene en US$
      const tc = fvUltimoTC();
      document.getElementById('tr-tc').value = tc;
      document.getElementById('tr-monto').value = fvRedondear(Number(monto) * tc).toFixed(2);
    } else {
      document.getElementById('tr-monto').value = monto;
    }
  }
  document.getElementById('tr-fecha').value = getLocalTodayISO();
  actualizarBloqueUSD('tr');
  if (monto && cuentaEsUSD(destinoId)) document.getElementById('tr-usd').value = Number(monto).toFixed(2);
  openModal('transfer-modal');
}

document.getElementById('transfer-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const origenId = document.getElementById('tr-origen').value;
  const destinoId = document.getElementById('tr-destino').value;
  if (!origenId || !destinoId || origenId === destinoId) {
    showNotifyModal('Elige dos cuentas distintas.', 'Revisa las cuentas', 'error');
    return;
  }
  const destino = cuentasCache.find(c => c.id === destinoId);
  const fecha = document.getElementById('tr-fecha').value;
  const nota = document.getElementById('tr-nota').value.trim();
  const esPagoTarjeta = destino?.tipo === 'Crédito';
  const aportePozo = destino?.tipo === 'Pozo' && !esPozo(origenId); // tu aporte al pozo sí es tu gasto
  const monedaTr = monedaDesdeForm('tr');
  const errSaldo = validarSaldo(origenId, parseFloat(document.getElementById('tr-monto').value), '', monedaTr.monto_cuenta);
  if (errSaldo) {
    showNotifyModal(errSaldo, 'Saldo insuficiente', 'error');
    return;
  }

  const payload = {
    tipo: aportePozo ? 'Egreso' : 'Transferencia',
    clasificacion: aportePozo ? 'Gasto Fijo' : 'Transferencia',
    categoria: aportePozo ? 'Aporte al pozo compartido' : esPagoTarjeta ? 'Pago de tarjeta' : destino?.tipo === 'Ahorro' ? 'Aporte a meta' : 'Transferencia entre cuentas',
    detalle_items: '',
    monto: parseFloat(document.getElementById('tr-monto').value),
    fecha,
    mes_fiscal: fecha.slice(0, 7),
    aplicar_presupuesto: aportePozo,
    medio_pago: getCuentaNombre(origenId),
    cuenta_id: origenId,
    cuenta_destino_id: destinoId,
    ...monedaTr,
    num_operacion: document.getElementById('tr-num-operacion').value.trim().toUpperCase(),
    voucher_url: '',
    nota,
    responsable: getActiveUserName(),
    origen: 'Movimiento'
  };

  const { error } = await sb.from('transacciones').insert([payload]);
  if (error) {
    showNotifyModal('Error al registrar: ' + error.message, 'Error', 'error');
    return;
  }
  closeModal('transfer-modal');
  loadMonthTransactions();
  showNotifyModal(aportePozo ? 'Aporte al pozo registrado. Cuenta como tu gasto del mes.' : esPagoTarjeta ? 'Pago de tarjeta registrado.' : 'Transferencia registrada.', 'Listo');
});

// ============================================================================
// MÓDULO: METAS DE AHORRO (CADA META TIENE SU CUENTA DE TIPO 'AHORRO')
// ============================================================================
let metasCache = [];

async function loadMetas() {
  const { data, error } = await sb.from('metas').select('*').order('fecha_fin', { ascending: true });
  metasCache = error ? [] : (data || []); // sin tabla todavía: la sección queda vacía
  renderMetas();
}

function diasEntre(aISO, bISO) {
  return Math.round((new Date(bISO + 'T00:00:00') - new Date(aISO + 'T00:00:00')) / 86400000);
}

function calcMeta(m) {
  const ahorrado = Math.max(0, cuentasEstado[m.cuenta_id]?.saldo || 0);
  const meta = Number(m.monto_meta) || 0;
  const pct = meta ? Math.min(100, (ahorrado / meta) * 100) : 0;
  const falta = Math.max(0, meta - ahorrado);
  const hoy = getLocalTodayISO();
  const totalDias = Math.max(1, diasEntre(m.fecha_inicio, m.fecha_fin));
  const diasRestantes = Math.max(0, diasEntre(hoy, m.fecha_fin));
  const transcurridos = Math.min(totalDias, Math.max(0, diasEntre(m.fecha_inicio, hoy)));
  const esperado = meta * (transcurridos / totalDias);
  const cumplida = ahorrado >= meta - 0.005;
  const vencida = !cumplida && diasRestantes === 0;
  const porDia = diasRestantes ? falta / diasRestantes : falta;
  return {
    ahorrado, meta, pct, falta, diasRestantes, cumplida, vencida,
    atrasado: !cumplida && !vencida && transcurridos > 0 && ahorrado < esperado * 0.9,
    esperado, porDia, porSemana: porDia * 7, porMes: porDia * 30
  };
}

function renderMetas() {
  const cont = document.getElementById('metas-list');
  const contOk = document.getElementById('metas-cumplidas');
  if (!cont || !contOk) return;
  const activas = metasCache.filter(m => m.estado === 'Activa').map(m => ({ ...m, k: calcMeta(m) }));
  const enCurso = activas.filter(m => !m.k.cumplida);
  const cumplidas = activas.filter(m => m.k.cumplida);

  const totalAhorrado = activas.reduce((a, m) => a + m.k.ahorrado, 0);
  const resumen = document.getElementById('metas-resumen');
  if (resumen) resumen.innerHTML = activas.length
    ? `Ahorrado en metas: ${moneyH(totalAhorrado)} · ${enCurso.length} en curso · ${cumplidas.length} cumplida(s)`
    : '';

  cont.innerHTML = enCurso.length ? enCurso.map(m => {
    const k = m.k;
    const estado = k.vencida
      ? `<span class="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300">Fecha vencida</span>`
      : k.atrasado
        ? `<span class="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300">Vas atrasado</span>`
        : `<span class="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">A tiempo</span>`;
    const sugerido = Math.min(k.falta, Math.max(k.porMes, 0)).toFixed(2);
    return `
      <div class="fv-card p-4 space-y-3">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="text-sm font-semibold text-white truncate">${escapeHtml(m.nombre)} ${estado}</p>
            <p class="text-[11px] text-slate-400">${formatFechaCorta(m.fecha_inicio)} → ${formatFechaCorta(m.fecha_fin)} · ${k.diasRestantes} día(s) restantes</p>
          </div>
          <button type="button" onclick="openMetaModal('${m.id}')" title="Editar" class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs shrink-0">${fvIcon('edit')}</button>
        </div>
        <div class="flex items-end justify-between gap-2">
          <div>
            <p class="text-xl font-bold text-emerald-400">${moneyH(k.ahorrado)}</p>
            <p class="text-[11px] text-slate-400">de ${moneyH(k.meta)} · falta ${moneyH(k.falta)}</p>
          </div>
          <p class="text-2xl font-bold text-white">${k.pct.toFixed(0)}%</p>
        </div>
        <div class="h-2 rounded-full bg-slate-800 overflow-hidden"><div class="h-full ${k.atrasado || k.vencida ? 'bg-amber-400' : 'bg-emerald-500'}" style="width:${k.pct}%"></div></div>
        ${k.atrasado ? `<p class="text-[11px] text-amber-300">A esta fecha deberías llevar ${moneyH(k.esperado)}.</p>` : ''}
        <div class="grid grid-cols-3 gap-2 text-center">
          <div class="rounded-lg bg-slate-800/60 py-2"><p class="text-[10px] text-slate-400">Por día</p><p class="text-xs font-semibold text-white">${moneyH(k.porDia)}</p></div>
          <div class="rounded-lg bg-slate-800/60 py-2"><p class="text-[10px] text-slate-400">Por semana</p><p class="text-xs font-semibold text-white">${moneyH(k.porSemana)}</p></div>
          <div class="rounded-lg bg-slate-800/60 py-2"><p class="text-[10px] text-slate-400">Por mes</p><p class="text-xs font-semibold text-white">${moneyH(k.porMes)}</p></div>
        </div>
        <button type="button" onclick="openTransferModal('${m.cuenta_id}', ${sugerido})" class="w-full py-2 rounded-lg bg-emerald-500/15 text-emerald-300 text-xs font-semibold border border-emerald-500/30 hover:bg-emerald-500/25">+ Registrar aporte</button>
      </div>`;
  }).join('') : '<p class="text-xs text-slate-400 py-4 text-center col-span-full">No tienes metas en curso. Crea una con "+ Nueva meta".</p>';

  contOk.innerHTML = cumplidas.length ? `
    <h3 class="text-sm font-semibold text-white">Metas cumplidas 🎉</h3>
    ${cumplidas.map(m => `
      <div class="flex items-center justify-between gap-3 py-2">
        <div class="min-w-0">
          <p class="text-sm text-white truncate">${escapeHtml(m.nombre)}</p>
          <p class="text-[11px] text-slate-400">Ahorraste ${moneyH(m.k.ahorrado)} de ${moneyH(m.k.meta)}</p>
        </div>
        <button type="button" onclick="openMetaModal('${m.id}')" class="text-[11px] text-emerald-400 hover:underline shrink-0">Gestionar</button>
      </div>`).join('')}` : '';
  contOk.classList.toggle('hidden', !cumplidas.length);
}

function openMetaModal(editId = '') {
  document.getElementById('meta-form').reset();
  document.getElementById('meta-edit-id').value = editId;
  const m = editId ? metasCache.find(x => x.id === editId) : null;
  document.getElementById('meta-modal-title').textContent = m ? 'Editar meta' : 'Nueva meta de ahorro';
  document.getElementById('meta-inicial-wrap').classList.toggle('hidden', !!m);
  document.getElementById('meta-cancelar-btn').classList.toggle('hidden', !m);
  const hoy = getLocalTodayISO();
  document.getElementById('meta-inicio').value = m?.fecha_inicio || hoy;
  document.getElementById('meta-fin').value = m?.fecha_fin || '';
  if (m) {
    document.getElementById('meta-nombre').value = m.nombre;
    document.getElementById('meta-monto').value = m.monto_meta;
  }
  openModal('meta-modal');
}

document.getElementById('meta-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const editId = document.getElementById('meta-edit-id').value;
  const nombre = document.getElementById('meta-nombre').value.trim();
  const monto_meta = parseFloat(document.getElementById('meta-monto').value);
  const fecha_inicio = document.getElementById('meta-inicio').value;
  const fecha_fin = document.getElementById('meta-fin').value;
  if (fecha_fin <= fecha_inicio) {
    showNotifyModal('La fecha final debe ser posterior a la de inicio.', 'Revisa las fechas', 'error');
    return;
  }

  if (editId) {
    const m = metasCache.find(x => x.id === editId);
    const { error } = await sb.from('metas').update({ nombre, monto_meta, fecha_inicio, fecha_fin }).eq('id', editId);
    if (!error && m?.cuenta_id) await sb.from('cuentas').update({ nombre: `Meta: ${nombre}` }).eq('id', m.cuenta_id);
    if (error) { showNotifyModal('Error al guardar la meta: ' + error.message, 'Error', 'error'); return; }
  } else {
    const inicial = parseFloat(document.getElementById('meta-inicial').value) || 0;
    const { data: cuenta, error: errC } = await sb.from('cuentas')
      .insert([{ nombre: `Meta: ${nombre}`, tipo: 'Ahorro', color: '#10B981', saldo_inicial: inicial }])
      .select().single();
    if (errC) { showNotifyModal('Error al crear la cuenta de la meta: ' + errC.message, 'Error', 'error'); return; }
    const { error } = await sb.from('metas').insert([{ nombre, monto_meta, fecha_inicio, fecha_fin, cuenta_id: cuenta.id }]);
    if (error) {
      await sb.from('cuentas').delete().eq('id', cuenta.id);
      showNotifyModal('Error al crear la meta: ' + error.message, 'Error', 'error');
      return;
    }
  }
  closeModal('meta-modal');
  loadCuentas().then(() => loadMetas());
  showNotifyModal(editId ? 'Meta actualizada.' : 'Meta creada. Usa "Registrar aporte" para apartar dinero.', 'Listo');
});

function cancelarMeta() {
  const id = document.getElementById('meta-edit-id').value;
  const m = metasCache.find(x => x.id === id);
  if (!m) return;
  const saldo = cuentasEstado[m.cuenta_id]?.saldo || 0;
  if (saldo > 0.005) {
    showNotifyModal(`Esta meta tiene ${money(saldo)} ahorrados. Primero transfiérelos a otra cuenta con "Pagar tarjeta / Transferir" y luego elimínala.`, 'Mueve el dinero primero', 'error');
    return;
  }
  showConfirmModal(`¿Eliminar la meta "${m.nombre}"? Su cuenta de ahorro se archivará.`, async () => {
    const { error } = await sb.from('metas').update({ estado: 'Cancelada' }).eq('id', id);
    if (error) { showNotifyModal('Error al eliminar: ' + error.message, 'Error', 'error'); return; }
    if (m.cuenta_id) await sb.from('cuentas').update({ activa: false }).eq('id', m.cuenta_id);
    closeModal('meta-modal');
    loadCuentas().then(() => loadMetas());
    showNotifyModal('Meta eliminada.', 'Listo');
  }, 'Eliminar meta');
}

// --- Eliminar cuenta o tarjeta desde su ícono 🗑️ ---
function eliminarCuenta(id) {
  const c = fvCuenta(id);
  if (!c) return;
  const est = cuentasEstado[id] || {};
  const n = est.movs || 0;
  const msg = n === 0
    ? `¿Eliminar "${c.nombre}"? No tiene movimientos registrados.`
    : `"${c.nombre}" tiene ${n} movimiento(s). Para no perder tu historial, la cuenta se archivará: deja de aparecer en listas y totales, pero sus movimientos se conservan.`;
  showConfirmModal(msg, async () => {
    const { error } = n === 0
      ? await sb.from('cuentas').delete().eq('id', id)
      : await sb.from('cuentas').update({ activa: false }).eq('id', id);
    if (error) { showNotifyModal('Error al eliminar: ' + error.message, 'Error', 'error'); return; }
    loadCuentas();
    showNotifyModal(n === 0 ? 'Cuenta eliminada.' : 'Cuenta archivada.', 'Listo');
  }, n === 0 ? 'Eliminar cuenta' : 'Archivar cuenta');
}

// ============================================================================
// MÓDULO: LO QUE ME DEBEN (PRÉSTAMOS A OTRAS PERSONAS, ABONOS Y "DAR POR PERDIDO")
// Prestar y cobrar son transferencias: mueven el saldo de la cuenta, pero no
// cuentan como egreso ni ingreso. Dar por perdido registra lo que falta como egreso.
// ============================================================================
let prestamosCache = [];
let prestamosMovs = [];
const PRESTAMO_CAT_SALIDA = 'Préstamo otorgado';
const PRESTAMO_CAT_ABONO = 'Cobro de préstamo';
const PRESTAMO_CAT_PERDIDA = 'Préstamo no cobrado';

async function loadPrestamos() {
  const [{ data, error }, { data: movs, error: movErr }] = await Promise.all([
    sb.from('prestamos').select('*').order('fecha', { ascending: false }),
    sb.from('transacciones').select('id, tipo, monto, fecha, categoria, nota, cuenta_id, cuenta_destino_id, prestamo_id').not('prestamo_id', 'is', null)
  ]);
  prestamosCache = error ? [] : (data || []); // sin tabla todavía (falta el script 06): la sección queda vacía
  prestamosMovs = movErr ? [] : (movs || []);
  renderPrestamos();
}

function getPrestamoPersona(id) {
  return prestamosCache.find(p => p.id === id)?.persona || '';
}

function calcPrestamo(p) {
  const movs = prestamosMovs.filter(t => t.prestamo_id === p.id);
  const debo = p.sentido === 'Debo';
  // Lo que me deben: abonos que entran. Lo que debo: pagos (egresos) que salen.
  const abonos = movs.filter(t => debo ? t.tipo === 'Egreso' : t.categoria === PRESTAMO_CAT_ABONO).sort((a, b) => b.fecha.localeCompare(a.fecha));
  const cobrado = abonos.reduce((a, t) => a + (Number(t.monto) || 0), 0);
  const monto = Number(p.monto) || 0;
  const falta = Math.max(0, monto - cobrado);
  const hoy = getLocalTodayISO();
  const perdido = p.estado === 'Perdido';
  const perdonado = p.estado === 'Perdonado';
  const cobradoTodo = !perdido && !perdonado && falta <= 0.005;
  return {
    abonos, cobrado, monto, falta, perdido, perdonado, cobradoTodo, debo,
    salida: movs.find(t => t.categoria === PRESTAMO_CAT_SALIDA),
    pct: monto ? Math.min(100, (cobrado / monto) * 100) : 0,
    vencido: !perdido && !perdonado && !cobradoTodo && !!p.fecha_limite && p.fecha_limite < hoy
  };
}

function renderPrestamos() {
  const cont = document.getElementById('prestamos-list');
  const contCerrados = document.getElementById('prestamos-cerrados');
  if (!cont || !contCerrados) return;
  const todosAll = prestamosCache.map(p => ({ ...p, k: calcPrestamo(p) }));
  const todos = todosAll.filter(p => !p.k.debo);
  const activos = todos.filter(p => !p.k.perdido && !p.k.cobradoTodo);
  const cerrados = todosAll.filter(p => p.k.perdido || p.k.perdonado || p.k.cobradoTodo);
  renderLoQueDebo(todosAll.filter(p => p.k.debo && !p.k.perdonado && !p.k.cobradoTodo));

  const totalFalta = activos.reduce((a, p) => a + p.k.falta, 0);
  const personas = new Set(activos.map(p => p.persona.trim().toLowerCase())).size;
  const vencidos = activos.filter(p => p.k.vencido).length;
  const resumen = document.getElementById('prestamos-resumen');
  if (resumen) resumen.innerHTML = activos.length
    ? `Te deben ${moneyH(totalFalta)} · ${personas} persona(s)${vencidos ? ` · <span class="text-rose-400">${vencidos} vencido(s)</span>` : ''}`
    : '';

  cont.innerHTML = activos.length ? activos.map(p => {
    const k = p.k;
    const estado = k.vencido
      ? `<span class="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300">Vencido</span>`
      : p.fecha_limite
        ? `<span class="text-[10px] px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300">Hasta ${formatFechaCorta(p.fecha_limite)}</span>`
        : '';
    const abonos = k.abonos.slice(0, 3).map(a => `
      <div class="flex justify-between text-[11px] text-slate-400">
        <span>${formatFechaCorta(a.fecha)} · ${escapeHtml(a.cuenta_destino_id ? getCuentaNombre(a.cuenta_destino_id) : 'sin cuenta')}</span>
        <span class="fv-amount text-emerald-400">+ ${money(a.monto)}</span>
      </div>`).join('');
    return `
      <div class="fv-card p-4 space-y-3">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="text-sm font-semibold text-white truncate">${escapeHtml(p.persona)} ${estado}</p>
            <p class="text-[11px] text-slate-400 truncate">Prestado el ${formatFechaCorta(p.fecha)} · ${escapeHtml(p.cuenta_id ? getCuentaNombre(p.cuenta_id) : 'sin cuenta')}${p.nota ? ` · ${escapeHtml(p.nota)}` : ''}</p>
          </div>
          <button type="button" onclick="openPrestamoModal('${p.id}')" title="Editar" class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs shrink-0">${fvIcon('edit')}</button>
        </div>
        <div class="flex items-end justify-between gap-2">
          <div>
            <p class="text-[11px] text-slate-400">Falta cobrar</p>
            <p class="text-xl font-bold text-amber-400">${moneyH(k.falta)}</p>
          </div>
          <p class="text-[11px] text-slate-400 text-right">Cobrado ${moneyH(k.cobrado)}<br>de ${moneyH(k.monto)}</p>
        </div>
        <div class="h-2 rounded-full bg-slate-800 overflow-hidden"><div class="h-full bg-emerald-500" style="width:${k.pct}%"></div></div>
        ${abonos ? `<div class="space-y-1">${abonos}${k.abonos.length > 3 ? `<p class="text-[11px] text-slate-500">y ${k.abonos.length - 3} abono(s) más</p>` : ''}</div>` : ''}
        <div class="grid grid-cols-2 gap-2">
          <button type="button" onclick="openAbonoModal('${p.id}')" class="py-2 rounded-lg bg-emerald-500/15 text-emerald-300 text-xs font-semibold border border-emerald-500/30 hover:bg-emerald-500/25">+ Registrar abono</button>
          <button type="button" onclick="darPorPerdido('${p.id}')" class="py-2 rounded-lg bg-rose-500/10 text-rose-300 text-xs font-semibold border border-rose-500/30 hover:bg-rose-500/20">Dar por perdido</button>
        </div>
      </div>`;
  }).join('') : '<p class="text-xs text-slate-400 py-4 text-center col-span-full">Nadie te debe dinero. Registra un préstamo con "+ Nuevo préstamo".</p>';

  contCerrados.innerHTML = cerrados.length ? `
    <h3 class="text-sm font-semibold text-white">Cerrados</h3>
    ${cerrados.map(p => `
      <div class="flex items-center justify-between gap-3 py-2">
        <div class="min-w-0">
          <p class="text-sm text-white truncate">${escapeHtml(p.persona)}
            ${p.k.debo
              ? (p.k.perdonado
                ? '<span class="text-[10px] px-2 py-0.5 rounded-full bg-violet-500/20 text-violet-300">Perdonado</span>'
                : '<span class="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">Pagado</span>')
              : p.k.perdido
                ? '<span class="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300">Perdido</span>'
                : '<span class="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">Cobrado</span>'}</p>
          <p class="text-[11px] text-slate-400">${p.k.debo
            ? (p.k.perdonado
              ? `Te perdonó ${moneyH(p.k.falta)}${p.k.cobrado > 0 ? ` · le pagaste ${moneyH(p.k.cobrado)}` : ''}${p.nota ? ` · ${escapeHtml(p.nota)}` : ''}`
              : `Le pagaste ${moneyH(p.k.monto)}${p.nota ? ` · ${escapeHtml(p.nota)}` : ''}`)
            : p.k.perdido
              ? `Cobraste ${moneyH(p.k.cobrado)} de ${moneyH(p.k.monto)} · perdido ${moneyH(p.monto_perdido)}`
              : `Te devolvió ${moneyH(p.k.monto)} · prestado el ${formatFechaCorta(p.fecha)}`}</p>
        </div>
        <div class="flex gap-2 shrink-0">
          ${p.k.perdido || p.k.perdonado ? `<button type="button" onclick="reabrirPrestamo('${p.id}')" class="text-[11px] text-emerald-400 hover:underline">Reabrir</button>` : ''}
          <button type="button" onclick="eliminarPrestamo('${p.id}')" title="Eliminar" class="text-[11px] text-slate-400 hover:text-rose-300">${fvIcon('trash', 14)}</button>
        </div>
      </div>`).join('')}` : '';
  contCerrados.classList.toggle('hidden', !cerrados.length);
}

function openPrestamoModal(editId = '') {
  document.getElementById('prestamo-form').reset();
  document.getElementById('prestamo-edit-id').value = editId;
  const p = editId ? prestamosCache.find(x => x.id === editId) : null;
  const debo = p?.sentido === 'Debo';
  document.getElementById('prestamo-modal-title').textContent = debo ? 'Editar lo que debo' : p ? 'Editar préstamo' : 'Nuevo préstamo';
  document.getElementById('prestamo-persona-label').textContent = debo ? '¿A quién le debes?' : '¿A quién?';
  document.getElementById('prestamo-limite-label').textContent = debo ? 'Le pago hasta (opcional)' : 'Me paga hasta (opcional)';
  document.getElementById('prestamo-origen-wrap').classList.toggle('hidden', !!p);
  document.getElementById('prestamo-eliminar-btn').classList.toggle('hidden', !p);
  fillCuentaSelect('prestamo-cuenta', { allowNone: true });
  document.getElementById('prestamo-fecha').value = p?.fecha || getLocalTodayISO();
  if (p) {
    document.getElementById('prestamo-persona').value = p.persona;
    document.getElementById('prestamo-monto').value = p.monto;
    document.getElementById('prestamo-limite').value = p.fecha_limite || '';
    document.getElementById('prestamo-nota').value = p.nota || '';
  }
  openModal('prestamo-modal');
}

function prestamoTxBase(fecha) {
  return {
    tipo: 'Transferencia',
    clasificacion: 'Transferencia',
    detalle_items: '',
    fecha,
    mes_fiscal: fecha.slice(0, 7),
    aplicar_presupuesto: false,
    num_operacion: '',
    voucher_url: '',
    responsable: getActiveUserName(),
    origen: 'Movimiento'
  };
}

document.getElementById('prestamo-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const editId = document.getElementById('prestamo-edit-id').value;
  const persona = document.getElementById('prestamo-persona').value.trim();
  const monto = parseFloat(document.getElementById('prestamo-monto').value);
  const fecha_limite = document.getElementById('prestamo-limite').value || null;
  const nota = document.getElementById('prestamo-nota').value.trim();

  if (editId) {
    const p = prestamosCache.find(x => x.id === editId);
    const k = p ? calcPrestamo(p) : null;
    if (k && monto < k.cobrado - 0.005) {
      showNotifyModal(k.debo ? `Ya le pagaste ${money(k.cobrado)}: el monto no puede ser menor.` : `Ya te abonaron ${money(k.cobrado)}: el monto no puede ser menor.`, 'Revisa el monto', 'error');
      return;
    }
    if (k?.salida && monto > Number(k.salida.monto) + 0.005) {
      const err = validarSaldo(k.salida.cuenta_id, monto - Number(k.salida.monto));
      if (err) { showNotifyModal(err, 'Saldo insuficiente', 'error'); return; }
    }
    const { error } = await sb.from('prestamos').update({ persona, monto, fecha_limite, nota }).eq('id', editId);
    if (error) { showNotifyModal('Error al guardar: ' + error.message, 'Error', 'error'); return; }
    if (k?.salida) await sb.from('transacciones').update({ monto, nota: `Préstamo a ${persona}` }).eq('id', k.salida.id);
  } else {
    const cuentaId = document.getElementById('prestamo-cuenta').value;
    const fecha = document.getElementById('prestamo-fecha').value;
    if (cuentaId) {
      const err = validarSaldo(cuentaId, monto);
      if (err) { showNotifyModal(err, 'Saldo insuficiente', 'error'); return; }
    }
    const { data: p, error } = await sb.from('prestamos')
      .insert([{ persona, monto, fecha, fecha_limite, nota, cuenta_id: cuentaId || null }])
      .select().single();
    if (error) { showNotifyModal('Error al registrar el préstamo: ' + error.message, 'Error', 'error'); return; }
    if (cuentaId) {
      const { error: errTx } = await sb.from('transacciones').insert([{
        ...prestamoTxBase(fecha),
        categoria: PRESTAMO_CAT_SALIDA,
        monto,
        medio_pago: getCuentaNombre(cuentaId),
        cuenta_id: cuentaId,
        cuenta_destino_id: null,
        prestamo_id: p.id,
        nota: `Préstamo a ${persona}`
      }]);
      if (errTx) {
        await sb.from('prestamos').delete().eq('id', p.id);
        showNotifyModal('Error al descontar de la cuenta: ' + errTx.message, 'Error', 'error');
        return;
      }
    }
  }
  closeModal('prestamo-modal');
  Promise.all([loadPrestamos(), loadMonthTransactions()]);
  showNotifyModal(editId ? 'Se guardaron los cambios.' : 'Préstamo registrado. No cuenta como gasto.', 'Listo');
});

function openAbonoModal(prestamoId) {
  const p = prestamosCache.find(x => x.id === prestamoId);
  if (!p) return;
  const k = calcPrestamo(p);
  document.getElementById('abono-form').reset();
  document.getElementById('abono-prestamo-id').value = prestamoId;
  document.getElementById('abono-titulo').textContent = `${p.persona} · falta ${money(k.falta)}`;
  document.getElementById('abono-modal-title').textContent = k.debo ? 'Registrar pago' : 'Registrar abono';
  document.getElementById('abono-cuenta-label').textContent = k.debo ? 'Sale de' : 'Entra a';
  document.getElementById('abono-submit').textContent = k.debo ? 'Guardar pago' : 'Guardar abono';
  document.getElementById('abono-ayuda').classList.toggle('hidden', !k.debo);
  fillCuentaSelect('abono-cuenta', { allowNone: true });
  if (p.cuenta_id && cuentasCache.some(c => c.id === p.cuenta_id && c.activa)) document.getElementById('abono-cuenta').value = p.cuenta_id;
  document.getElementById('abono-monto').value = k.falta.toFixed(2);
  document.getElementById('abono-monto').max = k.falta.toFixed(2);
  document.getElementById('abono-fecha').value = getLocalTodayISO();
  openModal('abono-modal');
}

document.getElementById('abono-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const p = prestamosCache.find(x => x.id === document.getElementById('abono-prestamo-id').value);
  if (!p) return;
  const k = calcPrestamo(p);
  const monto = parseFloat(document.getElementById('abono-monto').value);
  if (!(monto > 0) || monto > k.falta + 0.005) {
    showNotifyModal(`El abono no puede ser mayor a lo que falta (${money(k.falta)}).`, 'Revisa el monto', 'error');
    return;
  }
  const cuentaId = document.getElementById('abono-cuenta').value;
  const fecha = document.getElementById('abono-fecha').value;
  const extra = document.getElementById('abono-nota').value.trim();
  if (k.debo) {
    // Lo que debo: el pago a tu amigo es tu gasto real (con la categoría del gasto dividido)
    if (cuentaId) {
      const err = validarSaldo(cuentaId, monto);
      if (err) { showNotifyModal(err, 'Saldo insuficiente', 'error'); return; }
    }
    const presAntes = snapshotPresupuestos();
    const { error } = await sb.from('transacciones').insert([{
      ...prestamoTxBase(fecha),
      tipo: 'Egreso',
      clasificacion: p.clasificacion || 'Gasto Fuerte',
      categoria: p.categoria || 'Viajes / Eventos',
      aplicar_presupuesto: true,
      monto,
      medio_pago: cuentaId ? getCuentaNombre(cuentaId) : 'Sin cuenta',
      cuenta_id: cuentaId || null,
      cuenta_destino_id: null,
      prestamo_id: p.id,
      grupo_id: p.grupo_id || null,
      nota: `Pago a ${p.persona}${p.nota ? ` · ${p.nota}` : ''}${extra ? ` · ${extra}` : ''}`
    }]);
    if (error) { showNotifyModal('Error al registrar el pago: ' + error.message, 'Error', 'error'); return; }
    closeModal('abono-modal');
    Promise.all([loadPrestamos(), loadMonthTransactions()]);
    const completo = monto >= k.falta - 0.005;
    showNotifyModal((completo ? `Ya no le debes nada a ${p.persona}. 🎉` : `Pago registrado. Aún le debes ${money(k.falta - monto)}.`) + avisoPresupuestos(presAntes), 'Listo');
    return;
  }
  const { error } = await sb.from('transacciones').insert([{
    ...prestamoTxBase(fecha),
    categoria: PRESTAMO_CAT_ABONO,
    monto,
    medio_pago: cuentaId ? getCuentaNombre(cuentaId) : 'Sin cuenta',
    cuenta_id: null,
    cuenta_destino_id: cuentaId || null,
    prestamo_id: p.id,
    nota: `Abono de ${p.persona}${extra ? ` · ${extra}` : ''}`
  }]);
  if (error) { showNotifyModal('Error al registrar el abono: ' + error.message, 'Error', 'error'); return; }
  closeModal('abono-modal');
  Promise.all([loadPrestamos(), loadMonthTransactions()]);
  const completo = monto >= k.falta - 0.005;
  showNotifyModal(completo ? `${p.persona} terminó de pagarte. 🎉` : `Abono registrado. Falta cobrar ${money(k.falta - monto)}.`, 'Listo');
});

function darPorPerdido(id) {
  const p = prestamosCache.find(x => x.id === id);
  if (!p) return;
  const k = calcPrestamo(p);
  showConfirmModal(
    `¿Dar por perdido lo que falta de ${p.persona}? Se registrará ${money(k.falta)} como egreso de hoy ("${PRESTAMO_CAT_PERDIDA}"). El saldo de tus cuentas no cambia, porque ese dinero ya salió cuando prestaste. Podrás reabrirlo si te paga.`,
    async () => {
      const hoy = getLocalTodayISO();
      const { error: errTx } = await sb.from('transacciones').insert([{
        ...prestamoTxBase(hoy),
        tipo: 'Egreso',
        clasificacion: 'Pérdida',
        categoria: PRESTAMO_CAT_PERDIDA,
        monto: Number(k.falta.toFixed(2)),
        medio_pago: 'Sin cuenta',
        cuenta_id: null,
        cuenta_destino_id: null,
        prestamo_id: p.id,
        nota: `Préstamo a ${p.persona}`
      }]);
      if (errTx) { showNotifyModal('Error al registrar la pérdida: ' + errTx.message, 'Error', 'error'); return; }
      const { error } = await sb.from('prestamos').update({ estado: 'Perdido', monto_perdido: Number(k.falta.toFixed(2)), fecha_perdido: hoy }).eq('id', id);
      if (error) { showNotifyModal('Error al actualizar el préstamo: ' + error.message, 'Error', 'error'); return; }
      Promise.all([loadPrestamos(), loadMonthTransactions()]);
      showNotifyModal('Préstamo dado por perdido. Lo que faltaba quedó como egreso de hoy.', 'Listo');
    },
    'Dar por perdido'
  );
}

function reabrirPrestamo(id) {
  const p = prestamosCache.find(x => x.id === id);
  if (!p) return;
  const msg = p.estado === 'Perdonado'
    ? `¿Reabrir lo que le debes a ${p.persona}? Volverá a la lista de Lo que debo.`
    : `¿Reabrir el préstamo de ${p.persona}? Se quitará el egreso de ${money(p.monto_perdido)} que se registró al darlo por perdido.`;
  showConfirmModal(msg, async () => {
    if (p.estado === 'Perdido') await sb.from('transacciones').delete().eq('prestamo_id', id).eq('categoria', PRESTAMO_CAT_PERDIDA);
    const { error } = await sb.from('prestamos').update({ estado: 'Activo', monto_perdido: 0, fecha_perdido: null }).eq('id', id);
    if (error) { showNotifyModal('Error al reabrir: ' + error.message, 'Error', 'error'); return; }
    Promise.all([loadPrestamos(), loadMonthTransactions()]);
    showNotifyModal('Reabierto.', 'Listo');
  }, 'Reabrir');
}

function eliminarPrestamo(id = '') {
  id = id || document.getElementById('prestamo-edit-id').value;
  const p = prestamosCache.find(x => x.id === id);
  if (!p) return;
  const n = prestamosMovs.filter(t => t.prestamo_id === id).length;
  const debo = p.sentido === 'Debo';
  const msg = debo
    ? (n
      ? `¿Eliminar lo que le debes a ${p.persona}? También se borrarán tus ${n} pago(s) y los saldos de tus cuentas volverán a como estaban.`
      : `¿Eliminar lo que le debes a ${p.persona}?`)
    : n
      ? `¿Eliminar el préstamo a ${p.persona}? También se borrarán sus ${n} movimiento(s) (préstamo, abonos o pérdida) y los saldos de tus cuentas volverán a como estaban.`
      : `¿Eliminar el préstamo a ${p.persona}?`;
  showConfirmModal(msg, async () => {
    if (n) await sb.from('transacciones').delete().eq('prestamo_id', id);
    const { error } = await sb.from('prestamos').delete().eq('id', id);
    if (error) { showNotifyModal('Error al eliminar: ' + error.message, 'Error', 'error'); return; }
    closeModal('prestamo-modal');
    Promise.all([loadPrestamos(), loadMonthTransactions()]);
    showNotifyModal('Eliminado.', 'Listo');
  }, debo ? 'Eliminar' : 'Eliminar préstamo');
}

// ============================================================================
// MÓDULO: GASTOS ENTRE AMIGOS (DIVIDIR UN GASTO) Y LO QUE DEBO
// "Yo pagué": tu parte es egreso; la de cada amigo va a Lo que me deben.
// "Pagó un amigo": tu parte va a Lo que debo y es egreso recién cuando le pagas.
// ============================================================================
function renderLoQueDebo(lista) {
  const cont = document.getElementById('debo-list');
  const resumen = document.getElementById('debo-resumen');
  if (!cont) return;
  const total = lista.reduce((a, p) => a + p.k.falta, 0);
  const vencidos = lista.filter(p => p.k.vencido).length;
  if (resumen) resumen.innerHTML = lista.length
    ? `Debes ${moneyH(total)} · ${new Set(lista.map(p => p.persona.trim().toLowerCase())).size} persona(s)${vencidos ? ` · <span class="text-rose-400">${vencidos} vencido(s)</span>` : ''}`
    : '';
  cont.innerHTML = lista.length ? lista.map(p => {
    const k = p.k;
    const estado = k.vencido
      ? `<span class="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300">Vencido</span>`
      : p.fecha_limite
        ? `<span class="text-[10px] px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300">Hasta ${formatFechaCorta(p.fecha_limite)}</span>`
        : '';
    const pagos = k.abonos.slice(0, 3).map(a => `
      <div class="flex justify-between text-[11px] text-slate-400">
        <span>${formatFechaCorta(a.fecha)} · ${escapeHtml(a.cuenta_id ? getCuentaNombre(a.cuenta_id) : 'sin cuenta')}</span>
        <span class="fv-amount text-rose-400">- ${money(a.monto)}</span>
      </div>`).join('');
    return `
      <div class="fv-card p-4 space-y-3">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="text-sm font-semibold text-white truncate">${escapeHtml(p.persona)} ${estado}</p>
            <p class="text-[11px] text-slate-400 truncate">Pagó por ti el ${formatFechaCorta(p.fecha)}${p.nota ? ` · ${escapeHtml(p.nota)}` : ''}</p>
            ${p.categoria ? `<p class="text-[11px] text-slate-500 truncate">${escapeHtml(p.categoria)}</p>` : ''}
          </div>
          <button type="button" onclick="openPrestamoModal('${p.id}')" title="Editar" class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs shrink-0">${fvIcon('edit')}</button>
        </div>
        <div class="flex items-end justify-between gap-2">
          <div>
            <p class="text-[11px] text-slate-400">Falta pagar</p>
            <p class="text-xl font-bold text-rose-400">${moneyH(k.falta)}</p>
          </div>
          <p class="text-[11px] text-slate-400 text-right">Pagado ${moneyH(k.cobrado)}<br>de ${moneyH(k.monto)}</p>
        </div>
        <div class="h-2 rounded-full bg-slate-800 overflow-hidden"><div class="h-full bg-emerald-500" style="width:${k.pct}%"></div></div>
        ${pagos ? `<div class="space-y-1">${pagos}</div>` : ''}
        <div class="grid grid-cols-2 gap-2">
          <button type="button" onclick="openAbonoModal('${p.id}')" class="py-2 rounded-lg bg-emerald-500/15 text-emerald-300 text-xs font-semibold border border-emerald-500/30 hover:bg-emerald-500/25">Pagar</button>
          <button type="button" onclick="perdonarDeuda('${p.id}')" class="py-2 rounded-lg bg-violet-500/10 text-violet-300 text-xs font-semibold border border-violet-500/30 hover:bg-violet-500/20">Me lo perdonó</button>
        </div>
      </div>`;
  }).join('') : '<p class="text-xs text-slate-400 py-4 text-center col-span-full">No le debes a nadie. Cuando un amigo pague por ti, usa "➗ Dividir gasto".</p>';
}

function perdonarDeuda(id) {
  const p = prestamosCache.find(x => x.id === id);
  if (!p) return;
  const k = calcPrestamo(p);
  showConfirmModal(
    `¿${p.persona} te perdonó lo que falta (${money(k.falta)})? Se cerrará sin registrar gasto ni mover tus cuentas.`,
    async () => {
      const { error } = await sb.from('prestamos').update({ estado: 'Perdonado' }).eq('id', id);
      if (error) { showNotifyModal('Error al guardar: ' + error.message, 'Error', 'error'); return; }
      loadPrestamos();
      showNotifyModal('Listo, ya no aparece en Lo que debo.', 'Listo');
    },
    'Sí, me lo perdonó'
  );
}

let gcAmigos = [];   // filas de amigos del modal "Dividir gasto": { nombre, monto }

function openDividirModal() {
  document.getElementById('gc-form').reset();
  gcAmigos = [{ nombre: '', monto: '' }];
  document.getElementById('gc-fecha').value = getLocalTodayISO();
  document.getElementById('gc-personas').value = 2;
  delete document.getElementById('gc-mi-parte').dataset.manual;
  const clasif = document.getElementById('gc-clasificacion');
  clasif.innerHTML = Object.keys(CATALOGO_MOVIMIENTOS.Egreso).filter(c => c !== 'Cuota Deuda')
    .map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  clasif.value = 'Gasto Hormiga';
  gcClasifChange();
  document.getElementById('gc-categoria').value = 'Antojos / Delivery menor';
  fillCuentaSelect('gc-cuenta', { allowNone: true });
  gcSetPagador('yo');
  openModal('gc-modal');
}

function gcClasifChange() {
  const c = document.getElementById('gc-clasificacion').value;
  document.getElementById('gc-categoria').innerHTML = (CATALOGO_MOVIMIENTOS.Egreso[c] || [])
    .map(x => `<option value="${escapeHtml(x)}">${escapeHtml(x)}</option>`).join('');
}

function gcSetPagador(quien) {
  document.getElementById('gc-pagador').value = quien;
  const yo = quien === 'yo';
  document.querySelectorAll('[data-gc-pagador]').forEach(b => {
    const activo = b.dataset.gcPagador === quien;
    b.classList.toggle('bg-blue-600', activo);
    b.classList.toggle('text-white', activo);
    b.classList.toggle('fv-btn-secondary', !activo);
  });
  document.getElementById('gc-yo-wrap').classList.toggle('hidden', !yo);
  document.getElementById('gc-amigo-wrap').classList.toggle('hidden', yo);
  document.getElementById('gc-amigo-nombre').required = !yo;
  if (yo) gcRenderAmigos();
  gcActualizar();
}

function gcRenderAmigos() {
  document.getElementById('gc-amigos').innerHTML = gcAmigos.map((a, i) => `
    <div class="flex gap-2 items-center">
      <div class="flex-1 min-w-0"><input type="text" maxlength="40" placeholder="Nombre" value="${escapeHtml(a.nombre)}" oninput="stripEmojis(this); gcAmigos[${i}].nombre = this.value" class="fv-input" /></div>
      <div class="w-28 shrink-0"><input type="number" min="0" step="0.01" placeholder="0.00" value="${a.monto}" oninput="gcAmigos[${i}].monto = this.value; gcActualizar()" class="fv-input" /></div>
      <button type="button" onclick="gcQuitarAmigo(${i})" title="Quitar" class="p-2 text-slate-400 hover:text-rose-300 ${gcAmigos.length < 2 ? 'invisible' : ''}">✕</button>
    </div>`).join('');
}

function gcAgregarAmigo() {
  gcAmigos.push({ nombre: '', monto: '' });
  gcRenderAmigos();
  gcActualizar();
}

function gcQuitarAmigo(i) {
  gcAmigos.splice(i, 1);
  gcRenderAmigos();
  gcActualizar();
}

// Reparte el total en partes iguales (contándote si marcaste "Yo también consumí").
function gcPartesIguales() {
  const total = parseFloat(document.getElementById('gc-total').value) || 0;
  const conmigo = document.getElementById('gc-incluirme').checked;
  const n = gcAmigos.length + (conmigo ? 1 : 0);
  if (!(total > 0) || !n) return;
  const parte = Math.floor((total / n) * 100) / 100;
  gcAmigos.forEach(a => { a.monto = parte.toFixed(2); });
  if (!conmigo) gcAmigos[gcAmigos.length - 1].monto = (total - parte * (n - 1)).toFixed(2);
  gcRenderAmigos();
  gcActualizar();
}

function gcMiParte() {
  const total = parseFloat(document.getElementById('gc-total').value) || 0;
  if (document.getElementById('gc-pagador').value === 'yo') {
    const amigos = gcAmigos.reduce((a, x) => a + (parseFloat(x.monto) || 0), 0);
    return Math.round((total - amigos) * 100) / 100;
  }
  const manual = parseFloat(document.getElementById('gc-mi-parte').value);
  return manual >= 0 ? manual : 0;
}

function gcActualizar() {
  const total = parseFloat(document.getElementById('gc-total').value) || 0;
  if (document.getElementById('gc-pagador').value === 'amigo') {
    const n = Math.max(1, parseInt(document.getElementById('gc-personas').value, 10) || 1);
    const input = document.getElementById('gc-mi-parte');
    if (!input.dataset.manual) input.value = total > 0 ? (Math.round((total / n) * 100) / 100).toFixed(2) : '';
    return;
  }
  const mi = gcMiParte();
  const el = document.getElementById('gc-mi-parte-yo');
  el.textContent = money(Math.max(0, mi));
  el.classList.toggle('text-rose-400', mi < -0.005);
  document.getElementById('gc-aviso').textContent = mi < -0.005 ? 'Las partes de tus amigos suman más que el total.' : '';
}

document.getElementById('gc-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const yo = document.getElementById('gc-pagador').value === 'yo';
  const descripcion = document.getElementById('gc-descripcion').value.trim();
  const total = parseFloat(document.getElementById('gc-total').value);
  const fecha = document.getElementById('gc-fecha').value;
  const clasificacion = document.getElementById('gc-clasificacion').value;
  const categoria = document.getElementById('gc-categoria').value;
  const grupo_id = (crypto.randomUUID && crypto.randomUUID()) || null;
  const miParte = gcMiParte();
  if (!(total > 0)) { showNotifyModal('Escribe el total del gasto.', 'Revisa el total', 'error'); return; }

  if (!yo) {
    const persona = document.getElementById('gc-amigo-nombre').value.trim();
    const fecha_limite = document.getElementById('gc-limite').value || null;
    if (!(miParte > 0) || miParte > total + 0.005) {
      showNotifyModal('Tu parte debe ser mayor a cero y no mayor al total.', 'Revisa tu parte', 'error');
      return;
    }
    const { error } = await sb.from('prestamos').insert([{
      persona, monto: miParte, fecha, fecha_limite, nota: descripcion, cuenta_id: null,
      sentido: 'Debo', clasificacion, categoria, grupo_id
    }]);
    if (error) {
      const falta = /sentido|grupo_id|column/i.test(error.message);
      showNotifyModal(falta ? 'Falta correr el script 12_gastos_entre_amigos.sql en Supabase.' : 'Error al guardar: ' + error.message, 'Error', 'error');
      return;
    }
    closeModal('gc-modal');
    loadPrestamos();
    showNotifyModal(`Anotado en Lo que debo: le debes ${money(miParte)} a ${persona}. Contará como gasto cuando le pagues.`, 'Listo');
    return;
  }

  const amigos = gcAmigos
    .map(a => ({ nombre: a.nombre.trim(), monto: Math.round((parseFloat(a.monto) || 0) * 100) / 100 }))
    .filter(a => a.nombre || a.monto > 0);
  if (!amigos.length || amigos.some(a => !a.nombre || !(a.monto > 0))) {
    showNotifyModal('Cada amigo necesita nombre y un monto mayor a cero.', 'Revisa los amigos', 'error');
    return;
  }
  if (miParte < -0.005) { showNotifyModal('Las partes de tus amigos suman más que el total.', 'Revisa los montos', 'error'); return; }
  const cuentaId = document.getElementById('gc-cuenta').value;
  if (cuentaId) {
    const err = validarSaldo(cuentaId, total);
    if (err) { showNotifyModal(err, 'Saldo insuficiente', 'error'); return; }
  }
  const presAntes = snapshotPresupuestos();
  const medio_pago = cuentaId ? getCuentaNombre(cuentaId) : 'Sin cuenta';

  // 1) Préstamos de cada amigo (sentido MeDeben)
  const { data: prestamos, error } = await sb.from('prestamos').insert(amigos.map(a => ({
    persona: a.nombre, monto: a.monto, fecha, nota: descripcion, cuenta_id: cuentaId || null,
    sentido: 'MeDeben', grupo_id
  }))).select();
  if (error) {
    const falta = /sentido|grupo_id|column/i.test(error.message);
    showNotifyModal(falta ? 'Falta correr el script 12_gastos_entre_amigos.sql en Supabase.' : 'Error al guardar: ' + error.message, 'Error', 'error');
    return;
  }
  // 2) Movimientos: tu parte como egreso y la salida de cada parte prestada
  const txs = [];
  if (miParte > 0.005) txs.push({
    ...prestamoTxBase(fecha),
    tipo: 'Egreso', clasificacion, categoria, aplicar_presupuesto: true,
    monto: miParte, medio_pago, cuenta_id: cuentaId || null, cuenta_destino_id: null,
    grupo_id, nota: `${descripcion} · mi parte (compartido)`
  });
  if (cuentaId) prestamos.forEach(p => txs.push({
    ...prestamoTxBase(fecha),
    categoria: PRESTAMO_CAT_SALIDA,
    monto: Number(p.monto), medio_pago, cuenta_id: cuentaId, cuenta_destino_id: null,
    prestamo_id: p.id, grupo_id, nota: `${descripcion} · parte de ${p.persona}`
  }));
  if (txs.length) {
    const { error: errTx } = await sb.from('transacciones').insert(txs);
    if (errTx) {
      await sb.from('prestamos').delete().in('id', prestamos.map(p => p.id));
      showNotifyModal('Error al registrar los movimientos: ' + errTx.message, 'Error', 'error');
      return;
    }
  }
  closeModal('gc-modal');
  Promise.all([loadPrestamos(), loadMonthTransactions()]);
  showNotifyModal(`Gasto dividido. Tu parte (${money(Math.max(0, miParte))}) cuenta como gasto y lo de tus amigos quedó en Lo que me deben.` + avisoPresupuestos(presAntes), 'Listo');
});

// ============================================================================
// MÓDULO: RESUMEN DEL MES PARA COMPARTIR (IMAGEN PNG)
// Se dibuja en un <canvas> en el navegador; no se sube a ningún servidor.
// ============================================================================
let rsBlob = null;

function openResumenCompartir() {
  document.getElementById('rs-montos').checked = !document.documentElement.classList.contains('fv-hide-amounts');
  openModal('rs-modal');
  dibujarResumenCompartir();
}

function rsDatos() {
  const mes = document.getElementById('month-selector').value;
  const ing = monthTransactions.filter(t => t.tipo === 'Ingreso').reduce((a, t) => a + (Number(t.monto) || 0), 0);
  const egrTx = monthTransactions.filter(t => t.tipo === 'Egreso');
  const egr = egrTx.reduce((a, t) => a + (Number(t.monto) || 0), 0);
  const porCat = {};
  egrTx.forEach(t => { porCat[t.categoria] = (porCat[t.categoria] || 0) + (Number(t.monto) || 0); });
  const top = Object.entries(porCat).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const hormiga = egrTx.filter(t => t.clasificacion === 'Gasto Hormiga').reduce((a, t) => a + (Number(t.monto) || 0), 0);
  const [y, m] = mes.split('-').map(Number);
  const hoy = new Date();
  const esMesActual = hoy.getFullYear() === y && hoy.getMonth() + 1 === m;
  const dias = esMesActual ? hoy.getDate() : new Date(y, m, 0).getDate();
  const porDia = {};
  egrTx.forEach(t => { porDia[t.fecha] = (porDia[t.fecha] || 0) + (Number(t.monto) || 0); });
  const diaMax = Object.entries(porDia).sort((a, b) => b[1] - a[1])[0];
  return {
    mes, y, m, ing, egr, top, hormiga, diaMax,
    balance: ing - egr,
    pctAhorro: ing > 0 ? ((ing - egr) / ing) * 100 : null,
    promDia: dias ? egr / dias : 0,
    nMov: monthTransactions.filter(t => t.tipo !== 'Transferencia').length,
    prevEgr: prevMonthTotals.ym === prevYM(mes) ? prevMonthTotals.egresos : 0,
    prevIng: prevMonthTotals.ym === prevYM(mes) ? prevMonthTotals.ingresos : 0
  };
}

function rsRect(ctx, x, y, w, h, r, color) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function rsCorta(ctx, texto, ancho) {
  if (ctx.measureText(texto).width <= ancho) return texto;
  while (texto.length > 1 && ctx.measureText(texto + '…').width > ancho) texto = texto.slice(0, -1);
  return texto + '…';
}

async function dibujarResumenCompartir() {
  const canvas = document.getElementById('rs-canvas');
  if (!canvas) return;
  try { await document.fonts.ready; } catch (_) { /* sin fuentes web: usa la del sistema */ }
  const ctx = canvas.getContext('2d');
  const W = 1080, H = 1350, P = 64;
  canvas.width = W; canvas.height = H;
  const d = rsDatos();
  const montos = document.getElementById('rs-montos').checked;
  const fam = "Poppins, 'Segoe UI', Arial, sans-serif";
  const f = (peso, tam) => `${peso} ${tam}px ${fam}`;
  const M = n => montos ? money(n) : `${FV_SIMBOLO} •••`;
  const AZUL = '#2563EB', TINTA = '#0F172A', GRIS = '#64748B', CARD = '#E6F0FC', VERDE = '#059669', ROJO = '#E11D48';

  // Fondo
  ctx.fillStyle = '#F5F8FD';
  ctx.fillRect(0, 0, W, H);
  rsRect(ctx, 0, 0, W, 300, 0, AZUL);

  // Encabezado
  rsRect(ctx, P, 60, 84, 84, 20, '#FFFFFF');
  ctx.fillStyle = AZUL; ctx.font = f(700, 38); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('FV', P + 42, 104);
  ctx.textAlign = 'left'; ctx.fillStyle = '#FFFFFF';
  ctx.font = f(700, 40); ctx.fillText('FinVault', P + 108, 88);
  ctx.font = f(400, 26); ctx.fillStyle = '#DBEAFE'; ctx.fillText(t('Mi resumen del mes'), P + 108, 126);
  const nombreMes = new Date(d.y, d.m - 1, 1).toLocaleDateString(FV_LOCALE, { month: 'long', year: 'numeric' });
  ctx.font = f(700, 60); ctx.fillStyle = '#FFFFFF';
  ctx.fillText(nombreMes.charAt(0).toUpperCase() + nombreMes.slice(1), P, 222);

  // Tarjeta de balance
  let y = 270;
  rsRect(ctx, P, y, W - 2 * P, 210, 28, '#FFFFFF');
  ctx.font = f(500, 26); ctx.fillStyle = GRIS; ctx.fillText(t('Balance del mes'), P + 36, y + 52);
  ctx.font = f(700, 64); ctx.fillStyle = d.balance >= 0 ? TINTA : ROJO;
  ctx.fillText(M(d.balance), P + 36, y + 122);
  if (d.pctAhorro !== null) {
    const txt = d.pctAhorro >= 0
      ? t('Ahorré el {pct}% de mis ingresos', { pct: d.pctAhorro.toFixed(0) })
      : t('Gasté {pct}% más de lo que ingresó', { pct: Math.abs(d.pctAhorro).toFixed(0) });
    ctx.font = f(600, 26); ctx.fillStyle = d.pctAhorro >= 0 ? VERDE : ROJO;
    ctx.fillText(txt, P + 36, y + 172);
  }

  // Ingresos y gastos
  y += 240;
  const colW = (W - 2 * P - 24) / 2;
  [[t('Ingresos'), d.ing, d.prevIng, true, VERDE], [t('Gastos'), d.egr, d.prevEgr, false, ROJO]].forEach(([tit, val, prev, subirBueno, color], i) => {
    const x = P + i * (colW + 24);
    rsRect(ctx, x, y, colW, 170, 24, CARD);
    ctx.font = f(500, 24); ctx.fillStyle = GRIS; ctx.fillText(tit, x + 28, y + 46);
    ctx.font = f(700, 42); ctx.fillStyle = color; ctx.fillText(rsCorta(ctx, M(val), colW - 56), x + 28, y + 100);
    if (prev > 0) {
      const cambio = ((val - prev) / prev) * 100;
      const sube = cambio > 0;
      const igual = Math.abs(cambio) < 0.5;
      ctx.font = f(500, 22);
      ctx.fillStyle = igual ? GRIS : (sube === subirBueno ? VERDE : ROJO);
      ctx.fillText(igual ? t('Igual que el mes anterior') : t('{signo} {pct}% vs mes anterior', { signo: sube ? '▲' : '▼', pct: Math.abs(cambio).toFixed(0) }), x + 28, y + 142);
    }
  });

  // En qué gasté
  y += 200;
  const altoTop = 86 + Math.max(1, d.top.length) * 64;
  rsRect(ctx, P, y, W - 2 * P, altoTop, 28, '#FFFFFF');
  ctx.font = f(700, 30); ctx.fillStyle = TINTA; ctx.fillText(t('En qué gasté'), P + 36, y + 56);
  if (!d.top.length) {
    ctx.font = f(400, 24); ctx.fillStyle = GRIS; ctx.fillText(t('Sin gastos este mes'), P + 36, y + 120);
  }
  const colores = ['#2563EB', '#7C3AED', '#0891B2', '#F59E0B', '#10B981'];
  d.top.forEach(([cat, val], i) => {
    const yy = y + 96 + i * 64;
    const pct = d.egr ? (val / d.egr) * 100 : 0;
    ctx.font = f(500, 24); ctx.fillStyle = TINTA;
    ctx.fillText(rsCorta(ctx, t(cat), 520), P + 36, yy);
    ctx.textAlign = 'right'; ctx.fillStyle = GRIS;
    ctx.fillText(montos ? `${money(val)} · ${pct.toFixed(0)}%` : `${pct.toFixed(0)}%`, W - P - 36, yy);
    ctx.textAlign = 'left';
    const bw = W - 2 * P - 72;
    rsRect(ctx, P + 36, yy + 16, bw, 14, 7, '#EEF2F7');
    rsRect(ctx, P + 36, yy + 16, Math.max(14, bw * pct / 100), 14, 7, colores[i]);
  });

  // Datos rápidos
  y += altoTop + 30;
  const datos = [
    [t('Promedio diario'), M(d.promDia)],
    [t('Gasto hormiga'), M(d.hormiga)],
    [t('Movimientos'), String(d.nMov)],
    [t('Día de más gasto'), d.diaMax ? formatFechaCorta(d.diaMax[0]) : '—']
  ];
  const cw = (W - 2 * P - 3 * 16) / 4;
  datos.forEach(([tit, val], i) => {
    const x = P + i * (cw + 16);
    rsRect(ctx, x, y, cw, 116, 22, CARD);
    ctx.font = f(500, 19); ctx.fillStyle = GRIS; ctx.fillText(rsCorta(ctx, tit, cw - 32), x + 20, y + 40);
    ctx.font = f(700, 28); ctx.fillStyle = TINTA; ctx.fillText(rsCorta(ctx, val, cw - 32), x + 20, y + 84);
  });

  // Pie
  ctx.font = f(400, 22); ctx.fillStyle = GRIS; ctx.textAlign = 'center';
  ctx.fillText(t('Hecho con FinVault'), W / 2, H - 38);
  ctx.textAlign = 'left';

  rsBlob = await new Promise(res => canvas.toBlob(res, 'image/png'));
}

function rsNombreArchivo() {
  return `finvault-resumen-${document.getElementById('month-selector').value}.png`;
}

function descargarResumen() {
  if (!rsBlob) return;
  const url = URL.createObjectURL(rsBlob);
  const a = document.createElement('a');
  a.href = url; a.download = rsNombreArchivo();
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function compartirResumen() {
  if (!rsBlob) return;
  const file = new File([rsBlob], rsNombreArchivo(), { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: t('Mi resumen del mes') }); } catch (_) { /* cancelado */ }
    return;
  }
  descargarResumen();
  showNotifyModal('Tu navegador no permite compartir directo. Se descargó la imagen para que la envíes.', 'Imagen descargada');
}

// ============================================================================
// MÓDULO: REGISTRO RÁPIDO POR TEXTO ("25 almuerzo yape")
// Reglas + aprendizaje de tus movimientos anteriores. Todo en el navegador.
// ============================================================================
let historialMovs = [];       // lo llena loadCuentas() con todos tus movimientos
const qeParsed = {};          // última interpretación por barra (res / mov)

const QE_PALABRAS_INGRESO = ['ingreso', 'sueldo', 'salario', 'planilla', 'quincena', 'cobre', 'cobro', 'me pagaron', 'pagaron', 'bono', 'gratificacion', 'grati', 'honorarios', 'reembolso', 'devolucion', 'freelance', 'cachuelo',
  // inglés y portugués
  'income', 'salary', 'paycheck', 'payroll', 'got paid', 'bonus', 'refund', 'receita', 'renda', 'recebi', 'freela', 'decimo terceiro'];

const QE_DICCIONARIO = {
  Egreso: {
    'Snacks / Café': ['coffee', 'snacks', 'cookies', 'soda', 'candy', 'ice cream', 'lanche', 'biscoito', 'refrigerante', 'doce', 'sorvete', 'cafe', 'snack', 'galleta', 'gaseosa', 'dulce', 'chocolate', 'helado', 'starbucks', 'agua mineral'],
    'Antojos / Delivery menor': ['lunch', 'dinner', 'breakfast', 'food', 'burger', 'takeout', 'almoco', 'jantar', 'cafe da manha', 'ifood', 'hamburguer', 'lanchonete', 'almuerzo', 'cena', 'desayuno', 'lonche', 'delivery', 'rappi', 'pedidosya', 'pizza', 'hamburguesa', 'pollo', 'polleria', 'broaster', 'chifa', 'menu', 'comida', 'antojo', 'tacos', 'ceviche', 'kfc', 'bembos', 'mcdonalds'],
    'Deporte / Cancha': ['court', 'soccer', 'football', 'padel', 'tennis', 'quadra', 'futebol', 'cancha', 'futbol', 'fulbito', 'pichanga', 'voley', 'natacion', 'piscina', 'clase de baile', 'deporte'],
    'Pasajes / Taxi corto': ['fare', 'fuel', 'toll', 'subway', 'passagem', 'onibus', 'pedagio', 'taxi', 'uber', 'didi', 'cabify', 'indrive', 'pasaje', 'bus', 'micro', 'combi', 'colectivo', 'metropolitano', 'corredor', 'peaje', 'gasolina', 'combustible', 'grifo'],
    'Supermercado': ['groceries', 'grocery', 'supermarket', 'super', 'supermercado', 'plaza vea', 'plazavea', 'tottus', 'wong', 'metro', 'vivanda', 'makro', 'mass', 'spsa'],
    'Mercado': ['market', 'vegetables', 'fruit', 'feira', 'hortifruti', 'mercado', 'verdura', 'verduras', 'fruta', 'frutas', 'feria'],
    'Tienda / Bodega': ['store', 'shop', 'loja', 'mercadinho', 'bodega', 'tienda', 'tambo', 'oxxo', 'minimarket'],
    'Carnicería / Frutería': ['butcher', 'meat', 'acougue', 'carniceria', 'carne', 'fruteria'],
    'Servicios Básicos': ['electricity', 'water', 'power', 'utilities', 'energia', 'conta de luz', 'luz', 'agua', 'gas', 'sedapal', 'enel', 'luz del sur', 'calidda'],
    'Internet / Telefonía': ['phone', 'mobile', 'telefone', 'celular', 'internet', 'movistar', 'claro', 'entel', 'bitel', 'recarga', 'plan celular', 'win'],
    'Mantenimiento / Vivienda': ['rent', 'repair', 'aluguel', 'condominio', 'reforma', 'alquiler', 'renta', 'mantenimiento', 'gasfitero', 'ferreteria'],
    'Educación': ['course', 'school', 'tuition', 'book', 'books', 'escola', 'faculdade', 'livro', 'curso', 'universidad', 'colegio', 'libro', 'libros', 'matricula', 'pension', 'udemy'],
    'Salud / Emergencias': ['pharmacy', 'medicine', 'dentist', 'remedio', 'medico', 'farmacia', 'medicina', 'medicinas', 'doctor', 'clinica', 'inkafarma', 'mifarma', 'consulta', 'dentista', 'analisis'],
    'Ropa / Calzado': ['clothes', 'shoes', 'sneakers', 'shirt', 'roupa', 'tenis', 'sapato', 'camisa', 'ropa', 'zapatillas', 'polo', 'pantalon', 'zapatos', 'casaca', 'saga', 'ripley', 'zara'],
    'Viajes / Eventos': ['trip', 'flight', 'movies', 'concert', 'tickets', 'gift', 'viagem', 'voo', 'cinema', 'show', 'ingresso', 'presente', 'viaje', 'hotel', 'vuelo', 'pasajes aereos', 'cine', 'concierto', 'entrada', 'entradas', 'fiesta', 'regalo'],
    'Equipamiento / Hogar': ['computer', 'fridge', 'furniture', 'notebook', 'computador', 'geladeira', 'moveis', 'tv', 'televisor', 'laptop', 'computadora', 'refrigeradora', 'mueble', 'muebles', 'lavadora', 'microondas', 'celular nuevo']
  },
  Ingreso: {
    'Sueldo / Planilla': ['salary', 'paycheck', 'payroll', 'sueldo', 'salario', 'planilla', 'quincena'],
    'Honorarios / Recibo': ['fees', 'invoice', 'honorarios', 'recibo'],
    'Bono / Gratificación': ['bonus', 'decimo terceiro', 'bono', 'gratificacion', 'grati'],
    'Freelance / Extra': ['side job', 'sale', 'freela', 'bico', 'venda', 'freelance', 'proyecto', 'extra', 'cachuelo', 'venta'],
    'Reembolso / Otros': ['refund', 'reembolso', 'devolucion', 'prestamo devuelto']
  }
};

function qeNorm(t) {
  return String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
}

function qeClasificacionDe(tipo, categoria) {
  const cat = CATALOGO_MOVIMIENTOS[tipo] || {};
  return Object.keys(cat).find(k => cat[k].includes(categoria)) || null;
}

function qeSumarDias(iso, n) {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return toISO(d);
}

function parseQuickEntry(texto) {
  const hoy = getLocalTodayISO();
  const r = { tipo: 'Egreso', monto: null, fecha: hoy, cuentaId: null, cuotas: 1, clasificacion: null, categoria: null, nota: '', origenCategoria: '', origenCuenta: '' };
  let tokens = texto.trim().split(/\s+/).filter(Boolean);
  const usado = new Set();
  const norm = tokens.map(qeNorm);

  // Cuotas: "6 cuotas", "en 6 cuotas", "6c", "x6"
  norm.forEach((t, i) => {
    if (/^(cuota|cuotas|installment|installments|parcela|parcelas|vezes)$/.test(t) && /^\d{1,2}$/.test(norm[i - 1] || '')) {
      r.cuotas = Number(norm[i - 1]); usado.add(i); usado.add(i - 1);
      if (['en', 'in', 'em'].includes(norm[i - 2])) usado.add(i - 2);
    } else if (/^\d{1,2}c$/.test(t) || /^x\d{1,2}$/.test(t)) {
      r.cuotas = Number(t.replace(/\D/g, '')); usado.add(i);
    }
  });

  // Fecha: hoy, ayer, anteayer, dd/mm o dd/mm/aaaa
  norm.forEach((t, i) => {
    if (usado.has(i)) return;
    if (['hoy', 'today', 'hoje'].includes(t)) { r.fecha = hoy; usado.add(i); }
    else if (['ayer', 'yesterday', 'ontem'].includes(t)) { r.fecha = qeSumarDias(hoy, -1); usado.add(i); }
    else if (['anteayer', 'anteontem'].includes(t)) { r.fecha = qeSumarDias(hoy, -2); usado.add(i); }
    else {
      const m = t.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
      if (m) {
        let y = m[3] ? Number(m[3]) : Number(hoy.slice(0, 4));
        if (y < 100) y += 2000;
        const iso = `${y}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
        if (!isNaN(new Date(iso + 'T00:00:00'))) { r.fecha = iso; usado.add(i); }
      }
    }
  });

  // Monto: primer número (acepta s/25, 25.50, 25,50, 1,200, 1.200,50)
  for (let i = 0; i < norm.length; i++) {
    if (usado.has(i)) continue;
    let t = norm[i].replace(/^(s\/\.?|us\$|r\$|\$|€|£|bs\.?)/, '');
    if (t === '' && /^(s\/|us\$|r\$|\$|€|£|bs)/.test(norm[i])) { usado.add(i); continue; }
    if (!/^\d[\d.,]*$/.test(t)) continue;
    if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(t)) t = t.replace(/,/g, '');
    else if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
    else t = t.replace(',', '.');
    const v = parseFloat(t);
    if (v > 0) { r.monto = Math.round(v * 100) / 100; usado.add(i); break; }
  }
  norm.forEach((t, i) => { if (['s/', 's/.', 'soles', 'us$', '$', 'r$', '€', '£', 'bs', 'dolares', 'dollars', 'reais', 'euros', 'pesos'].includes(t)) usado.add(i); });

  // Tipo
  const textoNorm = qeNorm(texto);
  if (QE_PALABRAS_INGRESO.some(p => new RegExp(`(^|\\s)${p}(\\s|$)`).test(textoNorm))) r.tipo = 'Ingreso';
  norm.forEach((t, i) => { if (['ingreso', 'egreso', 'gasto', 'expense', 'despesa'].includes(t)) { usado.add(i); if (t !== 'ingreso') r.tipo = 'Egreso'; } });

  // Cuenta: nombre o banco de tus cuentas (prefiere la coincidencia más larga)
  const candidatas = cuentasCache.filter(c => c.activa && c.tipo !== 'Ahorro');
  const GENERICAS = new Set(['tarjeta', 'cuenta', 'debito', 'credito', 'ahorros', 'ahorro', 'meta', 'de', 'la', 'el', 'mi', 'banco', 'card', 'account', 'conta', 'cartao', 'bank']);
  let mejor = null;
  candidatas.forEach(c => {
    const claves = [[qeNorm(c.nombre), 3], [qeNorm(c.banco), 1]];
    qeNorm(c.nombre).split(/[\s/]+/).forEach(w => { if (w.length >= 2 && !GENERICAS.has(w)) claves.push([w, 2]); });
    if (c.tipo === 'Efectivo') { claves.push(['efectivo', 2], ['cash', 2], ['dinheiro', 2]); }
    claves.forEach(([k, prio]) => {
      if (!k) return;
      const partes = k.split(/\s+/);
      for (let i = 0; i <= norm.length - partes.length; i++) {
        if (!partes.every((p, j) => norm[i + j] === p && !usado.has(i + j))) continue;
        const score = partes.length * 10 + prio;
        if (!mejor || score > mejor.score) mejor = { id: c.id, idx: partes.map((_, j) => i + j), score };
      }
    });
  });
  if (mejor) { r.cuentaId = mejor.id; mejor.idx.forEach(i => usado.add(i)); r.origenCuenta = 'texto'; }
  norm.forEach((t, i) => { if (['con', 'en', 'de', 'por', 'tarjeta', 'pague', 'pago', 'with', 'on', 'in', 'by', 'card', 'paid', 'com', 'no', 'na', 'em', 'cartao', 'paguei'].includes(t) && !usado.has(i)) usado.add(i); });

  // Concepto = palabras restantes
  const concepto = tokens.filter((_, i) => !usado.has(i)).join(' ');
  const conceptoNorm = qeNorm(concepto);
  r.nota = concepto ? concepto.charAt(0).toUpperCase() + concepto.slice(1) : '';

  // 1) Aprende de tu historial: el movimiento más reciente con nota parecida
  const palabras = conceptoNorm.split(/\s+/).filter(w => w.length >= 3);
  if (palabras.length) {
    const previo = [...historialMovs]
      .filter(t => t.tipo === r.tipo && t.categoria && t.categoria !== 'General')
      .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''))
      .find(t => {
        const nota = qeNorm(t.nota);
        return palabras.some(w => new RegExp(`(^|\\s)${w}(\\s|$)`).test(nota));
      });
    if (previo) {
      r.categoria = previo.categoria;
      r.clasificacion = previo.clasificacion || qeClasificacionDe(r.tipo, previo.categoria);
      r.origenCategoria = 'historial';
      if (!r.cuentaId && previo.cuenta_id && candidatas.some(c => c.id === previo.cuenta_id)) {
        r.cuentaId = previo.cuenta_id; r.origenCuenta = 'historial';
      }
    }
  }

  // 2) Diccionario de palabras clave
  if (!r.categoria) {
    const dic = QE_DICCIONARIO[r.tipo];
    let hallado = null;
    Object.entries(dic).forEach(([cat, claves]) => {
      claves.forEach(k => {
        if (new RegExp(`(^|\\s)${k}(\\s|$)`).test(textoNorm) && (!hallado || k.length > hallado.k.length)) hallado = { cat, k };
      });
    });
    if (hallado) {
      r.categoria = hallado.cat;
      r.clasificacion = qeClasificacionDe(r.tipo, hallado.cat);
      r.origenCategoria = 'palabra';
    }
  }

  // 3) Valor por defecto
  if (!r.categoria || !r.clasificacion) {
    if (r.tipo === 'Ingreso') { r.clasificacion = 'Ingreso Variable'; r.categoria = 'Reembolso / Otros'; }
    else if ((r.monto || 0) <= 30) { r.clasificacion = 'Gasto Hormiga'; r.categoria = 'Antojos / Delivery menor'; }
    else { r.clasificacion = 'Abastecimiento / Compras'; r.categoria = 'Tienda / Bodega'; }
    r.origenCategoria = 'sugerida';
  }

  // Cuenta por defecto: la que más usas
  if (!r.cuentaId && candidatas.length) {
    const uso = {};
    historialMovs.forEach(t => { if (t.cuenta_id) uso[t.cuenta_id] = (uso[t.cuenta_id] || 0) + 1; });
    const top = candidatas.slice().sort((a, b) => (uso[b.id] || 0) - (uso[a.id] || 0))[0];
    r.cuentaId = top.id; r.origenCuenta = 'sugerida';
  }
  const cuenta = cuentasCache.find(c => c.id === r.cuentaId);
  if (cuenta?.tipo !== 'Crédito' || r.tipo !== 'Egreso') r.cuotas = 1;
  return r;
}

function qeFechaTexto(iso) {
  const hoy = getLocalTodayISO();
  if (iso === hoy) return 'hoy';
  if (iso === qeSumarDias(hoy, -1)) return 'ayer';
  return formatFechaCorta(iso);
}

function onQuickEntryInput(key) {
  const input = document.getElementById(`qe-input-${key}`);
  const prev = document.getElementById(`qe-preview-${key}`);
  const texto = input.value.trim();
  if (!texto) { prev.innerHTML = ''; qeParsed[key] = null; return; }
  const r = parseQuickEntry(texto);
  qeParsed[key] = r;
  const chip = (txt, cls = 'bg-slate-800 text-slate-300') => `<span class="text-[11px] px-2 py-0.5 rounded-full ${cls}">${txt}</span>`;
  const sug = ' <span class="opacity-60">(sugerida)</span>';
  const cuenta = cuentasCache.find(c => c.id === r.cuentaId);
  prev.innerHTML = `
    <div class="flex flex-wrap items-center gap-1.5">
      ${chip(r.tipo, r.tipo === 'Ingreso' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300')}
      ${r.monto ? chip(`<span class="fv-amount">${money(r.monto)}</span>`, 'bg-slate-800 text-white font-semibold') : chip('Falta el monto', 'bg-amber-500/20 text-amber-300')}
      ${chip(escapeHtml(r.categoria) + (r.origenCategoria === 'sugerida' ? sug : r.origenCategoria === 'historial' ? ' <span class="opacity-60">(como antes)</span>' : ''))}
      ${chip(cuenta ? escapeHtml(cuenta.nombre) + (r.origenCuenta === 'sugerida' ? sug : '') : 'Sin cuenta')}
      ${r.cuotas > 1 ? chip(`${r.cuotas} cuotas`, 'bg-blue-500/15 text-blue-300') : ''}
      ${chip(qeFechaTexto(r.fecha))}
      ${r.nota ? chip('“' + escapeHtml(r.nota) + '”', 'bg-transparent text-slate-400') : ''}
    </div>`;
}

// Llena el formulario normal con lo interpretado. Así se usan las mismas validaciones.
function qeLlenarFormulario(r) {
  openNewMovementModal();
  document.getElementById('tx-tipo').value = r.tipo;
  onTxTipoChange();
  if (r.clasificacion) { document.getElementById('tx-clasificacion').value = r.clasificacion; onTxClasificacionChange(); }
  if (r.categoria) { document.getElementById('tx-categoria').value = r.categoria; onTxCategoriaChange(); }
  document.getElementById('tx-fecha').value = r.fecha;
  document.getElementById('tx-monto').value = r.monto ?? '';
  document.getElementById('tx-medio-pago').value = r.cuentaId || '';
  document.getElementById('tx-nota').value = r.nota;
  onTxCuentaChange();
  document.getElementById('tx-cuotas').value = r.cuotas || 1;
  updateCuotasHint();
}

function quickEntrySave(key, editar = false) {
  const input = document.getElementById(`qe-input-${key}`);
  if (input.value.trim() && !qeParsed[key]) onQuickEntryInput(key);
  const r = qeParsed[key];
  if (!r) return;
  qeLlenarFormulario(r);
  if (editar || !r.monto) return; // queda abierto el formulario para completar
  document.getElementById('tx-form').requestSubmit();
}

// Se limpia la barra cuando el movimiento se guardó (el formulario se cierra).
function qeLimpiarSiGuardado() {
  setTimeout(() => {
    if (document.getElementById('tx-modal').classList.contains('hidden')) {
      ['res', 'mov'].forEach(k => {
        const i = document.getElementById(`qe-input-${k}`);
        if (i && qeParsed[k]) { i.value = ''; qeParsed[k] = null; document.getElementById(`qe-preview-${k}`).innerHTML = ''; }
      });
    }
  }, 1500);
}

['res', 'mov'].forEach(key => {
  const input = document.getElementById(`qe-input-${key}`);
  if (!input) return;
  input.addEventListener('input', () => onQuickEntryInput(key));
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); quickEntrySave(key); qeLimpiarSiGuardado(); }
  });
});

// ============================================================================
// MÓDULO 4: BÓVEDA DE GARANTÍAS & EQUIPAMIENTO
// ============================================================================
async function loadGarantias() {
  const { data, error } = await sb.from('garantias').select('*').order('fin_garantia', { ascending: true });
  if (error) return;
  garantiasCache = data || [];
  const container = document.getElementById('garantias-bandeja');

  if (!garantiasCache.length) {
    container.innerHTML = '<p class="text-xs text-slate-400 col-span-full py-4 text-center">No hay equipos registrados en la bóveda.</p>';
    return;
  }

  const hoy = new Date(`${getLocalTodayISO()}T00:00:00`);
  container.innerHTML = garantiasCache.map(g => {
    const fin = new Date(`${g.fin_garantia}T00:00:00`);
    const dias = Math.ceil((fin - hoy) / (1000 * 60 * 60 * 24));
    const badge = dias < 0
      ? '<span class="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300">Vencida</span>'
      : `<span class="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">${dias} días restantes</span>`;

    return `
      <div class="p-3.5 rounded-xl bg-slate-800/60 border border-slate-700/60 space-y-2">
        <div class="flex justify-between items-start gap-2">
          <div>
            <p class="text-sm font-semibold text-white">${g.equipo} <span class="text-xs font-normal text-slate-400">${g.modelo ? `(${g.modelo})` : ''}</span></p>
            <p class="text-[11px] text-slate-400">Tienda: ${g.tienda || 'N/A'} • Compra: ${g.fecha_compra}</p>
            <p class="text-[11px] text-slate-400">Fin garantía: <strong class="text-slate-200">${g.fin_garantia}</strong></p>
          </div>
          <div class="flex items-center gap-1.5">
            ${badge}
            <button type="button" onclick="deleteGarantia('${g.id}')" title="Eliminar" class="text-slate-500 hover:text-rose-400 text-xs px-1">✕</button>
          </div>
        </div>
        <div class="flex items-center gap-3 pt-1 border-t border-slate-700/50 text-xs">
          ${g.boleta_url
            ? linkComprobante(g.boleta_url, '📄 Ver Boleta', 'text-emerald-400 hover:underline')
            : '<span class="text-slate-500">Sin boleta</span>'}
          ${g.garantia_url
            ? linkComprobante(g.garantia_url, '🛡️ Ver Garantía', 'text-blue-400 hover:underline')
            : '<span class="text-slate-500">Sin garantía adjunta</span>'}
        </div>
      </div>
    `;
  }).join('');
}

document.getElementById('warranty-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const equipo = document.getElementById('war-equipo').value.trim();
  const modelo = document.getElementById('war-modelo').value.trim();
  const tienda = document.getElementById('war-tienda').value.trim();
  const fecha_compra = document.getElementById('war-compra').value;
  const fin_garantia = document.getElementById('war-fin').value;

  const [boleta_url, garantia_url] = await Promise.all([
    uploadFileToStorage('war-boleta-file', 'boletas'),
    uploadFileToStorage('war-garantia-file', 'garantias')
  ]);

  const { error } = await sb.from('garantias').insert([{
    equipo, modelo, tienda, fecha_compra, fin_garantia, boleta_url, garantia_url
  }]);

  if (error) {
    showNotifyModal('Error al guardar garantía: ' + error.message, 'Error', 'error');
    return;
  }

  e.target.reset();
  document.getElementById('war-boleta-label').textContent = 'Seleccionar boleta...';
  document.getElementById('war-garantia-label').textContent = 'Seleccionar garantía...';
  initDefaultDates();
  closeModal('warranty-modal');
  loadGarantias();
  showNotifyModal('Se registró el equipo y su garantía correctamente.', 'Equipo Registrado');
});

function deleteGarantia(id) {
  showConfirmModal('¿Deseas eliminar este equipo de la bóveda de garantías?', async () => {
    const { error } = await sb.from('garantias').delete().eq('id', id);
    if (error) {
      showNotifyModal('Error al eliminar garantía: ' + error.message, 'Error', 'error');
      return;
    }
    loadGarantias();
    showNotifyModal('Se eliminó el registro de garantía correctamente.', 'Registro Eliminado');
  });
}

// ============================================================================
// MÓDULO 5: MANTENIMIENTO DE USUARIOS (SUPERADMIN) Y CAMBIO DE CONTRASEÑA
// ============================================================================
async function loadUsersList() {
  const { data, error } = await sb.from('perfiles').select('*').order('created_at', { ascending: true });
  if (error) return;
  usersCache = data || [];

  const container = document.getElementById('users-list');
  if (container) {
    container.innerHTML = usersCache.map(u => `
      <div class="flex items-center justify-between p-2.5 rounded-xl bg-slate-800/60 border border-slate-700/50 gap-2">
        <div class="min-w-0">
          <p class="text-sm font-medium text-white truncate">${u.primer_nombre} ${u.apellido}</p>
          <p class="text-[11px] text-slate-400 truncate">${u.email} • <span class="${u.rol === 'Superadmin' ? 'text-amber-400' : 'text-emerald-400'}">${u.rol}</span>${u.debe_cambiar_clave ? ' • <span class="text-sky-400">Clave temporal</span>' : ''}${u.modulo_negocio ? ' • <span class="text-blue-400">Mi negocio</span>' : ''}</p>
        </div>
        <button type="button" onclick="openEditUserModal('${u.id}')"
          class="px-2.5 py-1 text-xs rounded-lg bg-slate-700 hover:bg-emerald-600/30 text-slate-200 hover:text-emerald-300 shrink-0">
          Editar
        </button>
      </div>
    `).join('');
  }
}

document.getElementById('create-user-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const primer_nombre = document.getElementById('new-user-nombre').value.trim();
  const apellido = document.getElementById('new-user-apellido').value.trim();
  const email = document.getElementById('new-user-email').value.trim().toLowerCase();
  const password = document.getElementById('new-user-pass').value;
  const rol = document.getElementById('new-user-rol').value;

  const tempClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false }
  });

  const { data: signUpData, error: signUpError } = await tempClient.auth.signUp({ email, password });
  if (signUpError) {
    showNotifyModal('Error al crear usuario: ' + signUpError.message, 'Error', 'error');
    return;
  }

  const perfilNuevo = {
    user_id: signUpData?.user?.id || null,
    email,
    primer_nombre,
    apellido,
    rol,
    debe_cambiar_clave: true
  };
  let { error: profileError } = await sb.from('perfiles').insert([perfilNuevo]);
  if (profileError && /debe_cambiar_clave/.test(profileError.message || '')) {
    // Script 09 aún no corrido: se crea el perfil sin la marca
    delete perfilNuevo.debe_cambiar_clave;
    ({ error: profileError } = await sb.from('perfiles').insert([perfilNuevo]));
    if (!profileError) {
      e.target.reset();
      loadUsersList();
      showNotifyModal('Usuario creado, pero para pedirle cambiar la clave al ingresar primero corre el script 09 en Supabase.', 'Advertencia', 'error');
      return;
    }
  }

  if (profileError) {
    showNotifyModal('Error al guardar perfil: ' + profileError.message, 'Error', 'error');
    return;
  }

  e.target.reset();
  loadUsersList();
  showNotifyModal(`Usuario ${primer_nombre} ${apellido} creado correctamente. Clave temporal: ${password}`, 'Usuario Creado');
});

function generarClaveTemporal(inputId) {
  // Sin caracteres que se confunden (0/O, 1/l/I)
  const letras = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz';
  const numeros = '23456789';
  const todos = letras + numeros;
  const r = new Uint32Array(10);
  crypto.getRandomValues(r);
  let clave = letras[r[0] % letras.length] + numeros[r[1] % numeros.length];
  for (let i = 2; i < 10; i++) clave += todos[r[i] % todos.length];
  const input = document.getElementById(inputId);
  if (input) { input.value = clave; input.focus(); input.select(); }
}

// Reglas de contraseña: mínimo 8, una mayúscula y un carácter especial
function reglasClave(p1, p2) {
  return {
    largo: p1.length >= 8,
    mayus: /[A-ZÁÉÍÓÚÑ]/.test(p1),
    especial: /[^A-Za-z0-9ÁÉÍÓÚÑáéíóúñ\s]/.test(p1),
    igual: p1.length > 0 && p1 === p2
  };
}

function actualizarReglasClave(pref) {
  const p1 = document.getElementById(pref + '-new-pass')?.value || '';
  const p2 = document.getElementById(pref + '-confirm-pass')?.value || '';
  const r = reglasClave(p1, p2);
  document.querySelectorAll(`#${pref}-reglas li`).forEach(li => {
    li.classList.toggle('ok', !!r[li.dataset.regla]);
  });
}

function validarClaveNueva(p1, p2) {
  const r = reglasClave(p1, p2);
  if (!r.largo) return 'La contraseña debe tener al menos 8 caracteres.';
  if (!r.mayus) return 'La contraseña debe tener al menos una letra mayúscula.';
  if (!r.especial) return 'La contraseña debe tener al menos un carácter especial (. $ # @ ! % & *).';
  if (!r.igual) return 'Las contraseñas no coinciden.';
  return '';
}

function togglePassField(inputId, btn) {
  const input = document.getElementById(inputId);
  if (!input) return;
  const mostrar = input.type === 'password';
  input.type = mostrar ? 'text' : 'password';
  btn.querySelector('.fv-eye-show')?.classList.toggle('hidden', mostrar);
  btn.querySelector('.fv-eye-hide')?.classList.toggle('hidden', !mostrar);
  btn.setAttribute('aria-pressed', String(mostrar));
  input.focus();
}

function reiniciarCamposClave(pref) {
  document.querySelectorAll(`#${pref}-new-pass, #${pref}-confirm-pass`).forEach(i => { i.type = 'password'; });
  document.querySelectorAll(`#${pref}-new-pass + .fv-eye, #${pref}-confirm-pass + .fv-eye`).forEach(b => {
    b.querySelector('.fv-eye-show')?.classList.remove('hidden');
    b.querySelector('.fv-eye-hide')?.classList.add('hidden');
    b.setAttribute('aria-pressed', 'false');
  });
  actualizarReglasClave(pref);
}

async function cancelarCambioClave() {
  closeModal('force-pass-modal');
  stopSessionTracking();
  await sb.auth.signOut();
  currentUserProfile = null;
  await checkSession();
  document.getElementById('login-password').value = '';
}

function openForcePassModal() {
  document.getElementById('force-pass-form')?.reset();
  reiniciarCamposClave('force');
  document.getElementById('force-pass-error')?.classList.add('hidden');
  openModal('force-pass-modal');
  setTimeout(() => document.getElementById('force-new-pass')?.focus(), 50);
}

document.getElementById('force-pass-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const p1 = document.getElementById('force-new-pass').value;
  const p2 = document.getElementById('force-confirm-pass').value;
  const errEl = document.getElementById('force-pass-error');
  const btn = document.getElementById('force-pass-btn');
  const mostrarError = msg => { errEl.textContent = msg; errEl.classList.remove('hidden'); };
  errEl.classList.add('hidden');

  const problema = validarClaveNueva(p1, p2);
  if (problema) return mostrarError(problema);

  btn.disabled = true;
  try {
    const { error } = await sb.auth.updateUser({ password: p1 });
    if (error) {
      const igual = /different from the old|should be different/i.test(error.message || '');
      return mostrarError(igual ? 'La nueva contraseña debe ser distinta a la clave temporal.'
                                : 'No se pudo guardar la contraseña: ' + error.message);
    }
    const { error: rpcErr } = await sb.rpc('marcar_clave_cambiada');
    if (rpcErr) return mostrarError('La contraseña se guardó, pero no se pudo completar el cambio: ' + rpcErr.message);

    closeModal('force-pass-modal');
    stopSessionTracking();
    detenerTiempoReal();
    await sb.auth.signOut();
    currentUserProfile = null;
    await checkSession();
    document.getElementById('login-password').value = '';
    const ok = document.getElementById('login-ok');
    if (ok) { ok.textContent = 'Contraseña actualizada. Ingresa con tu nueva contraseña.'; ok.classList.remove('hidden'); }
    document.getElementById('login-password')?.focus();
  } finally {
    btn.disabled = false;
  }
});

function openEditUserModal(profileId) {
  const user = usersCache.find(u => u.id === profileId);
  if (!user) return;
  document.getElementById('edit-user-profile-id').value = user.id;
  document.getElementById('edit-user-auth-id').value = user.user_id || '';
  document.getElementById('edit-user-email').value = user.email;
  document.getElementById('edit-user-nombre').value = user.primer_nombre;
  document.getElementById('edit-user-apellido').value = user.apellido;
  document.getElementById('edit-user-rol').value = user.rol;
  const negSel = document.getElementById('edit-user-negocio');
  if (negSel) negSel.value = user.modulo_negocio ? 'si' : 'no';
  document.getElementById('edit-user-newpass').value = '';
  openModal('edit-user-modal');
}

document.getElementById('edit-user-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const profileId = document.getElementById('edit-user-profile-id').value;
  const targetUserId = document.getElementById('edit-user-auth-id').value;
  const primer_nombre = document.getElementById('edit-user-nombre').value.trim();
  const apellido = document.getElementById('edit-user-apellido').value.trim();
  const rol = document.getElementById('edit-user-rol').value;
  const newPass = document.getElementById('edit-user-newpass').value.trim();

  const negocioSel = document.getElementById('edit-user-negocio')?.value;
  const cambios = { primer_nombre, apellido, rol };
  const userAntes = usersCache.find(u => u.id === profileId);
  // Solo se envía si existe la columna (script 20) o si se quiere activar
  if (negocioSel && ('modulo_negocio' in (userAntes || {}) || negocioSel === 'si')) cambios.modulo_negocio = negocioSel === 'si';
  const { error } = await sb.from('perfiles').update(cambios).eq('id', profileId);
  if (error) {
    const falta = /modulo_negocio/i.test(error.message || '');
    showNotifyModal(falta ? 'Falta preparar la base de datos para el permiso Mi negocio (script 20).' : 'Error al actualizar perfil: ' + error.message, 'Error', 'error');
    return;
  }

  if (newPass) {
    const { error: passErr } = await sb.rpc('admin_reset_user_password', {
      target_user_id: targetUserId,
      new_password: newPass
    });
    if (passErr) {
      showNotifyModal('Perfil actualizado, pero falló el restablecimiento de clave: ' + passErr.message, 'Advertencia', 'error');
      return;
    }
  }

  closeModal('edit-user-modal');
  loadUsersList();
  showNotifyModal(newPass
    ? `Se editó el usuario correctamente. Clave temporal: ${newPass} (deberá cambiarla al ingresar).`
    : 'Se editó el usuario correctamente.', 'Usuario Actualizado');
});

document.getElementById('change-pass-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const p1 = document.getElementById('my-new-pass').value;
  const p2 = document.getElementById('my-confirm-pass').value;
  const problema = validarClaveNueva(p1, p2);
  if (problema) {
    showNotifyModal(problema, 'Validación', 'error');
    return;
  }
  const { error } = await sb.auth.updateUser({ password: p1 });
  if (error) {
    showNotifyModal('Error al cambiar contraseña: ' + error.message, 'Error', 'error');
    return;
  }
  e.target.reset();
  reiniciarCamposClave('my');
  closeModal('change-pass-modal');
  showNotifyModal('Tu contraseña se ha actualizado correctamente.', 'Contraseña Actualizada');
});

// ============================================================================
// AUDITORÍA DE CONECTIVIDAD Y FRECUENCIA DE USO
// ============================================================================
let currentAuditSessionId = null;
let heartbeatInterval = null;

async function startSessionTracking() {
  if (!currentUserProfile || currentUserProfile.rol === 'Superadmin') return;

  const { data, error } = await sb
    .from('auditoria_sesiones')
    .insert([{
      user_id: currentUserProfile.user_id,
      usuario_nombre: getActiveUserName(),
      email: currentUserProfile.email
    }])
    .select('id, inicio_sesion')
    .single();

  if (error || !data) return;
  currentAuditSessionId = data.id;
  const startTime = new Date(data.inicio_sesion).getTime();

  if (heartbeatInterval) clearInterval(heartbeatInterval);
  heartbeatInterval = setInterval(async () => {
    if (!currentAuditSessionId) return;
    const now = new Date();
    const elapsedSec = Math.max(1, Math.round((now.getTime() - startTime) / 1000));
    await sb.from('auditoria_sesiones').update({
      ultima_actividad: now.toISOString(),
      duracion_segundos: elapsedSec
    }).eq('id', currentAuditSessionId);
  }, 30000);
}

function stopSessionTracking() {
  if (heartbeatInterval) clearInterval(heartbeatInterval);
  heartbeatInterval = null;
  currentAuditSessionId = null;
}

function formatDuration(seconds) {
  const s = Number(seconds) || 0;
  if (s < 60) return `${s} seg`;
  const mins = Math.floor(s / 60);
  if (mins < 60) return `${mins} min ${s % 60}s`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

async function loadAuditMetrics() {
  const { data, error } = await sb
    .from('auditoria_sesiones')
    .select('*')
    .order('inicio_sesion', { ascending: false })
    .limit(100);

  if (error) return;
  const logs = data || [];

  const porUsuario = {};
  logs.forEach(l => {
    if (!porUsuario[l.email]) {
      porUsuario[l.email] = {
        nombre: l.usuario_nombre,
        email: l.email,
        ingresos: 0,
        segundosTotales: 0,
        ultimoAcceso: l.inicio_sesion
      };
    }
    porUsuario[l.email].ingresos += 1;
    porUsuario[l.email].segundosTotales += Number(l.duracion_segundos) || 0;
  });

  const resumenArr = Object.values(porUsuario).sort((a, b) => b.ingresos - a.ingresos);
  const cardsEl = document.getElementById('audit-summary-cards');
  if (cardsEl) {
    cardsEl.innerHTML = resumenArr.length
      ? resumenArr.map((u, idx) => `
          <div class="p-3 rounded-xl bg-slate-800/60 border border-slate-700/60 space-y-1">
            <div class="flex items-center justify-between">
              <p class="text-sm font-semibold text-white">${u.nombre}</p>
              ${idx === 0 ? '<span class="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">Mayor uso</span>' : ''}
            </div>
            <p class="text-[11px] text-slate-400">${u.email}</p>
            <div class="pt-1.5 flex justify-between text-xs border-t border-slate-700/50">
              <span class="text-slate-300">Ingresos: <strong class="text-emerald-400">${u.ingresos}</strong></span>
              <span class="text-slate-300">Tiempo: <strong class="text-blue-400">${formatDuration(u.segundosTotales)}</strong></span>
            </div>
          </div>
        `).join('')
      : '<p class="text-xs text-slate-400 col-span-full">Aún no hay sesiones registradas de usuarios operativos.</p>';
  }

  const tbody = document.getElementById('audit-logs-tbody');
  if (tbody) {
    tbody.innerHTML = logs.slice(0, 20).map(l => {
      const ini = new Date(l.inicio_sesion).toLocaleString(FV_LOCALE, { dateStyle: 'short', timeStyle: 'short' });
      const ult = new Date(l.ultima_actividad).toLocaleTimeString(FV_LOCALE, { timeStyle: 'short' });
      return `
        <tr>
          <td class="py-2 pr-3 font-medium text-white">${l.usuario_nombre}</td>
          <td class="py-2 pr-3 text-slate-300">${ini}</td>
          <td class="py-2 pr-3 text-slate-400">${ult}</td>
          <td class="py-2 text-right font-medium text-emerald-400">${formatDuration(l.duracion_segundos)}</td>
        </tr>
      `;
    }).join('');
  }
}

// ============================================================================
// MÓDULO: MÉTRICAS RÁPIDAS, PRÓXIMOS PAGOS, TEMA CLARO/OSCURO Y MODO DISCRETO
// ============================================================================
let prevMonthTotals = { ingresos: 0, egresos: 0, ym: '' };
let chartCuentasInstance = null;
let chartDiasInstance = null;

const MESES_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function moneyH(n) {
  return `<span class="fv-amount">${money(n)}</span>`;
}

function prevYM(ym) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

async function loadPrevMonthTotals(mes) {
  const ym = prevYM(mes);
  const { data } = await sb.from('transacciones').select('tipo, monto').eq('mes_fiscal', ym);
  prevMonthTotals = (data || []).reduce((acc, tx) => {
    const m = Number(tx.monto) || 0;
    if (tx.tipo === 'Ingreso') acc.ingresos += m;
    if (tx.tipo === 'Egreso') acc.egresos += m;
    return acc;
  }, { ingresos: 0, egresos: 0, ym });
}

// Para egresos, subir es malo (rojo); para ingresos, subir es bueno (verde).
function comparacionHtml(actual, anterior, subirEsBueno) {
  const idxMes = Number(prevMonthTotals.ym.slice(5, 7)) - 1;
  const nombreMes = idxMes >= 0 ? new Date(2000, idxMes, 1).toLocaleDateString(FV_LOCALE, { month: 'long' }) : t('mes anterior');
  if (!anterior) return `<span class="text-slate-500">Sin datos de ${nombreMes}</span>`;
  const cambio = ((actual - anterior) / anterior) * 100;
  if (Math.abs(cambio) < 0.5) return `<span class="text-slate-400">= igual que ${nombreMes}</span>`;
  const sube = cambio > 0;
  const bueno = sube === subirEsBueno;
  return `<span class="${bueno ? 'text-emerald-400' : 'text-rose-400'}">${sube ? '▲' : '▼'} ${Math.abs(cambio).toFixed(0)}%</span>
    <span class="text-slate-400">vs ${nombreMes} (<span class="fv-amount">${money(anterior)}</span>)</span>`;
}

function renderMetricas() {
  const mes = document.getElementById('month-selector').value;
  const egresosTx = monthTransactions.filter(t => t.tipo === 'Egreso');
  const ingresos = monthTransactions.filter(t => t.tipo === 'Ingreso').reduce((a, t) => a + (Number(t.monto) || 0), 0);
  const egresos = egresosTx.reduce((a, t) => a + (Number(t.monto) || 0), 0);

  const cmpIng = document.getElementById('kpi-ingresos-cmp');
  const cmpEgr = document.getElementById('kpi-egresos-cmp');
  if (cmpIng) cmpIng.innerHTML = comparacionHtml(ingresos, prevMonthTotals.ingresos, true);
  if (cmpEgr) cmpEgr.innerHTML = comparacionHtml(egresos, prevMonthTotals.egresos, false);

  // Ritmo de gasto
  const hoyISO = getLocalTodayISO();
  const esMesActual = mes === hoyISO.slice(0, 7);
  const [y, m] = mes.split('-').map(Number);
  const diasDelMes = new Date(y, m, 0).getDate();
  const diasTranscurridos = esMesActual ? Number(hoyISO.slice(8, 10)) : diasDelMes;

  const hoy = new Date(hoyISO + 'T00:00:00');
  const lunes = new Date(hoy);
  lunes.setDate(hoy.getDate() - ((hoy.getDay() + 6) % 7));
  const lunesISO = toISO(lunes);

  const gastoHoy = egresosTx.filter(t => t.fecha === hoyISO).reduce((a, t) => a + Number(t.monto), 0);
  const gastoSemana = egresosTx.filter(t => t.fecha >= lunesISO && t.fecha <= hoyISO).reduce((a, t) => a + Number(t.monto), 0);
  const promDiario = diasTranscurridos ? egresos / diasTranscurridos : 0;

  const setTxt = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };
  setTxt('ritmo-hoy', esMesActual ? moneyH(gastoHoy) : '—');
  setTxt('ritmo-semana', esMesActual ? moneyH(gastoSemana) : '—');
  setTxt('ritmo-semana-sub', esMesActual ? `Desde el lunes ${lunes.getDate()}` : 'Solo en el mes actual');
  setTxt('ritmo-diario', moneyH(promDiario));
  setTxt('ritmo-diario-sub', `${diasTranscurridos} día(s) ${esMesActual ? 'transcurridos' : 'del mes'}`);
  setTxt('ritmo-semanal', moneyH(promDiario * 7));
  setTxt('ritmo-semanal-sub', esMesActual && promDiario
    ? `A este ritmo cierras el mes en ${money(promDiario * diasDelMes)}`
    : 'Promedio diario × 7');

  renderMetricasCharts(egresosTx, diasDelMes, mes);
}

function chartTextColor() {
  return document.documentElement.classList.contains('light') ? '#334155' : '#CBD5E1';
}
function chartTickColor() {
  return document.documentElement.classList.contains('light') ? '#5B6B80' : '#94A3B8';
}
function chartGridColor() {
  return document.documentElement.classList.contains('light') ? 'rgba(71,85,105,0.12)' : 'rgba(148,163,184,0.1)';
}

function renderMetricasCharts(egresosTx, diasDelMes, mes) {
  if (typeof Chart === 'undefined') return;
  const porCuenta = {};
  const colores = {};
  egresosTx.forEach(t => {
    const nombre = t.cuenta_id ? getCuentaNombre(t.cuenta_id) : (t.medio_pago || 'Sin cuenta');
    porCuenta[nombre] = (porCuenta[nombre] || 0) + Number(t.monto);
    const c = cuentasCache.find(x => x.id === t.cuenta_id);
    if (c?.color) colores[nombre] = c.color;
  });
  const paleta = ['#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#14B8A6', '#EC4899', '#64748B'];
  const labels = Object.keys(porCuenta);

  if (chartCuentasInstance) chartCuentasInstance.destroy();
  const ctxC = document.getElementById('chart-cuentas')?.getContext('2d');
  if (ctxC) {
    chartCuentasInstance = new Chart(ctxC, {
      type: 'doughnut',
      data: { labels: labels.map(l => t(l)), datasets: [{ data: labels.map(l => porCuenta[l]), backgroundColor: labels.map((l, i) => colores[l] || paleta[i % paleta.length]), borderWidth: 0 }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { color: chartTextColor(), font: { size: 10 } } } } }
    });
  }

  const porDia = Array.from({ length: diasDelMes }, () => 0);
  egresosTx.forEach(t => {
    if ((t.fecha || '').slice(0, 7) !== mes) return;
    const d = Number(t.fecha.slice(8, 10));
    if (d >= 1 && d <= diasDelMes) porDia[d - 1] += Number(t.monto);
  });
  const hoyISO = getLocalTodayISO();
  if (chartDiasInstance) chartDiasInstance.destroy();
  const ctxD = document.getElementById('chart-dias')?.getContext('2d');
  if (ctxD) {
    chartDiasInstance = new Chart(ctxD, {
      type: 'bar',
      data: {
        labels: porDia.map((_, i) => String(i + 1)),
        datasets: [{
          label: t('Gasto (S/)'),
          data: porDia,
          backgroundColor: porDia.map((_, i) => `${mes}-${String(i + 1).padStart(2, '0')}` === hoyISO ? '#10B981' : '#60A5FA'),
          borderRadius: 4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: { ticks: { color: chartTickColor(), font: { size: 9 }, maxRotation: 0, autoSkip: true }, grid: { display: false } },
          y: { ticks: { color: chartTickColor() }, grid: { color: chartGridColor() } }
        },
        plugins: { legend: { display: false } }
      }
    });
  }
}

// --- Próximos pagos (30 días desde hoy, sin importar el mes elegido) ---
async function renderProximosPagos() {
  const cont = document.getElementById('proximos-pagos-list');
  if (!cont) return;
  const hoyISO = getLocalTodayISO();
  const hoy = new Date(hoyISO + 'T00:00:00');
  const limite = new Date(hoy); limite.setDate(hoy.getDate() + 30);
  const limiteISO = toISO(limite);
  const ymActual = hoyISO.slice(0, 7);
  const ymSiguiente = toISO(new Date(hoy.getFullYear(), hoy.getMonth() + 1, 1)).slice(0, 7);

  // Recurrentes ya pagados este mes y el siguiente
  const { data: pagados } = await sb.from('transacciones')
    .select('recurrente_id, mes_fiscal')
    .not('recurrente_id', 'is', null)
    .gte('mes_fiscal', ymActual);
  const pagadoSet = new Set((pagados || []).map(p => `${p.recurrente_id}|${p.mes_fiscal}`));

  const items = [];
  recurrentesCache.filter(r => r.tipo !== 'Ingreso').forEach(r => {
    [ymActual, ymSiguiente].forEach(ym => {
      const inicio = (r.fecha_vencimiento || '').slice(0, 7);
      if (inicio && ym < inicio) return;
      const fecha = projectDateToMonth(r.fecha_vencimiento, ym);
      if (!fecha || fecha > limiteISO || pagadoSet.has(`${r.id}|${ym}`)) return;
      if (ym !== ymActual && fecha < hoyISO) return;
      items.push({ fecha, nombre: r.nombre, tipo: 'Recurrente', monto: Number(r.monto_estimado) || 0 });
    });
  });
  deudasCache.filter(d => d.estado !== 'Pagada' && d.fecha_vencimiento && d.fecha_vencimiento <= limiteISO).forEach(d => {
    items.push({ fecha: d.fecha_vencimiento, nombre: d.nombre, tipo: 'Cuota', monto: Number(d.monto_mensual) || 0 });
  });
  cuentasCache.filter(c => c.activa && c.tipo === 'Crédito').forEach(c => {
    const est = cuentasEstado[c.id];
    if (est?.ciclo?.pago && est.porPagar > 0 && est.ciclo.pago <= limiteISO) {
      items.push({ fecha: est.ciclo.pago, nombre: c.nombre, tipo: 'Tarjeta', monto: fvASoles(est.porPagar, c) });
    }
  });

  items.sort((a, b) => a.fecha.localeCompare(b.fecha));
  const total = items.reduce((a, i) => a + i.monto, 0);
  const totalEl = document.getElementById('proximos-pagos-total');
  if (totalEl) totalEl.innerHTML = items.length ? `30 días: ${moneyH(total)}` : '';

  const badge = { Recurrente: 'bg-blue-500/20 text-blue-300', Cuota: 'bg-amber-500/20 text-amber-300', Tarjeta: 'bg-violet-500/20 text-violet-300' };
  cont.innerHTML = items.length ? items.slice(0, 8).map(i => {
    const dias = diasHasta(i.fecha);
    const cuando = dias < 0 ? `<span class="text-rose-400">Vencido</span>` : dias === 0 ? 'Hoy' : dias === 1 ? 'Mañana' : formatFechaCorta(i.fecha);
    return `
      <div class="flex items-center justify-between gap-3 py-2">
        <div class="flex items-center gap-3 min-w-0">
          <span class="text-[11px] text-slate-400 w-14 shrink-0">${cuando}</span>
          <span class="text-sm text-white truncate">${escapeHtml(i.nombre)}</span>
          <span class="text-[10px] px-1.5 py-0.5 rounded-full ${badge[i.tipo]} shrink-0">${i.tipo}</span>
        </div>
        <span class="text-sm font-semibold text-white shrink-0">${moneyH(i.monto)}</span>
      </div>`;
  }).join('') + (items.length > 8 ? `<p class="text-[11px] text-slate-400 pt-1">y ${items.length - 8} más</p>` : '')
    : '<p class="text-xs text-slate-400 py-3 text-center">No tienes pagos en los próximos 30 días.</p>';
}

// --- Tema claro / oscuro ---
function applyTheme(theme) {
  const root = document.documentElement;
  root.classList.toggle('light', theme === 'light');
  root.classList.toggle('dark', theme !== 'light');
  const btn = document.getElementById('theme-toggle-btn');
  if (btn) {
    btn.innerHTML = fvIcon(theme === 'light' ? 'moon' : 'sun');
    btn.title = theme === 'light' ? 'Cambiar a modo oscuro' : 'Cambiar a modo claro';
  }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#F4F7FB' : '#0F172A');
}

// Preferencia: 'light', 'dark' o 'auto' (sin guardar = sigue al sistema del celular o navegador).
function getThemePref() {
  const p = localStorage.getItem('fv-theme');
  return p === 'light' || p === 'dark' ? p : 'auto';
}

const fvMediaOscuro = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

function temaEfectivo() {
  const p = getThemePref();
  if (p !== 'auto') return p;
  return fvMediaOscuro && fvMediaOscuro.matches ? 'dark' : 'light';
}

function aplicarTemaYRedibujar() {
  applyTheme(temaEfectivo());
  const sel = document.getElementById('pref-tema');
  if (sel) sel.value = getThemePref();
  // Los gráficos guardan sus colores al dibujarse: se redibujan con el nuevo tema.
  if (document.getElementById('app-screen') && !document.getElementById('app-screen').classList.contains('hidden')) {
    renderResumenCharts();
    renderMetricas();
  }
}

function setThemePref(pref) {
  if (pref === 'light' || pref === 'dark') localStorage.setItem('fv-theme', pref);
  else localStorage.removeItem('fv-theme');
  aplicarTemaYRedibujar();
}

// El botón 🌙/☀️ fija el tema contrario al actual (deja de seguir al sistema).
function toggleTheme() {
  setThemePref(document.documentElement.classList.contains('light') ? 'dark' : 'light');
}

// Si el sistema cambia (p. ej. el celular pasa a modo oscuro de noche) y el tema es automático, se aplica al instante.
fvMediaOscuro?.addEventListener?.('change', () => {
  if (getThemePref() === 'auto') aplicarTemaYRedibujar();
});

// --- Modo discreto: ocultar montos ---
function applyHideAmounts(hide) {
  document.documentElement.classList.toggle('fv-hide-amounts', hide);
  const btn = document.getElementById('hide-amounts-btn');
  if (btn) {
    btn.innerHTML = fvIcon(hide ? 'eye-off' : 'eye');
    btn.title = hide ? 'Mostrar montos' : 'Ocultar montos';
  }
}

function toggleHideAmounts() {
  const hide = !document.documentElement.classList.contains('fv-hide-amounts');
  localStorage.setItem('fv-hide-amounts', hide ? '1' : '0');
  applyHideAmounts(hide);
}

applyTheme(temaEfectivo());
if (document.getElementById('pref-tema')) document.getElementById('pref-tema').value = getThemePref();
applyHideAmounts(localStorage.getItem('fv-hide-amounts') === '1');

// ============================================================================
// AVISO SIN CONEXIÓN
// ============================================================================
function actualizarAvisoConexion() {
  let aviso = document.getElementById('fv-offline');
  if (navigator.onLine) { aviso?.remove(); return; }
  if (aviso) return;
  aviso = document.createElement('div');
  aviso.id = 'fv-offline';
  aviso.setAttribute('role', 'status');
  aviso.className = 'fixed bottom-3 left-1/2 -translate-x-1/2 z-[9998] px-4 py-2 rounded-full text-xs font-medium shadow-lg bg-amber-500 text-slate-900';
  aviso.textContent = 'Sin conexión: puedes ver la app, pero los cambios no se guardarán hasta que vuelva internet.';
  document.body.appendChild(aviso);
}
window.addEventListener('online', () => { actualizarAvisoConexion(); if (typeof checkSession === 'function') checkSession(); });
window.addEventListener('offline', actualizarAvisoConexion);
document.addEventListener('DOMContentLoaded', actualizarAvisoConexion);

// ============================================================================
// MÓDULO: CALENDARIO DE GASTOS
// ============================================================================
let calDiaSeleccionado = null;

// Pagos programados del mes (recurrentes sin pagar, cuotas de deudas y pago de tarjetas)
function calPagosProgramados(ym) {
  const items = [];
  const pagados = new Set(monthTransactions.filter(t => t.recurrente_id).map(t => t.recurrente_id));
  recurrentesCache.filter(r => r.tipo !== 'Ingreso').forEach(r => {
    const inicio = (r.fecha_vencimiento || '').slice(0, 7);
    if (!inicio || ym < inicio || pagados.has(r.id)) return;
    const fecha = projectDateToMonth(r.fecha_vencimiento, ym);
    if (fecha) items.push({ fecha, nombre: r.nombre, tipo: 'Recurrente', monto: Number(r.monto_estimado) || 0 });
  });
  deudasCache.filter(d => d.estado !== 'Pagada' && (d.fecha_vencimiento || '').slice(0, 7) === ym).forEach(d => {
    items.push({ fecha: d.fecha_vencimiento, nombre: d.nombre, tipo: 'Cuota', monto: Number(d.monto_mensual) || 0 });
  });
  cuentasCache.filter(c => c.activa && c.tipo === 'Crédito').forEach(c => {
    const est = cuentasEstado[c.id];
    if (est?.ciclo?.pago && est.porPagar > 0 && est.ciclo.pago.slice(0, 7) === ym) {
      items.push({ fecha: est.ciclo.pago, nombre: c.nombre, tipo: 'Tarjeta', monto: fvASoles(est.porPagar, c) });
    }
  });
  return items;
}

function renderCalendario() {
  const grid = document.getElementById('cal-grid');
  if (!grid) return;
  const ym = document.getElementById('month-selector')?.value;
  if (!ym) return;
  const [y, m] = ym.split('-').map(Number);
  const diasMes = new Date(y, m, 0).getDate();
  const offset = (new Date(y, m - 1, 1).getDay() + 6) % 7; // lunes = 0
  const hoyISO = getLocalTodayISO();

  // Totales por día
  const porDia = {};
  for (let d = 1; d <= diasMes; d++) porDia[d] = { egreso: 0, ingreso: 0, movs: [], pagos: [] };
  monthTransactions.forEach(tx => {
    const d = Number((tx.fecha || '').slice(8, 10));
    if (!porDia[d] || (tx.fecha || '').slice(0, 7) !== ym) return;
    const monto = Number(tx.monto) || 0;
    if (tx.tipo === 'Egreso') porDia[d].egreso += monto;
    if (tx.tipo === 'Ingreso') porDia[d].ingreso += monto;
    porDia[d].movs.push(tx);
  });
  calPagosProgramados(ym).forEach(p => {
    const d = Number(p.fecha.slice(8, 10));
    if (porDia[d]) porDia[d].pagos.push(p);
  });

  // Encabezado de días (lunes a domingo, en el idioma elegido)
  const semana = document.getElementById('cal-semana');
  if (semana) {
    semana.innerHTML = Array.from({ length: 7 }, (_, i) => {
      const nombre = new Date(2024, 0, 1 + i).toLocaleDateString(FV_LOCALE, { weekday: 'short' }).replace('.', '');
      return `<div class="text-center text-[10px] sm:text-[11px] font-medium text-slate-400 uppercase">${escapeHtml(nombre)}</div>`;
    }).join('');
  }

  const maxEgreso = Math.max(0, ...Object.values(porDia).map(x => x.egreso));
  if (!calDiaSeleccionado || calDiaSeleccionado.slice(0, 7) !== ym) {
    calDiaSeleccionado = hoyISO.slice(0, 7) === ym ? hoyISO : `${ym}-01`;
  }

  let html = '';
  for (let i = 0; i < offset; i++) html += '<div></div>';
  for (let d = 1; d <= diasMes; d++) {
    const iso = `${ym}-${String(d).padStart(2, '0')}`;
    const info = porDia[d];
    const ratio = maxEgreso > 0 ? info.egreso / maxEgreso : 0;
    const fondo = info.egreso > 0 ? `background:rgba(244,63,94,${(0.08 + 0.32 * ratio).toFixed(2)})` : '';
    const esHoy = iso === hoyISO;
    const sel = iso === calDiaSeleccionado;
    const marcas = (info.pagos.length ? '<span class="w-1.5 h-1.5 rounded-full bg-violet-400"></span>' : '') +
                   (info.ingreso > 0 ? '<span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>' : '');
    html += `
      <button type="button" onclick="calSeleccionarDia('${iso}')" style="${fondo}"
        class="cal-dia relative min-h-[52px] sm:min-h-[68px] rounded-lg border ${sel ? 'border-blue-500 ring-1 ring-blue-500' : 'border-slate-700/60'} p-1 sm:p-1.5 text-left flex flex-col justify-between hover:border-blue-400 transition">
        <span class="text-[11px] sm:text-xs font-semibold ${esHoy ? 'text-blue-400' : 'text-white'}">${d}${esHoy ? ' •' : ''}</span>
        <span class="hidden sm:block text-[10px] font-semibold text-rose-400 truncate">${info.egreso > 0 ? moneyH(info.egreso) : ''}</span>
        <span class="flex gap-1 h-1.5">${marcas}</span>
      </button>`;
  }
  grid.innerHTML = html;

  // Indicadores del mes
  const dias = Object.entries(porDia);
  const totalEgreso = dias.reduce((a, [, x]) => a + x.egreso, 0);
  const diasConGasto = dias.filter(([, x]) => x.egreso > 0);
  const top = diasConGasto.sort((a, b) => b[1].egreso - a[1].egreso)[0];
  const ultimoDiaContado = hoyISO.slice(0, 7) === ym ? Number(hoyISO.slice(8, 10)) : (ym < hoyISO.slice(0, 7) ? diasMes : 0);
  const diasSinGasto = dias.filter(([d, x]) => Number(d) <= ultimoDiaContado && x.egreso === 0).length;
  const pendientes = calPagosProgramados(ym);
  const totalPend = pendientes.reduce((a, p) => a + p.monto, 0);
  const kpi = (titulo, valor, sub = '') => `
    <div class="fv-card p-3 sm:p-4">
      <p class="text-[11px] text-slate-400">${titulo}</p>
      <p class="text-base sm:text-lg font-bold text-white mt-0.5">${valor}</p>
      ${sub ? `<p class="text-[11px] text-slate-400 mt-0.5">${sub}</p>` : ''}
    </div>`;
  const kpis = document.getElementById('cal-kpis');
  if (kpis) kpis.innerHTML =
    kpi('Gastado en el mes', moneyH(totalEgreso), `${diasConGasto.length} día(s) con gastos`) +
    kpi('Día de más gasto', top ? formatFechaCorta(`${ym}-${String(top[0]).padStart(2, '0')}`) : '—', top ? moneyH(top[1].egreso) : '') +
    kpi('Días sin gastar', String(diasSinGasto), ultimoDiaContado ? `de ${ultimoDiaContado} día(s)` : '') +
    kpi('Pagos programados', moneyH(totalPend), `${pendientes.length} pago(s) en el mes`);

  renderCalendarioDia(porDia);
}

function calSeleccionarDia(iso) {
  calDiaSeleccionado = iso;
  renderCalendario();
}

function renderCalendarioDia(porDia) {
  const iso = calDiaSeleccionado;
  const info = porDia[Number(iso.slice(8, 10))] || { egreso: 0, ingreso: 0, movs: [], pagos: [] };
  const titulo = document.getElementById('cal-dia-titulo');
  const total = document.getElementById('cal-dia-total');
  const lista = document.getElementById('cal-dia-lista');
  if (titulo) {
    const f = new Date(iso + 'T00:00:00').toLocaleDateString(FV_LOCALE, { weekday: 'long', day: 'numeric', month: 'long' });
    titulo.textContent = f.charAt(0).toUpperCase() + f.slice(1);
    titulo.setAttribute('data-no-i18n', '');
  }
  if (total) {
    const partes = [];
    if (info.egreso > 0) partes.push(`Gastos: ${moneyH(info.egreso)}`);
    if (info.ingreso > 0) partes.push(`Ingresos: ${moneyH(info.ingreso)}`);
    total.innerHTML = partes.join(' · ');
  }
  if (!lista) return;
  const hoyISO = getLocalTodayISO();
  const filasMov = info.movs.map(tx => {
    const signo = tx.tipo === 'Ingreso' ? '+' : tx.tipo === 'Egreso' ? '-' : '⇄';
    const color = tx.tipo === 'Ingreso' ? 'text-emerald-400' : tx.tipo === 'Egreso' ? 'text-rose-400' : 'text-violet-300';
    return `
      <div class="flex items-center justify-between gap-3 py-2">
        <div class="min-w-0">
          <p class="text-sm text-white truncate">${escapeHtml(tx.categoria)}</p>
          <p class="text-[11px] text-slate-400 truncate">${escapeHtml(describeCuentaTx(tx))}${tx.nota ? ' · ' + escapeHtml(tx.nota) : ''}</p>
        </div>
        <span class="text-sm font-semibold ${color} shrink-0 whitespace-nowrap">${signo} ${moneyH(tx.monto)}</span>
      </div>`;
  });
  const badge = { Recurrente: 'bg-blue-500/20 text-blue-300', Cuota: 'bg-amber-500/20 text-amber-300', Tarjeta: 'bg-violet-500/20 text-violet-300' };
  const filasPago = info.pagos.map(p => `
      <div class="flex items-center justify-between gap-3 py-2">
        <div class="min-w-0 flex items-center gap-2">
          <span class="text-sm text-white truncate">${escapeHtml(p.nombre)}</span>
          <span class="text-[10px] px-1.5 py-0.5 rounded-full ${badge[p.tipo]} shrink-0">${p.tipo}</span>
          ${p.fecha < hoyISO ? '<span class="text-[10px] text-rose-400 shrink-0">Vencido</span>' : ''}
        </div>
        <span class="text-sm font-semibold text-white shrink-0 whitespace-nowrap">${moneyH(p.monto)}</span>
      </div>`);
  lista.innerHTML = (filasMov.length || filasPago.length)
    ? (filasMov.join('') + (filasPago.length ? `<p class="text-[11px] font-semibold text-violet-300 pt-3 pb-1">Pagos programados</p>` + filasPago.join('') : ''))
    : '<p class="text-xs text-slate-400 py-3 text-center">Sin movimientos este día.</p>';
}

// ============================================================================
// TIEMPO REAL: lo que se registra en otro dispositivo aparece aquí al instante
// (requiere el script 11_tiempo_real.sql; sin él, la app funciona igual que antes)
// ============================================================================
let fvCanalTiempoReal = null;
let fvTiempoRealPendiente = new Set();
let fvTiempoRealTimer = null;

const FV_TABLAS_TIEMPO_REAL = ['transacciones', 'cuentas', 'conceptos_recurrentes', 'deudas_cuotas',
  'presupuestos', 'metas', 'prestamos', 'garantias'];

function iniciarTiempoReal() {
  if (fvCanalTiempoReal || !currentUserProfile?.user_id || typeof sb.channel !== 'function') return;
  const uid = currentUserProfile.user_id;
  let canal = sb.channel('fv-cambios-' + uid);
  FV_TABLAS_TIEMPO_REAL.forEach(tabla => {
    // Altas y cambios: solo los propios. Los borrados no se pueden filtrar en Supabase
    // (llega solo el id), así que se escuchan todos y se recarga lo propio.
    ['INSERT', 'UPDATE'].forEach(evento => {
      canal = canal.on('postgres_changes', { event: evento, schema: 'public', table: tabla, filter: `user_id=eq.${uid}` },
        () => programarRecargaTiempoReal(tabla));
    });
    canal = canal.on('postgres_changes', { event: 'DELETE', schema: 'public', table: tabla },
      () => programarRecargaTiempoReal(tabla));
  });
  fvCanalTiempoReal = canal.subscribe();
}

function detenerTiempoReal() {
  if (fvCanalTiempoReal) {
    try { sb.removeChannel(fvCanalTiempoReal); } catch (e) { /* sin conexión */ }
  }
  fvCanalTiempoReal = null;
  fvTiempoRealPendiente.clear();
  clearTimeout(fvTiempoRealTimer);
}

// Agrupa varios cambios seguidos en una sola recarga
function programarRecargaTiempoReal(tabla) {
  fvTiempoRealPendiente.add(tabla);
  clearTimeout(fvTiempoRealTimer);
  fvTiempoRealTimer = setTimeout(aplicarRecargaTiempoReal, 700);
}

async function aplicarRecargaTiempoReal() {
  const t = new Set(fvTiempoRealPendiente);
  fvTiempoRealPendiente.clear();
  if (!currentUserProfile || currentUserProfile.rol === 'Superadmin') return;
  const tareas = [];
  if (t.has('presupuestos')) tareas.push(loadPresupuestos());
  if (t.has('prestamos') || t.has('transacciones')) tareas.push(loadPrestamos());
  if (t.has('conceptos_recurrentes')) tareas.push(loadRecurrentes());
  if (t.has('deudas_cuotas') || t.has('transacciones')) tareas.push(loadDeudas());
  if (t.has('garantias')) tareas.push(loadGarantias());
  if (t.has('metas') || t.has('cuentas') || t.has('transacciones')) tareas.push(loadMetas());
  await Promise.all(tareas);
  // Movimientos, cuentas, resumen, métricas y calendario se recalculan juntos
  if (t.has('transacciones') || t.has('cuentas') || t.has('conceptos_recurrentes') || t.has('deudas_cuotas')) {
    await loadMonthTransactions();
    renderProximosPagos();
    renderCalendario();
  }
}

// ============================================================================
// BLOQUEO CON PIN (solo en este dispositivo)
// ============================================================================
let fvPinBuffer = '';
let fvPinIntentos = 0;
let fvOcultoDesde = null;
const FV_PIN_MAX_INTENTOS = 5;

function pinClave() {
  const uid = currentUserProfile?.user_id;
  return uid ? 'fv-pin-' + uid : null;
}

function getPinConf() {
  const k = pinClave();
  if (!k) return null;
  try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; }
}

async function hashPin(pin, sal) {
  const texto = sal + ':' + pin;
  if (window.crypto?.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  // Respaldo cuando el navegador no da crypto.subtle (p. ej. abrir por IP local sin https)
  let h = 2166136261;
  for (let i = 0; i < texto.length; i++) { h ^= texto.charCodeAt(i); h = Math.imul(h, 16777619); }
  return 'f' + (h >>> 0).toString(16);
}

function nuevaSal() {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return Array.from(a).map(b => b.toString(16).padStart(2, '0')).join('');
}

function openPinConfig() {
  const conf = getPinConf();
  document.getElementById('pin-config-form')?.reset();
  document.getElementById('pin-config-error')?.classList.add('hidden');
  document.getElementById('pin-actual-wrap')?.classList.toggle('hidden', !conf);
  document.getElementById('pin-desactivar-btn')?.classList.toggle('hidden', !conf);
  document.getElementById('pin-guardar-btn').textContent = conf ? 'Guardar' : 'Activar PIN';
  document.getElementById('pin-nuevo-label').textContent = conf ? 'Nuevo PIN (opcional)' : 'Nuevo PIN';
  document.getElementById('pin-tiempo').value = String(conf?.minutos ?? 1);
  if (window.innerWidth < 768) toggleSidebar(false);
  openModal('pin-config-modal');
}

function pinConfigError(msg) {
  const el = document.getElementById('pin-config-error');
  el.textContent = msg;
  el.classList.remove('hidden');
}

document.getElementById('pin-config-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const conf = getPinConf();
  const actual = document.getElementById('pin-actual').value.trim();
  const nuevo = document.getElementById('pin-nuevo').value.trim();
  const confirmar = document.getElementById('pin-confirmar').value.trim();
  const minutos = Number(document.getElementById('pin-tiempo').value) || 0;

  if (conf && (await hashPin(actual, conf.sal)) !== conf.hash) return pinConfigError('El PIN actual no es correcto.');
  if (!conf || nuevo || confirmar) {
    if (!/^\d{4}$/.test(nuevo)) return pinConfigError('El PIN debe tener exactamente 4 números.');
    if (nuevo !== confirmar) return pinConfigError('Los PIN no coinciden.');
  }
  let datos = conf ? { ...conf, minutos } : null;
  if (nuevo) {
    const sal = nuevaSal();
    datos = { sal, hash: await hashPin(nuevo, sal), minutos };
  }
  localStorage.setItem(pinClave(), JSON.stringify(datos));
  closeModal('pin-config-modal');
  showNotifyModal(conf ? 'Se guardaron los cambios del PIN.' : 'PIN activado. Se pedirá al abrir o volver a la app.', 'Bloqueo con PIN');
});

async function desactivarPin() {
  const conf = getPinConf();
  if (!conf) return;
  const actual = document.getElementById('pin-actual').value.trim();
  if ((await hashPin(actual, conf.sal)) !== conf.hash) return pinConfigError('Para desactivarlo, escribe tu PIN actual.');
  localStorage.removeItem(pinClave());
  closeModal('pin-config-modal');
  showNotifyModal('PIN desactivado en este dispositivo.', 'Bloqueo con PIN');
}

function mostrarBloqueoPin() {
  const lock = document.getElementById('pin-lock');
  if (!lock || !getPinConf()) return;
  fvPinBuffer = '';
  pinPintarPuntos();
  document.getElementById('pin-lock-error').textContent = '';
  const hola = document.getElementById('pin-lock-hola');
  if (hola) hola.textContent = currentUserProfile?.primer_nombre ? `👋 ${currentUserProfile.primer_nombre}` : '';
  lock.classList.remove('hidden');
  document.documentElement.classList.add('fv-bloqueado');
}

function ocultarBloqueoPin() {
  document.getElementById('pin-lock')?.classList.add('hidden');
  document.documentElement.classList.remove('fv-bloqueado');
  fvPinBuffer = '';
}

function pinBloqueado() {
  return !document.getElementById('pin-lock')?.classList.contains('hidden');
}

function pinPintarPuntos() {
  document.querySelectorAll('#pin-dots .fv-pin-dot').forEach((d, i) => d.classList.toggle('lleno', i < fvPinBuffer.length));
}

function pinTecla(n) {
  if (fvPinBuffer.length >= 4) return;
  fvPinBuffer += n;
  pinPintarPuntos();
  if (fvPinBuffer.length === 4) setTimeout(pinVerificar, 120);
}

function pinBorrar() {
  fvPinBuffer = fvPinBuffer.slice(0, -1);
  pinPintarPuntos();
}

async function pinVerificar() {
  const conf = getPinConf();
  if (!conf) return ocultarBloqueoPin();
  const ok = (await hashPin(fvPinBuffer, conf.sal)) === conf.hash;
  if (ok) {
    fvPinIntentos = 0;
    ocultarBloqueoPin();
    return;
  }
  fvPinIntentos++;
  fvPinBuffer = '';
  pinPintarPuntos();
  const dots = document.getElementById('pin-dots');
  dots?.classList.remove('fv-shake'); void dots?.offsetWidth; dots?.classList.add('fv-shake');
  const quedan = FV_PIN_MAX_INTENTOS - fvPinIntentos;
  if (quedan <= 0) {
    fvPinIntentos = 0;
    await olvidePin(true);
    return;
  }
  document.getElementById('pin-lock-error').textContent = `PIN incorrecto. Te quedan ${quedan} intento(s).`;
}

// Cierra la sesión para entrar con contraseña. Por olvido se borra el PIN; por intentos se conserva.
async function olvidePin(porIntentos = false) {
  if (!porIntentos) { const k = pinClave(); if (k) localStorage.removeItem(k); }
  ocultarBloqueoPin();
  await logout();
  const err = document.getElementById('login-error');
  if (err) {
    err.textContent = porIntentos
      ? 'Demasiados intentos con el PIN. Ingresa con tu contraseña.'
      : 'Ingresa con tu contraseña. Luego puedes crear un PIN nuevo desde tu menú.';
    err.classList.remove('hidden');
  }
}

// Teclado físico en la pantalla de bloqueo
document.addEventListener('keydown', (e) => {
  if (!pinBloqueado()) return;
  if (/^\d$/.test(e.key)) { e.preventDefault(); pinTecla(e.key); }
  else if (e.key === 'Backspace') { e.preventDefault(); pinBorrar(); }
});

// Bloquear al volver a la app después del tiempo elegido
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { fvOcultoDesde = Date.now(); return; }
  const conf = getPinConf();
  if (!conf || !fvOcultoDesde || document.getElementById('app-screen')?.classList.contains('hidden')) return;
  const minutos = Number(conf.minutos) || 0;
  if (Date.now() - fvOcultoDesde >= minutos * 60000) mostrarBloqueoPin();
  fvOcultoDesde = null;
});

// ============================================================================
// MANTENIMIENTO DE CATEGORÍAS (SUPERADMIN)
// ============================================================================
let catEdicion = null; // { modo: 'categoria' | 'clasificacion', tipo, clasificacion, categoria }

function catEsProtegida(clasificacion, categoria = null) {
  return categoria
    ? CATALOGO_PROTEGIDO.categorias.includes(categoria)
    : CATALOGO_PROTEGIDO.clasificaciones.includes(clasificacion);
}

function catClasificacionesDe(tipo) {
  const vistas = [];
  catalogoFilas.filter(f => f.tipo === tipo).forEach(f => { if (!vistas.includes(f.clasificacion)) vistas.push(f.clasificacion); });
  return vistas;
}

async function loadCatalogoAdmin() {
  await loadCatalogo();
  const aviso = document.getElementById('cat-aviso');
  if (aviso) {
    aviso.classList.toggle('hidden', catalogoDisponible);
    aviso.textContent = catalogoDisponible ? '' :
      'Falta crear la tabla del catálogo: corre el script supabase/migrations/14_catalogo_categorias.sql en el SQL Editor de Supabase. Mientras tanto la app usa la lista que trae el código.';
  }
  renderCatalogoAdmin();
}

function onCatClasifChange() {
  const nueva = document.getElementById('cat-clasif').value === '__nueva__';
  document.getElementById('cat-clasif-nueva-wrap').classList.toggle('hidden', !nueva);
  document.getElementById('cat-clasif-nueva').required = nueva;
}

function renderCatalogoAdmin() {
  const lista = document.getElementById('cat-lista');
  if (!lista) return;
  const tipo = document.getElementById('cat-tipo').value;
  const verOcultas = document.getElementById('cat-ver-ocultas').checked;
  const clasifs = catClasificacionesDe(tipo);

  const sel = document.getElementById('cat-clasif');
  const previa = sel.value;
  sel.innerHTML = clasifs.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')
    + '<option value="__nueva__">➕ Nueva clasificación…</option>';
  if (previa && [...sel.options].some(o => o.value === previa)) sel.value = previa;
  onCatClasifChange();

  if (!catalogoDisponible) {
    lista.innerHTML = '<p class="text-xs text-slate-400 py-4 text-center">El catálogo todavía no está en la base de datos.</p>';
    return;
  }
  if (!clasifs.length) {
    lista.innerHTML = '<p class="text-xs text-slate-400 py-4 text-center">No hay categorías para este tipo. Agrega la primera.</p>';
    return;
  }

  const btn = (accion, titulo, icono, extra = '') =>
    `<button type="button" ${accion} title="${titulo}" class="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs ${extra}">${icono}</button>`;
  const arg = v => escapeHtml(JSON.stringify(v));

  lista.innerHTML = clasifs.map(clas => {
    const filas = catalogoFilas.filter(f => f.tipo === tipo && f.clasificacion === clas && (verOcultas || f.activo));
    const todasOcultas = catalogoFilas.filter(f => f.tipo === tipo && f.clasificacion === clas).every(f => !f.activo);
    if (!filas.length) return '';
    const protegida = catEsProtegida(clas);
    return `
      <div class="p-3 rounded-xl bg-slate-800/60 border border-slate-700/60 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <p class="text-sm font-semibold text-white">${protegida ? '🔒 ' : ''}${escapeHtml(clas)}${todasOcultas ? ' <span class="text-[10px] px-2 py-0.5 rounded-full bg-slate-700 text-slate-300">Oculta</span>' : ''}</p>
          <div class="flex items-center gap-1.5">
            ${protegida ? '' : btn(`onclick='abrirEdicionClasificacion(${arg(clas)})'`, 'Renombrar clasificación', fvIcon('edit'))}
            ${protegida ? '' : btn(`onclick='eliminarClasificacion(${arg(clas)})'`, 'Eliminar clasificación', fvIcon('trash'))}
          </div>
        </div>
        <div class="divide-y divide-slate-800/80">
          ${filas.map(f => {
            const prot = catEsProtegida(clas, f.categoria);
            return `
            <div class="py-1.5 flex items-center justify-between gap-2">
              <span class="text-xs ${f.activo ? 'text-slate-200' : 'text-slate-500'} truncate"${f.activo ? '' : ' style="text-decoration:line-through"'}>${prot ? '🔒 ' : ''}${escapeHtml(f.categoria)}</span>
              <div class="flex items-center gap-1.5 shrink-0">
                ${f.activo ? '' : '<span class="text-[10px] px-2 py-0.5 rounded-full bg-slate-700 text-slate-300">Oculta</span>'}
                ${prot ? '' : btn(`onclick='abrirEdicionCategoria(${f.id})'`, 'Editar', fvIcon('edit'))}
                ${btn(`onclick='alternarCategoriaVisible(${f.id})'`, f.activo ? 'Ocultar' : 'Mostrar', f.activo ? '🙈' : '👁️')}
                ${prot ? '' : btn(`onclick='eliminarCategoria(${f.id})'`, 'Eliminar', fvIcon('trash'))}
              </div>
            </div>`;
          }).join('')}
        </div>
      </div>`;
  }).join('');
}

document.getElementById('cat-add-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!catalogoDisponible) return showNotifyModal('Primero corre el script 14_catalogo_categorias.sql en Supabase.', 'Falta el catálogo', 'error');
  const tipo = document.getElementById('cat-tipo').value;
  const selClas = document.getElementById('cat-clasif').value;
  const clasificacion = (selClas === '__nueva__' ? document.getElementById('cat-clasif-nueva').value : selClas).trim();
  const categoria = document.getElementById('cat-nombre').value.trim();
  if (!clasificacion || !categoria) return;

  const existe = catalogoFilas.find(f => f.tipo === tipo && f.clasificacion === clasificacion && f.categoria.toLowerCase() === categoria.toLowerCase());
  if (existe) {
    return showNotifyModal(existe.activo ? `"${categoria}" ya existe en ${clasificacion}.` : `"${categoria}" ya existe pero está oculta. Usa 👁️ para mostrarla.`, 'Ya existe', 'error');
  }
  // Va al final de su clasificación (o al final de todo si es una clasificación nueva).
  const mismas = catalogoFilas.filter(f => f.tipo === tipo && f.clasificacion === clasificacion);
  const base = mismas.length ? mismas : catalogoFilas;
  const orden = (base.length ? Math.max(...base.map(f => Number(f.orden) || 0)) : 0) + (mismas.length ? 1 : 100);

  const { error } = await sb.from('catalogo_categorias').insert([{ tipo, clasificacion, categoria, orden }]);
  if (error) return showNotifyModal('No se pudo agregar: ' + error.message, 'Error', 'error');
  document.getElementById('cat-nombre').value = '';
  document.getElementById('cat-clasif-nueva').value = '';
  await loadCatalogo();
  document.getElementById('cat-clasif').value = clasificacion;
  renderCatalogoAdmin();
  showNotifyModal(`Se agregó "${categoria}" en ${clasificacion}.`, 'Categoría agregada');
});

async function catUso(tipo, clasificacion, categoria = null) {
  const { data, error } = await sb.rpc('catalogo_uso', { p_tipo: tipo, p_clasificacion: clasificacion, p_categoria: categoria });
  return error ? null : Number(data) || 0;
}

function textoUso(n) {
  if (n === null) return 'No se pudo consultar cuántos registros la usan.';
  if (!n) return 'Ningún registro la usa todavía.';
  return `La usan ${n} registro(s) entre movimientos, pagos recurrentes, deudas, préstamos y presupuestos de todos los usuarios: pasarán al nombre nuevo.`;
}

async function abrirEdicionCategoria(id) {
  const f = catalogoFilas.find(x => x.id === id);
  if (!f) return;
  catEdicion = { modo: 'categoria', tipo: f.tipo, clasificacion: f.clasificacion, categoria: f.categoria };
  document.getElementById('cat-edit-titulo').textContent = 'Editar categoría';
  document.getElementById('cat-edit-clasif-wrap').classList.remove('hidden');
  document.getElementById('cat-edit-clasif').innerHTML = catClasificacionesDe(f.tipo)
    .map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  document.getElementById('cat-edit-clasif').value = f.clasificacion;
  document.getElementById('cat-edit-nombre').value = f.categoria;
  document.getElementById('cat-edit-uso').textContent = 'Consultando cuántos registros la usan…';
  openModal('cat-edit-modal');
  document.getElementById('cat-edit-uso').textContent = textoUso(await catUso(f.tipo, f.clasificacion, f.categoria));
}

async function abrirEdicionClasificacion(clasificacion) {
  const tipo = document.getElementById('cat-tipo').value;
  catEdicion = { modo: 'clasificacion', tipo, clasificacion };
  document.getElementById('cat-edit-titulo').textContent = 'Renombrar clasificación';
  document.getElementById('cat-edit-clasif-wrap').classList.add('hidden');
  document.getElementById('cat-edit-nombre').value = clasificacion;
  document.getElementById('cat-edit-uso').textContent = 'Consultando cuántos registros la usan…';
  openModal('cat-edit-modal');
  document.getElementById('cat-edit-uso').textContent = textoUso(await catUso(tipo, clasificacion));
}

document.getElementById('cat-edit-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!catEdicion) return;
  const nombre = document.getElementById('cat-edit-nombre').value.trim();
  const btnGuardar = document.getElementById('cat-edit-btn');
  btnGuardar.disabled = true;
  try {
    let error;
    if (catEdicion.modo === 'categoria') {
      ({ error } = await sb.rpc('catalogo_editar_categoria', {
        p_tipo: catEdicion.tipo,
        p_clasificacion: catEdicion.clasificacion,
        p_categoria: catEdicion.categoria,
        p_nueva_clasificacion: document.getElementById('cat-edit-clasif').value,
        p_nueva_categoria: nombre
      }));
    } else {
      ({ error } = await sb.rpc('catalogo_renombrar_clasificacion', {
        p_tipo: catEdicion.tipo, p_actual: catEdicion.clasificacion, p_nuevo: nombre
      }));
    }
    if (error) return showNotifyModal('No se pudo guardar: ' + error.message, 'Error', 'error');
    closeModal('cat-edit-modal');
    catEdicion = null;
    await loadCatalogo();
    renderCatalogoAdmin();
    showNotifyModal('Cambios guardados.', 'Catálogo actualizado');
  } finally {
    btnGuardar.disabled = false;
  }
});

async function alternarCategoriaVisible(id) {
  const f = catalogoFilas.find(x => x.id === id);
  if (!f) return;
  const { error } = await sb.from('catalogo_categorias').update({ activo: !f.activo }).eq('id', id);
  if (error) return showNotifyModal('No se pudo cambiar: ' + error.message, 'Error', 'error');
  await loadCatalogo();
  renderCatalogoAdmin();
}

async function eliminarCategoria(id) {
  const f = catalogoFilas.find(x => x.id === id);
  if (!f) return;
  const uso = await catUso(f.tipo, f.clasificacion, f.categoria);
  if (uso === null) return showNotifyModal('No se pudo consultar si la categoría está en uso.', 'Error', 'error');
  if (uso > 0) {
    return showConfirmModal(
      `"${f.categoria}" tiene ${uso} registro(s), así que no se puede eliminar sin perder historial. ¿La ocultamos? Dejará de aparecer en las listas, pero los registros la conservan.`,
      async () => {
        const { error } = await sb.from('catalogo_categorias').update({ activo: false }).eq('id', id);
        if (error) return showNotifyModal('No se pudo ocultar: ' + error.message, 'Error', 'error');
        await loadCatalogo(); renderCatalogoAdmin();
      }, 'Ocultar categoría');
  }
  showConfirmModal(`¿Eliminar "${f.categoria}" de ${f.clasificacion}? Nadie la usa todavía.`, async () => {
    const { error } = await sb.from('catalogo_categorias').delete().eq('id', id);
    if (error) return showNotifyModal('No se pudo eliminar: ' + error.message, 'Error', 'error');
    await loadCatalogo(); renderCatalogoAdmin();
  });
}

async function eliminarClasificacion(clasificacion) {
  const tipo = document.getElementById('cat-tipo').value;
  const ids = catalogoFilas.filter(f => f.tipo === tipo && f.clasificacion === clasificacion).map(f => f.id);
  const uso = await catUso(tipo, clasificacion);
  if (uso === null) return showNotifyModal('No se pudo consultar si la clasificación está en uso.', 'Error', 'error');
  if (uso > 0) {
    return showConfirmModal(
      `"${clasificacion}" tiene ${uso} registro(s), así que no se puede eliminar sin perder historial. ¿Ocultamos todas sus categorías?`,
      async () => {
        const { error } = await sb.from('catalogo_categorias').update({ activo: false }).in('id', ids);
        if (error) return showNotifyModal('No se pudo ocultar: ' + error.message, 'Error', 'error');
        await loadCatalogo(); renderCatalogoAdmin();
      }, 'Ocultar clasificación');
  }
  showConfirmModal(`¿Eliminar la clasificación "${clasificacion}" y sus ${ids.length} categoría(s)? Nadie la usa todavía.`, async () => {
    const { error } = await sb.from('catalogo_categorias').delete().in('id', ids);
    if (error) return showNotifyModal('No se pudo eliminar: ' + error.message, 'Error', 'error');
    await loadCatalogo(); renderCatalogoAdmin();
  });
}

// ============================================================================
// AVISOS DE PAGOS EN EL CELULAR (notificaciones push)
// El navegador entrega una "suscripción" (endpoint + claves) que se guarda en
// push_suscripciones. Cada mañana la función avisos-pagos de Supabase revisa
// los pagos próximos y envía el aviso, aunque la app esté cerrada.
// ============================================================================
function fvPushSoportado() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}
function fvEsIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}
function fvEsAppInstalada() {
  return window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
}
function fvBase64UrlABytes(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const bin = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}
function fvNombreDispositivo() {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iPhone';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Mac/i.test(ua)) return 'Mac';
  return 'Otro';
}
function avisosClave() {
  const uid = currentUserProfile?.user_id;
  return uid ? 'fv-avisos-' + uid : null;
}
async function fvSuscripcionPush() {
  if (!fvPushSoportado()) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}
function avisosError(msg) {
  const el = document.getElementById('avisos-error');
  if (!el) return;
  el.textContent = msg || '';
  el.classList.toggle('hidden', !msg);
}

async function pintarEstadoAvisos() {
  const estado = document.getElementById('avisos-estado');
  const activarBtn = document.getElementById('avisos-activar-btn');
  const iosNota = document.getElementById('avisos-ios');
  const necesitaInstalar = fvEsIOS() && !fvEsAppInstalada();
  iosNota?.classList.toggle('hidden', !necesitaInstalar);

  let activo = false;
  if (!fvPushSoportado()) {
    estado.textContent = necesitaInstalar
      ? 'Este navegador aún no puede recibir avisos.'
      : 'Este navegador no puede recibir avisos. Prueba con Chrome, Edge o la app instalada.';
    estado.dataset.estado = 'no';
    activarBtn.disabled = true;
  } else if (Notification.permission === 'denied') {
    estado.textContent = 'Los avisos están bloqueados para FinVault. Actívalos en los permisos del navegador (ícono del candado junto a la dirección) y vuelve a intentar.';
    estado.dataset.estado = 'no';
    activarBtn.disabled = true;
  } else {
    const sub = await fvSuscripcionPush().catch(() => null);
    activo = !!sub && Notification.permission === 'granted' && !!localStorage.getItem(avisosClave());
    estado.textContent = activo ? 'Activados en este dispositivo.' : 'Desactivados en este dispositivo.';
    estado.dataset.estado = activo ? 'si' : 'off';
    activarBtn.disabled = false;
  }
  activarBtn.textContent = activo ? 'Guardar' : 'Activar avisos';
  document.getElementById('avisos-desactivar-btn')?.classList.toggle('hidden', !activo);
  document.getElementById('avisos-prueba-btn')?.classList.toggle('hidden', !activo);
}

async function openAvisosConfig() {
  avisosError('');
  const guardado = JSON.parse(localStorage.getItem(avisosClave()) || 'null');
  document.getElementById('avisos-dias').value = String(guardado?.dias ?? 1);
  if (window.innerWidth < 768) toggleSidebar(false);
  openModal('avisos-modal');
  await pintarEstadoAvisos();
}

// Guarda (o actualiza) la suscripción de este dispositivo en Supabase
async function registrarSuscripcion(sub, dias) {
  const j = sub.toJSON();
  const { error } = await sb.rpc('registrar_suscripcion_push', {
    p_endpoint: j.endpoint,
    p_p256dh: j.keys?.p256dh,
    p_auth: j.keys?.auth,
    p_dias_antes: dias,
    p_idioma: typeof FV_LANG !== 'undefined' ? FV_LANG : 'es',
    p_simbolo: typeof FV_SIMBOLO !== 'undefined' ? FV_SIMBOLO : 'S/',
    p_dispositivo: fvNombreDispositivo()
  });
  return error;
}

async function activarAvisos() {
  avisosError('');
  const btn = document.getElementById('avisos-activar-btn');
  const dias = Number(document.getElementById('avisos-dias').value) || 0;
  if (fvEsIOS() && !fvEsAppInstalada()) {
    return avisosError('Primero agrega FinVault a la pantalla de inicio y ábrelo desde ese icono.');
  }
  if (typeof FV_VAPID_PUBLICA === 'undefined' || !FV_VAPID_PUBLICA) {
    return avisosError('Falta configurar la clave de avisos en la app.');
  }
  btn.disabled = true;
  try {
    const permiso = await Notification.requestPermission();
    if (permiso !== 'granted') {
      await pintarEstadoAvisos();
      return avisosError('No se dio permiso para mostrar avisos.');
    }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: fvBase64UrlABytes(FV_VAPID_PUBLICA)
      });
    }
    const error = await registrarSuscripcion(sub, dias);
    if (error) {
      const falta = /registrar_suscripcion_push|push_suscripciones|schema cache/i.test(error.message || '');
      return avisosError(falta
        ? 'Falta preparar la base de datos para los avisos (script 18).'
        : 'No se pudo guardar: ' + error.message);
    }
    const eraActivo = !!localStorage.getItem(avisosClave());
    localStorage.setItem(avisosClave(), JSON.stringify({ dias }));
    closeModal('avisos-modal');
    showToast(eraActivo ? 'Se guardaron tus avisos.' : 'Avisos activados en este dispositivo.');
  } catch (e) {
    avisosError('No se pudieron activar los avisos: ' + (e?.message || e));
  } finally {
    btn.disabled = false;
  }
}

async function desactivarAvisos() {
  avisosError('');
  try {
    const sub = await fvSuscripcionPush();
    if (sub) {
      await sb.from('push_suscripciones').delete().eq('endpoint', sub.endpoint);
      await sub.unsubscribe();
    }
    localStorage.removeItem(avisosClave());
    closeModal('avisos-modal');
    showToast('Avisos desactivados en este dispositivo.');
  } catch (e) {
    avisosError('No se pudieron desactivar: ' + (e?.message || e));
  }
}

async function probarAvisos() {
  avisosError('');
  const btn = document.getElementById('avisos-prueba-btn');
  btn.disabled = true;
  try {
    const { data, error } = await sb.functions.invoke('avisos-pagos', { body: { prueba: true } });
    if (error) {
      return avisosError('El servicio de avisos aún no está instalado o no respondió. Inténtalo más tarde.');
    }
    if (!data?.enviados) {
      const fallo = (data?.resultados || []).find(r => r !== 'ok');
      if (data?.motivo === 'sin_suscripciones' || fallo === 'eliminada') {
        return avisosError('No se encontró este dispositivo. Desactiva y vuelve a activar los avisos.');
      }
      return avisosError('El envío falló: ' + (data?.detalle || fallo || data?.error || 'sin detalle'));
    }
    showToast('Aviso de prueba enviado. Debe llegar en unos segundos.');
  } catch (e) {
    avisosError('No se pudo enviar la prueba: ' + (e?.message || e));
  } finally {
    btn.disabled = false;
  }
}

// Al entrar: si este usuario ya tenía avisos en este dispositivo, actualiza idioma y moneda
async function sincronizarAvisos() {
  try {
    const conf = JSON.parse(localStorage.getItem(avisosClave()) || 'null');
    if (!conf || !fvPushSoportado() || Notification.permission !== 'granted') return;
    const sub = await fvSuscripcionPush();
    if (sub) await registrarSuscripcion(sub, conf.dias ?? 1);
    else localStorage.removeItem(avisosClave());
  } catch (_) { /* sin red o sin script 18: no pasa nada */ }
}

// Al tocar un aviso con la app ya abierta, el service worker pide ir al Resumen
navigator.serviceWorker?.addEventListener('message', (e) => {
  if (e.data?.tipo === 'fv-abrir-modulo' && !document.getElementById('app-screen')?.classList.contains('hidden')) {
    const nav = document.querySelector('[data-module="mod-resumen"]');
    if (nav && !nav.classList.contains('hidden')) switchModule('mod-resumen');
  }
});

// ============================================================================
// MI NEGOCIO: libro aparte (ventas, cobros, gastos operativos, inversión)
// Nada de esto toca cuentas, presupuestos ni reportes personales.
// Lo que falta cobrar de una venta = venta − sus cobros (venta_id).
// ============================================================================
const NEG_CATEGORIAS = {
  'Venta': ['Productos', 'Servicios', 'Otros'],
  'Gasto': ['Mercadería / Insumos', 'Alquiler del local', 'Servicios (luz, agua, internet)', 'Sueldos y pagos a personal',
    'Transporte / Delivery', 'Publicidad', 'Comisiones y bancos', 'Impuestos', 'Mantenimiento', 'Otros'],
  'Inversión': ['Equipos y herramientas', 'Mobiliario', 'Mejoras del local', 'Mercadería inicial', 'Otros']
};
const NEG_TITULOS = { 'Venta': 'Nueva venta', 'Cobro': 'Registrar cobro', 'Gasto': 'Nuevo gasto del negocio', 'Inversión': 'Nueva inversión' };
let negociosCache = [];
let negocioActivo = null;
let negMovCache = [];       // todos los movimientos del negocio activo
let negTablaLista = true;   // false si falta el script 19
let chartNegocioInstance = null;

function negClave() { return 'fv-negocio-' + (currentUserProfile?.user_id || ''); }

async function loadNegocio() {
  const { data, error } = await sb.from('negocios').select('*').order('created_at', { ascending: true });
  negTablaLista = !error;
  negociosCache = error ? [] : (data || []).filter(n => n.activo !== false);
  const guardado = localStorage.getItem(negClave());
  negocioActivo = negociosCache.find(n => n.id === guardado) || negociosCache[0] || null;
  await loadNegocioMovimientos();
}

async function loadNegocioMovimientos() {
  negMovCache = [];
  if (negocioActivo) {
    const { data } = await sb.from('negocio_movimientos').select('*')
      .eq('negocio_id', negocioActivo.id).order('fecha', { ascending: false }).order('created_at', { ascending: false });
    negMovCache = data || [];
  }
  renderNegocio();
}

function cambiarNegocio(id) {
  negocioActivo = negociosCache.find(n => n.id === id) || null;
  if (negocioActivo) localStorage.setItem(negClave(), negocioActivo.id);
  loadNegocioMovimientos();
}

function negMesActivo() {
  return document.getElementById('month-selector')?.value || getLocalTodayISO().slice(0, 7);
}
function negMesAnterior(ym) {
  const [y, m] = ym.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

// Suma por tipo de los movimientos de un mes
function negTotalesMes(ym) {
  const r = { Venta: 0, Cobro: 0, Gasto: 0, 'Inversión': 0, Aporte: 0, Retiro: 0, Transferencia: 0 };
  negMovCache.forEach(m => { if ((m.fecha || '').startsWith(ym)) r[m.tipo] += Number(m.monto) || 0; });
  r.utilidad = r.Venta - r.Gasto;
  r.flujo = r.Cobro - r.Gasto - r['Inversión'];
  r.margen = r.Venta > 0 ? (r.utilidad / r.Venta) * 100 : null;
  return r;
}

// Ventas con saldo pendiente (de todos los meses)
function negPorCobrar() {
  const cobrado = {};
  negMovCache.filter(m => m.tipo === 'Cobro').forEach(m => { cobrado[m.venta_id] = (cobrado[m.venta_id] || 0) + Number(m.monto); });
  return negMovCache.filter(m => m.tipo === 'Venta').map(v => ({
    ...v, cobrado: cobrado[v.id] || 0, pendiente: Math.round((Number(v.monto) - (cobrado[v.id] || 0)) * 100) / 100
  })).filter(v => v.pendiente > 0.004).sort((a, b) => a.fecha.localeCompare(b.fecha));
}

// Fila de un movimiento del negocio (listas de ventas y de gastos)
function negFilaHtml(m, ventas) {
  const estilo = {
    'Venta': ['text-emerald-400', '+'], 'Cobro': ['text-blue-400', ''], 'Gasto': ['text-rose-400', '−'], 'Inversión': ['text-amber-400', '−']
  };
  const [color, signo] = estilo[m.tipo];
  const venta = m.venta_id ? ventas[m.venta_id] : null;
  const titulo = m.tipo === 'Cobro'
    ? `Cobro · ${escapeHtml(venta?.cliente || venta?.descripcion || venta?.categoria || 'venta')}`
    : escapeHtml(m.descripcion || m.categoria);
  const cuenta = fvCuenta(m.cuenta_id);
  const detalle = [formatFechaCorta(m.fecha), m.tipo, m.tipo !== 'Cobro' ? m.categoria : '', m.cliente,
    cuenta ? `${cuenta.nombre}${cuenta.negocio_id ? '' : ` (${t('personal')})`}` : m.medio_pago]
    .filter(Boolean).map(escapeHtml).join(' · ');
  return `
    <div class="flex items-center justify-between gap-3 py-2.5">
      <div class="min-w-0">
        <p class="text-sm text-white truncate">${titulo}</p>
        <p class="text-[11px] text-slate-400 truncate">${detalle}</p>
      </div>
      <div class="flex items-center gap-1 shrink-0">
        <span class="text-sm font-semibold ${color} mr-1">${signo}${moneyH(m.monto)}</span>
        <button type="button" onclick="editarNegMov('${m.id}')" class="p-1.5 rounded-lg text-slate-400 hover:text-white" title="Editar">${fvIcon('edit')}</button>
        <button type="button" onclick="eliminarNegMov('${m.id}')" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-300" title="Eliminar">${fvIcon('trash')}</button>
      </div>
    </div>`;
}

function negFilaPorCobrar(v) {
  return `
    <div class="flex items-center justify-between gap-3 py-2.5">
      <div class="min-w-0">
        <p class="text-sm text-white truncate">${escapeHtml(v.cliente || v.descripcion || v.categoria)}</p>
        <p class="text-[11px] text-slate-400">${formatFechaCorta(v.fecha)} · Venta ${moneyH(v.monto)}${v.cobrado ? ` · Cobrado ${moneyH(v.cobrado)}` : ''}</p>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        <span class="text-sm font-semibold text-amber-400">${moneyH(v.pendiente)}</span>
        <button type="button" onclick="openNegCobro('${v.id}')" class="fv-btn-primary">Cobrar</button>
      </div>
    </div>`;
}

function setHtml(id, html) {
  const el = document.getElementById(id);
  if (el) el.innerHTML = html;
}

function renderNegocio() {
  // Sin negocio (o sin script): todas las pantallas del negocio muestran qué hacer
  const vacioHtml = !negTablaLista
    ? fvVacio('Falta preparar la base de datos para Mi negocio (script 19).')
    : fvVacio('Lleva las cuentas de tu negocio aparte: ventas, cobros pendientes, gastos, inversión y utilidad del mes.', '+ Crear mi negocio', 'openNegocioModal(false)');
  document.querySelectorAll('.neg-vacio').forEach(el => {
    el.innerHTML = negocioActivo ? '' : vacioHtml;
    el.classList.toggle('hidden', !!negocioActivo);
  });
  document.querySelectorAll('.neg-con-datos').forEach(el => el.classList.toggle('hidden', !negocioActivo));
  const selWrap = document.getElementById('neg-selector-wrap');
  if (selWrap) selWrap.style.display = negocioActivo ? 'flex' : 'none';
  if (!negocioActivo) return;

  const sel = document.getElementById('neg-selector');
  if (sel) {
    sel.innerHTML = negociosCache.map(n => `<option value="${n.id}">${escapeHtml(n.nombre)}</option>`).join('');
    sel.value = negocioActivo.id;
  }
  document.querySelectorAll('.neg-titulo').forEach(el => { el.textContent = negocioActivo.nombre; });

  const ym = negMesActivo();
  const k = negTotalesMes(ym);
  const ant = negTotalesMes(negMesAnterior(ym));
  const porCobrar = negPorCobrar();
  const totalPorCobrar = porCobrar.reduce((a, v) => a + v.pendiente, 0);
  const vs = (actual, previo) => {
    if (!previo) return '';
    const p = ((actual - previo) / Math.abs(previo)) * 100;
    return `${p >= 0 ? '▲' : '▼'} ${Math.abs(p).toFixed(0)}% vs mes anterior`;
  };
  const kpi = (titulo, valor, sub = '', clase = '') => `
    <div class="fv-card p-3 sm:p-4">
      <p class="text-[11px] text-slate-400">${titulo}</p>
      <p class="text-base sm:text-lg font-bold mt-0.5 ${clase || 'text-white'}">${valor}</p>
      ${sub ? `<p class="text-[11px] text-slate-400 mt-0.5">${sub}</p>` : ''}
    </div>`;
  setHtml('neg-kpis',
    kpi('Ventas del mes', moneyH(k.Venta), vs(k.Venta, ant.Venta)) +
    kpi('Gastos del mes', moneyH(k.Gasto), k['Inversión'] ? `Inversión: ${moneyH(k['Inversión'])}` : 'Sin inversión este mes') +
    kpi('Utilidad del mes', moneyH(k.utilidad), k.margen != null ? `Margen: ${k.margen.toFixed(0)}%` : 'Ventas − gastos', k.utilidad < 0 ? 'text-rose-400' : 'fv-kpi-dinero') +
    kpi('Por cobrar', moneyH(totalPorCobrar), porCobrar.length ? `${porCobrar.length} venta(s) pendiente(s)` : 'Todo cobrado') +
    (() => {
      const { dinero, deudaTarjetas } = negDineroDelNegocio();
      return negCuentasDelNegocio().length
        ? kpi('Dinero del negocio', moneyH(dinero), deudaTarjetas ? `Deuda en tarjetas: ${moneyH(deudaTarjetas)}` : 'En las cuentas del negocio, hoy', 'fv-kpi-dinero')
        : kpi('Dinero del negocio', '—', `<button type="button" onclick="switchModule('mod-neg-cuentas')" class="text-blue-400">Agrega las cuentas del negocio</button>`);
    })() +
    kpi('Flujo de caja del mes', moneyH(k.flujo), `Cobrado ${moneyH(k.Cobro)} − gastos − inversión`, k.flujo < 0 ? 'text-rose-400' : ''));

  // Por cobrar (resumen: las 4 más antiguas; pantalla propia: todas)
  setHtml('neg-por-cobrar-mini', porCobrar.length
    ? porCobrar.slice(0, 4).map(negFilaPorCobrar).join('')
    : '<p class="text-xs text-slate-400 py-3 text-center">No tienes ventas por cobrar.</p>');
  setHtml('neg-por-cobrar-total', porCobrar.length ? `Total por cobrar: ${moneyH(totalPorCobrar)} · ${porCobrar.length} venta(s) pendiente(s)` : '');
  setHtml('neg-por-cobrar', porCobrar.length
    ? porCobrar.map(negFilaPorCobrar).join('')
    : fvVacio('No tienes ventas por cobrar.', '+ Nueva venta', "openNegMovModal('Venta')"));

  // Listas del mes
  const ventas = Object.fromEntries(negMovCache.filter(m => m.tipo === 'Venta').map(v => [v.id, v]));
  const delMes = negMovCache.filter(m => m.fecha.startsWith(ym));
  const fv = document.getElementById('neg-filtro-ventas')?.value || 'Todos';
  const listaV = delMes.filter(m => (m.tipo === 'Venta' || m.tipo === 'Cobro') && (fv === 'Todos' || m.tipo === fv));
  setHtml('neg-lista-ventas', listaV.length ? listaV.map(m => negFilaHtml(m, ventas)).join('')
    : fvVacio('No hay ventas en este mes.', '+ Nueva venta', "openNegMovModal('Venta')"));
  setHtml('neg-ventas-resumen', `Ventas del mes: ${moneyH(k.Venta)} · Cobrado: ${moneyH(k.Cobro)}`);
  const fg = document.getElementById('neg-filtro-gastos')?.value || 'Todos';
  const listaG = delMes.filter(m => (m.tipo === 'Gasto' || m.tipo === 'Inversión') && (fg === 'Todos' || m.tipo === fg));
  setHtml('neg-lista-gastos', listaG.length ? listaG.map(m => negFilaHtml(m, ventas)).join('')
    : fvVacio('No hay gastos del negocio en este mes.', '+ Nuevo gasto', "openNegMovModal('Gasto')"));
  setHtml('neg-gastos-resumen', `Gastos del mes: ${moneyH(k.Gasto)} · Inversión: ${moneyH(k['Inversión'])}`);

  // Gastos por categoría
  const porCat = {};
  delMes.filter(m => m.tipo === 'Gasto').forEach(m => { porCat[m.categoria] = (porCat[m.categoria] || 0) + Number(m.monto); });
  const cats = Object.entries(porCat).sort((a, b) => b[1] - a[1]);
  const maxCat = cats[0]?.[1] || 1;
  setHtml('neg-gastos-cat', cats.length ? cats.map(([c, v]) => `
    <div>
      <div class="flex justify-between text-xs"><span class="text-slate-300">${escapeHtml(c)}</span><span class="text-white font-semibold">${moneyH(v)}</span></div>
      <div class="h-2 rounded-full bg-slate-800 overflow-hidden mt-1"><div class="h-full bg-rose-500" style="width:${(v / maxCat) * 100}%"></div></div>
    </div>`).join('') : '<p class="text-xs text-slate-400 py-3 text-center">Sin gastos del negocio este mes.</p>');

  renderNegocioClientes();
  renderNegCuentas();
  if (!document.getElementById('mod-negocio')?.classList.contains('hidden')) renderNegocioChart(ym);
  const dl = document.getElementById('negmov-clientes');
  if (dl) dl.innerHTML = [...new Set(negMovCache.map(m => m.cliente).filter(Boolean))].slice(0, 50)
    .map(c => `<option value="${escapeHtml(c)}"></option>`).join('');
}

// Clientes: se arman con el nombre escrito en cada venta
function negClientes() {
  const pend = Object.fromEntries(negPorCobrar().map(v => [v.id, v]));
  const mapa = {};
  negMovCache.filter(m => m.tipo === 'Venta' && m.cliente).forEach(v => {
    const clave = v.cliente.trim().toLowerCase();
    const c = mapa[clave] || (mapa[clave] = { nombre: v.cliente.trim(), total: 0, ventas: 0, debe: 0, ultima: '', pendientes: [] });
    c.total += Number(v.monto);
    c.ventas += 1;
    if (v.fecha > c.ultima) c.ultima = v.fecha;
    if (pend[v.id]) { c.debe += pend[v.id].pendiente; c.pendientes.push(pend[v.id]); }
  });
  return Object.values(mapa).sort((a, b) => b.debe - a.debe || b.total - a.total);
}

function renderNegocioClientes() {
  const cont = document.getElementById('neg-clientes');
  if (!cont) return;
  const q = (document.getElementById('neg-buscar-cliente')?.value || '').trim().toLowerCase();
  const lista = negClientes().filter(c => !q || c.nombre.toLowerCase().includes(q));
  cont.innerHTML = lista.length ? lista.map(c => {
    const pendiente = c.pendientes.sort((a, b) => a.fecha.localeCompare(b.fecha))[0];
    return `
    <div class="flex items-center justify-between gap-3 py-2.5">
      <div class="min-w-0">
        <p class="text-sm text-white truncate">${escapeHtml(c.nombre)}</p>
        <p class="text-[11px] text-slate-400">${c.ventas} venta(s) · Total ${moneyH(c.total)} · Última: ${formatFechaCorta(c.ultima)}</p>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        ${c.debe > 0
          ? `<span class="text-sm font-semibold text-amber-400">Debe ${moneyH(c.debe)}</span>
             <button type="button" onclick="openNegCobro('${pendiente.id}')" class="fv-btn-primary">Cobrar</button>`
          : '<span class="text-[11px] text-emerald-400">Al día</span>'}
      </div>
    </div>`;
  }).join('') : fvVacio(q ? 'Ningún cliente coincide con la búsqueda.' : 'Aún no hay clientes. Escribe el nombre del cliente al registrar una venta.', q ? '' : '+ Nueva venta', "openNegMovModal('Venta')");
}

function renderNegocioChart(ym) {
  const canvas = document.getElementById('chart-negocio');
  if (!canvas || typeof Chart === 'undefined') return;
  const meses = [];
  let m = ym;
  for (let i = 0; i < 6; i++) { meses.unshift(m); m = negMesAnterior(m); }
  const tot = meses.map(negTotalesMes);
  const etiqueta = x => {
    const [y, mm] = x.split('-').map(Number);
    return new Date(y, mm - 1, 1).toLocaleDateString(typeof FV_LOCALE !== 'undefined' ? FV_LOCALE : 'es-PE', { month: 'short' });
  };
  if (chartNegocioInstance) chartNegocioInstance.destroy();
  const ctx = canvas.getContext?.('2d');
  if (!ctx) return;
  chartNegocioInstance = new Chart(ctx, {
    data: {
      labels: meses.map(etiqueta),
      datasets: [
        { type: 'bar', label: t('Ventas'), data: tot.map(x => x.Venta), backgroundColor: '#10B981', borderRadius: 6 },
        { type: 'bar', label: t('Gastos'), data: tot.map(x => x.Gasto), backgroundColor: '#F43F5E', borderRadius: 6 },
        { type: 'line', label: t('Utilidad'), data: tot.map(x => x.utilidad), borderColor: '#3B82F6', backgroundColor: '#3B82F6', tension: 0.3, pointRadius: 3 }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: { ticks: { color: chartTickColor(), font: { size: 10 } }, grid: { display: false } },
        y: { ticks: { color: chartTickColor() }, grid: { color: chartGridColor() } }
      },
      plugins: { legend: { position: 'bottom', labels: { color: chartTextColor(), font: { size: 10 } } } }
    }
  });
}

// ---- Negocio: crear / editar / eliminar ----
function openNegocioModal(editar) {
  const n = editar ? negocioActivo : null;
  document.getElementById('negocio-form').reset();
  document.getElementById('negocio-edit-id').value = n?.id || '';
  document.getElementById('negocio-nombre').value = n?.nombre || '';
  document.getElementById('negocio-rubro').value = n?.rubro || '';
  document.getElementById('negocio-modal-title').textContent = n ? 'Editar negocio' : 'Nuevo negocio';
  document.getElementById('negocio-eliminar-btn').classList.toggle('hidden', !n);
  openModal('negocio-modal');
}

document.getElementById('negocio-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('negocio-edit-id').value;
  const payload = {
    nombre: document.getElementById('negocio-nombre').value.trim(),
    rubro: document.getElementById('negocio-rubro').value.trim()
  };
  if (!payload.nombre) return;
  const q = id ? sb.from('negocios').update(payload).eq('id', id).select() : sb.from('negocios').insert([payload]).select();
  const { data, error } = await q;
  if (error) {
    const falta = /negocios|schema cache/i.test(error.message || '');
    return showNotifyModal(falta ? 'Falta preparar la base de datos para Mi negocio (script 19).' : 'No se pudo guardar: ' + error.message, 'Error', 'error');
  }
  if (!id && data?.[0]) localStorage.setItem(negClave(), data[0].id);
  closeModal('negocio-modal');
  showToast(id ? 'Negocio actualizado.' : 'Negocio creado. Ya puedes registrar tus ventas.');
  await loadNegocio();
});

function eliminarNegocio() {
  const n = negocioActivo;
  if (!n) return;
  showConfirmModal(`¿Eliminar el negocio "${n.nombre}" y todos sus movimientos? Esto no se puede deshacer.`, async () => {
    const { error } = await sb.from('negocios').delete().eq('id', n.id);
    if (error) return showNotifyModal('No se pudo eliminar: ' + error.message, 'Error', 'error');
    closeModal('negocio-modal');
    localStorage.removeItem(negClave());
    showToast('Negocio eliminado.');
    await loadNegocio();
  }, 'Eliminar negocio');
}

// ---- Movimientos: venta, cobro, gasto, inversión ----
function negLlenarCategorias(tipo, actual = '') {
  const sel = document.getElementById('negmov-categoria');
  const lista = [...(NEG_CATEGORIAS[tipo] || ['Otros'])];
  if (actual && !lista.includes(actual)) lista.unshift(actual);
  sel.innerHTML = lista.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  if (actual) sel.value = actual;
}

function negCobroChange() {
  const v = document.getElementById('negmov-pagado').value;
  document.getElementById('negmov-cobrado-wrap').classList.toggle('hidden', v !== 'parte');
  negMostrarCuenta();
}

// La cuenta se pide cuando hay dinero que entra o sale
function negMostrarCuenta() {
  const tipo = document.getElementById('negmov-tipo').value;
  const editando = !!document.getElementById('negmov-edit-id').value;
  const ventaSinCobro = tipo === 'Venta' && (editando || document.getElementById('negmov-pagado').value === 'nada');
  document.getElementById('negmov-cuenta-wrap').classList.toggle('hidden', ventaSinCobro);
  document.getElementById('negmov-cuenta-label').textContent =
    tipo === 'Venta' || tipo === 'Cobro' ? '¿A qué cuenta entra el dinero?' : '¿De qué cuenta sale el dinero?';
  negActualizarUSD('negmov');
}

function negMovError(msg) {
  const el = document.getElementById('negmov-error');
  el.textContent = msg || '';
  el.classList.toggle('hidden', !msg);
}

function openNegMovModal(tipo, mov = null) {
  if (!negocioActivo) return openNegocioModal(false);
  document.getElementById('negmov-form').reset();
  negMovError('');
  document.getElementById('negmov-edit-id').value = mov?.id || '';
  document.getElementById('negmov-tipo').value = tipo;
  document.getElementById('negmov-venta-id').value = mov?.venta_id || '';
  document.getElementById('negmov-modal-title').textContent = mov ? `Editar ${tipo.toLowerCase()}` : NEG_TITULOS[tipo];
  document.getElementById('negmov-fecha').value = mov?.fecha || getLocalTodayISO();
  document.getElementById('negmov-monto').value = mov?.monto ?? '';
  document.getElementById('negmov-monto-label').textContent = tipo === 'Venta' ? 'Monto de la venta (S/)' : tipo === 'Cobro' ? 'Monto cobrado (S/)' : 'Monto (S/)';
  document.getElementById('negmov-cliente').value = mov?.cliente || '';
  document.getElementById('negmov-descripcion').value = mov?.descripcion || '';
  document.getElementById('negmov-medio').value = mov?.medio_pago || '';
  document.getElementById('negmov-categoria-wrap').classList.toggle('hidden', tipo === 'Cobro');
  document.getElementById('negmov-cliente-wrap').classList.toggle('hidden', tipo === 'Cobro' || tipo === 'Inversión');
  document.getElementById('negmov-cobro-wrap').classList.toggle('hidden', tipo !== 'Venta' || !!mov);
  document.getElementById('negmov-cobrado-wrap').classList.add('hidden');
  document.getElementById('negmov-venta-info').classList.add('hidden');
  if (tipo !== 'Cobro') negLlenarCategorias(tipo, mov?.categoria);
  if (tipo === 'Cobro') negInfoVenta(mov?.venta_id, mov?.id);
  // Cuenta: la elegida antes, o la primera del negocio
  const ultima = localStorage.getItem(`fv-neg-cuenta-${tipo === 'Cobro' || tipo === 'Venta' ? 'entra' : 'sale'}`);
  const porDefecto = mov ? (mov.cuenta_id || '') : (fvCuenta(ultima)?.activa ? ultima : (negCuentasDelNegocio().find(c => c.tipo !== 'Crédito')?.id || ''));
  negLlenarCuentas('negmov-cuenta', { ninguna: '— Sin cuenta —', valor: porDefecto });
  document.getElementById('negmov-tc').value = mov?.tipo_cambio || '';
  negMostrarCuenta();
  if (mov?.monto_cuenta) document.getElementById('negmov-usd').value = mov.monto_cuenta;
  openModal('negmov-modal');
}

function negInfoVenta(ventaId, cobroId = null) {
  const venta = negMovCache.find(m => m.id === ventaId);
  const info = document.getElementById('negmov-venta-info');
  if (!venta) return;
  const cobrado = negMovCache.filter(m => m.venta_id === ventaId && m.id !== cobroId).reduce((a, m) => a + Number(m.monto), 0);
  const pendiente = Math.round((Number(venta.monto) - cobrado) * 100) / 100;
  info.innerHTML = `${escapeHtml(venta.cliente || venta.descripcion || venta.categoria)} · ${formatFechaCorta(venta.fecha)}<br>Venta ${moneyH(venta.monto)} · Falta cobrar ${moneyH(pendiente)}`;
  info.classList.remove('hidden');
  info.dataset.pendiente = String(pendiente);
  return pendiente;
}

function openNegCobro(ventaId) {
  openNegMovModal('Cobro');
  document.getElementById('negmov-venta-id').value = ventaId;
  const pendiente = negInfoVenta(ventaId);
  document.getElementById('negmov-monto').value = pendiente ?? '';
}

function abrirPorCobrar() {
  const pend = negPorCobrar();
  if (!pend.length) return showToast('No tienes ventas por cobrar.');
  if (pend.length === 1) return openNegCobro(pend[0].id);
  switchModule('mod-neg-cobrar');
}

function editarNegMov(id) {
  const m = negMovCache.find(x => x.id === id);
  if (!m) return;
  if (NEG_TIPOS_TR.includes(m.tipo)) return openNegTrModal(m.tipo, { mov: m });
  openNegMovModal(m.tipo, m);
}

document.getElementById('negmov-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  negMovError('');
  const id = document.getElementById('negmov-edit-id').value;
  const tipo = document.getElementById('negmov-tipo').value;
  const ventaId = document.getElementById('negmov-venta-id').value || null;
  const monto = Math.round(Number(document.getElementById('negmov-monto').value) * 100) / 100;
  if (!(monto > 0)) return negMovError('Escribe un monto mayor a 0.');
  const payload = {
    negocio_id: negocioActivo.id,
    tipo,
    fecha: document.getElementById('negmov-fecha').value,
    monto,
    categoria: tipo === 'Cobro' ? 'Cobro de venta' : document.getElementById('negmov-categoria').value || 'Otros',
    cliente: tipo === 'Cobro' || tipo === 'Inversión' ? '' : document.getElementById('negmov-cliente').value.trim(),
    descripcion: document.getElementById('negmov-descripcion').value.trim(),
    medio_pago: document.getElementById('negmov-medio').value,
    venta_id: tipo === 'Cobro' ? ventaId : null
  };
  // Cuenta (del negocio o personal) por donde entra o sale el dinero
  const cuentaSel = document.getElementById('negmov-cuenta-wrap').classList.contains('hidden') ? '' : document.getElementById('negmov-cuenta').value;
  const anterior = id ? negMovCache.find(m => m.id === id) : null;
  if (tipo !== 'Venta' && (cuentaSel || anterior?.cuenta_id)) {
    Object.assign(payload, { cuenta_id: cuentaSel || null, ...negMonedaPayload('negmov', monto) });
  }
  if ((tipo === 'Gasto' || tipo === 'Inversión') && cuentaSel) {
    const err = negValidarSaldo(cuentaSel, monto, payload.monto_cuenta, anterior);
    if (err) return negMovError(err);
  }
  if (cuentaSel) localStorage.setItem(`fv-neg-cuenta-${tipo === 'Cobro' || tipo === 'Venta' ? 'entra' : 'sale'}`, cuentaSel);
  if (tipo === 'Cobro') {
    const pendiente = Number(document.getElementById('negmov-venta-info').dataset.pendiente || 0);
    if (monto > pendiente + 0.004) return negMovError(`El cobro no puede ser mayor a lo que falta cobrar (${money(pendiente)}).`);
  }
  if (tipo === 'Venta' && id) {
    const cobrado = negMovCache.filter(m => m.venta_id === id).reduce((a, m) => a + Number(m.monto), 0);
    if (monto < cobrado - 0.004) return negMovError(`Ya cobraste ${money(cobrado)} de esta venta: el monto no puede ser menor.`);
  }
  let cobradoAhora = 0;
  if (tipo === 'Venta' && !id) {
    const pagado = document.getElementById('negmov-pagado').value;
    if (pagado === 'todo') cobradoAhora = monto;
    if (pagado === 'parte') {
      cobradoAhora = Math.round(Number(document.getElementById('negmov-cobrado').value) * 100) / 100;
      if (!(cobradoAhora > 0) || cobradoAhora >= monto) return negMovError('Lo que te pagaron debe ser mayor a 0 y menor al monto de la venta.');
    }
  }

  const { data, error } = id
    ? await sb.from('negocio_movimientos').update(payload).eq('id', id).select()
    : await sb.from('negocio_movimientos').insert([payload]).select();
  if (error) {
    const falta = /cuenta_id|monto_cuenta|tipo_cambio/i.test(error.message || '');
    return negMovError(falta ? 'Falta preparar la base de datos para las cuentas del negocio (script 21).' : 'No se pudo guardar: ' + error.message);
  }

  if (cobradoAhora > 0 && data?.[0]) {
    const cobro = {
      negocio_id: negocioActivo.id, tipo: 'Cobro', fecha: payload.fecha, monto: cobradoAhora,
      categoria: 'Cobro de venta', medio_pago: payload.medio_pago, venta_id: data[0].id
    };
    if (cuentaSel) Object.assign(cobro, { cuenta_id: cuentaSel, ...negMonedaPayload('negmov', cobradoAhora) });
    const { error: e2 } = await sb.from('negocio_movimientos').insert([cobro]);
    if (e2) showNotifyModal('La venta se guardó, pero no el cobro: ' + e2.message, 'Error', 'error');
  }
  closeModal('negmov-modal');
  const pendiente = tipo === 'Venta' && !id ? monto - cobradoAhora : 0;
  showToast(id ? 'Movimiento actualizado.'
    : tipo === 'Venta' ? (pendiente > 0 ? `Venta registrada. Queda por cobrar ${money(pendiente)}.` : 'Venta registrada.')
    : tipo === 'Cobro' ? 'Cobro registrado.' : 'Movimiento registrado.');
  await loadNegocioMovimientos();
  loadCuentas(); // saldos de las cuentas
});

function eliminarNegMov(id) {
  const m = negMovCache.find(x => x.id === id);
  if (!m) return;
  const cobros = m.tipo === 'Venta' ? negMovCache.filter(x => x.venta_id === id) : [];
  const msg = cobros.length
    ? `¿Eliminar esta venta? También se eliminarán sus ${cobros.length} cobro(s).`
    : '¿Eliminar este movimiento del negocio?';
  showConfirmModal(m.tipo === 'Retiro' ? '¿Eliminar este retiro? También se eliminará su ingreso en tus finanzas personales.' : msg, async () => {
    const copias = [m, ...cobros].map(({ ...x }) => x);
    // Retiro: su ingreso personal se borra junto con él; se guarda para Deshacer
    const { data: ingresos } = m.tipo === 'Retiro'
      ? await sb.from('transacciones').select('*').eq('negocio_mov_id', id) : { data: [] };
    const { error } = await sb.from('negocio_movimientos').delete().eq('id', id);
    if (error) return showNotifyModal('No se pudo eliminar: ' + error.message, 'Error', 'error');
    await loadNegocioMovimientos();
    loadCuentas();
    if (ingresos?.length) loadMonthTransactions();
    showToast('Movimiento eliminado.', {
      texto: 'Deshacer',
      fn: async () => {
        const { error: e2 } = await sb.from('negocio_movimientos').insert(copias);
        if (e2) return showNotifyModal('No se pudo restaurar: ' + e2.message, 'Error', 'error');
        if (ingresos?.length) { await sb.from('transacciones').insert(ingresos); loadMonthTransactions(); }
        await loadNegocioMovimientos();
        loadCuentas();
      }
    });
  });
}

// ---- Exportar el mes a Excel ----
function exportarNegocio() {
  if (typeof XLSX === 'undefined' || !negocioActivo) return;
  const ym = negMesActivo();
  const ventas = Object.fromEntries(negMovCache.filter(m => m.tipo === 'Venta').map(v => [v.id, v]));
  const filas = negMovCache.filter(m => m.fecha.startsWith(ym)).map(m => ({
    [t('Fecha')]: m.fecha,
    [t('Tipo')]: t(m.tipo),
    [t('Categoría')]: m.tipo === 'Cobro' ? '' : t(m.categoria),
    [t('Cliente')]: m.cliente || (m.venta_id ? ventas[m.venta_id]?.cliente || '' : ''),
    [t('Detalle')]: m.descripcion,
    [t('Medio de pago')]: m.medio_pago,
    [t('Monto')]: Number(m.monto)
  }));
  const k = negTotalesMes(ym);
  const resumen = [
    { [t('Concepto')]: t('Ventas'), [t('Monto')]: k.Venta },
    { [t('Concepto')]: t('Cobrado'), [t('Monto')]: k.Cobro },
    { [t('Concepto')]: t('Gastos'), [t('Monto')]: k.Gasto },
    { [t('Concepto')]: t('Inversión'), [t('Monto')]: k['Inversión'] },
    { [t('Concepto')]: t('Utilidad'), [t('Monto')]: k.utilidad },
    { [t('Concepto')]: t('Flujo de caja'), [t('Monto')]: k.flujo },
    { [t('Concepto')]: t('Por cobrar'), [t('Monto')]: negPorCobrar().reduce((a, v) => a + v.pendiente, 0) }
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(resumen), t('Resumen'));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filas), t('Movimientos'));
  const nombre = negocioActivo.nombre.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase() || 'negocio';
  XLSX.writeFile(wb, `finvault-${nombre}-${ym}.xlsx`);
}

// Al cambiar el mes con el espacio del negocio abierto
document.getElementById('month-selector')?.addEventListener('change', () => {
  if (negCargado) renderNegocio();
});

// ============================================================================
// ESPACIOS: Personal / Negocio (solo usuarios con perfiles.modulo_negocio)
// ============================================================================
let negCargado = false;
function espacioClave() { return 'fv-espacio-' + (currentUserProfile?.user_id || ''); }
function tienePermisoNegocio() {
  return currentUserProfile?.rol !== 'Superadmin' && currentUserProfile?.modulo_negocio === true;
}
function getEspacio() {
  return tienePermisoNegocio() && localStorage.getItem(espacioClave()) === 'negocio' ? 'negocio' : 'personal';
}

// Muestra el menú y la barra inferior del espacio elegido
function aplicarEspacio(espacio) {
  const negocio = espacio === 'negocio';
  document.getElementById('fv-espacio')?.classList.toggle('hidden', !tienePermisoNegocio());
  document.querySelectorAll('#fv-espacio [data-espacio]').forEach(b => {
    b.classList.toggle('active', b.dataset.espacio === espacio);
    b.setAttribute('aria-selected', String(b.dataset.espacio === espacio));
  });
  document.getElementById('nav-personal')?.classList.toggle('hidden', negocio);
  document.getElementById('nav-negocio')?.classList.toggle('hidden', !negocio);
  document.getElementById('fv-bnav-personal')?.classList.toggle('hidden', negocio);
  document.getElementById('fv-bnav-negocio')?.classList.toggle('hidden', !negocio);
  document.documentElement.classList.toggle('fv-espacio-negocio', negocio);
}

function cambiarEspacio(espacio) {
  if (espacio === 'negocio' && !tienePermisoNegocio()) return;
  localStorage.setItem(espacioClave(), espacio);
  aplicarEspacio(espacio);
  switchModule(espacio === 'negocio' ? 'mod-negocio' : 'mod-resumen');
}

// Carga el negocio la primera vez que se entra a una pantalla del negocio
function negAsegurarCarga() {
  if (negCargado) return renderNegocio();
  negCargado = true;
  loadNegocio();
}

// ============================================================================
// MI NEGOCIO: CUENTAS (del negocio o personales), Aporte / Retiro del dueño,
// transferencias y pago de tarjetas. El saldo lo calcula loadCuentas() junto con
// las cuentas personales; aquí solo se muestran y se eligen.
// ============================================================================
const NEG_TIPOS_TR = ['Aporte', 'Retiro', 'Transferencia'];
const NEG_TR_TEXTOS = {
  'Aporte': { titulo: 'Aporte del dueño', ayuda: 'Pones dinero tuyo en el negocio. No cuenta como gasto personal ni como venta del negocio.', origen: 'Sale de (tu cuenta personal)', destino: 'Entra a (cuenta del negocio)' },
  'Retiro': { titulo: 'Retiro del dueño', ayuda: 'Te llevas dinero del negocio. En tus finanzas personales se registra como ingreso ("Retiro de mi negocio"); no es un gasto del negocio.', origen: 'Sale de (cuenta del negocio)', destino: 'Entra a (tu cuenta personal)' },
  'Transferencia': { titulo: 'Transferir / pagar tarjeta', ayuda: 'Mueve dinero entre cuentas o paga una tarjeta de crédito. No es venta ni gasto: el gasto ya se contó el día de la compra.', origen: 'Sale de', destino: 'Entra a' }
};

function negCuentasDelNegocio() {
  return negocioActivo ? negCuentasCache.filter(c => c.negocio_id === negocioActivo.id && c.activa) : [];
}
function negCuentasPersonales() {
  return cuentasCache.filter(c => c.activa && c.tipo !== 'Pozo');
}
function negEtiquetaCuenta(c) {
  return `${c.nombre}${c.moneda === 'USD' ? ' · US$' : ''}`;
}

// Llena un <select> de cuentas: grupos "Del negocio" y "Personales"
function negLlenarCuentas(selId, { negocio = true, personales = true, ninguna = '', valor = '' } = {}) {
  const sel = document.getElementById(selId);
  if (!sel) return;
  const opt = c => `<option value="${escapeHtml(c.id)}">${escapeHtml(negEtiquetaCuenta(c))}</option>`;
  const delNeg = negocio ? negCuentasDelNegocio() : [];
  const pers = personales ? negCuentasPersonales() : [];
  sel.innerHTML =
    (ninguna !== null && ninguna !== undefined && ninguna !== false ? `<option value="">${escapeHtml(ninguna || '— Sin cuenta —')}</option>` : '') +
    (delNeg.length ? `<optgroup label="${escapeHtml(t('Del negocio'))}">${delNeg.map(opt).join('')}</optgroup>` : '') +
    (pers.length ? `<optgroup label="${escapeHtml(t('Personales'))}">${pers.map(opt).join('')}</optgroup>` : '');
  if (valor && [...sel.options].some(o => o.value === valor)) sel.value = valor;
}

// --- Dólares en los formularios del negocio ---
function negCuentasDelForm(prefijo) {
  if (prefijo === 'negmov') return [document.getElementById('negmov-cuenta')?.value];
  return [document.getElementById('negtr-origen')?.value, document.getElementById('negtr-destino')?.value];
}
function negMontoSolesForm(prefijo) {
  if (prefijo === 'negmov' && document.getElementById('negmov-tipo').value === 'Venta' && !document.getElementById('negmov-edit-id').value) {
    const pagado = document.getElementById('negmov-pagado').value;
    if (pagado === 'parte') return Number(document.getElementById('negmov-cobrado').value) || 0;
    if (pagado === 'nada') return 0;
  }
  return Number(document.getElementById(prefijo + '-monto').value) || 0;
}
function negActualizarUSD(prefijo) {
  const box = document.getElementById(prefijo + '-usd-box');
  if (!box) return;
  const usd = negCuentasDelForm(prefijo).some(id => cuentaEsUSD(id));
  const visible = usd && !document.getElementById(prefijo + '-cuenta-wrap')?.classList.contains('hidden');
  box.classList.toggle('hidden', prefijo === 'negmov' ? !visible : !usd);
  const tc = document.getElementById(prefijo + '-tc');
  if (usd && !(Number(tc.value) > 0)) tc.value = fvUltimoTC();
  if (usd) negUsdDesdeSoles(prefijo);
}
function negUsdDesdeSoles(prefijo) {
  const tc = Number(document.getElementById(prefijo + '-tc')?.value) || 0;
  const soles = negMontoSolesForm(prefijo);
  const usd = document.getElementById(prefijo + '-usd');
  if (usd && tc > 0) usd.value = soles ? fvRedondear(soles / tc).toFixed(2) : '';
  const nota = document.getElementById('negmov-usd-nota');
  if (nota && prefijo === 'negmov') nota.textContent = soles && tc ? `Se registra ${money(soles)} = ${moneyUSD(soles / tc)}` : '';
}
function negTcDesdeUsd(prefijo) {
  const usd = Number(document.getElementById(prefijo + '-usd')?.value) || 0;
  const soles = negMontoSolesForm(prefijo);
  if (usd > 0 && soles > 0) document.getElementById(prefijo + '-tc').value = (soles / usd).toFixed(4);
}
// { tipo_cambio, monto_cuenta } para el monto en soles dado
function negMonedaPayload(prefijo, soles) {
  if (!negCuentasDelForm(prefijo).some(id => cuentaEsUSD(id)) || !(soles > 0)) return { tipo_cambio: null, monto_cuenta: null };
  const tc = Number(document.getElementById(prefijo + '-tc').value) || fvUltimoTC();
  fvGuardarTC(tc);
  const usdEscrito = Number(document.getElementById(prefijo + '-usd').value) || 0;
  return { tipo_cambio: tc, monto_cuenta: usdEscrito > 0 ? fvRedondear(usdEscrito) : fvRedondear(soles / tc) };
}

// ¿Alcanza el saldo? (devuelve el mensaje de error o '')
function negValidarSaldo(cuentaId, soles, montoCuentaUSD, movEditado = null) {
  const c = fvCuenta(cuentaId);
  if (!c) return '';
  const est = cuentasEstado[c.id];
  if (!est) return '';
  let monto = c.moneda === 'USD' ? (montoCuentaUSD || fvRedondear(soles / fvUltimoTC())) : soles;
  // Al editar, el movimiento anterior ya está descontado del saldo
  if (movEditado && movEditado.cuenta_id === cuentaId) {
    const previo = c.moneda === 'USD' ? montoEnCuenta(movEditado, c) : Number(movEditado.monto) || 0;
    monto -= previo;
  }
  if (monto <= 0.004) return '';
  if (c.tipo === 'Crédito') {
    if (est.disponible != null && monto > est.disponible + 0.004) return `"${c.nombre}" no tiene línea disponible suficiente (disponible: ${moneyC(est.disponible, c)}).`;
    return '';
  }
  if (monto > est.saldo + 0.004) return `"${c.nombre}" no tiene saldo suficiente (saldo: ${moneyC(est.saldo, c)}).`;
  return '';
}

// Total en las cuentas del negocio (sin tarjetas de crédito ni billeteras vinculadas)
function negDineroDelNegocio() {
  let dinero = 0, deudaTarjetas = 0;
  negCuentasDelNegocio().forEach(c => {
    const est = cuentasEstado[c.id];
    if (!est) return;
    if (c.tipo === 'Crédito') deudaTarjetas += fvASoles(est.usado || 0, c);
    else if (!est.vinculadaA) dinero += fvASoles(est.saldo, c);
  });
  return { dinero, deudaTarjetas };
}

function renderNegCuentas() {
  const cont = document.getElementById('neg-cuentas-list');
  if (!cont || !negocioActivo) return;
  const lista = negCuentasDelNegocio();
  const { dinero, deudaTarjetas } = negDineroDelNegocio();
  setHtml('neg-cuentas-resumen', lista.length
    ? `Dinero del negocio: ${moneyH(dinero)}${deudaTarjetas ? ` · Deuda en tarjetas: ${moneyH(deudaTarjetas)}` : ''}` : '');
  cont.innerHTML = lista.length ? lista.map(c => {
    const est = cuentasEstado[c.id] || { saldo: 0 };
    const credito = c.tipo === 'Crédito';
    const vinc = est.vinculadaA ? fvCuenta(est.vinculadaA) : null;
    const detalle = [t(c.tipo), c.banco, c.moneda === 'USD' ? 'US$' : '', vinc ? `Usa el saldo de ${vinc.nombre}` : ''].filter(Boolean).map(escapeHtml).join(' · ');
    const cuerpo = credito
      ? `<p class="text-[11px] text-slate-400">Usado</p>
         <p class="text-lg font-bold text-white">${moneyHC(est.usado || 0, c)}</p>
         ${est.disponible != null ? `<p class="text-[11px] text-slate-400">Disponible: ${moneyHC(est.disponible, c)}</p>` : ''}`
      : `<p class="text-[11px] text-slate-400">Saldo</p>
         <p class="text-lg font-bold ${est.saldo < 0 ? 'text-rose-400' : 'text-white'}">${moneyHC(est.saldo, c)}</p>`;
    return `
      <div class="fv-card p-4 space-y-2" style="border-left: 3px solid ${escapeHtml(c.color || '#3B82F6')}">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <p class="text-sm font-semibold text-white truncate">${escapeHtml(c.nombre)}</p>
            <p class="text-[11px] text-slate-400 truncate">${detalle}</p>
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" onclick="openCuentaModal('${c.id}')" class="p-1.5 rounded-lg text-slate-400 hover:text-white" title="Editar">${fvIcon('edit')}</button>
            <button type="button" onclick="eliminarCuenta('${c.id}')" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-300" title="Eliminar">${fvIcon('trash')}</button>
          </div>
        </div>
        ${cuerpo}
        <div class="flex flex-wrap gap-2 pt-1">
          ${credito && (est.usado || 0) > 0 ? `<button type="button" onclick="openNegTrModal('Transferencia', { destino: '${c.id}', usd: ${Number(est.usado) || 0} })" class="fv-btn-primary">Pagar tarjeta</button>` : ''}
          ${!vinc ? `<button type="button" onclick="openAjusteModal('${c.id}')" class="fv-btn-secondary">Ajustar saldo</button>` : ''}
        </div>
      </div>`;
  }).join('') : fvVacio('Agrega las cuentas y tarjetas del negocio (banco, efectivo de caja, Yape, tarjeta de crédito), en soles o dólares.', '+ Nueva cuenta', "openCuentaModal('', true)", 'md:col-span-2');

  const ym = negMesActivo();
  const tr = negMovCache.filter(m => NEG_TIPOS_TR.includes(m.tipo) && m.fecha.startsWith(ym));
  setHtml('neg-lista-tr', tr.length ? tr.map(negFilaTrHtml).join('')
    : '<p class="text-xs text-slate-400 py-3 text-center">Sin aportes, retiros ni transferencias este mes.</p>');
}

function negNombreCuenta(id, sinCuenta = 'Sin cuenta') {
  const c = fvCuenta(id);
  return c ? c.nombre : t(sinCuenta);
}

function negFilaTrHtml(m) {
  const color = m.tipo === 'Aporte' ? 'text-emerald-400' : m.tipo === 'Retiro' ? 'text-amber-400' : 'text-blue-400';
  const titulo = `${t(NEG_TR_TEXTOS[m.tipo].titulo)}: ${negNombreCuenta(m.cuenta_id, 'Tu bolsillo')} → ${negNombreCuenta(m.cuenta_destino_id, 'Sin cuenta')}`;
  const detalle = [formatFechaCorta(m.fecha), m.descripcion].filter(Boolean).map(escapeHtml).join(' · ');
  return `
    <div class="flex items-center justify-between gap-3 py-2.5">
      <div class="min-w-0">
        <p class="text-sm text-white truncate">${escapeHtml(titulo)}</p>
        <p class="text-[11px] text-slate-400 truncate">${detalle}</p>
      </div>
      <div class="flex items-center gap-1 shrink-0">
        <span class="text-sm font-semibold ${color} mr-1">${moneyH(m.monto)}</span>
        <button type="button" onclick="editarNegMov('${m.id}')" class="p-1.5 rounded-lg text-slate-400 hover:text-white" title="Editar">${fvIcon('edit')}</button>
        <button type="button" onclick="eliminarNegMov('${m.id}')" class="p-1.5 rounded-lg text-slate-400 hover:text-rose-300" title="Eliminar">${fvIcon('trash')}</button>
      </div>
    </div>`;
}

// --- Aporte / Retiro / Transferencia ---
function negTrError(msg) {
  const el = document.getElementById('negtr-error');
  el.textContent = msg || '';
  el.classList.toggle('hidden', !msg);
}

function openNegTrModal(tipo, opciones = {}) {
  if (!negocioActivo) return openNegocioModal(false);
  const mov = opciones.mov || null;
  const tx = NEG_TR_TEXTOS[tipo];
  document.getElementById('negtr-form').reset();
  negTrError('');
  document.getElementById('negtr-edit-id').value = mov?.id || '';
  document.getElementById('negtr-tipo').value = tipo;
  document.getElementById('negtr-modal-title').textContent = mov ? `Editar: ${t(tx.titulo)}` : tx.titulo;
  document.getElementById('negtr-ayuda').textContent = tx.ayuda;
  document.getElementById('negtr-origen-label').textContent = tx.origen;
  document.getElementById('negtr-destino-label').textContent = tx.destino;
  document.getElementById('negtr-fecha').value = mov?.fecha || getLocalTodayISO();
  document.getElementById('negtr-nota').value = mov?.descripcion || '';
  if (tipo === 'Aporte') {
    negLlenarCuentas('negtr-origen', { negocio: false, ninguna: 'Dinero de mi bolsillo (sin cuenta)', valor: mov?.cuenta_id });
    negLlenarCuentas('negtr-destino', { personales: false, ninguna: null, valor: mov?.cuenta_destino_id });
  } else if (tipo === 'Retiro') {
    negLlenarCuentas('negtr-origen', { personales: false, ninguna: null, valor: mov?.cuenta_id });
    negLlenarCuentas('negtr-destino', { negocio: false, ninguna: 'Sin cuenta (efectivo en mano)', valor: mov?.cuenta_destino_id });
  } else {
    negLlenarCuentas('negtr-origen', { ninguna: null, valor: mov?.cuenta_id });
    negLlenarCuentas('negtr-destino', { personales: false, ninguna: null, valor: mov?.cuenta_destino_id || opciones.destino });
  }
  document.getElementById('negtr-tc').value = mov?.tipo_cambio || '';
  document.getElementById('negtr-monto').value = mov?.monto ?? '';
  if (!mov && opciones.usd) {
    // Pagar tarjeta: se propone el monto usado (en soles si la tarjeta es en dólares)
    const c = fvCuenta(opciones.destino);
    document.getElementById('negtr-monto').value = fvRedondear(fvASoles(opciones.usd, c)).toFixed(2);
  }
  negActualizarUSD('negtr');
  if (mov?.monto_cuenta) document.getElementById('negtr-usd').value = mov.monto_cuenta;
  if (!mov && opciones.usd && cuentaEsUSD(opciones.destino)) {
    document.getElementById('negtr-usd').value = Number(opciones.usd).toFixed(2);
    negTcDesdeUsd('negtr');
  }
  if (!negCuentasDelNegocio().length && tipo !== 'Retiro') {
    negTrError('Primero crea una cuenta del negocio (Cuentas del negocio → + Nueva cuenta).');
  }
  openModal('negtr-modal');
}

document.getElementById('negtr-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  negTrError('');
  const id = document.getElementById('negtr-edit-id').value;
  const tipo = document.getElementById('negtr-tipo').value;
  const monto = fvRedondear(document.getElementById('negtr-monto').value);
  const origen = document.getElementById('negtr-origen').value || null;
  const destino = document.getElementById('negtr-destino').value || null;
  const fecha = document.getElementById('negtr-fecha').value;
  const nota = document.getElementById('negtr-nota').value.trim();
  if (!(monto > 0)) return negTrError('Escribe un monto mayor a 0.');
  if (tipo !== 'Aporte' && !origen) return negTrError('Elige de qué cuenta sale el dinero.');
  if (tipo !== 'Retiro' && !destino) return negTrError('Elige a qué cuenta entra el dinero.');
  if (origen && origen === destino) return negTrError('Elige dos cuentas distintas.');
  const moneda = negMonedaPayload('negtr', monto);
  const anterior = id ? negMovCache.find(m => m.id === id) : null;
  const errSaldo = origen ? negValidarSaldo(origen, monto, cuentaEsUSD(origen) ? moneda.monto_cuenta : null, anterior) : '';
  if (errSaldo) return negTrError(errSaldo);

  const payload = {
    negocio_id: negocioActivo.id, tipo, fecha, monto,
    categoria: NEG_TR_TEXTOS[tipo].titulo,
    descripcion: nota, cliente: '', medio_pago: '',
    cuenta_id: origen, cuenta_destino_id: destino, venta_id: null,
    ...moneda
  };
  const { data, error } = id
    ? await sb.from('negocio_movimientos').update(payload).eq('id', id).select()
    : await sb.from('negocio_movimientos').insert([payload]).select();
  if (error) {
    const falta = /cuenta_id|cuenta_destino_id|monto_cuenta|tipo_check|violates check/i.test(error.message || '');
    return negTrError(falta ? 'Falta preparar la base de datos para las cuentas del negocio (script 21).' : 'No se pudo guardar: ' + error.message);
  }
  // Retiro: en lo personal es un Ingreso enlazado al retiro
  if (tipo === 'Retiro' && data?.[0]) {
    const ingreso = {
      tipo: 'Ingreso', clasificacion: 'Ingreso Variable', categoria: 'Retiro de mi negocio',
      detalle_items: '', fecha, mes_fiscal: fecha.slice(0, 7), aplicar_presupuesto: false,
      num_operacion: '', voucher_url: '', responsable: getActiveUserName(), origen: 'Movimiento',
      monto, medio_pago: destino ? getCuentaNombre(destino) : 'Sin cuenta',
      cuenta_id: destino, cuenta_destino_id: null,
      nota: `Retiro de ${negocioActivo.nombre}${nota ? ` · ${nota}` : ''}`,
      negocio_mov_id: data[0].id
    };
    const { data: existe } = id ? await sb.from('transacciones').select('id').eq('negocio_mov_id', id) : { data: [] };
    const { error: e2 } = existe?.length
      ? await sb.from('transacciones').update(ingreso).eq('negocio_mov_id', id)
      : await sb.from('transacciones').insert([ingreso]);
    if (e2) showNotifyModal('El retiro se guardó, pero no el ingreso personal: ' + e2.message, 'Error', 'error');
    loadMonthTransactions();
  }
  closeModal('negtr-modal');
  showToast(id ? 'Movimiento actualizado.' : tipo === 'Aporte' ? 'Aporte registrado.' : tipo === 'Retiro' ? 'Retiro registrado. Ya figura como ingreso en tus finanzas personales.' : 'Transferencia registrada.');
  await Promise.all([loadNegocioMovimientos(), loadCuentas()]);
});
