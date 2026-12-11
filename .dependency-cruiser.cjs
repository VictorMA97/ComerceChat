// Fronteras entre servicios (ADR-029, docs/MIGRACION.md §3). Desde MS F6 cada servicio es un paquete
// de services/: su código (src/) solo usa paquetes compartidos de packages/ y habla con los demás
// servicios por HTTP (/v1/internal/*) o por eventos, nunca importándolos. Los tests de un servicio y
// el seed (tools/db) sí pueden levantarlos o escribir en sus tablas: no se comprueban aquí.
// Se ejecuta con `pnpm lint` (lint:deps) y en el pre-push.

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'servicio-a-otro-servicio',
      severity: 'error',
      comment:
        'Un servicio no importa otro servicio ni sus tablas: se le llama por /v1/internal/* o se ' +
        'reciben sus eventos (ADR-029). Lo común va en packages/ (MIGRACION §3.2).',
      from: { path: '^services/([^/]+)/src/' },
      to: { path: '^services/', pathNot: '^services/$1/' },
    },
    {
      name: 'paquete-a-servicio',
      severity: 'error',
      comment: 'Los paquetes compartidos no dependen de ningún servicio.',
      from: { path: '^packages/[^/]+/src/' },
      to: { path: '^services/' },
    },
    {
      name: 'sin-ciclos',
      severity: 'error',
      comment: 'Sin ciclos dentro de un servicio ni de un paquete.',
      from: { path: '^(services|packages)/[^/]+/src/' },
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    // Los paquetes del workspace se resuelven a su ruta real (services/<x>/dist/…), así que el destino
    // de un import de @comercechat/<servicio> también queda dentro de services/.
    includeOnly: '^(services|packages)/',
    exclude: { path: '\\.spec\\.ts$' },
    // Los imports de solo tipos también acoplan servicios.
    tsPreCompilationDeps: true,
    enhancedResolveOptions: {
      extensions: ['.ts', '.js'],
      exportsFields: ['exports'],
      conditionNames: ['import', 'types', 'default'],
    },
  },
};
