// ============================================================================
// FinVault · Idioma y moneda
// El español es el texto original de la app. Para inglés y portugués, los
// textos se traducen al mostrarse (diccionario + frases con datos variables).
// La moneda solo cambia el símbolo que se muestra: no convierte montos.
// Los datos guardados en Supabase (categorías, etc.) siguen en español.
// ============================================================================
const FV_LANGS = {
  es: { nombre: 'Español', locale: 'es-PE' },
  en: { nombre: 'English', locale: 'en-US' },
  pt: { nombre: 'Português', locale: 'pt-BR' }
};

const FV_MONEDAS = {
  PEN: { simbolo: 'S/', nombre: { es: 'Sol peruano', en: 'Peruvian sol', pt: 'Sol peruano' } },
  USD: { simbolo: 'US$', nombre: { es: 'Dólar estadounidense', en: 'US dollar', pt: 'Dólar americano' } },
  EUR: { simbolo: '€', nombre: { es: 'Euro', en: 'Euro', pt: 'Euro' } },
  BRL: { simbolo: 'R$', nombre: { es: 'Real brasileño', en: 'Brazilian real', pt: 'Real' } },
  MXN: { simbolo: '$', nombre: { es: 'Peso mexicano', en: 'Mexican peso', pt: 'Peso mexicano' } },
  COP: { simbolo: '$', nombre: { es: 'Peso colombiano', en: 'Colombian peso', pt: 'Peso colombiano' } },
  CLP: { simbolo: '$', nombre: { es: 'Peso chileno', en: 'Chilean peso', pt: 'Peso chileno' } },
  ARS: { simbolo: '$', nombre: { es: 'Peso argentino', en: 'Argentine peso', pt: 'Peso argentino' } },
  BOB: { simbolo: 'Bs', nombre: { es: 'Boliviano', en: 'Boliviano', pt: 'Boliviano' } },
  GBP: { simbolo: '£', nombre: { es: 'Libra esterlina', en: 'Pound sterling', pt: 'Libra esterlina' } }
};

function fvDetectLang() {
  const guardado = localStorage.getItem('fv-lang');
  if (FV_LANGS[guardado]) return guardado;
  const nav = (navigator.language || 'es').slice(0, 2).toLowerCase();
  return FV_LANGS[nav] ? nav : 'es';
}

const FV_LANG = fvDetectLang();
const FV_MONEDA = FV_MONEDAS[localStorage.getItem('fv-currency')] ? localStorage.getItem('fv-currency') : 'PEN';
const FV_SIMBOLO = FV_MONEDAS[FV_MONEDA].simbolo;
const FV_LOCALE = FV_LANGS[FV_LANG].locale;
document.documentElement.lang = FV_LANG;

// Cambiar idioma o moneda recarga la página para que todo se vuelva a dibujar.
// Se recuerda el módulo abierto para volver a él después de recargar.
function fvRecargarEnMismoModulo() {
  const abierto = document.querySelector('#app-screen:not(.hidden) .module-view:not(.hidden)');
  if (abierto?.id) sessionStorage.setItem('fv-modulo', abierto.id);
  location.reload();
}

function setFvLang(lang) {
  if (!FV_LANGS[lang] || lang === FV_LANG) return;
  localStorage.setItem('fv-lang', lang);
  fvRecargarEnMismoModulo();
}

function setFvMoneda(code) {
  if (!FV_MONEDAS[code] || code === FV_MONEDA) return;
  localStorage.setItem('fv-currency', code);
  fvRecargarEnMismoModulo();
}

// --- Traducción ---
const FV_DICT = {}; // 'texto en español' -> { en, pt }
function fvAdd(lista) {
  lista.forEach(([es, en, pt]) => { FV_DICT[es] = { en, pt }; });
}

const FV_PATTERNS = []; // [regex sobre el texto en español, en, pt] (en/pt: texto con $1.. o función)
function fvAddPatterns(lista) {
  lista.forEach(([re, en, pt]) => FV_PATTERNS.push({ re, en, pt }));
}

const FV_LETRA = /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/;

function fvBuscar(core, profundidad = 0) {
  const e = FV_DICT[core];
  if (e && e[FV_LANG] != null) return e[FV_LANG];
  const dividido = fvDividir(core, profundidad);
  if (dividido != null) return dividido;
  for (const p of FV_PATTERNS) {
    const m = core.match(p.re);
    if (!m) continue;
    const rep = p[FV_LANG];
    if (rep == null) continue;
    const r = typeof rep === 'function' ? rep(...m) : core.replace(p.re, rep);
    if (r != null) return r;
  }
  return null;
}

// Frases con separadores ("2026-12-01 • Yape • Por:"): se traduce cada parte.
function fvDividir(core, profundidad) {
  if (profundidad >= 2 || !/\s[•·→]\s|\s[•·]$|^[•·]\s/.test(core)) return null;
  let cambio = false;
  const partes = core.split(/(\s*[•·→]\s*)/).map((parte, i) => {
    if (i % 2 || !parte) return parte;
    const tr = fvTraducirParte(parte, profundidad + 1);
    if (tr !== parte) cambio = true;
    return tr;
  });
  return cambio ? partes.join('') : null;
}

