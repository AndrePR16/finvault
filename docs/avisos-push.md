# Avisos de pagos en el celular (notificaciones push)

Cada mañana a las 8:00 a. m. (hora de Lima) FinVault envía un aviso a los
dispositivos donde el usuario activó **🔔 Avisos de pagos** (menú del usuario).
Avisa de:

- pagos recurrentes (egresos) que aún no se pagaron en ese mes,
- cuotas de deudas que no están pagadas,
- la fecha de pago de las tarjetas de crédito activas.

El usuario elige desde cuándo: solo el mismo día, un día antes, o desde 3 días antes.
Si no hay pagos en ese rango, no se envía nada.

## Piezas

| Pieza | Dónde |
|---|---|
| Tabla `push_suscripciones` y función `registrar_suscripcion_push` | `supabase/migrations/18_avisos_push.sql` |
| Función que envía los avisos | `supabase/functions/avisos-pagos/index.ts` |
| Programación diaria (pg_cron + pg_net) | `supabase/programar_avisos.sql` |
| Mostrar el aviso y abrir la app al tocarlo | `sw.js` (eventos `push` y `notificationclick`) |
| Activar / desactivar / probar | `assets/js/app.js` (`openAvisosConfig`, `activarAvisos`, …) |
| Clave pública VAPID | `assets/js/config.js` (`FV_VAPID_PUBLICA`) |

La **clave privada VAPID** y `AVISOS_CLAVE` nunca van al repositorio: solo en
Supabase > Edge Functions > Secrets.

## Instalación (en cada proyecto de Supabase: primero dev, luego prod)

1. **SQL Editor**: correr `supabase/migrations/18_avisos_push.sql`.
2. **Edge Functions > Deploy a new function > Via Editor**: nombre `avisos-pagos`,
   pegar el contenido de `supabase/functions/avisos-pagos/index.ts` y desplegar.
3. En la función, desactivar **Verify JWT** (la función valida por su cuenta:
   la sesión del usuario para la prueba y `x-avisos-clave` para el envío diario).
4. **Edge Functions > Secrets**: agregar `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`,
   `VAPID_SUBJECT` y `AVISOS_CLAVE`.
5. **SQL Editor**: abrir `supabase/programar_avisos.sql`, reemplazar
   `REF_DEL_PROYECTO` y `CLAVE_DE_AVISOS`, y correrlo (sin guardarlo en GitHub).
6. En la app: menú del usuario > **🔔 Avisos de pagos** > Activar avisos > Enviar prueba.

## Dónde funciona

- Android (Chrome, Edge, Samsung Internet) y computadoras (Chrome, Edge, Firefox).
- iPhone / iPad (iOS 16.4 o más): solo con FinVault agregado a la pantalla de
  inicio y abierto desde ese icono.
- Necesita `https` o `localhost`: en el celular se prueba con la web publicada.
