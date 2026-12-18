// =============================================================================
// FinVault · Edge Function "avisos-pagos"
// Envía al celular el aviso de los pagos que vencen hoy o en los próximos días
// (pagos recurrentes sin pagar, cuotas de deudas y fecha de pago de tarjetas).
//
// - Cada mañana la llama pg_cron (ver supabase/programar_avisos.sql) con el
//   encabezado x-avisos-clave = secreto AVISOS_CLAVE.
// - Desde la app, "Enviar aviso de prueba" la llama con la sesión del usuario
//   y body { "prueba": true }: solo le llega a ese usuario.
//
// Secretos (Supabase > Edge Functions > Secrets):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, AVISOS_CLAVE
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY ya vienen incluidos.
// Al desplegar: desactivar "Verify JWT" (la función valida por su cuenta).
// =============================================================================
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const ZONA = 'America/Lima';
const URL_APP = './index.html?modulo=resumen';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-avisos-clave',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const TEXTOS: Record<string, Record<string, string>> = {
  es: {
    titulo: 'FinVault · Pagos próximos', hoy: 'Hoy', manana: 'Mañana', en: 'En {n} días',
    tarjeta: 'pago de tarjeta', y: 'y {n} más', prueba_t: 'FinVault · Aviso de prueba',
    prueba_b: 'Los avisos de pagos están activados en este dispositivo.',
  },
  en: {
    titulo: 'FinVault · Upcoming payments', hoy: 'Today', manana: 'Tomorrow', en: 'In {n} days',
    tarjeta: 'card payment', y: 'and {n} more', prueba_t: 'FinVault · Test notification',
    prueba_b: 'Payment reminders are turned on on this device.',
  },
  pt: {
    titulo: 'FinVault · Pagamentos próximos', hoy: 'Hoje', manana: 'Amanhã', en: 'Em {n} dias',
    tarjeta: 'pagamento do cartão', y: 'e mais {n}', prueba_t: 'FinVault · Aviso de teste',
    prueba_b: 'Os avisos de pagamentos estão ativados neste dispositivo.',
  },
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

