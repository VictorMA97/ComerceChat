import { type DynamicModule, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import type pg from 'pg';
import { ENV } from '../config/base-env.js';
import { createDatabase, DB, PG_POOL } from './database.js';

export interface DatabaseModuleOptions<E> {
  /** Conexión con el rol del servicio (`<SERVICIO>_DATABASE_URL`), sacada de su configuración. */
  url: (env: E) => string;
  /** Tablas del servicio, para las consultas relacionales de Drizzle. */
  schema: Record<string, unknown>;
  /** Conexiones del pool (5 por defecto). */
  maxConnections?: number;
}

const DB_HANDLE = Symbol('DB_HANDLE');

/**
 * Conexión a Postgres de un servicio (Drizzle sobre un pool de `pg`), global, con los tokens `DB` y
 * `PG_POOL`. Cierra el pool al apagar la app. Cada servicio la importa con su URL y su esquema:
 * `DatabaseModule.forRoot({ url: (env: Env) => env.X_DATABASE_URL, schema })`.
 */
@Module({})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(PG_POOL) private readonly pool: pg.Pool) {}

  static forRoot<E>(opts: DatabaseModuleOptions<E>): DynamicModule {
    type Handle = ReturnType<typeof createDatabase>;
    return {
      module: DatabaseModule,
      global: true,
      providers: [
        {
          provide: DB_HANDLE,
          inject: [ENV],
          useFactory: (env: E) => createDatabase(opts.url(env), opts.schema, opts.maxConnections),
        },
        { provide: DB, inject: [DB_HANDLE], useFactory: (h: Handle) => h.db },
        { provide: PG_POOL, inject: [DB_HANDLE], useFactory: (h: Handle) => h.pool },
      ],
      exports: [DB, PG_POOL],
    };
  }

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
