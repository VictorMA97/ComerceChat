// Servicio merchant-venues (MS F5). Lo importan los tests de la API, que lo levantan en su proceso, y
// el seed, que crea los comercios, locales, mesas y QR de prueba.
export { AppModule } from './app.module.js';
export { configureVenuesApp, createVenuesApp } from './server.js';
export { QrService } from './qr/qr.service.js';
export { generateShortCode, qrUrl, signQr } from './qr/qr-signature.js';
export { loadEnv as loadVenuesEnv } from './config/env.js';
