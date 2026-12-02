// =========================================================================
// 1. CONFIGURACIÓN SUPABASE — FINVAULT
// =========================================================================
const SUPABASE_URL = 'https://uehcgpfgsvisetfluaeq.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_5tTi5_xEcJmip48Kag9-MQ_i8trbXkP';
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let allTransactions = [];
let previousBalance = 0;
let allWarranties = [];
let charts = {};

// =========================================================================
// 2. CLASIFICACIÓN DEPENDIENTE DEL TIPO (INGRESO VS GASTO)
// =========================================================================
const CLASIFICACIONES_POR_TIPO = {
  gasto: [
    { value: 'Gasto Fijo', label: 'Gasto Fijo (Servicios, mantenimiento)' },
    { value: 'Gasto Fuerte', label: 'Gasto Fuerte (Equipamiento, compras mayores)' },
    { value: 'Gasto Hormiga', label: 'Gasto Hormiga (Antojos, cafés, taxis cortos)' },
    { value: 'Cuota Deuda', label: 'Cuota Deuda (Hipoteca, préstamo, tarjetas)' }
  ],
  ingreso: [
    { value: 'Sueldo / Mensual', label: 'Sueldo / Mensual (Ingreso regular fijo)' },
    { value: 'Extra / Bono', label: 'Extra / Bono (Grati, freelance, ventas)' },
    { value: 'Junta / Ahorro', label: 'Junta / Ahorro (Cobro de junta o fondo)' },
    { value: 'Préstamo / Devolución', label: 'Préstamo / Devolución (Reembolsos)' }
  ]
};

function updateClasificacionOptions(tipoSelectId, clasifSelectId, catInputId, selectedValue = null) {
  const tipo = document.getElementById(tipoSelectId).value;
  const clasifSelect = document.getElementById(clasifSelectId);
  const opciones = CLASIFICACIONES_POR_TIPO[tipo] || CLASIFICACIONES_POR_TIPO.gasto;

  clasifSelect.innerHTML = opciones.map(op => `<option value="${op.value}">${op.label}</option>`).join('');
  if (selectedValue && opciones.some(op => op.value === selectedValue)) clasifSelect.value = selectedValue;

  if (catInputId) {
    const catInput = document.getElementById(catInputId);
    catInput.setAttribute('list', tipo === 'ingreso' ? 'categorias-ingreso' : 'categorias-gasto');
    catInput.placeholder = tipo === 'ingreso'
      ? 'Ej. Sueldo Mensual, Junta, Bono...'
      : 'Ej. Luz (Enel), Agua, Internet Win, Comida...';
  }
}

// =========================================================================
// 3. SANITIZACIÓN DE ENTRADAS (SIN EMOJIS + SOLO DÍGITOS EN OPERACIÓN)
// =========================================================================
function stripEmojis(str) {
  return str.replace(/[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\u{1F9B0}-\u{1F9B3}\u200D\uFE0F]/gu, '');
}

function initInputSanitizers() {
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!el || (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA')) return;
    if (['file', 'date', 'month', 'password'].includes(el.type)) return;

    if (el.classList.contains('only-digits')) {
      const cleanDigits = el.value.replace(/\D/g, '');
      if (el.value !== cleanDigits) el.value = cleanDigits;
      return;
    }

    if (['text', 'email'].includes(el.type) || el.tagName === 'TEXTAREA') {
      const cleanText = stripEmojis(el.value);
      if (el.value !== cleanText) el.value = cleanText;
    }
  });
}

// =========================================================================
// 4. FECHAS LOCALES Y REGLA DE 90 DÍAS
// =========================================================================
function getLocalDateISO(dateObj = new Date()) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getTodayISO() { return getLocalDateISO(); }

function getThreeMonthsAgoISO() {
  const d = new Date();
  d.setMonth(d.getMonth() - 3);
  return getLocalDateISO(d);
}

function isEditableWithin3Months(createdAtISO) {
  const limit = new Date();
  limit.setMonth(limit.getMonth() - 3);
  return new Date(createdAtISO) >= limit;
}

function syncMesContableFromFecha() {
  const fecha = document.getElementById('tx-fecha').value;
  if (fecha) document.getElementById('tx-mes-contable').value = fecha.slice(0, 7);
}

