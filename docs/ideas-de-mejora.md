# FinVault: brechas frente a la otra app (8 dic 2026)

Fuente: texto de la publicación + capturas del video (vistas: inicio, calendario de gastos, tarjetas, métricas, detalle de tarjeta, meta de ahorro, lista de precios, préstamo por cobrar). Solo ideas de funcionalidad.

| # | Función | FinVault | Prioridad |
|---|---|---|---|
| 1 | Registrar gastos/ingresos con categoría, forma de pago y fecha | Sí | — |
| 2 | Gastos fijos que se registran solos | Parcial: recurrentes se proyectan, pero hay que "procesar pago" a mano | Media |
| 3 | Registro rápido por texto ("150 tacos tarjeta bbva") | No | Media |
| 4 | Balance del mes y % de ahorro | Sí | — |
| 5 | Presupuestos por mes y por categoría, avisos al 80% y 100% | No (solo existe el check "aplicar a presupuesto", sin límites) | Alta |
| 6 | Tarjetas/cuentas: crédito (usado, disponible, corte, monto y fecha de pago, recordatorio), débito y efectivo con saldo | No (medio de pago es texto fijo) | Alta, base de casi todo |
| 7 | Compras en cuotas sin intereses ligadas a tarjeta | Parcial: deudas con cuotas, sin tarjeta | Media (después de 6) |
| 8 | Metas de ahorro con cuánto ahorrar por día y avance | No | Media |
| 9 | Deudas y abonos | Sí (cuotas) | — |
| 10 | Lo que otros me deben, con abonos | No | Media-baja |
| 11 | Gráficas por categoría, forma de pago y tarjeta; comparación con mes anterior; gastos hormiga | Parcial: 3 gráficos y hormiga; sin comparación ni por tarjeta | Alta |
| 12 | Calendario de gastos por día y "próximos pagos 30 días" | Parcial: hay vencimientos, sin vista calendario ni widget | Media |
| 13 | Promedio diario/semanal, gasto de hoy y semana | No | Media (barato) |
| 14 | Tiempo real entre dispositivos | No (sin suscripciones Supabase) | Media |
| 15 | Ocultar montos (modo discreto) | No | Media (barato) |
| 16 | Varias monedas (S/ y US$) | No | Media-baja |
| 17 | Gastos entre amigos (dividir y saldar) | No | Baja |
| 18 | Modo pareja compartido | No | Baja |
| 19 | Lista de compras y comparador de precios por unidad | No | Baja |
| 20 | Racha, insignias, retos | No | Baja |
| 21 | Resúmenes de mes/año para compartir | No | Baja |
| 22 | Varios idiomas | No | Baja |
| 23 | Exportar a Excel, respaldo y sincronización | Sí | — |
| 24 | Bloqueo de la app | Parcial: login con contraseña | Baja |

## Riesgos propios a corregir
- Vouchers en bucket con URL pública.
- Las consultas no filtran por usuario; la separación depende de RLS que no está en la carpeta.
- HTML armado sin escapar (riesgo de XSS con notas o conceptos).

## Orden propuesto
1. Tarjetas y cuentas (con migración de "medio de pago")
2. Presupuestos con avisos
3. Métricas: comparación mes anterior, por tarjeta, promedios, próximos pagos
4. Metas de ahorro y cuentas por cobrar
5. Lo demás según uso
