# FinVault

Aplicación web (PWA) de finanzas personales: ingresos y egresos, tarjetas y cuentas,
presupuestos, metas de ahorro, préstamos ("Lo que me deben") y reportes.
Interfaz en español, inglés y portugués.

## Estructura

```
finvault/
├─ index.html              Página principal (raíz: necesaria para la PWA)
├─ manifest.json           Datos de instalación de la PWA
├─ sw.js                   Service worker (debe quedar en la raíz)
├─ assets/
│  ├─ css/styles.css       Estilos propios (tema claro/oscuro)
│  └─ js/
│     ├─ config.js         Conexión a Supabase (URL y llave pública)
│     ├─ i18n.js           Idiomas y moneda
│     └─ app.js            Lógica de la aplicación
├─ supabase/migrations/    Scripts SQL en orden (01, 02, ...)
└─ docs/                   Documentación e ideas de mejora
```

## Ramas

| Rama | Uso |
|------|-----|
| `main` | Producción: lo que está publicado. Solo recibe cambios ya probados. |
| `dev`  | Desarrollo: aquí se hacen y prueban las mejoras. |

Flujo: trabajar en `dev` → probar en local (Live Server / Go Live) → cuando todo está
bien, unir `dev` en `main` y subir.

## Probar en local

Abrir la carpeta en VS Code y usar **Go Live** (extensión Live Server) sobre `index.html`.

## Base de datos

La app usa Supabase (autenticación, tablas y almacenamiento de comprobantes).
Los scripts de `supabase/migrations/` se corren en orden en el SQL Editor de Supabase.
La URL y la llave pública se cambian en `assets/js/config.js`.
