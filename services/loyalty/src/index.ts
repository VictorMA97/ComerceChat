// Servicio loyalty (MS F6). Lo importan los tests de table-payments, que lo levantan en su proceso.
export { AppModule } from './app.module.js';
export { configureLoyaltyApp, createLoyaltyApp } from './server.js';
export { loadEnv as loadLoyaltyEnv } from './config/env.js';
