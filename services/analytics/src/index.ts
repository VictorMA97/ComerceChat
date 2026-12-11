// Servicio analytics (MS F4). Lo importan los tests de la API, que lo levantan en su proceso, y el
// seed, que carga los pagos históricos en su modelo de lectura.
export { createAnalyticsApp } from './server.js';
export * from './db/schema.js';
