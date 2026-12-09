# FinVault

Aplicación web (PWA) de finanzas personales: ingresos y egresos, tarjetas y cuentas,
presupuestos, metas de ahorro, préstamos ("Lo que me deben") y reportes.
Interfaz en español, inglés y portugués.

## Estructura

```
finvault/
├─ index.html              Página principal (raíz: necesaria para la PWA)
├─ manifest.json           Datos de instalación de la PWA
├─ sw.js                   Service worker: abre sin internet (debe quedar en la raíz)
├─ assets/
│  ├─ css/tailwind.css     Tailwind compilado (no editar a mano)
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
Hay dos proyectos de Supabase: **dev** (pruebas) y **prod** (producción). `assets/js/config.js`
elige solo: en local (Go Live) usa dev y muestra la etiqueta DEV; en la web publicada usa prod.
Para una base nueva de producción se corre `supabase/esquema_produccion.sql` (estructura completa).

## Estilos (Tailwind)

`assets/css/tailwind.css` se genera con Tailwind CSS 3.4 a partir de las clases usadas en
`index.html` y `assets/js/*.js`. Si se agregan clases nuevas hay que regenerarlo:

```
npx tailwindcss@3.4 -o assets/css/tailwind.css --content "index.html,assets/js/*.js" --minify
```

## Versión de archivos

Al publicar cambios, sube el número `?v=AAAAMMDDNN` en `index.html` y `VERSION` en `sw.js`
para que los navegadores descarguen la versión nueva.
