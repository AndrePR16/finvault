// ============================================================================
// FinVault · Conexión a Supabase según el entorno
//   - Pruebas (dev): cuando la app se abre en tu PC (Go Live: localhost / 127.0.0.1)
//   - Producción: cuando se abre desde la web publicada
// Para forzar un entorno en este navegador (solo para pruebas):
//   localStorage.setItem('fv-db','prod')  o  localStorage.setItem('fv-db','dev')
//   y para volver a lo normal: localStorage.removeItem('fv-db')
// ============================================================================
const FV_ENTORNOS = {
  dev: {
    url: 'https://uehcgpfgsvisetfluaeq.supabase.co',
    key: 'sb_publishable_5tTi5_xEcJmip48Kag9-MQ_i8trbXkP'
  },
  prod: {
    url: 'https://xewgksbyahufgntletws.supabase.co',
    key: 'sb_publishable_eG40rpZk0ZKeA6zEJTxbDQ_qZVcs2UR'
  }
};

const FV_ES_LOCAL = location.protocol === 'file:' ||
  ['localhost', '127.0.0.1', '::1', ''].includes(location.hostname) ||
  /^192\.168\.|^10\./.test(location.hostname);

let FV_ENTORNO = localStorage.getItem('fv-db') || (FV_ES_LOCAL ? 'dev' : 'prod');
if (FV_ENTORNO === 'prod' && !FV_ENTORNOS.prod.url) {
  // Producción aún no configurada: se sigue usando la base de pruebas
  console.warn('FinVault: producción sin configurar, usando la base de pruebas');
  FV_ENTORNO = 'dev';
}

const SUPABASE_URL = FV_ENTORNOS[FV_ENTORNO].url;
// Clave pública para los avisos en el celular (push). La clave privada NO va aquí:
// está solo en los secretos de Supabase (Edge Functions > Secrets).
const FV_VAPID_PUBLICA = 'BLJd_H1M4sJYMr7pwvNNLkQQh8mHgdFWODTNaEvuydD-JcE-YgFyxW6YOmmZUYt9MT7IkzX5OZMa0c9jqDpUi5c';
const SUPABASE_ANON_KEY = FV_ENTORNOS[FV_ENTORNO].key;

// Etiqueta "DEV" en una esquina para saber que estás en la base de pruebas
if (FV_ENTORNO === 'dev') {
  document.addEventListener('DOMContentLoaded', () => {
    const b = document.createElement('div');
    b.textContent = 'DEV';
    b.title = 'Base de datos de pruebas';
    b.setAttribute('data-no-i18n', '');
    b.style.cssText = 'position:fixed;bottom:8px;left:8px;z-index:9999;padding:2px 8px;border-radius:9999px;' +
      'font:600 11px/1.6 system-ui,sans-serif;letter-spacing:.05em;background:#F59E0B;color:#1F2937;' +
      'opacity:.85;pointer-events:none';
    document.body.appendChild(b);
  });
}
