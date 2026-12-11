// Servicio table-payments (MS F6). Lo importan el seed y las pruebas que lo levantan en su proceso.
export { AppModule } from './app.module.js';
export { configureTablePaymentsApp } from './configure-app.js';
export { loadEnv as loadPaymentsEnv } from './config/env.js';