function hoyLima(): string {
  // en-CA da el formato AAAA-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function sumarDias(iso: string, n: number): string {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(hasta + 'T12:00:00Z') - Date.parse(desde + 'T12:00:00Z')) / 86400000);
}
// Mismo cálculo que la app: el día del vencimiento llevado al mes pedido (31 → 28/30 si no existe)
function diaEnMes(dia: number, ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${ym}-${String(Math.min(dia, ultimo)).padStart(2, '0')}`;
}
function mesSiguiente(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}
function monto(n: number, simbolo: string, idioma: string): string {
  const loc = idioma === 'en' ? 'en-US' : idioma === 'pt' ? 'pt-BR' : 'es-PE';
  return `${simbolo} ${Number(n || 0).toLocaleString(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

type Item = { fecha: string; nombre: string; monto: number | null; tarjeta?: boolean };

// Pagos de un usuario entre hoy y hoy + dias
async function pagosDelUsuario(sb: any, userId: string, hoy: string, dias: number): Promise<Item[]> {
  const limite = sumarDias(hoy, dias);
  const ymHoy = hoy.slice(0, 7);
  const meses = ymHoy === limite.slice(0, 7) ? [ymHoy] : [ymHoy, mesSiguiente(ymHoy)];
  const items: Item[] = [];

  const [{ data: recs }, { data: pagados }, { data: deudas }, { data: tarjetas }] = await Promise.all([
    sb.from('conceptos_recurrentes').select('id, nombre, tipo, monto_estimado, fecha_vencimiento').eq('user_id', userId),
    sb.from('transacciones').select('recurrente_id, mes_fiscal').eq('user_id', userId)
      .not('recurrente_id', 'is', null).gte('mes_fiscal', ymHoy),
    sb.from('deudas_cuotas').select('nombre, monto_mensual, fecha_vencimiento, estado').eq('user_id', userId)
      .neq('estado', 'Pagada').gte('fecha_vencimiento', hoy).lte('fecha_vencimiento', limite),
    sb.from('cuentas').select('nombre, dia_pago').eq('user_id', userId)
      .eq('tipo', 'Crédito').eq('activa', true).not('dia_pago', 'is', null),
  ]);

  const pagadoSet = new Set((pagados || []).map((p: any) => `${p.recurrente_id}|${p.mes_fiscal}`));
  for (const r of recs || []) {
    if (r.tipo === 'Ingreso' || !r.fecha_vencimiento) continue;
    const dia = Number(String(r.fecha_vencimiento).slice(8, 10)) || 1;
    const inicio = String(r.fecha_vencimiento).slice(0, 7);
    for (const ym of meses) {
      if (ym < inicio || pagadoSet.has(`${r.id}|${ym}`)) continue;
      const fecha = diaEnMes(dia, ym);
      if (fecha >= hoy && fecha <= limite) items.push({ fecha, nombre: r.nombre, monto: Number(r.monto_estimado) || null });
    }
  }
  for (const d of deudas || []) {
    items.push({ fecha: d.fecha_vencimiento, nombre: d.nombre, monto: Number(d.monto_mensual) || null });
  }
  for (const c of tarjetas || []) {
    for (const ym of meses) {
      const fecha = diaEnMes(Number(c.dia_pago), ym);
      if (fecha >= hoy && fecha <= limite) items.push({ fecha, nombre: c.nombre, monto: null, tarjeta: true });
    }
  }
  return items.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.nombre.localeCompare(b.nombre));
}

function armarMensaje(items: Item[], hoy: string, idioma: string, simbolo: string) {
  const T = TEXTOS[idioma] || TEXTOS.es;
  const lineas = items.slice(0, 4).map(i => {
    const n = diasEntre(hoy, i.fecha);
    const cuando = n === 0 ? T.hoy : n === 1 ? T.manana : T.en.replace('{n}', String(n));
    const detalle = i.tarjeta ? ` (${T.tarjeta})` : i.monto ? ` · ${monto(i.monto, simbolo, idioma)}` : '';
    return `${cuando}: ${i.nombre}${detalle}`;
  });
  if (items.length > 4) lineas.push(T.y.replace('{n}', String(items.length - 4)));
  return { title: T.titulo, body: lineas.join('\n'), url: URL_APP, tag: `fv-pagos-${hoy}` };
}

async function enviar(sb: any, sus: any, mensaje: Record<string, string>) {
  try {
    await webpush.sendNotification(
      { endpoint: sus.endpoint, keys: { p256dh: sus.p256dh, auth: sus.auth } },
      JSON.stringify(mensaje),
      { TTL: 60 * 60 * 12, urgency: 'normal' },
    );
    await sb.from('push_suscripciones').update({ ultimo_aviso: new Date().toISOString() }).eq('id', sus.id);
    return 'ok';
  } catch (err: any) {
    // 404/410: el celular ya no acepta avisos (desinstaló la app o quitó el permiso)
    if (err?.statusCode === 404 || err?.statusCode === 410) {
      await sb.from('push_suscripciones').delete().eq('id', sus.id);
      return 'eliminada';
    }
    console.error('push error', err?.statusCode, err?.body || err?.message);
    return `error ${err?.statusCode ?? ''} ${String(err?.body || err?.message || err).slice(0, 200)}`.trim();
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  const pub = Deno.env.get('VAPID_PUBLIC_KEY');
  const priv = Deno.env.get('VAPID_PRIVATE_KEY');
  if (!pub || !priv) return json({ error: 'Faltan los secretos VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY' }, 500);
  webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') || 'https://andrepr16.github.io/finvault', pub, priv);

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });
  const body = await req.json().catch(() => ({}));
  const hoy = hoyLima();

  // --- Aviso de prueba desde la app: solo al usuario que lo pide ---
  if (body?.prueba) {
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: u, error } = await sb.auth.getUser(token);
    if (error || !u?.user) return json({ error: 'Sesión no válida' }, 401);
    const { data: subs, error: errSubs } = await sb.from('push_suscripciones').select('*').eq('user_id', u.user.id);
    if (errSubs) return json({ enviados: 0, motivo: 'error_lectura', detalle: errSubs.message });
    if (!subs?.length) return json({ enviados: 0, motivo: 'sin_suscripciones' });
    const resultados = [];
    for (const s of subs) {
      const T = TEXTOS[s.idioma] || TEXTOS.es;
      const items = await pagosDelUsuario(sb, u.user.id, hoy, s.dias_antes);
      const msg = items.length
        ? armarMensaje(items, hoy, s.idioma, s.simbolo)
        : { title: T.prueba_t, body: T.prueba_b, url: URL_APP, tag: 'fv-prueba' };
      resultados.push(await enviar(sb, s, msg));
    }
    return json({ enviados: resultados.filter(r => r === 'ok').length, resultados });
  }

  // --- Envío diario (pg_cron) ---
  const clave = Deno.env.get('AVISOS_CLAVE');
  if (!clave || req.headers.get('x-avisos-clave') !== clave) return json({ error: 'No autorizado' }, 401);

  const { data: subs, error } = await sb.from('push_suscripciones').select('*');
  if (error) return json({ error: error.message }, 500);
  const resumen = { suscripciones: subs?.length || 0, enviados: 0, sin_pagos: 0, eliminadas: 0, errores: 0 };
  const cache = new Map<string, Item[]>();
  for (const s of subs || []) {
    const k = `${s.user_id}|${s.dias_antes}`;
    if (!cache.has(k)) cache.set(k, await pagosDelUsuario(sb, s.user_id, hoy, s.dias_antes));
    const items = cache.get(k)!;
    if (!items.length) { resumen.sin_pagos++; continue; }
    const r = await enviar(sb, s, armarMensaje(items, hoy, s.idioma, s.simbolo));
    if (r === 'ok') resumen.enviados++; else if (r === 'eliminada') resumen.eliminadas++; else resumen.errores++;
  }
  return json({ hoy, ...resumen });
});