function initDateLimits() {
  const today = getTodayISO();
  const min3m = getThreeMonthsAgoISO();

  const txFecha = document.getElementById('tx-fecha');
  txFecha.value = today;
  txFecha.min = min3m;
  txFecha.max = today;

  document.getElementById('tx-mes-contable').value = today.slice(0, 7);
  document.getElementById('w-inicio').max = today;
  document.getElementById('month-filter').value = today.slice(0, 7);
}

// =========================================================================
// 5. AUTENTICACIÓN Y NAVEGACIÓN
// =========================================================================
document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  const errEl = document.getElementById('login-error');
  errEl.classList.add('hidden');

  const { error } = await sb.auth.signInWithPassword({ email, password });
  if (error) {
    errEl.textContent = 'Credenciales inválidas: ' + error.message;
    errEl.classList.remove('hidden');
  } else {
    checkSession();
  }
});

async function logout() {
  await sb.auth.signOut();
  location.reload();
}

function togglePasswordVisibility() {
  const input = document.getElementById('login-password');
  const btn = document.getElementById('toggle-password-btn');
  const iconShow = document.getElementById('eye-icon-show');
  const iconHide = document.getElementById('eye-icon-hide');

  const isHidden = input.type === 'password';
  input.type = isHidden ? 'text' : 'password';

  iconShow.classList.toggle('hidden', isHidden);
  iconHide.classList.toggle('hidden', !isHidden);
  btn.setAttribute('aria-label', isHidden ? 'Ocultar contraseña' : 'Mostrar contraseña');
  btn.setAttribute('aria-pressed', String(isHidden));
  input.focus();
}

async function checkSession() {
  const { data: { session } } = await sb.auth.getSession();
  if (session) {
    document.getElementById('auth-screen').classList.add('hidden');
    document.getElementById('app-screen').classList.remove('hidden');
    document.getElementById('user-email-display').textContent = session.user.email;
    initDateLimits();
    updateClasificacionOptions('tx-tipo', 'tx-clasificacion', 'tx-categoria');
    await Promise.all([loadMonthData(), loadDebts(), loadWarranties()]);
  } else {
    document.getElementById('auth-screen').classList.remove('hidden');
    document.getElementById('app-screen').classList.add('hidden');
    document.getElementById('login-password').type = 'password';
    document.getElementById('eye-icon-show')?.classList.remove('hidden');
    document.getElementById('eye-icon-hide')?.classList.add('hidden');
  }
}

document.getElementById('month-filter').addEventListener('change', loadMonthData);

function switchTab(tabName) {
  ['dashboard', 'registro', 'recurrentes', 'garantias'].forEach(t => {
    document.getElementById(`view-${t}`).classList.add('hidden');
    const btn = document.getElementById(`tab-${t}`);
    btn.classList.remove('bg-emerald-600', 'text-white');
    btn.classList.add('bg-slate-800/70', 'text-slate-300');
  });
  document.getElementById(`view-${tabName}`).classList.remove('hidden');
  const activeBtn = document.getElementById(`tab-${tabName}`);
  activeBtn.classList.remove('bg-slate-800/70', 'text-slate-300');
  activeBtn.classList.add('bg-emerald-600', 'text-white');
}

function openModal(id) { document.getElementById(id).classList.remove('hidden'); }
function closeModal(id) { document.getElementById(id).classList.add('hidden'); }