// Traduce un pedazo, probando también sin adornos al inicio/fin.
function fvTraducirParte(core, profundidad = 0) {
  let r = fvBuscar(core, profundidad);
  if (r != null) return r;
  const ini = core.match(/^[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ¿¡"“]*/)[0];
  const resto = core.slice(ini.length);
  const fin = resto.match(/[\s•·|:;,✓✕🎉\uFE0F]*$/u)[0];
  const medio = resto.slice(0, resto.length - fin.length);
  if ((ini || fin) && medio) {
    const inner = fvBuscar(medio, profundidad);
    if (inner != null) return ini + inner + fin;
  }
  return core;
}

// Para usar dentro de los patrones: traduce un dato si se conoce, si no lo deja igual.
function tx_(s) { return fvTraducirParte(s, 1); }

// Traduce una frase completa. Devuelve el mismo texto si no la conoce.
function fvTraducir(texto) {
  if (FV_LANG === 'es' || !texto || !FV_LETRA.test(texto)) return texto;
  const lead = texto.match(/^\s*/)[0];
  const trail = texto.match(/\s*$/)[0];
  const core = texto.trim().replace(/\s+/g, ' ');
  const r = fvTraducirParte(core);
  return r === core ? texto : lead + r + trail;
}

function fvMonedaTexto(texto) {
  return FV_SIMBOLO === 'S/' || !texto || texto.indexOf('S/') < 0 ? texto : texto.replace(/S\//g, FV_SIMBOLO);
}

// t(): para textos que arma el código (gráficos, Excel, mensajes).
function t(texto, params) {
  let r = fvMonedaTexto(fvTraducir(texto));
  if (params) r = r.replace(/\{(\w+)\}/g, (_, k) => (params[k] ?? ''));
  return r;
}

// --- Traducción automática de la pantalla ---
const FV_ATRIBUTOS = ['placeholder', 'title', 'aria-label'];
const FV_ACTIVO = FV_LANG !== 'es' || FV_SIMBOLO !== 'S/';

function fvTraducirNodo(nodo) {
  if (nodo.nodeType === 3) {
    const p = nodo.parentNode;
    if (!p || p.nodeName === 'SCRIPT' || p.nodeName === 'STYLE' || p.nodeName === 'TEXTAREA') return;
    if (p.closest && p.closest('[data-no-i18n]')) return;
    const v = nodo.nodeValue;
    const n = fvMonedaTexto(fvTraducir(v));
    if (n !== v) nodo.nodeValue = n;
    else if (window.FV_DEBUG_MISS && FV_LETRA.test(v) && !nodo.__fvHecho) window.FV_DEBUG_MISS.add(v.trim().replace(/\s+/g, ' '));
    if (window.FV_DEBUG_MISS) nodo.__fvHecho = true;
    return;
  }
  if (nodo.nodeType !== 1) return;
  if (nodo.hasAttribute('data-no-i18n')) return;
  FV_ATRIBUTOS.forEach(a => {
    const v = nodo.getAttribute(a);
    if (v) {
      const n = fvMonedaTexto(fvTraducir(v));
      if (n !== v) nodo.setAttribute(a, n);
    }
  });
  if (nodo.nodeName === 'OPTGROUP' && nodo.label) {
    const n = fvTraducir(nodo.label);
    if (n !== nodo.label) nodo.label = n;
  }
  for (let c = nodo.firstChild; c; c = c.nextSibling) fvTraducirNodo(c);
}

function fvIniciarTraduccion() {
  if (!FV_ACTIVO) return;
  document.title = t(document.title);
  fvTraducirNodo(document.body);
  new MutationObserver(muts => {
    muts.forEach(m => {
      if (m.type === 'childList') m.addedNodes.forEach(fvTraducirNodo);
      else if (m.type === 'characterData') fvTraducirNodo(m.target);
      else if (m.type === 'attributes') fvAtributo(m.target, m.attributeName);
    });
  }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: FV_ATRIBUTOS.concat(['label']) });
}

function fvAtributo(el, a) {
  if (a === 'label') {
    if (el.nodeName !== 'OPTGROUP') return;
    const n = fvTraducir(el.label);
    if (n !== el.label) el.label = n;
    return;
  }
  const v = el.getAttribute(a);
  if (!v) return;
  const n = fvMonedaTexto(fvTraducir(v));
  if (n !== v) el.setAttribute(a, n);
}

// --- Menú de idioma y moneda ---
function fvLlenarPreferencias() {
  const selL = document.getElementById('pref-lang');
  const selM = document.getElementById('pref-moneda');
  if (selL) {
    selL.innerHTML = Object.entries(FV_LANGS).map(([k, v]) => `<option value="${k}">${v.nombre}</option>`).join('');
    selL.value = FV_LANG;
  }
  if (selM) {
    selM.innerHTML = Object.entries(FV_MONEDAS).map(([k, v]) => `<option value="${k}">${v.simbolo} · ${v.nombre[FV_LANG]} (${k})</option>`).join('');
    selM.value = FV_MONEDA;
  }
  const btn = document.getElementById('pref-btn-label');
  if (btn) btn.textContent = `${FV_LANG.toUpperCase()} · ${FV_SIMBOLO}`;
}

function togglePrefMenu(e) {
  e?.stopPropagation();
  document.getElementById('pref-menu')?.classList.toggle('hidden');
}

document.addEventListener('click', e => {
  const menu = document.getElementById('pref-menu');
  if (menu && !menu.classList.contains('hidden') && !e.target.closest('#pref-menu') && !e.target.closest('#pref-btn')) {
    menu.classList.add('hidden');
  }
});
// --- Pantallas, menús y formularios ---
fvAdd([
  ['FinVault • Gestión Financiera', 'FinVault • Financial Management', 'FinVault • Gestão Financeira'],
  ['Control Financiero & Patrimonio', 'Financial Control & Net Worth', 'Controle Financeiro & Patrimônio'],
  ['Correo electrónico', 'Email', 'E-mail'],
  ['Contraseña', 'Password', 'Senha'],
  ['Ingresar', 'Sign in', 'Entrar'],
  ['Usuario', 'User', 'Usuário'],
  ['Clave', 'Password', 'Senha'],
  ['Salir', 'Log out', 'Sair'],
  ['Resumen y Reportes', 'Summary & Reports', 'Resumo e Relatórios'],
  ['Registrar Movimiento', 'Record Transaction', 'Registrar Movimentação'],
  ['Tarjetas y Cuentas', 'Cards & Accounts', 'Cartões e Contas'],
  ['Presupuestos', 'Budgets', 'Orçamentos'],
  ['Metas de Ahorro', 'Savings Goals', 'Metas de Economia'],
  ['Lo que me deben', 'Money Owed to Me', 'O que me devem'],
  ['Pagos Recurrentes y Deudas', 'Recurring Payments & Debts', 'Pagamentos Recorrentes e Dívidas'],
  ['Bóveda de Garantías & Equipamiento', 'Warranty & Equipment Vault', 'Cofre de Garantias & Equipamentos'],
  ['Mantenimiento de Usuarios', 'User Management', 'Gestão de Usuários'],
  ['Sesión activa', 'Active session', 'Sessão ativa'],
  ['Cambiar Clave', 'Change Password', 'Alterar Senha'],
  ['Cerrar Sesión', 'Log Out', 'Encerrar Sessão'],
  ['Panorama financiero consolidado del periodo seleccionado', 'Consolidated financial overview for the selected period', 'Panorama financeiro consolidado do período selecionado'],
  ['Guardar', 'Save', 'Salvar'],
  ['Editar', 'Edit', 'Editar'],
  ['Ingresos del Mes', 'Income This Month', 'Receitas do Mês'],
  ['Egresos / Gastos del Mes', 'Expenses This Month', 'Despesas do Mês'],
  ['Balance Disponible Real', 'Real Available Balance', 'Saldo Disponível Real'],
  ['Gastos Hormiga', 'Small Expenses', 'Gastos Formiga'],
  ['Gastado hoy', 'Spent today', 'Gasto hoje'],
  ['Esta semana', 'This week', 'Esta semana'],
  ['Promedio diario', 'Daily average', 'Média diária'],
  ['Promedio semanal', 'Weekly average', 'Média semanal'],
  ['Próximos pagos', 'Upcoming payments', 'Próximos pagamentos'],
  ['Presupuestos del mes', 'This month\'s budgets', 'Orçamentos do mês'],
  ['Ver todos', 'View all', 'Ver todos'],
  ['Egresos por Categoría', 'Expenses by Category', 'Despesas por Categoria'],
  ['Distribución de Gastos', 'Spending Breakdown', 'Distribuição de Gastos'],
  ['Tipos de Ingresos', 'Income Types', 'Tipos de Receita'],
  ['Gasto por cuenta / tarjeta', 'Spending by account / card', 'Gasto por conta / cartão'],
  ['Gasto por día', 'Spending by day', 'Gasto por dia'],
  ['Historial Consolidado (Movimientos, Recurrentes y Cuotas)', 'Consolidated History (Transactions, Recurring & Installments)', 'Histórico Consolidado (Movimentações, Recorrentes e Parcelas)'],
  ['Todos los orígenes', 'All sources', 'Todas as origens'],
  ['Movimientos', 'Transactions', 'Movimentações'],
  ['Movimiento', 'Transaction', 'Movimentação'],
  ['Pagos Recurrentes', 'Recurring Payments', 'Pagamentos Recorrentes'],
  ['Recurrente', 'Recurring', 'Recorrente'],
  ['Cuotas / Deudas', 'Installments / Debts', 'Parcelas / Dívidas'],
  ['Deuda', 'Debt', 'Dívida'],
  ['Mostrar', 'Show', 'Mostrar'],
  ['Exportar Excel', 'Export to Excel', 'Exportar Excel'],
  ['Anterior', 'Previous', 'Anterior'],
  ['Siguiente', 'Next', 'Próxima'],
  ['Control diario de ingresos y egresos con detalle de compra y sustento', 'Daily tracking of income and expenses with purchase details and receipts', 'Controle diário de receitas e despesas com detalhes da compra e comprovantes'],
  ['Tipo', 'Type', 'Tipo'],
  ['Todos', 'All', 'Todos'],
  ['Todas', 'All', 'Todas'],
  ['Egreso', 'Expense', 'Despesa'],
  ['Ingreso', 'Income', 'Receita'],
  ['Egresos', 'Expenses', 'Despesas'],
  ['Ingresos', 'Income', 'Receitas'],
  ['Transferencia', 'Transfer', 'Transferência'],
  ['Transferencias', 'Transfers', 'Transferências'],
  ['+ Nuevo movimiento', '+ New transaction', '+ Nova movimentação'],
  ['Programación mensual de servicios y amortización de deudas', 'Monthly schedule of bills and debt repayments', 'Programação mensal de contas e amortização de dívidas'],
  ['Pagos recurrentes', 'Recurring payments', 'Pagamentos recorrentes'],
  ['Deudas', 'Debts', 'Dívidas'],
  ['Desde (Día/Venc.)', 'From (Day/Due)', 'De (Dia/Venc.)'],
  ['Hasta (Día/Venc.)', 'To (Day/Due)', 'Até (Dia/Venc.)'],
  ['Categoría', 'Category', 'Categoria'],
  ['Clasificación', 'Classification', 'Classificação'],
  ['+ Nuevo recurrente', '+ New recurring', '+ Novo recorrente'],
  ['Avance General de Deudas', 'Overall Debt Progress', 'Progresso Geral das Dívidas'],
  ['Desde (Venc.)', 'From (Due)', 'De (Venc.)'],
  ['Hasta (Venc.)', 'To (Due)', 'Até (Venc.)'],
  ['Estado', 'Status', 'Status'],
  ['Activa', 'Active', 'Ativa'],
  ['Pagada', 'Paid', 'Paga'],
  ['+ Nueva deuda', '+ New debt', '+ Nova dívida'],
  ['Saldo de cada cuenta, crédito usado y próximos pagos de tus tarjetas', 'Balance of each account, credit used and upcoming card payments', 'Saldo de cada conta, crédito usado e próximos pagamentos dos seus cartões'],
  ['Pagar tarjeta / Transferir', 'Pay card / Transfer', 'Pagar cartão / Transferir'],
  ['Nueva cuenta', 'New account', 'Nova conta'],
  ['Tarjetas de crédito', 'Credit cards', 'Cartões de crédito'],
  ['Compras en cuotas', 'Installment purchases', 'Compras parceladas'],
  ['Débito, billeteras y efectivo', 'Debit, wallets and cash', 'Débito, carteiras e dinheiro'],
  ['Límites mensuales para el total, una clasificación o una categoría. Avisan al 80% y al 100%.', 'Monthly limits for the total, a classification or a category. You get alerts at 80% and 100%.', 'Limites mensais para o total, uma classificação ou uma categoria. Avisam aos 80% e aos 100%.'],
  ['Nuevo presupuesto', 'New budget', 'Novo orçamento'],
  ['Solo cuentan los egresos con "Aplicar a presupuesto" marcado. Los pagos de tarjeta y transferencias no cuentan.', 'Only expenses with "Apply to budget" checked count. Card payments and transfers don\'t count.', 'Só contam as despesas com "Aplicar ao orçamento" marcado. Pagamentos de cartão e transferências não contam.'],
  ['Cada meta tiene su cuenta de ahorro. Aportar es transferir dinero a ella: no cuenta como gasto.', 'Each goal has its own savings account. Contributing means transferring money to it: it doesn\'t count as an expense.', 'Cada meta tem sua conta de economia. Contribuir é transferir dinheiro para ela: não conta como gasto.'],
  ['Nueva meta', 'New goal', 'Nova meta'],
  ['Prestar y cobrar mueven el saldo de tus cuentas, pero no cuentan como gasto ni ingreso.', 'Lending and collecting move your account balances, but they don\'t count as expense or income.', 'Emprestar e receber movimentam o saldo das suas contas, mas não contam como despesa nem receita.'],
  ['Nuevo préstamo', 'New loan', 'Novo empréstimo'],
  ['Resguardo digital de equipos, modelos, boletas y certificados de garantía', 'Digital storage for equipment, models, receipts and warranty certificates', 'Arquivo digital de equipamentos, modelos, notas fiscais e certificados de garantia'],
  ['Registrar Equipo', 'Register Equipment', 'Registrar Equipamento'],
  ['Gestión de accesos operativos, perfiles y restablecimiento de contraseñas', 'Access management, profiles and password resets', 'Gestão de acessos, perfis e redefinição de senhas'],
  ['Crear Nuevo Usuario', 'Create New User', 'Criar Novo Usuário'],
  ['Primer Nombre', 'First Name', 'Primeiro Nome'],
  ['Apellido', 'Last Name', 'Sobrenome'],
  ['Correo Electrónico', 'Email', 'E-mail'],
  ['Contraseña (mín. 6)', 'Password (min. 6)', 'Senha (mín. 6)'],
  ['Rol', 'Role', 'Função'],
  ['Registrar Usuario', 'Register User', 'Registrar Usuário'],
  ['Usuarios Registrados', 'Registered Users', 'Usuários Registrados'],
  ['Actividad, Conectividad y Frecuencia de Uso', 'Activity, Connectivity & Usage Frequency', 'Atividade, Conectividade e Frequência de Uso'],
  ['Resumen de inicios de sesión y tiempo activo por usuario operativo', 'Summary of logins and active time per user', 'Resumo de logins e tempo ativo por usuário'],
  ['Actualizar', 'Refresh', 'Atualizar'],
  ['Historial Reciente de Conexiones', 'Recent Connection History', 'Histórico Recente de Conexões'],
  ['Inicio de Sesión', 'Login', 'Login'],
  ['Última Actividad', 'Last Activity', 'Última Atividade'],
  ['Tiempo Conectado', 'Time Connected', 'Tempo Conectado'],
  ['Registrar Ingreso o Egreso', 'Record Income or Expense', 'Registrar Receita ou Despesa'],
  ['Editar Movimiento', 'Edit Transaction', 'Editar Movimentação'],
  ['Fecha real egreso/ingreso', 'Actual date of expense/income', 'Data real da despesa/receita'],
  ['Detalle de productos comprados', 'Details of items purchased', 'Detalhe dos produtos comprados'],
  ['Monto (S/)', 'Amount (S/)', 'Valor (S/)'],
  ['Cuenta / tarjeta', 'Account / card', 'Conta / cartão'],
  ['Cuotas', 'Installments', 'Parcelas'],
  ['Cuota del banco (opcional)', 'Bank installment (optional)', 'Parcela do banco (opcional)'],
  ['N° operación (letras/números)', 'Transaction no. (letters/numbers)', 'Nº da operação (letras/números)'],
  ['Aplicar a presupuesto', 'Apply to budget', 'Aplicar ao orçamento'],
  ['Adjuntar Voucher (Foto o PDF)', 'Attach Receipt (Photo or PDF)', 'Anexar Comprovante (Foto ou PDF)'],
  ['Seleccionar o cambiar archivo...', 'Select or change file...', 'Selecionar ou trocar arquivo...'],
  ['Voucher adjunto (clic para cambiar)', 'Receipt attached (click to change)', 'Comprovante anexado (clique para trocar)'],
  ['Subir', 'Upload', 'Enviar'],
  ['Nota (texto sin emojis)', 'Note (text without emojis)', 'Nota (texto sem emojis)'],
  ['Cancelar', 'Cancel', 'Cancelar'],
  ['Guardar movimiento', 'Save transaction', 'Salvar movimentação'],
  ['Nuevo Pago Recurrente', 'New Recurring Payment', 'Novo Pagamento Recorrente'],
  ['Editar Pago Recurrente', 'Edit Recurring Payment', 'Editar Pagamento Recorrente'],
  ['Descripción del servicio', 'Service description', 'Descrição do serviço'],
  ['Monto mensual (S/)', 'Monthly amount (S/)', 'Valor mensal (S/)'],
  ['Fecha de vencimiento', 'Due date', 'Data de vencimento'],
  ['Registrar Deuda', 'Record Debt', 'Registrar Dívida'],
  ['Editar Deuda', 'Edit Debt', 'Editar Dívida'],
  ['Descripción de la deuda', 'Debt description', 'Descrição da dívida'],
  ['Próximo vencimiento', 'Next due date', 'Próximo vencimento'],
  ['Monto total (S/)', 'Total amount (S/)', 'Valor total (S/)'],
  ['Ya pagado (S/)', 'Already paid (S/)', 'Já pago (S/)'],
  ['Total cuotas', 'Total installments', 'Total de parcelas'],
  ['Cuotas pagadas', 'Installments paid', 'Parcelas pagas'],
  ['Pendientes', 'Pending', 'Pendentes'],
  ['Monto mensual fijo (S/)', 'Fixed monthly amount (S/)', 'Valor mensal fixo (S/)'],
  ['Guardar Deuda', 'Save Debt', 'Salvar Dívida'],
  ['Procesar Pago', 'Process Payment', 'Processar Pagamento'],
  ['Procesar pago', 'Process payment', 'Processar pagamento'],
  ['Editar monto', 'Edit amount', 'Editar valor'],
  ['Fecha real de pago', 'Actual payment date', 'Data real do pagamento'],
  ['N° operación', 'Transaction no.', 'Nº da operação'],
  ['Adjuntar comprobante...', 'Attach receipt...', 'Anexar comprovante...'],
  ['Nota (sin emojis)', 'Note (no emojis)', 'Nota (sem emojis)'],
  ['Registrar Equipo y Garantía', 'Register Equipment & Warranty', 'Registrar Equipamento e Garantia'],
  ['Equipo', 'Equipment', 'Equipamento'],
  ['Modelo', 'Model', 'Modelo'],
  ['Tienda', 'Store', 'Loja'],
  ['Fecha de compra', 'Purchase date', 'Data da compra'],
  ['Fin de garantía', 'Warranty end', 'Fim da garantia'],
  ['Adjuntar Boleta (Foto o PDF)', 'Attach Receipt (Photo or PDF)', 'Anexar Nota Fiscal (Foto ou PDF)'],
  ['Seleccionar boleta...', 'Select receipt...', 'Selecionar nota fiscal...'],
  ['Adjuntar Certificado de Garantía (Foto o PDF)', 'Attach Warranty Certificate (Photo or PDF)', 'Anexar Certificado de Garantia (Foto ou PDF)'],
  ['Seleccionar garantía...', 'Select warranty...', 'Selecionar garantia...'],
  ['Guardar Equipo', 'Save Equipment', 'Salvar Equipamento'],
  ['Editar Usuario', 'Edit User', 'Editar Usuário'],
  ['Correo', 'Email', 'E-mail'],
  ['Restablecer Contraseña (opcional)', 'Reset Password (optional)', 'Redefinir Senha (opcional)'],
  ['Guardar Cambios', 'Save Changes', 'Salvar Alterações'],
  ['Cambiar Mi Contraseña', 'Change My Password', 'Alterar Minha Senha'],
  ['Nueva Contraseña (mín. 6)', 'New Password (min. 6)', 'Nova Senha (mín. 6)'],
  ['Confirmar Nueva Contraseña', 'Confirm New Password', 'Confirmar Nova Senha'],
  ['Actualizar Contraseña', 'Update Password', 'Atualizar Senha'],
  ['Tarjeta de crédito', 'Credit card', 'Cartão de crédito'],
  ['Débito / cuenta bancaria', 'Debit / bank account', 'Débito / conta bancária'],
  ['Billetera (Yape, Plin...)', 'Digital wallet (Yape, Plin...)', 'Carteira digital (Yape, Plin...)'],
  ['Efectivo', 'Cash', 'Dinheiro'],
  ['Crédito', 'Credit', 'Crédito'],
  ['Débito', 'Debit', 'Débito'],
  ['Billetera', 'Wallet', 'Carteira'],
  ['Ahorro', 'Savings', 'Poupança'],
  ['Color', 'Color', 'Cor'],
  ['Nombre', 'Name', 'Nome'],
  ['Banco / entidad', 'Bank / institution', 'Banco / instituição'],
  ['Saldo actual (S/)', 'Current balance (S/)', 'Saldo atual (S/)'],
  ['Monto usado hoy (S/)', 'Amount used today (S/)', 'Valor usado hoje (S/)'],
  ['Lo que tienes hoy en esta cuenta. Desde aquí FinVault suma y resta tus movimientos.', 'What you have in this account today. From here on, FinVault adds and subtracts your transactions.', 'O que você tem hoje nesta conta. A partir daqui, o FinVault soma e subtrai suas movimentações.'],
  ['Lo que ya debes en la tarjeta hoy, antes de registrar nuevas compras.', 'What you already owe on the card today, before recording new purchases.', 'O que você já deve no cartão hoje, antes de registrar novas compras.'],
  ['Límite (S/)', 'Limit (S/)', 'Limite (S/)'],
  ['Día de corte', 'Statement day', 'Dia de fechamento'],
  ['Día de pago', 'Payment day', 'Dia de pagamento'],
  ['Archivar', 'Archive', 'Arquivar'],
  ['Mueve dinero entre tus cuentas. No cuenta como ingreso ni como egreso del mes, porque el gasto ya se registró al comprar.', 'Move money between your accounts. It doesn\'t count as income or expense for the month, because the expense was already recorded when you bought.', 'Movimente dinheiro entre suas contas. Não conta como receita nem despesa do mês, porque o gasto já foi registrado na compra.'],
  ['Desde', 'From', 'De'],
  ['Hacia', 'To', 'Para'],
  ['Fecha', 'Date', 'Data'],
  ['Nota', 'Note', 'Nota'],
  ['Registrar', 'Record', 'Registrar'],
  ['Nueva meta de ahorro', 'New savings goal', 'Nova meta de economia'],
  ['Editar meta', 'Edit goal', 'Editar meta'],
  ['Meta (S/)', 'Goal (S/)', 'Meta (S/)'],
  ['Ya tengo ahorrado (S/)', 'Already saved (S/)', 'Já economizei (S/)'],
  ['Hasta', 'Until', 'Até'],
  ['Eliminar meta', 'Delete goal', 'Excluir meta'],
  ['Editar préstamo', 'Edit loan', 'Editar empréstimo'],
  ['¿A quién?', 'To whom?', 'Para quem?'],
  ['Sale de', 'Comes out of', 'Sai de'],
  ['Si el préstamo es antiguo y ese dinero ya no está en tus cuentas, elige "Sin cuenta".', 'If the loan is old and that money is no longer in your accounts, choose "No account".', 'Se o empréstimo é antigo e esse dinheiro já não está nas suas contas, escolha "Sem conta".'],
  ['Me paga hasta (opcional)', 'Pays me back by (optional)', 'Me paga até (opcional)'],
  ['Nota (opcional)', 'Note (optional)', 'Nota (opcional)'],
  ['Eliminar', 'Delete', 'Excluir'],
  ['Registrar abono', 'Record payment', 'Registrar pagamento'],
  ['Entra a', 'Goes into', 'Entra em'],
  ['Guardar abono', 'Save payment', 'Salvar pagamento'],
  ['Editar presupuesto', 'Edit budget', 'Editar orçamento'],
  ['Aplica a', 'Applies to', 'Aplica-se a'],
  ['Todo el mes (todos los egresos)', 'Whole month (all expenses)', 'Mês inteiro (todas as despesas)'],
  ['Todo el mes', 'Whole month', 'Mês inteiro'],
  ['Una clasificación (p. ej. Gasto Hormiga)', 'A classification (e.g. Small Expenses)', 'Uma classificação (ex. Gastos Formiga)'],
  ['Una categoría (p. ej. Supermercado)', 'A category (e.g. Supermarket)', 'Uma categoria (ex. Supermercado)'],
  ['Cuál', 'Which one', 'Qual'],
  ['Límite mensual (S/)', 'Monthly limit (S/)', 'Limite mensal (S/)'],
  ['Activo (se aplica todos los meses)', 'Active (applies every month)', 'Ativo (aplica-se todos os meses)'],
  ['Ajustar saldo', 'Adjust balance', 'Ajustar saldo'],
  ['Ajustar usado', 'Adjust amount used', 'Ajustar valor usado'],
  ['Saldo real hoy (S/)', 'Actual balance today (S/)', 'Saldo real hoje (S/)'],
  ['Monto usado real hoy (S/)', 'Actual amount used today (S/)', 'Valor usado real hoje (S/)'],
  ['Ajustar', 'Adjust', 'Ajustar'],
  ['Operación Exitosa', 'Success', 'Operação Concluída'],
  ['Aceptar', 'OK', 'OK'],
  ['Confirmar acción', 'Confirm action', 'Confirmar ação'],
  ['Confirmar eliminación', 'Confirm deletion', 'Confirmar exclusão'],
  ['Sí, eliminar', 'Yes, delete', 'Sim, excluir'],
  ['tu@correo.com', 'you@email.com', 'voce@email.com'],
  ['usuario@correo.com', 'user@email.com', 'usuario@email.com'],
  ['Mostrar contraseña', 'Show password', 'Mostrar senha'],
  ['Alternar menú', 'Toggle menu', 'Alternar menu'],
  ['Ocultar montos', 'Hide amounts', 'Ocultar valores'],
  ['Mostrar montos', 'Show amounts', 'Mostrar valores'],
  ['Cambiar a modo oscuro', 'Switch to dark mode', 'Mudar para modo escuro'],
  ['Cambiar a modo claro', 'Switch to light mode', 'Mudar para modo claro'],
  ['Cambiar mi contraseña', 'Change my password', 'Alterar minha senha'],
  ['Registro rápido', 'Quick entry', 'Registro rápido'],
  ['Registro rápido: "25 almuerzo yape", "sueldo 4200 bcp", "1200 tv io 6 cuotas"', 'Quick entry: "25 lunch yape", "salary 4200 bcp", "1200 tv io 6 installments"', 'Registro rápido: "25 almoço yape", "salário 4200 bcp", "1200 tv io 6 parcelas"'],
  ['Ej. Pollo, arroz, leche, verduras...', 'E.g. Chicken, rice, milk, vegetables...', 'Ex. Frango, arroz, leite, verduras...'],
  ['Si tiene intereses', 'If it has interest', 'Se tiver juros'],
  ['Observación adicional...', 'Additional remarks...', 'Observação adicional...'],
  ['Detalle del pago...', 'Payment details...', 'Detalhe do pagamento...'],
  ['Mínimo 6 caracteres...', 'At least 6 characters...', 'Mínimo 6 caracteres...'],
  ['Ej. Viaje a Cusco', 'E.g. Trip to Cusco', 'Ex. Viagem a Cusco'],
  ['Ej. Para su pasaje', 'E.g. For their bus fare', 'Ex. Para a passagem'],
  ['Ej. Deuda Scotiabank / Pago familiar', 'E.g. Scotiabank debt / Family loan', 'Ex. Dívida Scotiabank / Empréstimo familiar'],
  ['Ver voucher', 'View receipt', 'Ver comprovante'],
  ['Ver Voucher', 'View Receipt', 'Ver Comprovante'],
  ['Voucher', 'Receipt', 'Comprovante'],
  ['Editar recurrente', 'Edit recurring', 'Editar recorrente'],
  ['Editar deuda', 'Edit debt', 'Editar dívida'],
  ['Listo', 'Done', 'Pronto'],
  ['Error', 'Error', 'Erro'],
  ['Pagar', 'Pay', 'Pagar'],
  ['Gestionar', 'Manage', 'Gerenciar'],
  ['Reabrir', 'Reopen', 'Reabrir'],
  ['Cerrados', 'Closed', 'Encerrados'],
  ['Perdido', 'Written off', 'Perdido'],
  ['Cobrado', 'Collected', 'Recebido'],
  ['Vencido', 'Overdue', 'Vencido'],
  ['Vencida', 'Expired', 'Vencida'],
  ['Falta cobrar', 'Still to collect', 'Falta receber'],
  ['Dar por perdido', 'Write off', 'Dar como perdido'],
  ['+ Registrar abono', '+ Record payment', '+ Registrar pagamento'],
  ['+ Registrar aporte', '+ Add contribution', '+ Registrar aporte'],
  ['Disponible', 'Available', 'Disponível'],
  ['Usado', 'Used', 'Usado'],
  ['A pagar', 'To pay', 'A pagar'],
  ['Por día', 'Per day', 'Por dia'],
  ['Por semana', 'Per week', 'Por semana'],
  ['Por mes', 'Per month', 'Por mês'],
  ['Fecha vencida', 'Past due date', 'Prazo vencido'],
  ['Vas atrasado', 'Behind schedule', 'Atrasado'],
  ['A tiempo', 'On track', 'No prazo'],
  ['Metas cumplidas', 'Goals reached', 'Metas cumpridas'],
  ['Dinero en cuentas', 'Money in accounts', 'Dinheiro em contas'],
  ['Dinero disponible', 'Available money', 'Dinheiro disponível'],
  ['Limpiar filtros', 'Clear filters', 'Limpar filtros'],
  ['🔎 Filtros', '🔎 Filters', '🔎 Filtros'],
  ['· se aplican al instante', '· applied instantly', '· aplicados na hora'],
  ['🔎 Filtrar:', '🔎 Filter:', '🔎 Filtrar:'],
  ['🔎 Filtrar por tipo:', '🔎 Filter by type:', '🔎 Filtrar por tipo:'],
  ['Tu sesión se cerró por inactividad. Vuelve a ingresar.', 'Your session was closed due to inactivity. Please sign in again.', 'Sua sessão foi encerrada por inatividade. Entre novamente.'],
  ['De ese monto, ¿cuánto ya está facturado y por pagar? (S/)', 'Of that amount, how much is already billed and due? (S/)', 'Desse valor, quanto já está faturado e a pagar? (S/)'],
  ['Lo que aparece en tu último estado de cuenta y aún no pagas. Si todo lo que debes son compras hechas después del último cierre, déjalo en 0: se cobrará en el próximo cierre.', 'What appears on your last statement and you have not paid yet. If everything you owe is from purchases after the last closing date, leave it at 0: it will be billed at the next closing.', 'O que aparece na sua última fatura e ainda não pagou. Se tudo o que deve são compras feitas depois do último fechamento, deixe 0: será cobrado no próximo fechamento.'],
  ['Mantenimiento de Categorías', 'Category Maintenance', 'Manutenção de Categorias'],
  ['Clasificaciones y categorías que ven todos los usuarios al registrar ingresos y gastos', 'Classifications and categories all users see when recording income and expenses', 'Classificações e categorias que todos os usuários veem ao registrar receitas e gastos'],
  ['Agregar categoría', 'Add category', 'Adicionar categoria'],
  ['Tipo de movimiento', 'Transaction type', 'Tipo de movimento'],
  ['Egreso (gastos)', 'Expense', 'Despesa'],
  ['Entrada al pozo compartido', 'Shared pool income', 'Entrada no fundo compartilhado'],
  ['Nombre de la nueva clasificación', 'New classification name', 'Nome da nova classificação'],
  ['Nombre de la categoría', 'Category name', 'Nome da categoria'],
  ['+ Agregar', '+ Add', '+ Adicionar'],
  ['Catálogo actual', 'Current catalog', 'Catálogo atual'],
  ['Ver ocultas', 'Show hidden', 'Ver ocultas'],
  ['Oculta', 'Hidden', 'Oculta'],
  ['Editar categoría', 'Edit category', 'Editar categoria'],
  ['Renombrar clasificación', 'Rename classification', 'Renomear classificação'],
  ['Guardar cambios', 'Save changes', 'Salvar alterações'],
  ['➕ Nueva clasificación…', '➕ New classification…', '➕ Nova classificação…'],
  ['Crédito usado', 'Credit used', 'Crédito usado'],
  ['Crédito disponible', 'Credit available', 'Crédito disponível'],
  ['Próximo pago', 'Next payment', 'Próximo pagamento'],
  ['Sin pagos pendientes', 'No pending payments', 'Sem pagamentos pendentes'],
  ['Agrega día de corte y de pago para ver tu fecha límite', 'Add statement and payment days to see your due date', 'Adicione dia de fechamento e de pagamento para ver seu vencimento'],
  ['Agrega día de corte a la tarjeta', 'Add a statement day to the card', 'Adicione dia de fechamento ao cartão'],
  ['vence hoy', 'due today', 'vence hoje'],
  ['vence mañana', 'due tomorrow', 'vence amanhã'],
  ['Hoy', 'Today', 'Hoje'],
  ['Mañana', 'Tomorrow', 'Amanhã'],
  ['Tarjeta', 'Card', 'Cartão'],
  ['Cuota', 'Installment', 'Parcela'],
  ['Sin cuenta', 'No account', 'Sem conta'],
  ['sin cuenta', 'no account', 'sem conta'],
  ['— Sin cuenta —', '— No account —', '— Sem conta —'],
  ['Sin cuentas: créalas en Tarjetas y Cuentas', 'No accounts: create them in Cards & Accounts', 'Sem contas: crie em Cartões e Contas'],
  ['Cuenta eliminada', 'Deleted account', 'Conta excluída'],
  ['otra cuenta', 'another account', 'outra conta'],
  ['Pagado este mes ✓', 'Paid this month ✓', 'Pago este mês ✓'],
  ['Liquidada ✓', 'Paid off ✓', 'Quitada ✓'],
  ['Cuota pagada este mes ✓', 'Installment paid this month ✓', 'Parcela paga este mês ✓'],
  ['Todo en orden', 'All good', 'Tudo em ordem'],
  ['Sin boleta', 'No receipt', 'Sem nota fiscal'],
  ['Sin garantía adjunta', 'No warranty attached', 'Sem garantia anexada'],
  ['Ver Boleta', 'View Receipt', 'Ver Nota Fiscal'],
  ['Ver Garantía', 'View Warranty', 'Ver Garantia'],
  ['Mayor uso', 'Most active', 'Maior uso'],
  ['Solo en el mes actual', 'Only in the current month', 'Só no mês atual'],
  ['Promedio diario × 7', 'Daily average × 7', 'Média diária × 7'],
  ['Sin datos', 'No data', 'Sem dados'],
  ['(sugerida)', '(suggested)', '(sugerida)'],
  ['(como antes)', '(as before)', '(como antes)'],
  ['Falta el monto', 'Amount missing', 'Falta o valor'],
  ['Desactivados:', 'Disabled:', 'Desativados:'],
  ['Desactivados', 'Disabled', 'Desativados'],
  ['Ingresos:', 'Logins:', 'Logins:'],
  ['Tiempo:', 'Time:', 'Tempo:'],
  ['Ajustar', 'Adjust', 'Ajustar'],
  ['Editar cuenta', 'Edit account', 'Editar conta'],
  ['Archivar cuenta', 'Archive account', 'Arquivar conta'],
  ['Eliminar cuenta', 'Delete account', 'Excluir conta'],
  ['Eliminar préstamo', 'Delete loan', 'Excluir empréstimo'],
  ['Pago Procesado', 'Payment Processed', 'Pagamento Processado'],
  ['Superadmin', 'Superadmin', 'Superadmin'],
  ['Rol: Usuario', 'Role: User', 'Função: Usuário']
]);
fvAdd([
  ['Idioma y moneda', 'Language & currency', 'Idioma e moeda'],
  ['Idioma', 'Language', 'Idioma'],
  ['Moneda', 'Currency', 'Moeda'],
  ['La moneda solo cambia el símbolo que ves: tus montos no se convierten.', 'The currency only changes the symbol you see: your amounts are not converted.', 'A moeda só muda o símbolo exibido: seus valores não são convertidos.']
]);
// --- Clasificaciones y categorías (se guardan en español; solo se muestran traducidas) ---
fvAdd([
  ['Abastecimiento / Compras', 'Groceries / Shopping', 'Abastecimento / Compras'],
  ['Mercado', 'Market', 'Feira'],
  ['Supermercado', 'Supermarket', 'Supermercado'],
  ['Tienda / Bodega', 'Corner store', 'Mercadinho'],
  ['Carnicería / Frutería', 'Butcher / Greengrocer', 'Açougue / Hortifrúti'],
  ['Gasto Fijo', 'Fixed Expense', 'Gasto Fixo'],
  ['Servicios Básicos', 'Utilities', 'Contas Básicas'],
  ['Internet / Telefonía', 'Internet / Phone', 'Internet / Telefonia'],
  ['Mantenimiento / Vivienda', 'Maintenance / Housing', 'Manutenção / Moradia'],
  ['Educación', 'Education', 'Educação'],
  ['Suscripciones / Streaming', 'Subscriptions / Streaming', 'Assinaturas / Streaming'],
  ['Gimnasio / Deporte', 'Gym / Sports', 'Academia / Esporte'],
  ['Seguros', 'Insurance', 'Seguros'],
  ['Gasto Fuerte', 'Major Expense', 'Gasto Grande'],
  ['Equipamiento / Hogar', 'Equipment / Home', 'Equipamentos / Casa'],
  ['Salud / Emergencias', 'Health / Emergencies', 'Saúde / Emergências'],
  ['Viajes / Eventos', 'Travel / Events', 'Viagens / Eventos'],
  ['Ropa / Calzado', 'Clothing / Shoes', 'Roupas / Calçados'],
  ['Gasto Hormiga', 'Small Expense', 'Gasto Formiga'],
  ['Snacks / Café', 'Snacks / Coffee', 'Lanches / Café'],
  ['Pasajes / Taxi corto', 'Fares / Short taxi', 'Passagens / Táxi curto'],
  ['Antojos / Delivery menor', 'Treats / Small delivery', 'Vontades / Delivery pequeno'],
  ['Deporte / Cancha', 'Sports / Court rental', 'Esporte / Quadra'],
  ['Cuota Deuda', 'Debt Installment', 'Parcela de Dívida'],
  ['Préstamo Bancario', 'Bank Loan', 'Empréstimo Bancário'],
  ['Préstamo Familiar / Directo', 'Family / Personal Loan', 'Empréstimo Familiar / Direto'],
  ['Tarjeta de Crédito', 'Credit Card', 'Cartão de Crédito'],
  ['Crédito Hipotecario', 'Mortgage', 'Financiamento Imobiliário'],
  ['Ingreso Fijo', 'Fixed Income', 'Receita Fixa'],
  ['Sueldo / Planilla', 'Salary / Payroll', 'Salário / Folha'],
  ['Honorarios / Recibo', 'Fees / Invoice', 'Honorários / Recibo'],
  ['Ingreso Variable', 'Variable Income', 'Receita Variável'],
  ['Bono / Gratificación', 'Bonus', 'Bônus / Gratificação'],
  ['Freelance / Extra', 'Freelance / Extra', 'Freelance / Extra'],
  ['Reembolso / Otros', 'Refund / Other', 'Reembolso / Outros'],
  ['Pago de tarjeta', 'Card payment', 'Pagamento de cartão'],
  ['Aporte a meta', 'Goal contribution', 'Aporte à meta'],
  ['Transferencia entre cuentas', 'Transfer between accounts', 'Transferência entre contas'],
  ['Préstamo otorgado', 'Loan given', 'Empréstimo concedido'],
  ['Cobro de préstamo', 'Loan repayment', 'Recebimento de empréstimo'],
  ['Préstamo no cobrado', 'Uncollected loan', 'Empréstimo não recebido'],
  ['Pérdida', 'Loss', 'Perda'],
  ['Viajes', 'Travel', 'Viagens'],
  ['Sueldo', 'Salary', 'Salário']
]);

// --- Mensajes y avisos ---
fvAdd([
  ['Correo o contraseña incorrectos.', 'Incorrect email or password.', 'E-mail ou senha incorretos.'],
  ['Revisa la cuota', 'Check the installment', 'Confira a parcela'],
  ['Saldo insuficiente', 'Insufficient balance', 'Saldo insuficiente'],
  ['Se editó el movimiento correctamente.', 'The transaction was updated.', 'A movimentação foi editada.'],
  ['Se registró movimiento correctamente.', 'The transaction was recorded.', 'A movimentação foi registrada.'],
  ['Movimiento Actualizado', 'Transaction Updated', 'Movimentação Atualizada'],
  ['Movimiento Registrado', 'Transaction Recorded', 'Movimentação Registrada'],
  ['¿Estás seguro de eliminar este registro? Si corresponde a una cuota de deuda, se revertirá el saldo pagado.', 'Are you sure you want to delete this record? If it\'s a debt installment, the paid amount will be reverted.', 'Tem certeza de que deseja excluir este registro? Se for uma parcela de dívida, o valor pago será revertido.'],
  ['Se eliminó el registro correctamente.', 'The record was deleted.', 'O registro foi excluído.'],
  ['Registro Eliminado', 'Record Deleted', 'Registro Excluído'],
  ['No hay registros en este periodo.', 'There are no records in this period.', 'Não há registros neste período.'],
  ['No hay movimientos registrados para el filtro seleccionado.', 'There are no transactions for the selected filter.', 'Não há movimentações para o filtro selecionado.'],
  ['No hay movimientos registrados en este mes para exportar.', 'There are no transactions this month to export.', 'Não há movimentações neste mês para exportar.'],
  ['Exportación Lista', 'Export Ready', 'Exportação Pronta'],
  ['Se editó el pago recurrente correctamente.', 'The recurring payment was updated.', 'O pagamento recorrente foi editado.'],
  ['Se registró pago recurrente correctamente.', 'The recurring payment was recorded.', 'O pagamento recorrente foi registrado.'],
  ['Pago Recurrente Actualizado', 'Recurring Payment Updated', 'Pagamento Recorrente Atualizado'],
  ['Pago Recurrente Registrado', 'Recurring Payment Recorded', 'Pagamento Recorrente Registrado'],
  ['No hay pagos recurrentes que coincidan con el filtro.', 'No recurring payments match the filter.', 'Nenhum pagamento recorrente corresponde ao filtro.'],
  ['Se editó la deuda correctamente.', 'The debt was updated.', 'A dívida foi editada.'],
  ['Se registró la deuda correctamente.', 'The debt was recorded.', 'A dívida foi registrada.'],
  ['Deuda Actualizada', 'Debt Updated', 'Dívida Atualizada'],
  ['Deuda Registrada', 'Debt Recorded', 'Dívida Registrada'],
  ['No hay deudas registradas para el filtro seleccionado.', 'There are no debts for the selected filter.', 'Não há dívidas para o filtro selecionado.'],
  ['Cuota procesada correctamente. El próximo vencimiento se actualizó al mes siguiente.', 'Installment processed. The next due date moved to next month.', 'Parcela processada. O próximo vencimento passou para o mês seguinte.'],
  ['Pago recurrente procesado y registrado en el historial correctamente.', 'Recurring payment processed and recorded in the history.', 'Pagamento recorrente processado e registrado no histórico.'],
  ['Aún no tienes presupuestos. Crea uno con "+ Nuevo presupuesto".', 'You don\'t have any budgets yet. Create one with "+ New budget".', 'Você ainda não tem orçamentos. Crie um com "+ Novo orçamento".'],
  ['Ya tienes un presupuesto para eso. Edítalo desde la lista.', 'You already have a budget for that. Edit it from the list.', 'Você já tem um orçamento para isso. Edite-o na lista.'],
  ['Ya existe', 'Already exists', 'Já existe'],
  ['Presupuesto actualizado.', 'Budget updated.', 'Orçamento atualizado.'],
  ['Presupuesto creado.', 'Budget created.', 'Orçamento criado.'],
  ['¿Eliminar este presupuesto? Tus movimientos no se tocan.', 'Delete this budget? Your transactions won\'t be touched.', 'Excluir este orçamento? Suas movimentações não serão alteradas.'],
  ['Presupuesto eliminado.', 'Budget deleted.', 'Orçamento excluído.'],
  ['No tienes tarjetas de crédito registradas.', 'You have no credit cards yet.', 'Você não tem cartões de crédito cadastrados.'],
  ['No tienes cuentas de débito, billeteras ni efectivo registradas.', 'You have no debit accounts, wallets or cash yet.', 'Você não tem contas de débito, carteiras nem dinheiro cadastrados.'],
  ['Aún no tienes cuentas. Crea tus tarjetas y cuentas con "+ Nueva cuenta".', 'You don\'t have any accounts yet. Create your cards and accounts with "+ New account".', 'Você ainda não tem contas. Crie seus cartões e contas com "+ Nova conta".'],
  ['Se actualizó la cuenta.', 'The account was updated.', 'A conta foi atualizada.'],
  ['Se creó la cuenta.', 'The account was created.', 'A conta foi criada.'],
  ['Cuenta guardada', 'Account saved', 'Conta salva'],
  ['La cuenta dejará de aparecer en las listas. Sus movimientos se conservan en el historial.', 'The account will no longer appear in lists. Its transactions stay in the history.', 'A conta deixará de aparecer nas listas. Suas movimentações continuam no histórico.'],
  ['La cuenta se archivó.', 'The account was archived.', 'A conta foi arquivada.'],
  ['Cuenta archivada', 'Account archived', 'Conta arquivada'],
  ['Cuenta archivada.', 'Account archived.', 'Conta arquivada.'],
  ['Cuenta eliminada.', 'Account deleted.', 'Conta excluída.'],
  ['Saldo ajustado.', 'Balance adjusted.', 'Saldo ajustado.'],
  ['Necesitas al menos dos cuentas para registrar un pago de tarjeta o una transferencia.', 'You need at least two accounts to record a card payment or a transfer.', 'Você precisa de pelo menos duas contas para registrar um pagamento de cartão ou uma transferência.'],
  ['Faltan cuentas', 'Accounts missing', 'Faltam contas'],
  ['Elige dos cuentas distintas.', 'Choose two different accounts.', 'Escolha duas contas diferentes.'],
  ['Revisa las cuentas', 'Check the accounts', 'Confira as contas'],
  ['Pago de tarjeta registrado.', 'Card payment recorded.', 'Pagamento de cartão registrado.'],
  ['Transferencia registrada.', 'Transfer recorded.', 'Transferência registrada.'],
  ['No tienes metas en curso. Crea una con "+ Nueva meta".', 'You have no goals in progress. Create one with "+ New goal".', 'Você não tem metas em andamento. Crie uma com "+ Nova meta".'],
  ['La fecha final debe ser posterior a la de inicio.', 'The end date must be after the start date.', 'A data final deve ser posterior à inicial.'],
  ['Revisa las fechas', 'Check the dates', 'Confira as datas'],
  ['Meta actualizada.', 'Goal updated.', 'Meta atualizada.'],
  ['Meta creada. Usa "Registrar aporte" para apartar dinero.', 'Goal created. Use "Add contribution" to set money aside.', 'Meta criada. Use "Registrar aporte" para separar dinheiro.'],
  ['Mueve el dinero primero', 'Move the money first', 'Mova o dinheiro primeiro'],
  ['Meta eliminada.', 'Goal deleted.', 'Meta excluída.'],
  ['Nadie te debe dinero. Registra un préstamo con "+ Nuevo préstamo".', 'Nobody owes you money. Record a loan with "+ New loan".', 'Ninguém te deve dinheiro. Registre um empréstimo com "+ Novo empréstimo".'],
  ['Revisa el monto', 'Check the amount', 'Confira o valor'],
  ['Préstamo actualizado.', 'Loan updated.', 'Empréstimo atualizado.'],
  ['Préstamo registrado. No cuenta como gasto.', 'Loan recorded. It doesn\'t count as an expense.', 'Empréstimo registrado. Não conta como gasto.'],
  ['Préstamo dado por perdido. Lo que faltaba quedó como egreso de hoy.', 'Loan written off. The remaining amount was recorded as today\'s expense.', 'Empréstimo dado como perdido. O que faltava ficou como despesa de hoje.'],
  ['Préstamo reabierto.', 'Loan reopened.', 'Empréstimo reaberto.'],
  ['Préstamo eliminado.', 'Loan deleted.', 'Empréstimo excluído.'],
  ['No hay equipos registrados en la bóveda.', 'There is no equipment in the vault.', 'Não há equipamentos no cofre.'],
  ['Se registró el equipo y su garantía correctamente.', 'The equipment and its warranty were recorded.', 'O equipamento e sua garantia foram registrados.'],
  ['Equipo Registrado', 'Equipment Recorded', 'Equipamento Registrado'],
  ['¿Deseas eliminar este equipo de la bóveda de garantías?', 'Do you want to delete this equipment from the warranty vault?', 'Deseja excluir este equipamento do cofre de garantias?'],
  ['Se eliminó el registro de garantía correctamente.', 'The warranty record was deleted.', 'O registro de garantia foi excluído.'],
  ['Usuario Creado', 'User Created', 'Usuário Criado'],
  ['Se editó el usuario correctamente.', 'The user was updated.', 'O usuário foi editado.'],
  ['Usuario Actualizado', 'User Updated', 'Usuário Atualizado'],
  ['Las contraseñas no coinciden.', 'The passwords don\'t match.', 'As senhas não coincidem.'],
  ['Validación', 'Validation', 'Validação'],
  ['Tu contraseña se ha actualizado correctamente.', 'Your password was updated.', 'Sua senha foi atualizada.'],
  ['Contraseña Actualizada', 'Password Updated', 'Senha Atualizada'],
  ['Aún no hay sesiones registradas de usuarios operativos.', 'There are no user sessions recorded yet.', 'Ainda não há sessões de usuários registradas.'],
  ['No tienes pagos en los próximos 30 días.', 'You have no payments in the next 30 days.', 'Você não tem pagamentos nos próximos 30 dias.'],
  ['Selecciona una categoría', 'Select a category', 'Selecione uma categoria'],
  ['Selecciona', 'Select', 'Selecione']
]);
fvAdd([
  ['Egresos (S/)', 'Expenses (S/)', 'Despesas (S/)'],
  ['Gasto (S/)', 'Spending (S/)', 'Gasto (S/)'],
  ['Origen', 'Source', 'Origem'],
  ['Detalle Compra', 'Purchase Details', 'Detalhe da Compra'],
  ['Medio de Pago', 'Payment Method', 'Meio de Pagamento'],
  ['Cuenta destino', 'Destination account', 'Conta de destino'],
  ['N° Operación', 'Transaction No.', 'Nº da Operação']
]);
// --- Frases con datos variables (el texto en español se reconoce con una expresión) ---
fvAdd([
  ['de', 'of', 'de'],
  ['quedan', 'remaining', 'restam'],
  ['excedido por', 'over by', 'excedido em'],
  ['falta', 'remaining', 'falta'],
  ['perdido', 'written off', 'perdido'],
  ['Cobraste', 'You collected', 'Você recebeu'],
  ['Te devolvió', 'Paid you back', 'Te devolveu'],
  ['Ahorraste', 'You saved', 'Você economizou'],
  ['Te deben', 'You are owed', 'Te devem'],
  ['A esta fecha deberías llevar', 'By now you should have', 'Até hoje você deveria ter'],
  ['Ahorrado en metas', 'Saved in goals', 'Economizado em metas'],
  ['Línea de crédito', 'Credit limit', 'Limite de crédito'],
  ['Cuotas por mes', 'Installments per month', 'Parcelas por mês'],
  ['Falta pagar', 'Still to pay', 'Falta pagar'],
  ['intereses', 'interest', 'juros'],
  ['sin intereses', 'no interest', 'sem juros'],
  ['/mes', '/month', '/mês'],
  ['Pagado', 'Paid', 'Pago'],
  ['Cuota fija', 'Fixed installment', 'Parcela fixa'],
  ['Registrar pago', 'Record payment', 'Registrar pagamento'],
  ['hoy', 'today', 'hoje'],
  ['ayer', 'yesterday', 'ontem'],
  ['Por', 'By', 'Por'],
  ['Monto', 'Amount', 'Valor'],
  ['Compras', 'Items', 'Compras'],
  ['30 días', '30 days', '30 dias'],
  ['mes anterior', 'previous month', 'mês anterior'],
  ['Cuenta', 'Account', 'Conta'],
  ['otra persona', 'someone', 'outra pessoa']
]);

fvAddPatterns([
  [/^(\d+) registros$/, '$1 records', '$1 registros'],
  [/^(\d+) registros del mes$/, '$1 records this month', '$1 registros do mês'],
  [/^Ahorro: (.+)$/, 'Savings: $1', 'Economia: $1'],
  [/^Tasa de ahorro: (.+)$/, 'Savings rate: $1', 'Taxa de economia: $1'],
  [/^Flujo del mes: (.+)$/, 'Month cash flow: $1', 'Fluxo do mês: $1'],
  [/^Hoy, en (\d+) cuenta\(s\)$/, 'Today, in $1 account(s)', 'Hoje, em $1 conta(s)'],
  [/^(.+) de los egresos \(descontado del balance\)$/, '$1 of expenses (deducted from balance)', '$1 das despesas (descontado do saldo)'],
  [/^(.+) de los egresos$/, '$1 of expenses', '$1 das despesas'],
  [/^Mostrando (\d+)[–-](\d+) de (\d+) registros$/, 'Showing $1–$2 of $3 records', 'Mostrando $1–$2 de $3 registros'],
  [/^Mostrando (\d+) de (\d+) registros$/, 'Showing $1 of $2 records', 'Mostrando $1 de $2 registros'],
  [/^Página (\d+) de (\d+)$/, 'Page $1 of $2', 'Página $1 de $2'],
  [/^Pagado (.+) de (.+)$/, 'Paid $1 of $2', 'Pago $1 de $2'],
  [/^Incluye (.+) en gastos hormiga$/, 'Includes $1 in small expenses', 'Inclui $1 em gastos formiga'],
  [/^Incluye (.+) de saldo anterior \((.+) disp\.\)$/, 'Includes $1 carried over ($2 avail.)', 'Inclui $1 de saldo anterior ($2 disp.)'],
  [/^(\d+) en curso$/, '$1 in progress', '$1 em andamento'],
  [/^(\d+) cumplida\(s\)$/, '$1 reached', '$1 cumprida(s)'],
  [/^(\d+) día\(s\) restantes$/, '$1 day(s) left', '$1 dia(s) restantes'],
  [/^(\d+) días restantes$/, '$1 days left', '$1 dias restantes'],
  [/^(\d+) persona\(s\)$/, '$1 person(s)', '$1 pessoa(s)'],
  [/^(\d+) vencido\(s\)$/, '$1 overdue', '$1 vencido(s)'],
  [/^Prestado el (.+)$/, 'Lent on $1', 'Emprestado em $1'],
  [/^prestado el (.+)$/, 'lent on $1', 'emprestado em $1'],
  [/^Hasta (.+)$/, 'Until $1', 'Até $1'],
  [/^Vence: (.+)$/, 'Due: $1', 'Vence: $1'],
  [/^Cuotas: (\d+)\/(\d+) \(Pendientes: (\d+)\)$/, 'Installments: $1/$2 (Pending: $3)', 'Parcelas: $1/$2 (Pendentes: $3)'],
  [/^Próximo vencimiento$/, 'Next due date', 'Próximo vencimento'],
  [/^(\d+) cuenta\(s\) de débito, billetera y efectivo$/, '$1 debit, wallet and cash account(s)', '$1 conta(s) de débito, carteira e dinheiro'],
  [/^(\d+)% de$/, '$1% of', '$1% de'],
  [/^(\d+) tarjeta\(s\)$/, '$1 card(s)', '$1 cartão(ões)'],
  [/^(.+) \(vence en (\d+) días\)$/, (_, a, n) => `${a} (due in ${n} days)`, (_, a, n) => `${a} (vence em ${n} dias)`],
  [/^(.+) \(vence hoy\)$/, '$1 (due today)', '$1 (vence hoje)'],
  [/^(.+) \(vence mañana\)$/, '$1 (due tomorrow)', '$1 (vence amanhã)'],
  [/^(.+) \(vencido hace (\d+) día\(s\)\)$/, '$1 (overdue by $2 day(s))', '$1 (vencido há $2 dia(s))'],
  [/^vence en (\d+) días$/, 'due in $1 days', 'vence em $1 dias'],
  [/^vencido hace (\d+) día\(s\)$/, 'overdue by $1 day(s)', 'vencido há $1 dia(s)'],
  [/^Usado (\d+)%$/, 'Used $1%', 'Usado $1%'],
  [/^Corte (.+)$/, 'Statement $1', 'Fechamento $1'],
  [/^Pagar antes del (.+)$/, 'Pay by $1', 'Pagar até $1'],
  [/^(.+) precio$/, '$1 price', '$1 preço'],
  [/^precio$/, 'price', 'preço'],
  [/^Cuota (\d+) de (\d+)$/, 'Installment $1 of $2', 'Parcela $1 de $2'],
  [/^(\d+) cuenta\(s\) en negativo\. Si se crearon al migrar tus movimientos antiguos empezaron en (.+?) 0: pulsa ⚖️ y escribe el saldo real que ves en tu banco\.$/,
    '$1 account(s) below zero. If they were created when migrating your old transactions, they started at $2 0: tap ⚖️ and enter the actual balance your bank shows.',
    '$1 conta(s) no negativo. Se foram criadas ao migrar suas movimentações antigas, começaram em $2 0: toque em ⚖️ e digite o saldo real que aparece no seu banco.'],
  [/^\((.+)\)$/, (_, a) => { const r = tx_(a); return r === a ? null : `(${r})`; }, (_, a) => { const r = tx_(a); return r === a ? null : `(${r})`; }],
  [/^préstamo a (.+)$/, 'loan to $1', 'empréstimo a $1'],
  [/^Préstamo a (.+) \(perdido\)$/, 'Loan to $1 (written off)', 'Empréstimo a $1 (perdido)'],
  [/^Préstamo a (.+)$/, 'Loan to $1', 'Empréstimo a $1'],
  [/^Abono de (.+)$/, 'Payment from $1', 'Pagamento de $1'],
  [/^Nota: (.+)$/, (_, a) => `Note: ${tx_(a)}`, (_, a) => `Nota: ${tx_(a)}`],
  [/^Ítems: (.+)$/, 'Items: $1', 'Itens: $1'],
  [/^Compras: (.+)$/, 'Items: $1', 'Compras: $1'],
  [/^\(Op: (.+)\)$/, '(Op: $1)', '(Op: $1)'],
  [/^= igual que (.+)$/, '= same as $1', '= igual a $1'],
  [/^vs (.+) \($/, 'vs $1 (', 'vs $1 ('],
  [/^Sin datos de (.+)$/, 'No data for $1', 'Sem dados de $1'],
  [/^Desde el lunes (\d+)$/, 'Since Monday $1', 'Desde segunda $1'],
  [/^(\d+) día\(s\) transcurridos$/, '$1 day(s) so far', '$1 dia(s) até agora'],
  [/^(\d+) día\(s\) del mes$/, '$1 day(s) in the month', '$1 dia(s) do mês'],
  [/^A este ritmo cierras el mes en (.+)$/, 'At this pace you\'ll end the month at $1', 'Neste ritmo você fecha o mês em $1'],
  [/^(\d+) en alerta$/, '$1 on alert', '$1 em alerta'],
  [/^Procesar Pago: (.+)$/, 'Process Payment: $1', 'Processar Pagamento: $1'],
  [/^Procesar Cuota: (.+)$/, 'Process Installment: $1', 'Processar Parcela: $1'],
  [/^Ajustar (.+)$/, 'Adjust $1', 'Ajustar $1'],
  [/^FinVault calcula un saldo de (.+)\. Escribe lo que muestra tu banco y se corrige sin crear un movimiento\.$/,
    'FinVault calculates a balance of $1. Enter what your bank shows and it\'s corrected without creating a transaction.',
    'O FinVault calcula um saldo de $1. Digite o que o seu banco mostra e ele é corrigido sem criar uma movimentação.'],
  [/^FinVault calcula un usado de (.+)\. Escribe lo que muestra tu banco y se corrige sin crear un movimiento\.$/,
    'FinVault calculates $1 used. Enter what your bank shows and it\'s corrected without creating a transaction.',
    'O FinVault calcula $1 usado. Digite o que o seu banco mostra e ele é corrigido sem criar uma movimentação.'],
  [/^falta (.+)$/, '$1 left', 'falta $1'],
  [/^(\d+) cuotas de (.+)$/, '$1 installments of $2', '$1 parcelas de $2'],
  [/^(\d+) cuotas$/, '$1 installments', '$1 parcelas'],
  [/^intereses (.+)$/, 'interest $1', 'juros $1'],
  [/^\(total (.+)\)$/, '(total $1)', '(total $1)'],
  [/^Ojo: (.+), menos que el precio\. La cuota debe ser lo que pagas cada mes\.$/, 'Note: $1, less than the price. The installment must be what you pay each month.', 'Atenção: $1, menos que o preço. A parcela deve ser o que você paga por mês.'],
  [/^(.+) más$/, (_, a) => /^\d+$/.test(a) ? `${a} more` : null, (_, a) => /^\d+$/.test(a) ? `mais ${a}` : null],
  [/^y (\d+) más$/, 'and $1 more', 'e mais $1'],
  [/^y (\d+) abono\(s\) más$/, 'and $1 more payment(s)', 'e mais $1 pagamento(s)'],
  [/^(\d+) días restantes$/, '$1 days left', '$1 dias restantes'],
  [/^Tienda: (.+)$/, 'Store: $1', 'Loja: $1'],
  [/^Compra: (.+)$/, 'Purchase: $1', 'Compra: $1'],
  [/^Fin garantía$/, 'Warranty end', 'Fim da garantia'],
  [/^Se exportaron (\d+) registros a Excel correctamente\.$/, '$1 records were exported to Excel.', '$1 registros foram exportados para o Excel.'],
  [/^Meta: (.+)$/, 'Goal: $1', 'Meta: $1'],
  [/^(\d+) seg$/, '$1 s', '$1 s'],
  [/^(\d+) min$/, '$1 min', '$1 min'],
  [/^Rol: (.+)$/, (_, a) => `Role: ${tx_(a)}`, (_, a) => `Função: ${tx_(a)}`]
]);

// --- Mensajes con datos ---
fvAddPatterns([
  [/^(Error [^:]+): (.+)$/s, (_, a, b) => { const r = fvBuscar(a); return r == null ? null : `${r}: ${b}`; }, (_, a, b) => { const r = fvBuscar(a); return r == null ? null : `${r}: ${b}`; }],
  [/^La cuota del banco \((.+)\) × (\d+) cuotas da (.+), menos que el precio de (.+)\. Revisa la cuota: debe ser lo que pagas cada mes\.$/,
    'The bank installment ($1) × $2 installments is $3, less than the price of $4. Check the installment: it must be what you pay each month.',
    'A parcela do banco ($1) × $2 parcelas dá $3, menos que o preço de $4. Confira a parcela: deve ser o que você paga por mês.'],
  [/^Llegaste al 100% de "(.+)" \((.+) de (.+)\)\.$/, (_, a, b, c) => `You reached 100% of "${tx_(a)}" (${b} of ${c}).`, (_, a, b, c) => `Você chegou a 100% de "${tx_(a)}" (${b} de ${c}).`],
  [/^Vas en (\d+)% de "(.+)": te quedan (.+)\.$/, (_, a, b, c) => `You're at ${a}% of "${tx_(b)}": ${c} left.`, (_, a, b, c) => `Você está em ${a}% de "${tx_(b)}": restam ${c}.`],
  [/^La tarjeta "(.+)" solo tiene (.+) de crédito disponible y el monto es (.+?)\.( Si ese saldo no es real, corrígelo con ⚖️ en Tarjetas y Cuentas\.)?$/,
    (_, a, b, c, d) => `The card "${a}" only has ${b} of available credit and the amount is ${c}.` + (d ? ' If that balance isn\'t right, fix it with ⚖️ in Cards & Accounts.' : ''),
    (_, a, b, c, d) => `O cartão "${a}" só tem ${b} de crédito disponível e o valor é ${c}.` + (d ? ' Se esse saldo não está certo, corrija com ⚖️ em Cartões e Contas.' : '')],
  [/^"(.+)" solo tiene (.+) disponible y el monto es (.+?)\. Elige otra cuenta o registra primero el ingreso\.( Si ese saldo no es real, corrígelo con ⚖️ en Tarjetas y Cuentas\.)?$/,
    (_, a, b, c, d) => `"${a}" only has ${b} available and the amount is ${c}. Choose another account or record the income first.` + (d ? ' If that balance isn\'t right, fix it with ⚖️ in Cards & Accounts.' : ''),
    (_, a, b, c, d) => `"${a}" só tem ${b} disponível e o valor é ${c}. Escolha outra conta ou registre a receita primeiro.` + (d ? ' Se esse saldo não está certo, corrija com ⚖️ em Cartões e Contas.' : '')],
  [/^Esta meta tiene (.+) ahorrados\. Primero transfiérelos a otra cuenta con "Pagar tarjeta \/ Transferir" y luego elimínala\.$/,
    'This goal has $1 saved. First transfer it to another account with "Pay card / Transfer" and then delete it.',
    'Esta meta tem $1 economizados. Primeiro transfira para outra conta com "Pagar cartão / Transferir" e depois exclua.'],
  [/^¿Eliminar la meta "(.+)"\? Su cuenta de ahorro se archivará\.$/, 'Delete the goal "$1"? Its savings account will be archived.', 'Excluir a meta "$1"? A conta de economia será arquivada.'],
  [/^¿Eliminar "(.+)"\? No tiene movimientos registrados\.$/, 'Delete "$1"? It has no transactions.', 'Excluir "$1"? Não tem movimentações.'],
  [/^"(.+)" tiene (\d+) movimiento\(s\)\. Para no perder tu historial, la cuenta se archivará: deja de aparecer en listas y totales, pero sus movimientos se conservan\.$/,
    '"$1" has $2 transaction(s). To keep your history, the account will be archived: it disappears from lists and totals, but its transactions are kept.',
    '"$1" tem $2 movimentação(ões). Para não perder seu histórico, a conta será arquivada: deixa de aparecer em listas e totais, mas as movimentações são mantidas.'],
  [/^Ya te abonaron (.+): el monto no puede ser menor\.$/, 'You\'ve already been paid $1: the amount can\'t be lower.', 'Você já recebeu $1: o valor não pode ser menor.'],
  [/^El abono no puede ser mayor a lo que falta \((.+)\)\.$/, 'The payment can\'t be more than what\'s left ($1).', 'O pagamento não pode ser maior do que falta ($1).'],
  [/^(.+) terminó de pagarte\. 🎉$/, '$1 has paid you back in full. 🎉', '$1 terminou de te pagar. 🎉'],
  [/^Abono registrado\. Falta cobrar (.+)\.$/, 'Payment recorded. Still to collect: $1.', 'Pagamento registrado. Falta receber $1.'],
  [/^¿Dar por perdido lo que falta de (.+)\? Se registrará (.+) como egreso de hoy \("Préstamo no cobrado"\)\. El saldo de tus cuentas no cambia, porque ese dinero ya salió cuando prestaste\. Podrás reabrirlo si te paga\.$/,
    'Write off what $1 still owes? $2 will be recorded as today\'s expense ("Uncollected loan"). Your account balances don\'t change, because that money already left when you lent it. You can reopen it if they pay you.',
    'Dar como perdido o que falta de $1? $2 será registrado como despesa de hoje ("Empréstimo não recebido"). O saldo das suas contas não muda, porque esse dinheiro já saiu quando você emprestou. Você pode reabrir se te pagarem.'],
  [/^¿Reabrir el préstamo de (.+)\? Se quitará el egreso de (.+) que se registró al darlo por perdido\.$/,
    'Reopen the loan to $1? The $2 expense recorded when it was written off will be removed.',
    'Reabrir o empréstimo de $1? A despesa de $2 registrada ao dá-lo como perdido será removida.'],
  [/^¿Eliminar el préstamo a (.+)\? También se borrarán sus (\d+) movimiento\(s\) \(préstamo, abonos o pérdida\) y los saldos de tus cuentas volverán a como estaban\.$/,
    'Delete the loan to $1? Its $2 transaction(s) (loan, payments or loss) will also be deleted and your account balances will go back to how they were.',
    'Excluir o empréstimo a $1? Suas $2 movimentações (empréstimo, pagamentos ou perda) também serão excluídas e os saldos das suas contas voltarão a como estavam.'],
  [/^¿Eliminar el préstamo a (.+)\?$/, 'Delete the loan to $1?', 'Excluir o empréstimo a $1?'],
  [/^Usuario (.+) creado correctamente\.$/, 'User $1 created.', 'Usuário $1 criado.'],
  [/^Perfil actualizado, pero falló el restablecimiento de clave: (.+)$/, 'Profile updated, but the password reset failed: $1', 'Perfil atualizado, mas a redefinição de senha falhou: $1']
]);

// Prefijos de error ("Error al guardar: ..." se traduce aparte del detalle técnico)
fvAdd([
  ['Error al guardar', 'Error saving', 'Erro ao salvar'],
  ['Error al guardar movimiento', 'Error saving transaction', 'Erro ao salvar movimentação'],
  ['Error al eliminar', 'Error deleting', 'Erro ao excluir'],
  ['Error subiendo archivo', 'Error uploading file', 'Erro ao enviar arquivo'],
  ['Error al guardar pago recurrente', 'Error saving recurring payment', 'Erro ao salvar pagamento recorrente'],
  ['Error al guardar deuda', 'Error saving debt', 'Erro ao salvar dívida'],
  ['Error al procesar pago', 'Error processing payment', 'Erro ao processar pagamento'],
  ['Error al guardar el presupuesto', 'Error saving the budget', 'Erro ao salvar o orçamento'],
  ['Error al guardar la cuenta', 'Error saving the account', 'Erro ao salvar a conta'],
  ['Error al archivar', 'Error archiving', 'Erro ao arquivar'],
  ['Error al ajustar', 'Error adjusting', 'Erro ao ajustar'],
  ['Error al registrar', 'Error recording', 'Erro ao registrar'],
  ['Error al guardar la meta', 'Error saving the goal', 'Erro ao salvar a meta'],
  ['Error al crear la cuenta de la meta', 'Error creating the goal\'s account', 'Erro ao criar a conta da meta'],
  ['Error al crear la meta', 'Error creating the goal', 'Erro ao criar a meta'],
  ['Error al registrar el préstamo', 'Error recording the loan', 'Erro ao registrar o empréstimo'],
  ['Error al descontar de la cuenta', 'Error deducting from the account', 'Erro ao descontar da conta'],
  ['Error al registrar el abono', 'Error recording the payment', 'Erro ao registrar o pagamento'],
  ['Error al registrar la pérdida', 'Error recording the loss', 'Erro ao registrar a perda'],
  ['Error al actualizar el préstamo', 'Error updating the loan', 'Erro ao atualizar o empréstimo'],
  ['Error al reabrir', 'Error reopening', 'Erro ao reabrir'],
  ['Error al guardar garantía', 'Error saving warranty', 'Erro ao salvar garantia'],
  ['Error al eliminar garantía', 'Error deleting warranty', 'Erro ao excluir garantia'],
  ['Error al crear usuario', 'Error creating user', 'Erro ao criar usuário'],
  ['Error al guardar perfil', 'Error saving profile', 'Erro ao salvar perfil'],
  ['Error al actualizar perfil', 'Error updating profile', 'Erro ao atualizar perfil'],
  ['Error al cambiar contraseña', 'Error changing password', 'Erro ao alterar senha']
]);
fvAdd([
  ['días', 'days', 'dias'],
  ['día(s)', 'day(s)', 'dia(s)']
]);
fvAdd([
  ['Cambiar clave', 'Change password', 'Alterar senha'],
  ['Cerrar sesión', 'Log out', 'Sair']
]);
fvAdd([
  ['Tema', 'Theme', 'Tema'],
  ['Automático (del sistema)', 'Automatic (system)', 'Automático (do sistema)'],
  ['Claro', 'Light', 'Claro'],
  ['Oscuro', 'Dark', 'Escuro'],
  ['Tema, idioma y moneda', 'Theme, language & currency', 'Tema, idioma e moeda']
]);
fvAdd([
  ['Usa el saldo de', 'Uses the balance of', 'Usa o saldo de'],
  ['— Tiene su propio saldo —', '— Has its own balance —', '— Tem saldo próprio —'],
  ['Ej. Yape descuenta de tu cuenta BCP: ambas muestran el mismo saldo y cada gasto con Yape baja el saldo de BCP.', 'E.g. Yape draws from your BCP account: both show the same balance and every Yape expense lowers the BCP balance.', 'Ex. o Yape desconta da sua conta BCP: as duas mostram o mesmo saldo e cada gasto com Yape reduz o saldo do BCP.'],
  ['Para vincular una billetera primero corre el script 07_billetera_vinculada.sql en Supabase.', 'To link a wallet, first run the 07_billetera_vinculada.sql script in Supabase.', 'Para vincular uma carteira, primeiro execute o script 07_billetera_vinculada.sql no Supabase.'],
  ['Falta un paso', 'One step missing', 'Falta um passo']
]);
fvAddPatterns([
  [/^🔗 Usa el saldo de (.+)$/, '🔗 Uses the balance of $1', '🔗 Usa o saldo de $1']
]);
fvAdd([
  ['Crea tu nueva contraseña', 'Create your new password', 'Crie sua nova senha'],
  ['Ingresaste con una clave temporal. Por seguridad, crea tu propia contraseña para continuar.', 'You signed in with a temporary password. For security, create your own password to continue.', 'Você entrou com uma senha temporária. Por segurança, crie sua própria senha para continuar.'],
  ['Nueva contraseña (mín. 6)', 'New password (min. 6)', 'Nova senha (mín. 6)'],
  ['Confirmar nueva contraseña', 'Confirm new password', 'Confirmar nova senha'],
  ['Guardar nueva contraseña', 'Save new password', 'Salvar nova senha'],
  ['La contraseña debe tener al menos 6 caracteres.', 'The password must be at least 6 characters long.', 'A senha deve ter pelo menos 6 caracteres.'],
  ['Las contraseñas no coinciden.', 'Passwords do not match.', 'As senhas não coincidem.'],
  ['La nueva contraseña debe ser distinta a la clave temporal.', 'The new password must be different from the temporary one.', 'A nova senha deve ser diferente da senha temporária.'],
  ['Contraseña actualizada. Ingresa con tu nueva contraseña.', 'Password updated. Sign in with your new password.', 'Senha atualizada. Entre com sua nova senha.'],
  ['Clave temporal (mín. 6)', 'Temporary password (min. 6)', 'Senha temporária (mín. 6)'],
  ['Clave temporal', 'Temporary password', 'Senha temporária'],
  ['Generar clave temporal', 'Generate temporary password', 'Gerar senha temporária'],
  ['Al ingresar, el usuario deberá cambiarla.', 'The user will have to change it when signing in.', 'Ao entrar, o usuário deverá alterá-la.'],
  ['El usuario deberá cambiarla al ingresar.', 'The user will have to change it when signing in.', 'O usuário deverá alterá-la ao entrar.'],
  ['Restablecer con clave temporal (opcional)', 'Reset with temporary password (optional)', 'Redefinir com senha temporária (opcional)'],
  ['Usuario creado, pero para pedirle cambiar la clave al ingresar primero corre el script 09 en Supabase.', 'User created, but to require a password change at sign-in, first run script 09 in Supabase.', 'Usuário criado, mas para exigir a troca de senha ao entrar, primeiro execute o script 09 no Supabase.']
]);
fvAddPatterns([
  [/^Usuario (.+) creado correctamente\. Clave temporal: (\S+)$/, 'User $1 created. Temporary password: $2', 'Usuário $1 criado. Senha temporária: $2'],
  [/^Se editó el usuario correctamente\. Clave temporal: (\S+) \(deberá cambiarla al ingresar\)\.$/, 'The user was updated. Temporary password: $1 (must be changed at sign-in).', 'O usuário foi editado. Senha temporária: $1 (deverá ser alterada ao entrar).'],
  [/^No se pudo guardar la contraseña: (.+)$/, 'Could not save the password: $1', 'Não foi possível salvar a senha: $1'],
  [/^La contraseña se guardó, pero no se pudo completar el cambio: (.+)$/, 'The password was saved, but the change could not be completed: $1', 'A senha foi salva, mas não foi possível concluir a alteração: $1']
]);
fvAdd([
  ['Nueva contraseña', 'New password', 'Nova senha'],
  ['Mínimo 8 caracteres', 'At least 8 characters', 'Mínimo de 8 caracteres'],
  ['Al menos una letra mayúscula', 'At least one uppercase letter', 'Pelo menos uma letra maiúscula'],
  ['Al menos un carácter especial (. $ # @ ! % & * …)', 'At least one special character (. $ # @ ! % & * …)', 'Pelo menos um caractere especial (. $ # @ ! % & * …)'],
  ['Ambas contraseñas coinciden', 'Both passwords match', 'As duas senhas coincidem'],
  ['La contraseña debe tener al menos 8 caracteres.', 'The password must be at least 8 characters long.', 'A senha deve ter pelo menos 8 caracteres.'],
  ['La contraseña debe tener al menos una letra mayúscula.', 'The password must include at least one uppercase letter.', 'A senha deve ter pelo menos uma letra maiúscula.'],
  ['La contraseña debe tener al menos un carácter especial (. $ # @ ! % & *).', 'The password must include at least one special character (. $ # @ ! % & *).', 'A senha deve ter pelo menos um caractere especial (. $ # @ ! % & *).'],
  ['Tu correo aún no está confirmado. Pide al administrador que active tu cuenta.', 'Your email is not confirmed yet. Ask the administrator to activate your account.', 'Seu e-mail ainda não foi confirmado. Peça ao administrador para ativar sua conta.'],
  ['Mostrar contraseña', 'Show password', 'Mostrar senha']
]);
fvAdd([
  ['No se pudo abrir el comprobante. Puede que haya sido eliminado o que no tengas permiso para verlo.', 'The receipt could not be opened. It may have been deleted or you may not have permission to view it.', 'Não foi possível abrir o comprovante. Ele pode ter sido excluído ou você não tem permissão para vê-lo.'],
  ['Comprobante', 'Receipt', 'Comprovante']
]);
fvAddPatterns([
  [/^"(.+)" está en dólares\. Escribe el monto en soles; se descuenta en US\$ con este tipo de cambio\. Si el banco cobró otro monto en dólares, corrígelo aquí\.$/, '"$1" is in dollars. Enter the amount in soles; it is deducted in US$ at this exchange rate. If the bank charged a different dollar amount, correct it here.', '"$1" está em dólares. Digite o valor em soles; ele é descontado em US$ com esta taxa de câmbio. Se o banco cobrou outro valor em dólares, corrija aqui.']
]);
fvAddPatterns([
  [/^PRIMEROS PASOS · (\d+) DE (\d+)$/, 'GETTING STARTED · $1 OF $2', 'PRIMEIROS PASSOS · $1 DE $2'],
  [/^No se pudo deshacer: (.+)$/, 'Could not undo: $1', 'Não foi possível desfazer: $1']
]);
fvAddPatterns([
  [/^No se pudo subir el archivo: (.+)$/, 'The file could not be uploaded: $1', 'Não foi possível enviar o arquivo: $1']
]);
fvAdd([
  ['Sin conexión: puedes ver la app, pero los cambios no se guardarán hasta que vuelva internet.', 'Offline: you can view the app, but changes won\'t be saved until you\'re back online.', 'Sem conexão: você pode ver o app, mas as alterações não serão salvas até a internet voltar.']
]);
fvAdd([
  ['Gasto', 'Expense', 'Gasto'],
  ['Transferir', 'Transfer', 'Transferir'],
  ['Dividir', 'Split', 'Dividir'],
  ['Inicio', 'Home', 'Início'],
  ['Cuentas', 'Accounts', 'Contas'],
  ['Más', 'More', 'Mais'],
  ['Registrar movimiento', 'Record transaction', 'Registrar movimentação'],
  ['Deshacer', 'Undo', 'Desfazer'],
  ['Registro eliminado.', 'Record deleted.', 'Registro excluído.'],
  ['Registro restaurado.', 'Record restored.', 'Registro restaurado.'],
  ['Ocultar', 'Hide', 'Ocultar'],
  ['Configura FinVault en 3 pasos', 'Set up FinVault in 3 steps', 'Configure o FinVault em 3 passos'],
  ['Agrega tu primera cuenta', 'Add your first account', 'Adicione sua primeira conta'],
  ['Banco, tarjeta, Yape o efectivo, con su saldo de hoy.', 'Bank, card, wallet or cash, with today\'s balance.', 'Banco, cartão, carteira ou dinheiro, com o saldo de hoje.'],
  ['Agregar cuenta', 'Add account', 'Adicionar conta'],
  ['Registra tu primer gasto', 'Record your first expense', 'Registre seu primeiro gasto'],
  ['O un ingreso. También puedes escribirlo en Registro rápido.', 'Or an income. You can also type it in Quick entry.', 'Ou uma receita. Você também pode digitá-lo no Registro rápido.'],
  ['Registrar', 'Record', 'Registrar'],
  ['Ponte un presupuesto del mes', 'Set a monthly budget', 'Defina um orçamento do mês'],
  ['Te avisamos al llegar al 80% y al 100%.', 'We\'ll let you know at 80% and 100%.', 'Avisamos ao chegar a 80% e 100%.'],
  ['Crear presupuesto', 'Create budget', 'Criar orçamento'],
  ['+ Registrar movimiento', '+ Record transaction', '+ Registrar movimentação'],
  ['+ Nuevo pago recurrente', '+ New recurring payment', '+ Novo pagamento recorrente'],
  ['+ Nueva deuda', '+ New debt', '+ Nova dívida'],
  ['+ Nuevo presupuesto', '+ New budget', '+ Novo orçamento'],
  ['+ Nueva cuenta', '+ New account', '+ Nova conta'],
  ['Aún no tienes presupuestos. Te avisaremos al llegar al 80% y al 100%.', 'You have no budgets yet. We\'ll let you know at 80% and 100%.', 'Você ainda não tem orçamentos. Avisaremos ao chegar a 80% e 100%.'],
  ['Aún no tienes cuentas. Agrega tus tarjetas, cuentas de banco, billeteras o efectivo.', 'You have no accounts yet. Add your cards, bank accounts, wallets or cash.', 'Você ainda não tem contas. Adicione seus cartões, contas bancárias, carteiras ou dinheiro.'],
  ['¿Aún no tienes cuenta? Pide tu acceso al administrador.', 'Don\'t have an account yet? Ask the administrator for access.', 'Ainda não tem conta? Peça acesso ao administrador.'],
  ['Tus finanzas claras, en un solo lugar', 'Your finances, clear and in one place', 'Suas finanças claras, em um só lugar'],
  ['Registra tus gastos e ingresos en segundos y mira cuánto dinero tienes de verdad, tarjeta por tarjeta.', 'Record expenses and income in seconds and see how much money you really have, card by card.', 'Registre gastos e receitas em segundos e veja quanto dinheiro você realmente tem, cartão por cartão.'],
  ['Cuentas y tarjetas', 'Accounts and cards', 'Contas e cartões'],
  ['Saldos, fechas de corte y pago, Yape y Plin vinculados a su banco.', 'Balances, statement and due dates, wallets linked to their bank.', 'Saldos, datas de fechamento e pagamento, carteiras vinculadas ao banco.'],
  ['Reportes y presupuestos', 'Reports and budgets', 'Relatórios e orçamentos'],
  ['En qué se va tu dinero cada mes, con avisos antes de pasarte.', 'Where your money goes each month, with alerts before you overspend.', 'Para onde vai seu dinheiro a cada mês, com avisos antes de passar do limite.'],
  ['Gastos entre amigos', 'Shared expenses', 'Gastos entre amigos'],
  ['Divide una cuenta y lleva lo que te deben y lo que debes.', 'Split a bill and track what you\'re owed and what you owe.', 'Divida uma conta e acompanhe o que te devem e o que você deve.'],
  ['Tus datos son solo tuyos', 'Your data is yours alone', 'Seus dados são só seus'],
  ['Cada usuario ve únicamente su información, con bloqueo por PIN.', 'Each user sees only their own information, with PIN lock.', 'Cada usuário vê apenas suas informações, com bloqueio por PIN.'],
  ['Términos de uso', 'Terms of use', 'Termos de uso'],
  ['Política de privacidad', 'Privacy policy', 'Política de privacidade'],
  ['Moneda de la cuenta', 'Account currency', 'Moeda da conta'],
  ['Soles (S/)', 'Soles (S/)', 'Soles (S/)'],
  ['Dólares (US$)', 'Dollars (US$)', 'Dólares (US$)'],
  ['Tipo de cambio', 'Exchange rate', 'Taxa de câmbio'],
  ['Monto en US$', 'Amount in US$', 'Valor em US$'],
  ['Saldo actual (US$)', 'Current balance (US$)', 'Saldo atual (US$)'],
  ['Monto usado hoy (US$)', 'Amount used today (US$)', 'Valor usado hoje (US$)'],
  ['Límite (US$)', 'Limit (US$)', 'Limite (US$)']
]);
fvAdd([
  ['Calendario', 'Calendar', 'Calendário'],
  ['Calendario de gastos', 'Spending calendar', 'Calendário de gastos'],
  ['Lo que gastaste cada día del mes elegido y los pagos que vienen. Toca un día para ver el detalle.', 'What you spent each day of the selected month and upcoming payments. Tap a day to see the details.', 'O que você gastou em cada dia do mês escolhido e os próximos pagamentos. Toque em um dia para ver os detalhes.'],
  ['Más gasto', 'Higher spending', 'Maior gasto'],
  ['Pago programado', 'Scheduled payment', 'Pagamento programado'],
  ['Ingreso', 'Income', 'Receita'],
  ['Gastado en el mes', 'Spent this month', 'Gasto no mês'],
  ['Día de más gasto', 'Highest-spending day', 'Dia de maior gasto'],
  ['Días sin gastar', 'No-spend days', 'Dias sem gastar'],
  ['Pagos programados', 'Scheduled payments', 'Pagamentos programados'],
  ['Sin movimientos este día.', 'No transactions this day.', 'Sem movimentos neste dia.']
]);
fvAddPatterns([
  [/^(\d+) día\(s\) con gastos$/, '$1 day(s) with spending', '$1 dia(s) com gastos'],
  [/^de (\d+) día\(s\)$/, 'out of $1 day(s)', 'de $1 dia(s)'],
  [/^(\d+) pago\(s\) en el mes$/, '$1 payment(s) this month', '$1 pagamento(s) no mês'],
  [/^Gastos: (.+)$/, 'Spending: $1', 'Gastos: $1'],
  [/^Ingresos: (.+)$/, 'Income: $1', 'Receitas: $1']
]);
fvAdd([
  ['Gastos:', 'Spending:', 'Gastos:'],
  ['Ingresos:', 'Income:', 'Receitas:']
]);
fvAdd([
  ['Bloqueo con PIN', 'PIN lock', 'Bloqueio com PIN'],
  ['🔒 Bloqueo con PIN', '🔒 PIN lock', '🔒 Bloqueio com PIN'],
  ['Al abrir la app, o al volver a ella, se pedirá un PIN de 4 dígitos antes de mostrar tus montos. Se guarda solo en este dispositivo.', 'When you open or return to the app, a 4-digit PIN will be required before your amounts are shown. It is stored only on this device.', 'Ao abrir ou voltar ao app, um PIN de 4 dígitos será pedido antes de mostrar seus valores. Ele fica salvo só neste dispositivo.'],
  ['PIN actual', 'Current PIN', 'PIN atual'],
  ['Nuevo PIN', 'New PIN', 'Novo PIN'],
  ['Nuevo PIN (opcional)', 'New PIN (optional)', 'Novo PIN (opcional)'],
  ['Confirmar PIN', 'Confirm PIN', 'Confirmar PIN'],
  ['Bloquear al volver a la app después de', 'Lock when returning to the app after', 'Bloquear ao voltar ao app depois de'],
  ['Inmediatamente', 'Immediately', 'Imediatamente'],
  ['1 minuto', '1 minute', '1 minuto'],
  ['5 minutos', '5 minutes', '5 minutos'],
  ['15 minutos', '15 minutes', '15 minutos'],
  ['Desactivar PIN', 'Turn off PIN', 'Desativar PIN'],
  ['Activar PIN', 'Turn on PIN', 'Ativar PIN'],
  ['Guardar', 'Save', 'Salvar'],
  ['Ingresa tu PIN', 'Enter your PIN', 'Digite seu PIN'],
  ['Borrar', 'Delete', 'Apagar'],
  ['¿Olvidaste tu PIN? Entrar con contraseña', 'Forgot your PIN? Sign in with password', 'Esqueceu o PIN? Entrar com senha'],
  ['El PIN actual no es correcto.', 'The current PIN is incorrect.', 'O PIN atual está incorreto.'],
  ['El PIN debe tener exactamente 4 números.', 'The PIN must be exactly 4 digits.', 'O PIN deve ter exatamente 4 números.'],
  ['Los PIN no coinciden.', 'The PINs do not match.', 'Os PINs não coincidem.'],
  ['Para desactivarlo, escribe tu PIN actual.', 'To turn it off, enter your current PIN.', 'Para desativá-lo, digite seu PIN atual.'],
  ['Se guardaron los cambios del PIN.', 'PIN changes saved.', 'As alterações do PIN foram salvas.'],
  ['PIN activado. Se pedirá al abrir o volver a la app.', 'PIN turned on. It will be required when opening or returning to the app.', 'PIN ativado. Será pedido ao abrir ou voltar ao app.'],
  ['PIN desactivado en este dispositivo.', 'PIN turned off on this device.', 'PIN desativado neste dispositivo.'],
  ['Demasiados intentos con el PIN. Ingresa con tu contraseña.', 'Too many PIN attempts. Sign in with your password.', 'Muitas tentativas com o PIN. Entre com sua senha.'],
  ['Ingresa con tu contraseña. Luego puedes crear un PIN nuevo desde tu menú.', 'Sign in with your password. You can then create a new PIN from your menu.', 'Entre com sua senha. Depois você pode criar um novo PIN no seu menu.']
]);
fvAddPatterns([
  [/^PIN incorrecto\. Te quedan (\d+) intento\(s\)\.$/, 'Wrong PIN. $1 attempt(s) left.', 'PIN incorreto. Restam $1 tentativa(s).']
]);
fvAdd([
  ['Amigos y préstamos', 'Friends & loans', 'Amigos e empréstimos'],
  ['➗ Dividir gasto', '➗ Split expense', '➗ Dividir gasto'],
  ['Dividir gasto', 'Split expense', 'Dividir gasto'],
  ['Lo que debo', 'What I owe', 'O que eu devo'],
  ['Cuando un amigo paga por ti. Tu parte cuenta como gasto recién cuando le pagas.', 'When a friend pays for you. Your share counts as an expense only when you pay them back.', 'Quando um amigo paga por você. Sua parte só conta como gasto quando você paga a ele.'],
  ['Editar lo que debo', 'Edit what I owe', 'Editar o que eu devo'],
  ['¿A quién le debes?', 'Who do you owe?', 'A quem você deve?'],
  ['Le pago hasta (opcional)', 'I pay back by (optional)', 'Pago até (opcional)'],
  ['Registrar pago', 'Record payment', 'Registrar pagamento'],
  ['Guardar pago', 'Save payment', 'Salvar pagamento'],
  ['Este pago se registra como tu gasto, con la categoría del gasto dividido.', 'This payment is recorded as your expense, with the category of the split expense.', 'Este pagamento é registrado como seu gasto, com a categoria do gasto dividido.'],
  ['Falta pagar', 'Still to pay', 'Falta pagar'],
  ['Pagar', 'Pay', 'Pagar'],
  ['Me lo perdonó', 'They let it go', 'Me perdoou'],
  ['Perdonado', 'Forgiven', 'Perdoado'],
  ['Debes', 'You owe', 'Você deve'],
  ['Te perdonó', 'Forgiven', 'Perdoou'],
  ['le pagaste', 'you paid', 'você pagou'],
  ['Le pagaste', 'You paid', 'Você pagou'],
  ['No le debes a nadie. Cuando un amigo pague por ti, usa "➗ Dividir gasto".', 'You don\'t owe anyone. When a friend pays for you, use "➗ Split expense".', 'Você não deve a ninguém. Quando um amigo pagar por você, use "➗ Dividir gasto".'],
  ['¿Quién pagó la cuenta?', 'Who paid the bill?', 'Quem pagou a conta?'],
  ['Yo pagué', 'I paid', 'Eu paguei'],
  ['Pagó un amigo', 'A friend paid', 'Um amigo pagou'],
  ['¿Qué fue?', 'What was it?', 'O que foi?'],
  ['Ej. Cena de cumpleaños', 'E.g. Birthday dinner', 'Ex. Jantar de aniversário'],
  ['Total de la cuenta', 'Bill total', 'Total da conta'],
  ['Pagaste con', 'You paid with', 'Você pagou com'],
  ['Parte de cada amigo', 'Each friend\'s share', 'Parte de cada amigo'],
  ['Partes iguales', 'Equal shares', 'Partes iguais'],
  ['+ Agregar amigo', '+ Add friend', '+ Adicionar amigo'],
  ['Yo también consumí', 'I also had some', 'Eu também consumi'],
  ['Tu parte (cuenta como gasto)', 'Your share (counts as expense)', 'Sua parte (conta como gasto)'],
  ['Lo de cada amigo queda en Lo que me deben, y ahí registras sus abonos.', 'Each friend\'s share goes to Money Owed to Me, where you record their payments.', 'A parte de cada amigo vai para O que me devem, onde você registra os pagamentos.'],
  ['¿Quién pagó?', 'Who paid?', 'Quem pagou?'],
  ['Entre cuántos (contándote)', 'Split among (including you)', 'Entre quantos (contando você)'],
  ['Tu parte', 'Your share', 'Sua parte'],
  ['Tu parte queda en Lo que debo y cuenta como gasto recién cuando le pagas.', 'Your share goes to What I owe and counts as an expense only when you pay them.', 'Sua parte vai para O que eu devo e só conta como gasto quando você pagar.'],
  ['Quitar', 'Remove', 'Remover'],
  ['Las partes de tus amigos suman más que el total.', 'Your friends\' shares add up to more than the total.', 'As partes dos seus amigos somam mais que o total.'],
  ['Escribe el total del gasto.', 'Enter the expense total.', 'Digite o total do gasto.'],
  ['Revisa el total', 'Check the total', 'Confira o total'],
  ['Tu parte debe ser mayor a cero y no mayor al total.', 'Your share must be above zero and not above the total.', 'Sua parte deve ser maior que zero e não maior que o total.'],
  ['Revisa tu parte', 'Check your share', 'Confira sua parte'],
  ['Cada amigo necesita nombre y un monto mayor a cero.', 'Each friend needs a name and an amount above zero.', 'Cada amigo precisa de nome e um valor maior que zero.'],
  ['Revisa los amigos', 'Check your friends', 'Confira os amigos'],
  ['Revisa los montos', 'Check the amounts', 'Confira os valores'],
  ['Falta correr el script 12_gastos_entre_amigos.sql en Supabase.', 'You still need to run 12_gastos_entre_amigos.sql in Supabase.', 'Falta rodar o script 12_gastos_entre_amigos.sql no Supabase.'],
  ['Se guardaron los cambios.', 'Changes saved.', 'Alterações salvas.'],
  ['Reabierto.', 'Reopened.', 'Reaberto.'],
  ['Eliminado.', 'Deleted.', 'Excluído.'],
  ['Listo, ya no aparece en Lo que debo.', 'Done, it no longer appears in What I owe.', 'Pronto, não aparece mais em O que eu devo.'],
  ['Sí, me lo perdonó', 'Yes, they let it go', 'Sim, me perdoou'],
  ['mi parte (compartido)', 'my share (split)', 'minha parte (dividido)']
]);
fvAddPatterns([
  [/^Pagó por ti el (.+)$/, 'Paid for you on $1', 'Pagou por você em $1'],
  [/^pago a (.+)$/, 'payment to $1', 'pagamento a $1'],
  [/^Pago a (.+)$/, 'Payment to $1', 'Pagamento a $1'],
  [/^parte de (.+)$/, '$1\'s share', 'parte de $1'],
  [/^¿(.+) te perdonó lo que falta \((.+)\)\? Se cerrará sin registrar gasto ni mover tus cuentas\.$/, 'Did $1 let go of the rest ($2)? It will be closed without recording an expense or moving your accounts.', '$1 perdoou o que falta ($2)? Será fechado sem registrar gasto nem mexer nas suas contas.'],
  [/^Anotado en Lo que debo: le debes (.+) a (.+)\. Contará como gasto cuando le pagues\.$/, 'Added to What I owe: you owe $1 to $2. It will count as an expense when you pay.', 'Anotado em O que eu devo: você deve $1 a $2. Contará como gasto quando você pagar.'],
  [/^Gasto dividido\. Tu parte \((.+)\) cuenta como gasto y lo de tus amigos quedó en Lo que me deben\.$/, 'Expense split. Your share ($1) counts as an expense and your friends\' shares went to Money Owed to Me.', 'Gasto dividido. Sua parte ($1) conta como gasto e a dos amigos foi para O que me devem.'],
  [/^Ya no le debes nada a (.+)\. 🎉$/, 'You no longer owe anything to $1. 🎉', 'Você não deve mais nada a $1. 🎉'],
  [/^Pago registrado\. Aún le debes (.+)\.$/, 'Payment recorded. You still owe $1.', 'Pagamento registrado. Você ainda deve $1.'],
  [/^Ya le pagaste (.+): el monto no puede ser menor\.$/, 'You already paid $1: the amount cannot be lower.', 'Você já pagou $1: o valor não pode ser menor.'],
  [/^¿Reabrir lo que le debes a (.+)\? Volverá a la lista de Lo que debo\.$/, 'Reopen what you owe $1? It will go back to What I owe.', 'Reabrir o que você deve a $1? Voltará para O que eu devo.'],
  [/^¿Eliminar lo que le debes a (.+)\? También se borrarán tus (\d+) pago\(s\) y los saldos de tus cuentas volverán a como estaban\.$/, 'Delete what you owe $1? Your $2 payment(s) will also be deleted and your account balances will go back to how they were.', 'Excluir o que você deve a $1? Seus $2 pagamento(s) também serão apagados e os saldos voltarão ao que eram.'],
  [/^¿Eliminar lo que le debes a (.+)\?$/, 'Delete what you owe $1?', 'Excluir o que você deve a $1?']
]);
fvAdd([
  ['📤 Compartir resumen', '📤 Share summary', '📤 Compartilhar resumo'],
  ['Compartir resumen del mes', 'Share monthly summary', 'Compartilhar resumo do mês'],
  ['Mostrar montos (si lo desmarcas, solo se ven porcentajes)', 'Show amounts (uncheck to show percentages only)', 'Mostrar valores (desmarque para ver só porcentagens)'],
  ['La imagen se crea en tu dispositivo con el mes seleccionado. No incluye tus cuentas ni tu nombre.', 'The image is created on your device for the selected month. It does not include your accounts or your name.', 'A imagem é criada no seu dispositivo com o mês selecionado. Não inclui suas contas nem seu nome.'],
  ['⬇️ Descargar', '⬇️ Download', '⬇️ Baixar'],
  ['📤 Compartir', '📤 Share', '📤 Compartilhar'],
  ['Tu navegador no permite compartir directo. Se descargó la imagen para que la envíes.', 'Your browser cannot share directly. The image was downloaded so you can send it.', 'Seu navegador não permite compartilhar direto. A imagem foi baixada para você enviar.'],
  ['Imagen descargada', 'Image downloaded', 'Imagem baixada'],
  ['Mi resumen del mes', 'My monthly summary', 'Meu resumo do mês'],
  ['Balance del mes', 'Monthly balance', 'Saldo do mês'],
  ['Ahorré el {pct}% de mis ingresos', 'I saved {pct}% of my income', 'Economizei {pct}% da minha renda'],
  ['Gasté {pct}% más de lo que ingresó', 'I spent {pct}% more than I earned', 'Gastei {pct}% a mais do que ganhei'],
  ['Gastos', 'Spending', 'Gastos'],
  ['Igual que el mes anterior', 'Same as last month', 'Igual ao mês anterior'],
  ['{signo} {pct}% vs mes anterior', '{signo} {pct}% vs last month', '{signo} {pct}% vs mês anterior'],
  ['En qué gasté', 'Where my money went', 'Onde gastei'],
  ['Sin gastos este mes', 'No spending this month', 'Sem gastos neste mês'],
  ['Gasto hormiga', 'Small expenses', 'Gastos formiga'],
  ['Día de más gasto', 'Top spending day', 'Dia de maior gasto'],
  ['Hecho con FinVault', 'Made with FinVault', 'Feito com FinVault']
]);
fvAdd([
  ['Pozo compartido (fuera de reportes)', 'Shared pool (outside your reports)', 'Fundo compartilhado (fora dos relatórios)'],
  ['Pozo', 'Pool', 'Fundo'],
  ['Fuera de tus reportes', 'Outside your reports', 'Fora dos seus relatórios'],
  ['Lo que hay hoy en el pozo. Lo que entra (aportes de otros, alquiler) y lo que pagas desde aquí no cuenta como tu ingreso ni gasto. Tu aporte desde tus cuentas (con Transferir) sí cuenta como tu gasto.', 'What is in the pool today. Money coming in (others\' contributions, rent) and payments made from here do not count as your income or spending. Your own contribution from your accounts (with Transfer) does count as your spending.', 'O que há hoje no fundo. O que entra (aportes de outros, aluguel) e o que você paga daqui não conta como sua receita nem gasto. Seu aporte das suas contas (com Transferir) conta como seu gasto.'],
  ['Aporte al pozo compartido', 'Contribution to shared pool', 'Aporte ao fundo compartilhado'],
  ['Aporte al pozo registrado. Cuenta como tu gasto del mes.', 'Pool contribution recorded. It counts as your spending this month.', 'Aporte ao fundo registrado. Conta como seu gasto do mês.'],
  ['Entra al pozo', 'Into the pool', 'Entra no fundo'],
  ['pago desde el pozo', 'paid from the pool', 'pagamento do fundo']
]);
fvAdd([
  ['Entrada al pozo', 'Pool income', 'Entrada no fundo'],
  ['Aporte de pareja / familiar', 'Partner / family contribution', 'Aporte do parceiro / familiar'],
  ['Alquiler', 'Rent', 'Aluguel'],
  ['Cobro de junta', 'Savings circle payout', 'Recebimento de consórcio'],
  ['Otros aportes', 'Other contributions', 'Outros aportes']
]);
fvAdd([
  ['Cuota de junta', 'Savings circle payment', 'Parcela de consórcio']
]);
fvAdd([
  ['Avisos de pagos', 'Payment reminders', 'Avisos de pagamentos'],
  ['🔔 Avisos de pagos', '🔔 Payment reminders', '🔔 Avisos de pagamentos'],
  ['Te avisamos en este dispositivo cuando un pago recurrente, una cuota de deuda o el pago de una tarjeta está por vencer, aunque FinVault esté cerrado. El aviso llega cada mañana a las 8:00 a. m.', 'We notify you on this device when a recurring payment, a debt installment or a card payment is coming due, even when FinVault is closed. Reminders arrive every morning at 8:00 a.m.', 'Avisamos neste dispositivo quando um pagamento recorrente, uma parcela de dívida ou o pagamento de um cartão está para vencer, mesmo com o FinVault fechado. O aviso chega toda manhã às 8:00.'],
  ['En iPhone, primero agrega FinVault a la pantalla de inicio (botón Compartir → «Agregar a inicio») y ábrelo desde ese icono. Luego vuelve aquí.', 'On iPhone, first add FinVault to your Home Screen (Share button → “Add to Home Screen”) and open it from that icon. Then come back here.', 'No iPhone, primeiro adicione o FinVault à tela de início (botão Compartilhar → “Adicionar à Tela de Início”) e abra-o por esse ícone. Depois volte aqui.'],
  ['Avisarme', 'Remind me', 'Avisar-me'],
  ['Solo el mismo día del pago', 'Only on the due date', 'Somente no dia do pagamento'],
  ['Un día antes y el mismo día', 'One day before and on the due date', 'Um dia antes e no próprio dia'],
  ['Desde 3 días antes', 'Starting 3 days before', 'A partir de 3 dias antes'],
  ['Desactivar', 'Turn off', 'Desativar'],
  ['Enviar prueba', 'Send test', 'Enviar teste'],
  ['Activar avisos', 'Turn on reminders', 'Ativar avisos'],
  ['Activados en este dispositivo.', 'On for this device.', 'Ativados neste dispositivo.'],
  ['Desactivados en este dispositivo.', 'Off for this device.', 'Desativados neste dispositivo.'],
  ['Este navegador aún no puede recibir avisos.', 'This browser can’t receive reminders yet.', 'Este navegador ainda não pode receber avisos.'],
  ['Este navegador no puede recibir avisos. Prueba con Chrome, Edge o la app instalada.', 'This browser can’t receive reminders. Try Chrome, Edge or the installed app.', 'Este navegador não pode receber avisos. Tente o Chrome, o Edge ou o app instalado.'],
  ['Los avisos están bloqueados para FinVault. Actívalos en los permisos del navegador (ícono del candado junto a la dirección) y vuelve a intentar.', 'Notifications are blocked for FinVault. Allow them in the browser’s site permissions (lock icon next to the address) and try again.', 'Os avisos estão bloqueados para o FinVault. Ative-os nas permissões do navegador (ícone de cadeado ao lado do endereço) e tente de novo.'],
  ['Primero agrega FinVault a la pantalla de inicio y ábrelo desde ese icono.', 'First add FinVault to your Home Screen and open it from that icon.', 'Primeiro adicione o FinVault à tela de início e abra-o por esse ícone.'],
  ['Falta configurar la clave de avisos en la app.', 'The reminders key is not set up in the app.', 'Falta configurar a chave de avisos no app.'],
  ['No se dio permiso para mostrar avisos.', 'Permission to show notifications was not granted.', 'A permissão para mostrar avisos não foi concedida.'],
  ['Falta preparar la base de datos para los avisos (script 18).', 'The database is not ready for reminders yet (script 18).', 'O banco de dados ainda não está pronto para os avisos (script 18).'],
  ['Se guardaron tus avisos.', 'Your reminders were saved.', 'Seus avisos foram salvos.'],
  ['Avisos activados en este dispositivo.', 'Reminders turned on for this device.', 'Avisos ativados neste dispositivo.'],
  ['Avisos desactivados en este dispositivo.', 'Reminders turned off for this device.', 'Avisos desativados neste dispositivo.'],
  ['El servicio de avisos aún no está instalado o no respondió. Inténtalo más tarde.', 'The reminders service is not installed yet or did not respond. Try again later.', 'O serviço de avisos ainda não está instalado ou não respondeu. Tente mais tarde.'],
  ['No se encontró este dispositivo. Desactiva y vuelve a activar los avisos.', 'This device was not found. Turn reminders off and on again.', 'Este dispositivo não foi encontrado. Desative e ative os avisos de novo.'],
  ['Aviso de prueba enviado. Debe llegar en unos segundos.', 'Test reminder sent. It should arrive in a few seconds.', 'Aviso de teste enviado. Deve chegar em alguns segundos.']
]);
fvAddPatterns([
  [/^No se pudo guardar: (.+)$/, 'Could not save: $1', 'Não foi possível salvar: $1'],
  [/^No se pudieron activar los avisos: (.+)$/, 'Could not turn on reminders: $1', 'Não foi possível ativar os avisos: $1'],
  [/^No se pudieron desactivar: (.+)$/, 'Could not turn off: $1', 'Não foi possível desativar: $1'],
  [/^El envío falló: (.+)$/, 'Sending failed: $1', 'O envio falhou: $1'],
  [/^No se pudo enviar la prueba: (.+)$/, 'Could not send the test: $1', 'Não foi possível enviar o teste: $1']
]);
fvAdd([
  ['Mi negocio', 'My business', 'Meu negócio'],
  ['Ventas, cobros, gastos e inversión de tu negocio, en un libro aparte: no se mezcla con tus finanzas personales.', 'Your business sales, collections, expenses and investment in a separate book: it does not mix with your personal finances.', 'Vendas, recebimentos, gastos e investimentos do seu negócio, num livro separado: não se mistura com suas finanças pessoais.'],
  ['Editar negocio', 'Edit business', 'Editar negócio'],
  ['+ Negocio', '+ Business', '+ Negócio'],
  ['Exportar', 'Export', 'Exportar'],
  ['Venta', 'Sale', 'Venda'],
  ['Ventas', 'Sales', 'Vendas'],
  ['Cobro', 'Collection', 'Recebimento'],
  ['Cobros', 'Collections', 'Recebimentos'],
  ['Cobrar', 'Collect', 'Receber'],
  ['Inversión', 'Investment', 'Investimento'],
  ['Utilidad', 'Profit', 'Lucro'],
  ['Flujo de caja', 'Cash flow', 'Fluxo de caixa'],
  ['Concepto', 'Item', 'Conceito'],
  ['Cliente', 'Customer', 'Cliente'],
  ['Detalle', 'Detail', 'Detalhe'],
  ['Medio de pago', 'Payment method', 'Meio de pagamento'],
  ['Resumen', 'Summary', 'Resumo'],
  ['Últimos 6 meses', 'Last 6 months', 'Últimos 6 meses'],
  ['Ventas, gastos y utilidad', 'Sales, expenses and profit', 'Vendas, gastos e lucro'],
  ['Gastos del mes por categoría', 'This month’s expenses by category', 'Gastos do mês por categoria'],
  ['Por cobrar', 'Receivable', 'A receber'],
  ['Movimientos del mes', 'This month’s transactions', 'Movimentações do mês'],
  ['Ventas del mes', 'Sales this month', 'Vendas do mês'],
  ['Gastos del mes', 'Expenses this month', 'Gastos do mês'],
  ['Sin inversión este mes', 'No investment this month', 'Sem investimento este mês'],
  ['Utilidad del mes', 'Profit this month', 'Lucro do mês'],
  ['Ventas − gastos', 'Sales − expenses', 'Vendas − gastos'],
  ['Todo cobrado', 'All collected', 'Tudo recebido'],
  ['Cobrado en el mes', 'Collected this month', 'Recebido no mês'],
  ['Dinero que entró', 'Money that came in', 'Dinheiro que entrou'],
  ['Flujo de caja del mes', 'Cash flow this month', 'Fluxo de caixa do mês'],
  ['Cobrado − gastos − inversión', 'Collected − expenses − investment', 'Recebido − gastos − investimento'],
  ['Sin gastos del negocio este mes.', 'No business expenses this month.', 'Sem gastos do negócio este mês.'],
  ['No tienes ventas por cobrar.', 'You have no sales to collect.', 'Você não tem vendas a receber.'],
  ['No hay movimientos del negocio en este mes.', 'No business transactions this month.', 'Não há movimentações do negócio neste mês.'],
  ['+ Registrar venta', '+ Record sale', '+ Registrar venda'],
  ['Falta preparar la base de datos para Mi negocio (script 19).', 'The database is not ready for My business yet (script 19).', 'O banco de dados ainda não está pronto para Meu negócio (script 19).'],
  ['Lleva las cuentas de tu negocio aparte: ventas, cobros pendientes, gastos, inversión y utilidad del mes.', 'Keep your business books separately: sales, pending collections, expenses, investment and monthly profit.', 'Controle as contas do seu negócio à parte: vendas, recebimentos pendentes, gastos, investimento e lucro do mês.'],
  ['+ Crear mi negocio', '+ Create my business', '+ Criar meu negócio'],
  ['Nuevo negocio', 'New business', 'Novo negócio'],
  ['Nombre del negocio', 'Business name', 'Nome do negócio'],
  ['Rubro (opcional)', 'Line of business (optional)', 'Ramo (opcional)'],
  ['Eliminar negocio', 'Delete business', 'Excluir negócio'],
  ['Negocio actualizado.', 'Business updated.', 'Negócio atualizado.'],
  ['Negocio creado. Ya puedes registrar tus ventas.', 'Business created. You can now record your sales.', 'Negócio criado. Já pode registrar suas vendas.'],
  ['Negocio eliminado.', 'Business deleted.', 'Negócio excluído.'],
  ['Nueva venta', 'New sale', 'Nova venda'],
  ['Registrar cobro', 'Record collection', 'Registrar recebimento'],
  ['Nuevo gasto del negocio', 'New business expense', 'Novo gasto do negócio'],
  ['Nueva inversión', 'New investment', 'Novo investimento'],
  ['Editar venta', 'Edit sale', 'Editar venda'],
  ['Editar cobro', 'Edit collection', 'Editar recebimento'],
  ['Editar gasto', 'Edit expense', 'Editar gasto'],
  ['Editar inversión', 'Edit investment', 'Editar investimento'],
  ['Monto de la venta (S/)', 'Sale amount (S/)', 'Valor da venda (S/)'],
  ['Monto cobrado (S/)', 'Amount collected (S/)', 'Valor recebido (S/)'],
  ['Cliente (opcional)', 'Customer (optional)', 'Cliente (opcional)'],
  ['Detalle (opcional)', 'Detail (optional)', 'Detalhe (opcional)'],
  ['¿Ya te pagaron?', 'Have you been paid?', 'Já te pagaram?'],
  ['Sí, todo', 'Yes, in full', 'Sim, tudo'],
  ['Una parte', 'Part of it', 'Uma parte'],
  ['No, queda por cobrar', 'No, still to collect', 'Não, fica a receber'],
  ['¿Cuánto te pagaron? (S/)', 'How much were you paid? (S/)', 'Quanto te pagaram? (S/)'],
  ['Medio de pago (opcional)', 'Payment method (optional)', 'Meio de pagamento (opcional)'],
  ['Escribe un monto mayor a 0.', 'Enter an amount greater than 0.', 'Digite um valor maior que 0.'],
  ['Lo que te pagaron debe ser mayor a 0 y menor al monto de la venta.', 'The amount paid must be greater than 0 and less than the sale amount.', 'O valor pago deve ser maior que 0 e menor que o valor da venda.'],
  ['Venta registrada.', 'Sale recorded.', 'Venda registrada.'],
  ['Cobro registrado.', 'Collection recorded.', 'Recebimento registrado.'],
  ['Movimiento registrado.', 'Transaction recorded.', 'Movimentação registrada.'],
  ['Movimiento actualizado.', 'Transaction updated.', 'Movimentação atualizada.'],
  ['Movimiento eliminado.', 'Transaction deleted.', 'Movimentação excluída.'],
  ['¿Eliminar este movimiento del negocio?', 'Delete this business transaction?', 'Excluir esta movimentação do negócio?'],
  ['Productos', 'Products', 'Produtos'],
  ['Servicios', 'Services', 'Serviços'],
  ['Mercadería / Insumos', 'Stock / Supplies', 'Mercadoria / Insumos'],
  ['Alquiler del local', 'Shop rent', 'Aluguel do local'],
  ['Servicios (luz, agua, internet)', 'Utilities (power, water, internet)', 'Serviços (luz, água, internet)'],
  ['Sueldos y pagos a personal', 'Wages and staff payments', 'Salários e pagamentos a pessoal'],
  ['Transporte / Delivery', 'Transport / Delivery', 'Transporte / Entrega'],
  ['Publicidad', 'Advertising', 'Publicidade'],
  ['Comisiones y bancos', 'Fees and banks', 'Comissões e bancos'],
  ['Impuestos', 'Taxes', 'Impostos'],
  ['Mantenimiento', 'Maintenance', 'Manutenção'],
  ['Equipos y herramientas', 'Equipment and tools', 'Equipamentos e ferramentas'],
  ['Mobiliario', 'Furniture', 'Mobiliário'],
  ['Mejoras del local', 'Shop improvements', 'Melhorias do local'],
  ['Mercadería inicial', 'Initial stock', 'Mercadoria inicial'],
  ['Cobro de venta', 'Sale collection', 'Recebimento de venda'],
  ['Otro', 'Other', 'Outro'],
  ['venta', 'sale', 'venda']
]);
fvAddPatterns([
  [/^([▲▼]) (\d+)% vs mes anterior$/, '$1 $2% vs last month', '$1 $2% vs mês anterior'],
  [/^Margen: (-?\d+)%$/, 'Margin: $1%', 'Margem: $1%'],
  [/^(\d+) venta\(s\) pendiente\(s\)$/, '$1 pending sale(s)', '$1 venda(s) pendente(s)'],
  [/^Venta registrada\. Queda por cobrar (.+)\.$/, 'Sale recorded. Still to collect: $1.', 'Venda registrada. Falta receber $1.'],
  [/^El cobro no puede ser mayor a lo que falta cobrar \((.+)\)\.$/, 'The collection cannot exceed the amount still due ($1).', 'O recebimento não pode ser maior que o valor pendente ($1).'],
  [/^Ya cobraste (.+) de esta venta: el monto no puede ser menor\.$/, 'You already collected $1 from this sale: the amount cannot be lower.', 'Você já recebeu $1 desta venda: o valor não pode ser menor.'],
  [/^¿Eliminar esta venta\? También se eliminarán sus (\d+) cobro\(s\)\.$/, 'Delete this sale? Its $1 collection(s) will also be deleted.', 'Excluir esta venda? Seus $1 recebimento(s) também serão excluídos.'],
  [/^¿Eliminar el negocio "(.+)" y todos sus movimientos\? Esto no se puede deshacer\.$/, 'Delete the business "$1" and all its transactions? This cannot be undone.', 'Excluir o negócio "$1" e todas as suas movimentações? Isso não pode ser desfeito.'],
  [/^Cobro · (.+)$/, (_, a) => `${FV_LANG === 'en' ? 'Collection' : 'Recebimento'} · ${a}`, (_, a) => `${FV_LANG === 'en' ? 'Collection' : 'Recebimento'} · ${a}`],
  [/^La venta se guardó, pero no el cobro: (.+)$/, 'The sale was saved, but not the collection: $1', 'A venda foi salva, mas não o recebimento: $1'],
  [/^No se pudo restaurar: (.+)$/, 'Could not restore: $1', 'Não foi possível restaurar: $1']
]);
fvAdd([
  ['Resumen del negocio', 'Business overview', 'Resumo do negócio'],
  ['Tu negocio en un libro aparte: no se mezcla con tus finanzas personales.', 'Your business in a separate book: it does not mix with your personal finances.', 'Seu negócio num livro separado: não se mistura com suas finanças pessoais.'],
  ['Exportar mes a Excel', 'Export month to Excel', 'Exportar mês para Excel'],
  ['Ver todo', 'See all', 'Ver tudo'],
  ['Ventas y cobros', 'Sales and collections', 'Vendas e recebimentos'],
  ['+ Nueva venta', '+ New sale', '+ Nova venda'],
  ['Ventas que aún no te pagan completas, de todos los meses. Toca Cobrar cuando te paguen.', 'Sales not yet fully paid, from every month. Tap Collect when you get paid.', 'Vendas ainda não pagas por completo, de todos os meses. Toque em Receber quando te pagarem.'],
  ['Gastos e inversión', 'Expenses and investment', 'Gastos e investimento'],
  ['+ Inversión', '+ Investment', '+ Investimento'],
  ['+ Nuevo gasto', '+ New expense', '+ Novo gasto'],
  ['Clientes', 'Customers', 'Clientes'],
  ['Lo que te compró cada cliente y lo que aún te debe. Se arma solo con el nombre que escribes en cada venta.', 'What each customer bought and still owes you. Built from the name you type on each sale.', 'O que cada cliente comprou e ainda te deve. Montado com o nome que você escreve em cada venda.'],
  ['Buscar cliente…', 'Search customer…', 'Buscar cliente…'],
  ['Personal', 'Personal', 'Pessoal'],
  ['Negocio', 'Business', 'Negócio'],
  ['No hay ventas en este mes.', 'No sales this month.', 'Não há vendas neste mês.'],
  ['No hay gastos del negocio en este mes.', 'No business expenses this month.', 'Não há gastos do negócio neste mês.'],
  ['Ningún cliente coincide con la búsqueda.', 'No customer matches your search.', 'Nenhum cliente corresponde à busca.'],
  ['Aún no hay clientes. Escribe el nombre del cliente al registrar una venta.', 'No customers yet. Type the customer’s name when you record a sale.', 'Ainda não há clientes. Escreva o nome do cliente ao registrar uma venda.'],
  ['Al día', 'Up to date', 'Em dia'],
  ['Debe', 'Owes', 'Deve'],
  ['Última', 'Last', 'Última'],
  ['Total', 'Total', 'Total'],
  ['Total por cobrar', 'Total receivable', 'Total a receber'],
  ['Desactivado', 'Off', 'Desativado'],
  ['Activado: puede llevar las cuentas de su negocio', 'On: can keep their business books', 'Ativado: pode controlar as contas do seu negócio'],
  ['Falta preparar la base de datos para el permiso Mi negocio (script 20).', 'The database is not ready for the My business permission yet (script 20).', 'O banco de dados ainda não está pronto para a permissão Meu negócio (script 20).']
]);
fvAddPatterns([
  [/^(\d+) venta\(s\)$/, '$1 sale(s)', '$1 venda(s)']
]);
fvAdd([
  ['Cuentas del negocio', 'Business accounts', 'Contas do negócio'],
  ['Cuentas y tarjetas del negocio, en soles o dólares. Al vender, cobrar o gastar también puedes usar una cuenta personal: su saldo se mueve, pero no entra a tus reportes personales.', 'Business accounts and cards, in soles or dollars. When selling, collecting or spending you can also use a personal account: its balance moves, but it does not enter your personal reports.', 'Contas e cartões do negócio, em soles ou dólares. Ao vender, receber ou gastar você também pode usar uma conta pessoal: o saldo dela muda, mas não entra nos seus relatórios pessoais.'],
  ['Aporte del dueño', 'Owner contribution', 'Aporte do dono'],
  ['Retiro del dueño', 'Owner withdrawal', 'Retirada do dono'],
  ['Aportes, retiros y transferencias del mes', 'This month’s contributions, withdrawals and transfers', 'Aportes, retiradas e transferências do mês'],
  ['Transferir / pagar tarjeta', 'Transfer / pay card', 'Transferir / pagar cartão'],
  ['Sale de (tu cuenta personal)', 'From (your personal account)', 'Sai de (sua conta pessoal)'],
  ['Entra a (cuenta del negocio)', 'To (business account)', 'Entra em (conta do negócio)'],
  ['Sale de (cuenta del negocio)', 'From (business account)', 'Sai de (conta do negócio)'],
  ['Entra a (tu cuenta personal)', 'To (your personal account)', 'Entra em (sua conta pessoal)'],
  ['¿A qué cuenta entra el dinero?', 'Which account does the money go into?', 'Em qual conta entra o dinheiro?'],
  ['¿De qué cuenta sale el dinero?', 'Which account does the money come from?', 'De qual conta sai o dinheiro?'],
  ['Del negocio', 'Business', 'Do negócio'],
  ['Personales', 'Personal', 'Pessoais'],
  ['personal', 'personal', 'pessoal'],
  ['Dinero de mi bolsillo (sin cuenta)', 'Money from my pocket (no account)', 'Dinheiro do meu bolso (sem conta)'],
  ['Sin cuenta (efectivo en mano)', 'No account (cash in hand)', 'Sem conta (dinheiro em mãos)'],
  ['Tu bolsillo', 'Your pocket', 'Seu bolso'],
  ['Pones dinero tuyo en el negocio. No cuenta como gasto personal ni como venta del negocio.', 'You put your own money into the business. It is not a personal expense nor a business sale.', 'Você coloca seu dinheiro no negócio. Não conta como gasto pessoal nem como venda do negócio.'],
  ['Te llevas dinero del negocio. En tus finanzas personales se registra como ingreso ("Retiro de mi negocio"); no es un gasto del negocio.', 'You take money out of the business. In your personal finances it is recorded as income ("Withdrawal from my business"); it is not a business expense.', 'Você tira dinheiro do negócio. Nas suas finanças pessoais é registrado como receita ("Retirada do meu negócio"); não é um gasto do negócio.'],
  ['Mueve dinero entre cuentas o paga una tarjeta de crédito. No es venta ni gasto: el gasto ya se contó el día de la compra.', 'Move money between accounts or pay a credit card. It is neither a sale nor an expense: the expense was counted on the purchase date.', 'Move dinheiro entre contas ou paga um cartão de crédito. Não é venda nem gasto: o gasto já foi contado no dia da compra.'],
  ['Nueva cuenta del negocio', 'New business account', 'Nova conta do negócio'],
  ['Dinero del negocio', 'Business money', 'Dinheiro do negócio'],
  ['En las cuentas del negocio, hoy', 'In the business accounts, today', 'Nas contas do negócio, hoje'],
  ['Agrega las cuentas del negocio', 'Add the business accounts', 'Adicione as contas do negócio'],
  ['Deuda en tarjetas', 'Card debt', 'Dívida em cartões'],
  ['Saldo', 'Balance', 'Saldo'],
  ['Pagar tarjeta', 'Pay card', 'Pagar cartão'],
  ['Agrega las cuentas y tarjetas del negocio (banco, efectivo de caja, Yape, tarjeta de crédito), en soles o dólares.', 'Add the business accounts and cards (bank, cash box, Yape, credit card), in soles or dollars.', 'Adicione as contas e cartões do negócio (banco, caixa, Yape, cartão de crédito), em soles ou dólares.'],
  ['Sin aportes, retiros ni transferencias este mes.', 'No contributions, withdrawals or transfers this month.', 'Sem aportes, retiradas nem transferências este mês.'],
  ['Primero crea una cuenta del negocio (Cuentas del negocio → + Nueva cuenta).', 'First create a business account (Business accounts → + New account).', 'Primeiro crie uma conta do negócio (Contas do negócio → + Nova conta).'],
  ['Elige de qué cuenta sale el dinero.', 'Choose the account the money comes from.', 'Escolha de qual conta sai o dinheiro.'],
  ['Elige a qué cuenta entra el dinero.', 'Choose the account the money goes into.', 'Escolha em qual conta entra o dinheiro.'],
  ['Falta preparar la base de datos para las cuentas del negocio (script 21).', 'The database is not ready for business accounts yet (script 21).', 'O banco de dados ainda não está pronto para as contas do negócio (script 21).'],
  ['Aporte registrado.', 'Contribution recorded.', 'Aporte registrado.'],
  ['Retiro registrado. Ya figura como ingreso en tus finanzas personales.', 'Withdrawal recorded. It now shows as income in your personal finances.', 'Retirada registrada. Já aparece como receita nas suas finanças pessoais.'],
  ['¿Eliminar este retiro? También se eliminará su ingreso en tus finanzas personales.', 'Delete this withdrawal? Its income in your personal finances will also be deleted.', 'Excluir esta retirada? A receita nas suas finanças pessoais também será excluída.'],
  ['Retiro de mi negocio', 'Withdrawal from my business', 'Retirada do meu negócio'],
  ['Para crear cuentas del negocio primero corre el script 21_cuentas_negocio.sql en Supabase.', 'To create business accounts, first run script 21_cuentas_negocio.sql in Supabase.', 'Para criar contas do negócio, primeiro execute o script 21_cuentas_negocio.sql no Supabase.']
]);
fvAddPatterns([
  [/^"(.+)" no tiene saldo suficiente \(saldo: (.+)\)\.$/, '"$1" does not have enough balance (balance: $2).', '"$1" não tem saldo suficiente (saldo: $2).'],
  [/^"(.+)" no tiene línea disponible suficiente \(disponible: (.+)\)\.$/, '"$1" does not have enough available credit (available: $2).', '"$1" não tem limite disponível suficiente (disponível: $2).'],
  [/^Editar: (.+)$/, (_, a) => `${FV_LANG === 'en' ? 'Edit' : 'Editar'}: ${tx_(a)}`, (_, a) => `Editar: ${tx_(a)}`],
  [/^(Aporte del dueño|Retiro del dueño|Transferir \/ pagar tarjeta): (.+)$/, (_, a, b) => `${tx_(a)}: ${b}`, (_, a, b) => `${tx_(a)}: ${b}`],
  [/^Se registra (.+) = (.+)$/, 'Recorded as $1 = $2', 'Registra-se $1 = $2'],
  [/^Retiro de (.+)$/, 'Withdrawal from $1', 'Retirada de $1'],
  [/^El retiro se guardó, pero no el ingreso personal: (.+)$/, 'The withdrawal was saved, but not the personal income: $1', 'A retirada foi salva, mas não a receita pessoal: $1']
]);
