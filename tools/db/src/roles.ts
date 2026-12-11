// Un rol de Postgres por servicio (MIGRACION §3.4, MS F6): cada uno es dueño de su esquema y no tiene
// permisos sobre los demás, así que un servicio no puede leer ni escribir las tablas de otro aunque
// lo intente. Lo ejecuta `pnpm db:migrate` antes de las migraciones de los servicios, con el
// administrador (`DATABASE_URL`). Es idempotente: crea lo que falte y corrige lo que no cuadre.
//
// Por cada servicio: crea el rol (o le pone la contraseña de su URL), crea su esquema con el rol de
// dueño (o se lo da, con todo lo que contiene, en las bases anteriores) y le deja usar `public`, donde
// está PostGIS. También instala PostGIS, que solo puede instalar un superusuario.
import pg from 'pg';
import { loadPaymentsEnv } from '@comercechat/table-payments';
import { adminDatabaseUrl } from './admin-url.js';

/** Servicio → esquema y variable con su conexión. El rol es `cc_<esquema>`. */
const SERVICES = [
  { service: 'identity', schema: 'identity', urlVar: 'IDENTITY_DATABASE_URL' },
  { service: 'merchant-venues', schema: 'venues', urlVar: 'MERCHANT_VENUES_DATABASE_URL' },
  { service: 'table-payments', schema: 'payments', urlVar: 'TABLE_PAYMENTS_DATABASE_URL' },
  { service: 'loyalty', schema: 'loyalty', urlVar: 'LOYALTY_DATABASE_URL' },
  { service: 'audit', schema: 'audit', urlVar: 'AUDIT_DATABASE_URL' },
  { service: 'analytics', schema: 'analytics', urlVar: 'ANALYTICS_DATABASE_URL' },
  { service: 'fake-psp', schema: 'fake_psp', urlVar: 'FAKE_PSP_DATABASE_URL' },
  { service: 'fake-pos', schema: 'fake_pos', urlVar: 'FAKE_POS_DATABASE_URL' },
] as const;

const ident = (name: string) => `"${name.replace(/"/g, '""')}"`;
const literal = (value: string) => `'${value.replace(/'/g, "''")}'`;

const admin = new URL(adminDatabaseUrl());
const env = loadPaymentsEnv();
if (env.NODE_ENV === 'production') {
  // En la nube los roles los crea la infraestructura, con contraseñas de un gestor de secretos.
  throw new Error(
    'db:roles es solo para entornos locales: no se puede ejecutar con NODE_ENV=production',
  );
}

const pool = new pg.Pool({ connectionString: admin.toString() });
try {
  // Hasta MS F6 las migraciones eran de apps/api, con su tabla de control en `drizzle`. La línea base
  // nueva de table-payments no puede aplicarse sobre esas tablas: la base de datos se rehace una vez.
  const { rows } = await pool.query<{ legacy: boolean }>(
    `select to_regclass('drizzle.__drizzle_migrations') is not null as legacy`,
  );
  if (rows[0]?.legacy) {
    throw new Error(
      'La base de datos local es anterior a MS F6 (migraciones de apps/api). Ejecuta `pnpm db:reset` una vez: la borra, migra y carga el seed.',
    );
  }

  await pool.query('CREATE EXTENSION IF NOT EXISTS postgis SCHEMA public');

  for (const { service, schema, urlVar } of SERVICES) {
    const raw = process.env[urlVar];
    if (!raw) throw new Error(`Falta ${urlVar} en .env.local: ejecuta pnpm poc:keys`);
    const url = new URL(raw);
    const role = decodeURIComponent(url.username);
    const password = decodeURIComponent(url.password);
    if (role !== `cc_${schema}`) {
      throw new Error(
        `${urlVar} debe conectar con el rol cc_${schema} (ahora: ${role || 'ninguno'})`,
      );
    }
    if (!password) throw new Error(`${urlVar} no lleva contraseña: ejecuta pnpm poc:keys`);
    if (url.host !== admin.host || url.pathname !== admin.pathname) {
      throw new Error(`${urlVar} debe apuntar a la misma base de datos que DATABASE_URL`);
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const exists = await client.query('select 1 from pg_roles where rolname = $1', [role]);
      // Sin herencia ni privilegios de administración: solo puede conectarse y usar lo suyo.
      await client.query(
        `${exists.rowCount ? 'ALTER' : 'CREATE'} ROLE ${ident(role)} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD ${literal(password)}`,
      );
      await client.query(
        `CREATE SCHEMA IF NOT EXISTS ${ident(schema)} AUTHORIZATION ${ident(role)}`,
      );
      await client.query(`ALTER SCHEMA ${ident(schema)} OWNER TO ${ident(role)}`);
      // Bases migradas antes de F6.6 (con el administrador): el rol pasa a ser dueño de lo que hay.
      const owned = await client.query<{ kind: string; name: string }>(
        `select case when c.relkind in ('S') then 'SEQUENCE'
                     when c.relkind in ('v') then 'VIEW'
                     when c.relkind in ('m') then 'MATERIALIZED VIEW'
                     else 'TABLE' end as kind,
                format('%I.%I', n.nspname, c.relname) as name
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = $1 and c.relkind in ('r', 'p', 'S', 'v', 'm')
            and pg_get_userbyid(c.relowner) <> $2
            -- Las secuencias de columnas serial cambian de dueño con su tabla.
            and not (c.relkind = 'S' and exists (
              select 1 from pg_depend d where d.objid = c.oid and d.deptype in ('a', 'i')))
         union all
         select 'TYPE', format('%I.%I', n.nspname, t.typname)
           from pg_type t join pg_namespace n on n.oid = t.typnamespace
          where n.nspname = $1 and t.typtype in ('e', 'd', 'c')
            and pg_get_userbyid(t.typowner) <> $2
            and (t.typtype <> 'c' or exists (
              select 1 from pg_class c where c.oid = t.typrelid and c.relkind = 'c'))
         union all
         -- Funciones de los triggers de solo inserción (ADR-028), entre otras.
         select case when p.prokind = 'p' then 'PROCEDURE' else 'FUNCTION' end,
                format('%I.%I(%s)', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid))
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = $1 and p.prokind in ('f', 'p')
            and pg_get_userbyid(p.proowner) <> $2`,
        [schema, role],
      );
      for (const o of owned.rows) {
        await client.query(`ALTER ${o.kind} ${o.name} OWNER TO ${ident(role)}`);
      }
      // PostGIS (tipo geography y sus funciones) está en `public`: solo uso, sin crear nada en él.
      await client.query(`GRANT USAGE ON SCHEMA public TO ${ident(role)}`);
      await client.query(`REVOKE CREATE ON SCHEMA public FROM ${ident(role)}`);
      await client.query('COMMIT');
      console.log(
        `Rol ${role}: dueño del esquema ${schema} (${service})${owned.rowCount ? `; ${owned.rowCount} objetos reasignados` : ''}.`,
      );
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
  // Nadie más que el administrador crea objetos en `public` (PostgreSQL ≥ 15 ya lo hace así).
  await pool.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
} finally {
  await pool.end();
}