// =========================================================================
// 6. STORAGE PRIVADO (SUBIDA Y SIGNED URLS)
// =========================================================================
async function uploadPrivateFile(file, folder) {
  if (!file) return null;
  const ext = file.name.split('.').pop();
  const fileName = `${folder}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await sb.storage.from('comprobantes').upload(fileName, file);
  if (error) throw new Error('Error subiendo archivo: ' + error.message);
  return fileName;
}

async function openSignedFile(path) {
  if (!path) return;
  const { data, error } = await sb.storage.from('comprobantes').createSignedUrl(path, 120);
  if (error) return alert('No se pudo abrir el documento: ' + error.message);
  window.open(data.signedUrl, '_blank');
}

// =========================================================================
// 7. DASHBOARD, ARRASTRE DE SALDO ANTERIOR Y GRÁFICOS
// =========================================================================
async function loadMonthData() {
  const mes = document.getElementById('month-filter').value;
  const { data: txs } = await sb
    .from('transacciones')
    .select('*')
    .eq('mes_contable', mes)
    .order('fecha_pago', { ascending: false })
    .order('created_at', { ascending: false });

  allTransactions = txs || [];

  const { data: prevTxs } = await sb.from('transacciones').select('tipo, monto').lt('mes_contable', mes);
  previousBalance = (prevTxs || []).reduce((acc, item) => {
    const m = Number(item.monto);
    return item.tipo === 'ingreso' ? acc + m : acc - m;
  }, 0);

  renderDashboard();
  renderTransactionsTable();
  await loadRecurrents();
}

function renderDashboard() {
  let ingresos = 0, ingJohnn = 0, ingYenifer = 0;
  let gastos = 0, countGastos = 0, hormiga = 0;
  const catMap = {}, tipoMap = {};

  allTransactions.forEach(tx => {
    const m = Number(tx.monto);
    if (tx.tipo === 'ingreso') {
      ingresos += m;
      if (tx.responsable === 'Johnn') ingJohnn += m;
      if (tx.responsable === 'Yenifer') ingYenifer += m;
    } else {
      gastos += m;
      countGastos++;
      if (tx.clasificacion === 'Gasto Hormiga') hormiga += m;
      catMap[tx.categoria] = (catMap[tx.categoria] || 0) + m;
      tipoMap[tx.clasificacion] = (tipoMap[tx.clasificacion] || 0) + m;
    }
  });

  const balanceMes = ingresos - gastos;
  const balanceDisponible = previousBalance + balanceMes;
  const pctHormiga = gastos > 0 ? ((hormiga / gastos) * 100).toFixed(1) : '0.0';

  document.getElementById('kpi-ingresos').textContent = `S/ ${ingresos.toFixed(2)}`;
  document.getElementById('kpi-ingresos-detalle').textContent = `Johnn: S/ ${ingJohnn.toFixed(0)} • Yenifer: S/ ${ingYenifer.toFixed(0)}`;
  document.getElementById('kpi-gastos').textContent = `S/ ${gastos.toFixed(2)}`;
  document.getElementById('kpi-gastos-count').textContent = `${countGastos} gastos registrados`;

  const balEl = document.getElementById('kpi-balance');
  balEl.textContent = `S/ ${balanceDisponible.toFixed(2)}`;
  balEl.className = `text-2xl font-bold mt-1 ${balanceDisponible >= 0 ? 'text-sky-400' : 'text-rose-400'}`;
  document.getElementById('kpi-balance-detalle').textContent = `Saldo ant: S/ ${previousBalance.toFixed(2)} • Mes: S/ ${balanceMes.toFixed(2)}`;

  document.getElementById('kpi-hormiga').textContent = `S/ ${hormiga.toFixed(2)}`;
  document.getElementById('kpi-hormiga-pct').textContent = `${pctHormiga}% del total gastado`;

  renderCharts(catMap, { Johnn: ingJohnn, Yenifer: ingYenifer }, tipoMap);
}

function renderCharts(catMap, ingMap, tipoMap) {
  const palette = ['#10B981', '#38BDF8', '#F59E0B', '#F43F5E', '#A78BFA', '#FB923C', '#2DD4BF', '#818CF8'];

  if (charts.cat) charts.cat.destroy();
  charts.cat = new Chart(document.getElementById('chartCategorias'), {
    type: 'doughnut',
    data: { labels: Object.keys(catMap), datasets: [{ data: Object.values(catMap), backgroundColor: palette, borderWidth: 0 }] },
    options: { plugins: { legend: { position: 'bottom', labels: { color: '#CBD5E1', font: { size: 10 } } } } }
  });

  if (charts.ing) charts.ing.destroy();
  charts.ing = new Chart(document.getElementById('chartIngresos'), {
    type: 'bar',
    data: { labels: ['Johnn', 'Yenifer'], datasets: [{ data: [ingMap.Johnn, ingMap.Yenifer], backgroundColor: ['#10B981', '#38BDF8'], borderRadius: 8 }] },
    options: {
      plugins: { legend: { display: false } },
      scales: {
        y: { ticks: { color: '#94A3B8', font: { size: 10 } }, grid: { color: 'rgba(148,163,184,0.1)' } },
        x: { ticks: { color: '#CBD5E1', font: { size: 11 } }, grid: { display: false } }
      }
    }
  });

  if (charts.tip) charts.tip.destroy();
  charts.tip = new Chart(document.getElementById('chartTipos'), {
    type: 'pie',
    data: { labels: Object.keys(tipoMap), datasets: [{ data: Object.values(tipoMap), backgroundColor: ['#F43F5E', '#F59E0B', '#38BDF8', '#A78BFA'], borderWidth: 0 }] },
    options: { plugins: { legend: { position: 'bottom', labels: { color: '#CBD5E1', font: { size: 10 } } } } }
  });
}

// =========================================================================
// 8. CRUD DE TRANSACCIONES (VER, REGISTRAR, EDITAR, ELIMINAR <= 90 DÍAS)
// =========================================================================
function renderTransactionsTable() {
  const fTipo = document.getElementById('filter-tipo').value;
  const fResp = document.getElementById('filter-responsable').value;
  const tbody = document.getElementById('tx-table-body');

  const filtered = allTransactions.filter(tx => {
    if (fTipo !== 'todos' && tx.tipo !== fTipo) return false;
    if (fResp !== 'todos' && tx.responsable !== fResp) return false;
    return true;
  });

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="py-6 text-center text-slate-500">No hay movimientos para este filtro.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(tx => {
    const isIngreso = tx.tipo === 'ingreso';
    const editable = isEditableWithin3Months(tx.created_at);
    const voucherBtn = tx.voucher_path ? `<button onclick="openSignedFile('${tx.voucher_path}')" title="Ver voucher" class="p-1.5 hover:bg-slate-800 rounded-lg text-emerald-400">📎</button>` : '';

    const actions = editable
      ? `<button onclick="viewTxDetail('${tx.id}')" title="Ver detalle" class="p-1.5 hover:bg-slate-800 rounded-lg text-slate-300">👁️</button>
         <button onclick="openEditTxModal('${tx.id}')" title="Editar (90 días)" class="p-1.5 hover:bg-slate-800 rounded-lg text-amber-400">✏️</button>
         <button onclick="deleteTransaction('${tx.id}', '${tx.voucher_path || ''}')" title="Eliminar (90 días)" class="p-1.5 hover:bg-rose-950/60 rounded-lg text-rose-400">🗑️</button>${voucherBtn}`
      : `<button onclick="viewTxDetail('${tx.id}')" title="Ver detalle" class="p-1.5 hover:bg-slate-800 rounded-lg text-slate-300">👁️</button>
         <span title="Bloqueado (> 90 días)" class="p-1.5 text-slate-500 cursor-not-allowed">🔒</span>${voucherBtn}`;

    return `
      <tr class="hover:bg-slate-800/30 transition">
        <td class="py-2.5 px-3 text-slate-300 whitespace-nowrap">${tx.fecha_pago}</td>
        <td class="py-2.5 px-3"><span class="px-2 py-0.5 rounded-full text-[10px] font-medium ${isIngreso ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'}">${tx.clasificacion}</span></td>
        <td class="py-2.5 px-3"><p class="font-medium text-white">${tx.categoria}</p>${tx.nota ? `<p class="text-[11px] text-slate-300/80">${tx.nota}</p>` : ''}</td>
        <td class="py-2.5 px-3 text-slate-300">${tx.responsable}</td>
        <td class="py-2.5 px-3 text-slate-300"><span>${tx.medio_pago}</span>${tx.numero_operacion ? `<span class="block text-[10px] text-slate-400">Op: ${tx.numero_operacion}</span>` : ''}</td>
        <td class="py-2.5 px-3 text-right font-semibold whitespace-nowrap ${isIngreso ? 'text-emerald-400' : 'text-rose-400'}">${isIngreso ? '+' : '-'} S/ ${Number(tx.monto).toFixed(2)}</td>
        <td class="py-2.5 px-3 text-center whitespace-nowrap">${actions}</td>
      </tr>`;
  }).join('');
}

function viewTxDetail(id) {
  const tx = allTransactions.find(t => t.id === id);
  if (!tx) return;
  document.getElementById('detail-tx-content').innerHTML = `
    <p><strong class="text-slate-400">Tipo:</strong> ${tx.tipo.toUpperCase()} (${tx.clasificacion})</p>
    <p><strong class="text-slate-400">Categoría:</strong> ${tx.categoria}</p>
    <p><strong class="text-slate-400">Monto:</strong> S/ ${Number(tx.monto).toFixed(2)}</p>
    <p><strong class="text-slate-400">Fecha real de pago:</strong> ${tx.fecha_pago}</p>
    <p><strong class="text-slate-400">Mes presupuestal:</strong> ${tx.mes_contable}</p>
    <p><strong class="text-slate-400">Responsable:</strong> ${tx.responsable}</p>
    <p><strong class="text-slate-400">Medio / Operación:</strong> ${tx.medio_pago} ${tx.numero_operacion ? `(Op: ${tx.numero_operacion})` : ''}</p>
    <p><strong class="text-slate-400">Nota:</strong> ${tx.nota || 'Sin descripción'}</p>
    <p><strong class="text-slate-400">Registrado en nube:</strong> ${new Date(tx.created_at).toLocaleString()}</p>`;
  openModal('modal-detail-tx');
}

function openEditTxModal(id) {
  const tx = allTransactions.find(t => t.id === id);
  if (!tx || !isEditableWithin3Months(tx.created_at)) return;

  document.getElementById('edit-id').value = tx.id;
  document.getElementById('edit-tipo').value = tx.tipo;
  updateClasificacionOptions('edit-tipo', 'edit-clasificacion', 'edit-categoria', tx.clasificacion);
  document.getElementById('edit-responsable').value = tx.responsable;
  document.getElementById('edit-monto').value = tx.monto;
  document.getElementById('edit-categoria').value = tx.categoria;
  document.getElementById('edit-mes-contable').value = tx.mes_contable;
  document.getElementById('edit-medio').value = tx.medio_pago;
  document.getElementById('edit-operacion').value = (tx.numero_operacion || '').replace(/\D/g, '');
  document.getElementById('edit-nota').value = stripEmojis(tx.nota || '');
  openModal('modal-edit-tx');
}

document.getElementById('form-edit-tx').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('edit-id').value;
  const payload = {
    tipo: document.getElementById('edit-tipo').value,
    responsable: document.getElementById('edit-responsable').value,
    clasificacion: document.getElementById('edit-clasificacion').value,
    monto: parseFloat(document.getElementById('edit-monto').value),
    categoria: stripEmojis(document.getElementById('edit-categoria').value).trim(),
    mes_contable: document.getElementById('edit-mes-contable').value,
    medio_pago: document.getElementById('edit-medio').value,
    numero_operacion: document.getElementById('edit-operacion').value.replace(/\D/g, '') || null,
    nota: stripEmojis(document.getElementById('edit-nota').value).trim() || null
  };

  const { error } = await sb.from('transacciones').update(payload).eq('id', id);
  if (error) return alert('Error al actualizar: ' + error.message);

  closeModal('modal-edit-tx');
  await loadMonthData();
});

async function deleteTransaction(id, voucherPath) {
  const tx = allTransactions.find(t => t.id === id);
  if (!tx || !isEditableWithin3Months(tx.created_at)) return alert('Este registro ya superó los 90 días.');
  if (!confirm(`¿Eliminar este ${tx.tipo} de S/ ${Number(tx.monto).toFixed(2)} (${tx.categoria})?`)) return;

  const { error } = await sb.from('transacciones').delete().eq('id', id);
  if (error) return alert('No se pudo eliminar: ' + error.message);

  if (voucherPath) await sb.storage.from('comprobantes').remove([voucherPath]);
  await loadMonthData();
}

document.getElementById('form-tx').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = document.getElementById('btn-save-tx');
  btn.disabled = true;
  btn.textContent = 'Guardando en FinVault...';

  try {
    const fechaPago = document.getElementById('tx-fecha').value;
    const mesContable = document.getElementById('tx-mes-contable').value || fechaPago.slice(0, 7);
    if (fechaPago > getTodayISO() || fechaPago < getThreeMonthsAgoISO()) {
      throw new Error('La fecha debe estar entre 3 meses atrás y hoy.');
    }

    const voucherPath = await uploadPrivateFile(document.getElementById('tx-voucher').files[0], 'vouchers');
    const payload = {
      tipo: document.getElementById('tx-tipo').value,
      responsable: document.getElementById('tx-responsable').value,
      clasificacion: document.getElementById('tx-clasificacion').value,
      categoria: stripEmojis(document.getElementById('tx-categoria').value).trim(),
      monto: parseFloat(document.getElementById('tx-monto').value),
      fecha_pago: fechaPago,
      mes_contable: mesContable,
      medio_pago: document.getElementById('tx-medio').value,
      numero_operacion: document.getElementById('tx-operacion').value.replace(/\D/g, '') || null,
      voucher_path: voucherPath,
      nota: stripEmojis(document.getElementById('tx-nota').value).trim() || null
    };

    const { error } = await sb.from('transacciones').insert([payload]);
    if (error) throw new Error(error.message);

    document.getElementById('form-tx').reset();
    initDateLimits();
    updateClasificacionOptions('tx-tipo', 'tx-clasificacion', 'tx-categoria');
    document.getElementById('month-filter').value = payload.mes_contable;
    await loadMonthData();
    switchTab('dashboard');
  } catch (err) {
    alert('Error al guardar: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Guardar en FinVault';
  }
});

// =========================================================================
// 9. PAGOS RECURRENTES Y DEUDAS EN PROGRESO
// =========================================================================
async function loadRecurrents() {
  const container = document.getElementById('recurrent-list');
  const { data: concepts } = await sb.from('conceptos_recurrentes').select('*').eq('activo', true).order('nombre');
  if (!concepts || !concepts.length) {
    container.innerHTML = `<p class="text-xs text-slate-500">Aún no hay conceptos recurrentes configurados.</p>`;
    return;
  }

  container.innerHTML = concepts.map(c => {
    const yaPagado = allTransactions.some(t => t.tipo === 'gasto' && t.categoria.toLowerCase() === c.nombre.toLowerCase());
    return `
      <div class="bg-slate-950/60 border border-slate-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p class="text-xs font-semibold text-white">${c.nombre}</p>
          <p class="text-[10px] text-slate-400">Resp: ${c.responsable}</p>
        </div>
        <div class="flex items-center gap-2">
          <input type="number" id="rec-val-${c.id}" value="${Number(c.monto_estimado).toFixed(2)}" step="0.01"
            class="w-24 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-right text-white" />
          ${yaPagado
            ? `<span class="px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 text-[11px] font-medium">✓ Pagado</span>`
            : `<button onclick="markRecurrentPaid('${c.id}', '${c.nombre}', '${c.responsable}')" class="bg-emerald-600 hover:bg-emerald-500 text-white px-3 py-1 rounded-lg text-xs font-medium">Pagar</button>`
          }
        </div>
      </div>`;
  }).join('');
}

async function markRecurrentPaid(id, nombre, responsable) {
  const monto = parseFloat(document.getElementById(`rec-val-${id}`).value);
  if (!monto || monto <= 0) return alert('Ingresa un monto válido.');

  const today = getTodayISO();
  const mesFiltro = document.getElementById('month-filter').value || today.slice(0, 7);
  const { error } = await sb.from('transacciones').insert([{
    tipo: 'gasto', responsable, clasificacion: 'Gasto Fijo', categoria: nombre,
    monto, fecha_pago: today, mes_contable: mesFiltro, medio_pago: 'Scotiabank', nota: 'Pago recurrente confirmado'
  }]);
  if (error) return alert('Error al registrar pago: ' + error.message);
  await loadMonthData();
}

document.getElementById('form-new-recurrent').addEventListener('submit', async (e) => {
  e.preventDefault();
  const { error } = await sb.from('conceptos_recurrentes').insert([{
    nombre: stripEmojis(document.getElementById('rec-nombre').value).trim(),
    monto_estimado: parseFloat(document.getElementById('rec-monto').value),
    responsable: document.getElementById('rec-responsable').value,
    activo: true
  }]);
  if (error) return alert(error.message);
  closeModal('modal-new-recurrent');
  document.getElementById('form-new-recurrent').reset();
  await loadMonthData();
});

async function loadDebts() {
  const container = document.getElementById('debts-list');
  const { data: debts } = await sb.from('deudas_cuotas').select('*').order('created_at', { ascending: false });
  if (!debts || !debts.length) {
    container.innerHTML = `<p class="text-xs text-slate-500">No hay deudas o metas registradas.</p>`;
    return;
  }

  container.innerHTML = debts.map(d => {
    const total = Number(d.monto_total), pagado = Number(d.monto_pagado);
    const pct = total > 0 ? Math.min(100, (pagado / total) * 100).toFixed(1) : 0;
    return `
      <div class="bg-slate-950/60 border border-slate-800 rounded-xl p-3 space-y-2">
        <div class="flex justify-between items-center">
          <p class="text-xs font-semibold text-white">${d.nombre}</p>
          <span class="text-[11px] font-bold text-sky-400">${pct}%</span>
        </div>
        <div class="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
          <div class="bg-sky-500 h-2 rounded-full" style="width: ${pct}%"></div>
        </div>
        <div class="flex justify-between items-center text-[11px] text-slate-400">
          <span>Pagado: S/ ${pagado.toFixed(2)} / S/ ${total.toFixed(2)}</span>
          <span>Falta: S/ ${Math.max(0, total - pagado).toFixed(2)}</span>
        </div>
        <div class="flex gap-2 pt-1">
          <input type="number" id="abono-${d.id}" placeholder="Monto abono" step="0.01" class="w-28 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-xs text-white" />
          <button onclick="abonarDeuda('${d.id}', ${pagado})" class="bg-sky-600 hover:bg-sky-500 text-white px-2.5 py-1 rounded-lg text-xs">Abonar</button>
        </div>
      </div>`;
  }).join('');
}

async function abonarDeuda(id, pagadoActual) {
  const abono = parseFloat(document.getElementById(`abono-${id}`).value);
  if (!abono || abono <= 0) return alert('Ingresa un monto válido.');
  const { error } = await sb.from('deudas_cuotas').update({ monto_pagado: pagadoActual + abono }).eq('id', id);
  if (error) return alert(error.message);
  await loadDebts();
}

document.getElementById('form-new-debt').addEventListener('submit', async (e) => {
  e.preventDefault();
  const { error } = await sb.from('deudas_cuotas').insert([{
    nombre: stripEmojis(document.getElementById('debt-nombre').value).trim(),
    monto_total: parseFloat(document.getElementById('debt-total').value),
    monto_pagado: parseFloat(document.getElementById('debt-pagado').value)
  }]);
  if (error) return alert(error.message);
  closeModal('modal-new-debt');
  document.getElementById('form-new-debt').reset();
  await loadDebts();
});

// =========================================================================
// 10. BÓVEDA DE GARANTÍAS
// =========================================================================
async function loadWarranties() {
  const { data } = await sb.from('garantias_equipos').select('*').order('fecha_fin', { ascending: true });
  allWarranties = data || [];
  renderWarrantiesTable();
}

function renderWarrantiesTable() {
  const tbody = document.getElementById('warranties-table-body');
  if (!allWarranties.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="py-6 text-center text-slate-500">No hay equipos registrados en la bóveda.</td></tr>`;
    return;
  }

  const today = new Date(getTodayISO());
  tbody.innerHTML = allWarranties.map(w => {
    const diffDays = Math.ceil((new Date(w.fecha_fin) - today) / (1000 * 60 * 60 * 24));
    let badge = `<span class="px-2 py-0.5 rounded-full text-[10px] bg-emerald-500/20 text-emerald-300">🟢 Vigente (${diffDays}d)</span>`;
    if (diffDays < 0) badge = `<span class="px-2 py-0.5 rounded-full text-[10px] bg-rose-500/20 text-rose-300">🔴 Vencida</span>`;
    else if (diffDays <= 30) badge = `<span class="px-2 py-0.5 rounded-full text-[10px] bg-amber-500/20 text-amber-300">🟡 Por vencer (${diffDays}d)</span>`;

    const editable = isEditableWithin3Months(w.created_at);
    return `
      <tr class="hover:bg-slate-800/30">
        <td class="py-2.5 px-3 font-medium text-white">${w.equipo}</td>
        <td class="py-2.5 px-3 text-slate-300">${w.tienda}</td>
        <td class="py-2.5 px-3 text-slate-300">${w.fecha_inicio}</td>
        <td class="py-2.5 px-3 text-slate-300">${w.fecha_fin}</td>
        <td class="py-2.5 px-3">${badge}</td>
        <td class="py-2.5 px-3 text-center space-x-1">
          ${w.boleta_path ? `<button onclick="openSignedFile('${w.boleta_path}')" class="text-emerald-400 hover:underline">📎 Boleta</button>` : '<span class="text-slate-600">-</span>'}
          ${w.voucher_path ? `<button onclick="openSignedFile('${w.voucher_path}')" class="text-sky-400 hover:underline">📎 Voucher</button>` : ''}
        </td>
        <td class="py-2.5 px-3 text-center whitespace-nowrap">
          ${editable
            ? `<button onclick="openWarrantyModal('${w.id}')" title="Editar (90 días)" class="p-1 text-amber-400">✏️</button>
               <button onclick="deleteWarranty('${w.id}', '${w.boleta_path || ''}', '${w.voucher_path || ''}')" title="Eliminar (90 días)" class="p-1 text-rose-400">🗑️</button>`
            : `<span title="Bloqueado (> 90 días)" class="text-slate-500">🔒</span>`
          }
        </td>
      </tr>`;
  }).join('');
}

