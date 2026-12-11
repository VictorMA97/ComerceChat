// Servicio identity (MS F5). Lo importan los tests de la API, que lo levantan en su proceso (y pueden
// sustituir el envío de códigos), y el seed, que crea los usuarios de prueba.
export { AppModule } from './app.module.js';
export { configureIdentityApp, createIdentityApp } from './server.js';
export { AuthService } from './auth/auth.service.js';
export { hashPassword } from './auth/passwords.js';
export { POC_TOTP_SECRET } from './auth/poc-mfa.js';
export { totp } from './auth/totp.js';
export { OTP_SENDER, type OtpSender } from './users/otp-sender.js';
export { loadEnv as loadIdentityEnv } from './config/env.js';
