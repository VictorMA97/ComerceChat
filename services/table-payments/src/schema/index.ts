// Esquema de Postgres de table-payments (ADR-029): cliente de Drizzle, drizzle-kit, seed y tests.
// Entre servicios no hay claves foráneas: los ids de otros servicios son columnas sin referencia.
export * from './pg-schema.js';
export * from './enums.js';
export * from './orders.js';
export * from './payment-qr.js';
export * from './payments.js';
export * from './coupons.js';
export * from './platform.js';