function openWarrantyModal(id = null) {
  document.getElementById('form-warranty').reset();
  document.getElementById('w-id').value = id || '';
  document.getElementById('w-inicio').max = getTodayISO();

  if (id) {
    const w = allWarranties.find(x => x.id === id);
    if (!w || !isEditableWithin3Months(w.created_at)) return;
    document.getElementById('modal-warranty-title').textContent = 'Editar Equipo y Garantía';
    document.getElementById('w-equipo').value = stripEmojis(w.equipo);
    document.getElementById('w-tienda').value = stripEmojis(w.tienda);
    document.getElementById('w-inicio').value = w.fecha_inicio;
    document.getElementById('w-fin').value = w.fecha_fin;
  } else {
    document.getElementById('modal-warranty-title').textContent = 'Registrar Equipo y Garantía';
  }
  openModal('modal-warranty');
}

document.getElementById('form-warranty').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = document.getElementById('btn-save-warranty');
  btn.disabled = true;
  btn.textContent = 'Guardando...';

  try {
    const id = document.getElementById('w-id').value;
    const inicio = document.getElementById('w-inicio').value;
    const fin = document.getElementById('w-fin').value;
    if (fin <= inicio) throw new Error('La fecha de fin debe ser posterior a la fecha de compra.');

    const payload = {
      equipo: stripEmojis(document.getElementById('w-equipo').value).trim(),
      tienda: stripEmojis(document.getElementById('w-tienda').value).trim(),
      fecha_inicio: inicio,
      fecha_fin: fin
    };

    const boletaFile = document.getElementById('w-boleta').files[0];
    const voucherFile = document.getElementById('w-voucher').files[0];
    if (boletaFile) payload.boleta_path = await uploadPrivateFile(boletaFile, 'garantias');
    if (voucherFile) payload.voucher_path = await uploadPrivateFile(voucherFile, 'garantias');

    const { error } = id
      ? await sb.from('garantias_equipos').update(payload).eq('id', id)
      : await sb.from('garantias_equipos').insert([payload]);
    if (error) throw new Error(error.message);

    closeModal('modal-warranty');
    await loadWarranties();
  } catch (err) {
    alert('Error: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Guardar Garantía';
  }
});

async function deleteWarranty(id, boletaPath, voucherPath) {
  const w = allWarranties.find(x => x.id === id);
  if (!w || !isEditableWithin3Months(w.created_at)) return;
  if (!confirm(`¿Eliminar la garantía de "${w.equipo}"?`)) return;

  const { error } = await sb.from('garantias_equipos').delete().eq('id', id);
  if (error) return alert(error.message);

  const toRemove = [boletaPath, voucherPath].filter(Boolean);
  if (toRemove.length) await sb.storage.from('comprobantes').remove(toRemove);
  await loadWarranties();
}

// =========================================================================
// INICIO DE LA APLICACIÓN
// =========================================================================
initInputSanitizers();
checkSession();