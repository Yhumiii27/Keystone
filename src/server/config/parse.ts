// Keystone configuration (R-007): every environment variable the server reads, validated with zod in ONE place.
// Pure module (no I/O besides the `env` object it is given): src/server/config/index.ts applies it to process.env, the
// start-up check (src/server/startup.ts) and `npm run db:migrate` fail fast on its errors in production, and the tests feed
// it plain objects. .env.example documents every variable.
//
// Rules
// - An empty value counts as unset (a blank line in a .env file must not switch a connector on).
// - A value that is set but invalid is an error. In production (NODE_ENV=production) errors stop the server at start-up; in
//   development and tests they are logged once and the variable falls back to its default.
// - Production refuses the Cursus demo API key ("demo-keystone"): CURSUS_API_URL needs CURSUS_API_KEY (or KEYSTONE_API_KEY),
//   except for a Cursus on this machine (loopback URL — the Mac app next to a local Cursus), where it is only a warning.
// - Production with the production data set needs KEYSTONE_FILE_SCAN set explicitly (antivirus on uploads, R-175), like
//   KEYSTONE_AUTH; other production runs get a warning.
// - The key Cursus presents to Keystone's events endpoint (CURSUS_EVENTS_KEY, R-029) is a separate secret: never the key
//   Keystone sends to Cursus. Outside production it defaults to the demo events key; production refuses the demo key (an
//   error) and, without a key, the endpoint refuses every call (503: Cursus keeps its events and retries).
// - Messages name the variable, never its value (values may be secrets).
// - NEXT_PUBLIC_* URLs are inlined in the bundles at build time (`next build`) and read by the integration modules that are
//   safe in client components (src/server/integrations/*/config.ts); they are only validated here.
import path from 'node:path';
import { z } from 'zod';
import { parseGroupRoleMap } from '@/domain/auth';
import { BACKUP_DEFAULTS, BACKUP_EVERY_MIN_RANGE, parseBackupRetention, type BackupRetention } from '@/domain/backup';
import { parseClockSetting, type ClockSetting } from '@/domain/clock';
import { DEFAULT_REMINDERS_AT, parseTimeOfDay } from '@/domain/jobs';
import { parseReservationKeys, type ReservationTool } from '@/domain/project-numbers';

export const SEED_MODES = ['demo', 'production'] as const;
/** What a NEW database is seeded with (KEYSTONE_SEED): the prototype data set, or reference data only (A-15). */
export type SeedMode = (typeof SEED_MODES)[number];

export const LOG_LEVELS = ['debug', 'info', 'warn', 'error', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];
export const LOG_FORMATS = ['json', 'pretty'] as const;
export type LogFormat = (typeof LOG_FORMATS)[number];
export type RuntimeEnv = 'development' | 'production' | 'test';

/** Cursus's demo API key (Cursus README: KEYSTONE_API_KEY default) — accepted outside production only. */
export const DEMO_CURSUS_API_KEY = 'demo-keystone';
/** R-029: demo key of Keystone's Cursus events endpoint (what a local Cursus presents) — accepted outside production only. */
export const DEMO_CURSUS_EVENTS_KEY = 'demo-cursus-events';
export const DEFAULT_POOL_MAX = 10;

export type DatabaseConfig =
  /** Embedded PGlite in `dir` (one server process; migrated and seeded when opened). */
  | { driver: 'pglite'; dir: string }
  /** PostgreSQL server through a node-postgres pool (migrated and seeded by `npm run db:migrate`). */
  | { driver: 'postgres'; url: string; poolMax: number };

export const FILE_SCAN_MODES = ['off', 'clamav'] as const;
/** Antivirus check of uploaded files (R-175): none, or a clamd service (TCP or unix socket). */
export type FileScanMode = (typeof FILE_SCAN_MODES)[number];
/** Where clamd listens: a unix socket, or a host and port (no default port: clamd's usual 3310 is Keystone's smoke-test port on the Mac). */
export type ClamdTarget = { socket: string } | { host: string; port: number };

/**
 * R-187: where the capex connector reads Arche's views (arche.pub_capex, arche.pub_besoins_machines): `server` = on the shared
 * PostgreSQL server (Keystone's role only SELECTs them), `simulation` = the demo source (a demo database only), `off` = no read.
 */
export const ARCHE_SOURCES = ['server', 'simulation', 'off'] as const;
export type ArcheSource = (typeof ARCHE_SOURCES)[number];
/**
 * D12 / D13 (Vigie): where the Vigie connectors read Vigie's views (vigie.pub_non_conformites, pub_hse_projet,
 * pub_ordres_modification, pub_eco_approbations, pub_eco_effectivite, pub_demandes_recues) and deposit Keystone's progress
 * (vigie.pub_signaler_avancement_nc / _eco): `server` = on the shared PostgreSQL server (links decided by Matrix), `simulation` =
 * the local mirrors seeded from the demo data, progress kept "pending sync with Vigie".
 */
export const VIGIE_SOURCES = ['server', 'simulation'] as const;
export type VigieSource = (typeof VIGIE_SOURCES)[number];
/**
 * Matrix D21: where the subsidiaries connector reads Matrix's view matrix.pub_filiales (the group's subsidiaries): `server` = on
 * the shared PostgreSQL server (Keystone's role only SELECTs it), `simulation` = the demo subsidiaries (a demo database only),
 * `off` = no read.
 */
export const MATRIX_SOURCES = ['server', 'simulation', 'off'] as const;
export type MatrixSource = (typeof MATRIX_SOURCES)[number];
/**
 * K-4 (Modulus D-16): where the Modulus connector reads modulus.pub_clients (Modulus is the group's CRM): `server` = on the shared
 * PostgreSQL server (Keystone's role only SELECTs it, Matrix link keystone_app → modulus.pub_clients), `simulation` = Modulus's
 * demo customers (a demo database only), `off` (default) = Keystone stays the source of its clients, as before.
 */
export const MODULUS_SOURCES = ['server', 'simulation', 'off'] as const;
export type ModulusSource = (typeof MODULUS_SOURCES)[number];
/**
 * Norma 2.4 (COQUE.md § 2 bis, contract taches-v1 § 4): where « My tasks » / « My approvals » read the tasks of the whole suite
 * (KEYSTONE_SUITE_TASKS). `views` = matrix.pub_taches and matrix.pub_taches_sources on the shared server (Matrix link
 * keystone_app → matrix.pub_taches, lecture), `simulation` = fictitious rows of the other tools (default on a demo database),
 * `off` = Keystone's own rows only (default otherwise).
 */
export const SUITE_TASKS_MODES = ['off', 'simulation', 'views'] as const;
export type SuiteTasksMode = (typeof SUITE_TASKS_MODES)[number];
/** Modulus's local address on the owner's Mac (Norma registry: port 3800). */
export const DEFAULT_MODULUS_URL = 'http://localhost:3800';
/** Arche's local address on the owner's Mac (Arche CLAUDE.md: port 3400). */
export const DEFAULT_ARCHE_URL = 'http://localhost:3400';

/**
 * R-199 / R-036: how Keystone sends e-mail (KEYSTONE_MAIL_TRANSPORT). `none` = nothing is sent (the reminders and reports stay
 * in the bell); `file` = each message written as an .eml file in KEYSTONE_MAIL_DIR (demonstrations, tests, a pick-up folder).
 * `smtp` and `graph` are named so a value IT may set is recognised, and refused until IT provides the relay or the Microsoft 365
 * registration (`MAIL_TRANSPORTS_AWAITING_IT`).
 */
export const MAIL_TRANSPORTS = ['none', 'file'] as const;
export type MailTransportMode = (typeof MAIL_TRANSPORTS)[number];
export const MAIL_TRANSPORTS_AWAITING_IT = ['smtp', 'graph'] as const;
/** Sender of Keystone's e-mails when KEYSTONE_MAIL_FROM is unset (a domain that never delivers: IT names the real one). */
export const DEFAULT_MAIL_FROM = 'Keystone <keystone@atrium.invalid>';
/** Keystone's address in e-mail links when neither KEYSTONE_PUBLIC_URL nor ENTRA_REDIRECT_URI is set (the Mac, port 3000). */
export const DEFAULT_PUBLIC_URL = 'http://localhost:3000';

/** "Keystone <keystone@atrium.example>" or "keystone@atrium.example" → its address; null when not one. */
export function mailAddressOf(v: string): string | null {
  const m = /^(?:[^<>@]*<([^<>\s@]+@[^<>\s@]+\.[^<>\s@]+)>|([^<>\s@]+@[^<>\s@]+\.[^<>\s@]+))$/.exec(v.trim());
  return m ? (m[1] ?? m[2]) : null;
}

export interface KeystoneConfig {
  env: RuntimeEnv;
  production: boolean;
  /** Absolute data directory (PGlite database in <dir>/pg, stored files in <dir>/files). */
  dataDir: string;
  /**
   * Backups (R-004): off (dir null) unless KEYSTONE_BACKUP_DIR is set. A snapshot every `everyMin` minutes (database, then the
   * stored files into a shared content store), pruned by `retention`.
   */
  backup: { dir: string | null; everyMin: number; retention: BackupRetention };
  /** Antivirus on uploads (R-175): `mode` off or clamav; `explicit` when KEYSTONE_FILE_SCAN was set; `clamd` when mode is clamav. */
  fileScan: { mode: FileScanMode; explicit: boolean; clamd: ClamdTarget | null };
  database: DatabaseConfig;
  /** Seed of a new database. An existing database keeps the seed it was created with (app_settings `keystone.seed`). */
  seed: SeedMode;
  /** KEYSTONE_SEED was set explicitly (seeding an empty PostgreSQL database requires it). */
  seedExplicit: boolean;
  /**
   * Business clock (R-013, KEYSTONE_CLOCK): null = the real clock (every database, since the owner's answer of 17 Oct 2026);
   * else the real clock or a pinned date (demonstrations, tests).
   */
  clock: ClockSetting | null;
  /**
   * Hour of the reminder jobs (KEYSTONE_REMINDERS_AT, HH:MM Europe/Paris; default 07:00) — owner's answer of 17 Oct 2026 to
   * R-121: automatic reminders arrive in the morning (src/domain/jobs.ts).
   */
  remindersAt: string;
  /**
   * R-199 / R-036: e-mail. `transport` none | file; `dir` = the .eml folder of the file transport; `from` = the sender;
   * `publicUrl` = Keystone's address in the links of an e-mail (KEYSTONE_PUBLIC_URL, else the origin of ENTRA_REDIRECT_URI).
   */
  mail: { transport: MailTransportMode; dir: string | null; from: string; publicUrl: string };
  /**
   * R-017: the in-process read caches (src/server/cache/read-cache.ts — the derived figures exact while the database is
   * unchanged, the shell's badges for 30 s); KEYSTONE_READ_CACHE=off reads everything from the database (diagnosis).
   */
  readCache: boolean;
  log: { level: LogLevel; format: LogFormat };
  /**
   * Cursus: API URL and key Keystone sends (outbound); `eventsKey` = the key Cursus must present to Keystone's events endpoint
   * (inbound, R-029; null = the endpoint refuses every call); `directory` = the staff directory import is switched on (R-027).
   */
  cursus: { apiUrl: string | null; apiKey: string | null; eventsKey: string | null; directory: boolean };
  /** D12 / D13: where Vigie is read and written (VIGIE_SOURCE; default `server` with DATABASE_URL, else `simulation`). */
  vigie: { source: VigieSource };
  /**
   * R-187 (Arche K-02): the CAPEX application. `url` = its web app (deep links `<url>/capex/<code>`), `source` = where the capex
   * connector reads (ARCHE_SOURCE; default `server` with DATABASE_URL, else `simulation`).
   */
  arche: { url: string; source: ArcheSource };
  /**
   * Matrix D21: where the subsidiaries connector reads matrix.pub_filiales (MATRIX_SOURCE; default `server` with DATABASE_URL,
   * else `simulation`).
   */
  matrix: { source: MatrixSource };
  /**
   * K-4: Modulus, the group's CRM. `source` = where the clients are read (MODULUS_SOURCE; default `off`: Keystone keeps its
   * clients), `url` = its web app (deep links `<url>/customers/<code>`).
   */
  modulus: { source: ModulusSource; url: string };
  /** Norma 2.4: tasks and approvals of the whole suite (KEYSTONE_SUITE_TASKS; default `simulation` on a demo database, else `off`). */
  suiteTasks: { mode: SuiteTasksMode };
  /**
   * DK-3: the keys of the tools allowed to reserve a number of the project chrono (PROJECT_NUMBERS_KEYS, `vector=<key>,…`);
   * empty = POST /api/v1/project-numbers refuses every call.
   */
  projectNumbers: { keys: Partial<Record<ReservationTool, string>> };
  ai: { anthropicApiKeySet: boolean; enabled: boolean; model: string | null; fallbacks: boolean };
  /** Secret values present in the environment: the logger masks them wherever they appear. */
  secrets: string[];
}

export interface ConfigIssue {
  variable: string;
  message: string;
}

export interface ConfigResult {
  config: KeystoneConfig;
  errors: ConfigIssue[];
  warnings: ConfigIssue[];
}

const trimSlash = (u: string) => u.replace(/\/+$/, '');

const isUrlWith = (v: string, protocols: string[]) => {
  try {
    return protocols.includes(new URL(v).protocol);
  } catch {
    return false;
  }
};

const httpUrl = z.string().refine((v) => isUrlWith(v, ['http:', 'https:']), 'must be an http:// or https:// URL').transform(trimSlash);
const onOff = z
  .string()
  .transform((v) => v.toLowerCase())
  .pipe(z.enum(['on', 'off'], { message: 'must be "on" or "off"' }));

/** One schema per variable (input: the trimmed string, undefined when unset or blank). */
const VARS = {
  NODE_ENV: z.enum(['development', 'production', 'test']).optional(),
  KEYSTONE_DATA_DIR: z.string().optional(),
  // Backups (R-004): off unless the folder is set (never on the Mac app or a development machine by default).
  KEYSTONE_BACKUP_DIR: z.string().optional(),
  KEYSTONE_BACKUP_EVERY_MIN: z.coerce
    .number()
    .int('must be a whole number of minutes')
    .min(BACKUP_EVERY_MIN_RANGE.min, `must be at least ${BACKUP_EVERY_MIN_RANGE.min}`)
    .max(BACKUP_EVERY_MIN_RANGE.max, `must be at most ${BACKUP_EVERY_MIN_RANGE.max}`)
    .optional(),
  KEYSTONE_BACKUP_RETENTION: z
    .string()
    .refine((v) => parseBackupRetention(v) != null, 'must be "<hours>h,<days>d,<months>m" (every snapshot for the hours, then one a day, then one a month), e.g. 48h,30d,12m')
    .transform((v) => parseBackupRetention(v)!)
    .optional(),
  // Antivirus on uploaded files (R-175).
  KEYSTONE_FILE_SCAN: z
    .string()
    .transform((v) => v.toLowerCase())
    .pipe(z.enum(FILE_SCAN_MODES, { message: 'must be "clamav" or "off"' }))
    .optional(),
  CLAMAV_HOST: z.string().regex(/^[A-Za-z0-9.-]+$|^\[?[0-9A-Fa-f:]+\]?$/, 'must be a host name or an IP address').optional(),
  CLAMAV_PORT: z.coerce.number().int('must be a port number').min(1, 'must be a port number').max(65535, 'must be a port number').optional(),
  CLAMAV_SOCKET: z.string().refine((v) => path.isAbsolute(v), 'must be an absolute path').optional(),
  DATABASE_URL: z
    .string()
    .refine((v) => isUrlWith(v, ['postgres:', 'postgresql:']), 'must be a postgres:// or postgresql:// URL')
    .optional(),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1, 'must be at least 1').max(200, 'must be at most 200').optional(),
  KEYSTONE_SEED: z.enum(SEED_MODES, { message: 'must be "demo" or "production"' }).optional(),
  // R-013: "real", or a pinned business date YYYY-MM-DD; unset = the real clock.
  KEYSTONE_CLOCK: z
    .string()
    .transform((v, ctx) => parseClockSetting(v) ?? (ctx.addIssue({ code: 'custom', message: 'must be "real" or a date YYYY-MM-DD' }), z.NEVER))
    .optional(),
  // R-121 (owner's answer, 17 Oct 2026): hour of the automatic reminders, Paris time; unset = 07:00.
  KEYSTONE_REMINDERS_AT: z
    .string()
    .transform((v, ctx) => parseTimeOfDay(v) ?? (ctx.addIssue({ code: 'custom', message: 'must be a time of day HH:MM (Europe/Paris), e.g. 07:00' }), z.NEVER))
    .optional(),
  // R-199 / R-036: e-mail transport (none by default), its .eml folder, the sender, and Keystone's address in the links.
  KEYSTONE_MAIL_TRANSPORT: z
    .string()
    .transform((v) => v.toLowerCase())
    .transform((v, ctx) =>
      (MAIL_TRANSPORTS as readonly string[]).includes(v)
        ? (v as MailTransportMode)
        : (ctx.addIssue({
          code: 'custom',
          message: (MAIL_TRANSPORTS_AWAITING_IT as readonly string[]).includes(v)
            ? `"${v}" awaits IT (an SMTP relay or the Microsoft 365 registration of Keystone, R-036): use "none" or "file" until then`
            : 'must be "none" or "file" ("smtp" and "graph" await IT)',
        }), z.NEVER),
    )
    .optional(),
  KEYSTONE_MAIL_DIR: z.string().optional(),
  KEYSTONE_MAIL_FROM: z.string().refine((v) => mailAddressOf(v) != null, 'must be an e-mail address, optionally with a name: Keystone <keystone@atrium.example>').optional(),
  KEYSTONE_PUBLIC_URL: httpUrl.optional(),
  // R-017: the in-process read caches, on unless "off".
  KEYSTONE_READ_CACHE: onOff.optional(),
  LOG_LEVEL: z.enum(LOG_LEVELS, { message: `must be one of ${LOG_LEVELS.join(', ')}` }).optional(),
  LOG_FORMAT: z.enum(LOG_FORMATS, { message: 'must be "json" or "pretty"' }).optional(),
  NEXT_PUBLIC_CODEX_URL: httpUrl.optional(),
  NEXT_PUBLIC_CURSUS_URL: httpUrl.optional(),
  NEXT_PUBLIC_VIGIE_URL: httpUrl.optional(),
  CURSUS_API_URL: httpUrl.optional(),
  CURSUS_API_KEY: z.string().optional(),
  KEYSTONE_API_KEY: z.string().optional(),
  // R-029 (NEW-CURSUS-7): key Cursus presents to POST /api/integrations/cursus/events (inbound; separate from the outbound keys).
  CURSUS_EVENTS_KEY: z.string().min(16, 'must be at least 16 characters').optional(),
  // R-027 (NEW-CURSUS-2): staff directory import from Cursus, off until Cursus publishes its directory endpoint.
  CURSUS_DIRECTORY: onOff.optional(),
  // Central sign-in of Clavis (23 Nov 2026): an unknown e-mail creates its person from the ID token (name, e-mail).
  KEYSTONE_PERSONS_FROM_TOKEN: onOff.optional(),
  // One database (owner, 23 Nov 2026): the rights of a person are read in clavis.pub_acces at sign-in and on every request.
  KEYSTONE_ACCESS_FROM_CLAVIS: onOff.optional(),
  // D12 / D13: Vigie is read through its pub_ views and written through its pub_ functions on the shared server (no API).
  VIGIE_SOURCE: z
    .string()
    .transform((v) => v.toLowerCase())
    .pipe(z.enum(VIGIE_SOURCES, { message: 'must be "server" or "simulation"' }))
    .optional(),
  // Retired by D12 / D13 (Vigie exposes no API to Keystone): accepted so an old configuration still starts, with a warning.
  VIGIE_API_URL: z.string().optional(),
  VIGIE_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  KEYSTONE_AI: onOff.optional(),
  KEYSTONE_AI_MODEL: z.string().regex(/^[a-z0-9][a-z0-9._:@-]*$/i, 'must be a model id').optional(),
  KEYSTONE_AI_FALLBACKS: onOff.optional(),
  // Sign-in (R-038): src/server/auth/config.ts reads them at call time; validated here too so a production start fails on a
  // bad value instead of every sign-in, and the secrets are masked in the logs.
  KEYSTONE_AUTH: z
    .string()
    .transform((v) => v.toLowerCase())
    .pipe(z.enum(['demo', 'entra'], { message: 'must be "demo" or "entra"' }))
    .optional(),
  KEYSTONE_SESSION_SECRET: z.string().min(32, 'must be at least 32 characters').optional(),
  KEYSTONE_SESSION_HOURS: z.coerce.number().int().min(1, 'must be at least 1').max(168, 'must be at most 168').optional(),
  ENTRA_TENANT_ID: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'must be a GUID').optional(),
  ENTRA_ISSUER: httpUrl.optional(),
  ENTRA_CLIENT_ID: z.string().optional(),
  ENTRA_CLIENT_SECRET: z.string().optional(),
  ENTRA_REDIRECT_URI: httpUrl.optional(),
  ENTRA_POST_LOGOUT_REDIRECT_URI: httpUrl.optional(),
  ENTRA_GROUP_ROLES: z
    .string()
    .refine((v) => {
      try {
        parseGroupRoleMap(v);
        return true;
      } catch {
        return false;
      }
    }, 'must be a JSON object { "<group object id>": "<role>" | ["<role>", …] } of Keystone roles')
    .optional(),
  // Codex connector (R-124; read by src/server/integrations/codex/config.ts) and IT's connectors file (R-020).
  CODEX_API_URL: httpUrl.optional(),
  // Deposit of Keystone's generated documents in Codex (POST /api/documents; Codex refuses a token or secret under 32 characters).
  CODEX_DOCUMENTS_TOKEN: z.string().min(32, 'must be at least 32 characters').optional(),
  CODEX_DOCUMENTS_SECRET: z.string().min(32, 'must be at least 32 characters').optional(),
  CODEX_DEPARTMENT: z.string().regex(/^[A-Za-z]{3}$/, 'must be a 3-letter Codex department code').optional(),
  KEYSTONE_CONNECTORS_FILE: z.string().optional(),
  // Schema declaration to Matrix, the data catalogue (read by src/server/integrations/matrix at each database open).
  MATRIX_URL: httpUrl.optional(),
  MATRIX_TOKEN: z.string().optional(),
  MATRIX_DECLARATIONS_DIR: z.string().optional(),
  // R-187 (Arche K-02): the CAPEX application — its web app for the deep links, and where its views are read.
  ARCHE_URL: httpUrl.optional(),
  ARCHE_SOURCE: z
    .string()
    .transform((v) => v.toLowerCase())
    .pipe(z.enum(ARCHE_SOURCES, { message: 'must be "server", "simulation" or "off"' }))
    .optional(),
  // Matrix D21: where the group's subsidiaries (matrix.pub_filiales) are read.
  MATRIX_SOURCE: z
    .string()
    .transform((v) => v.toLowerCase())
    .pipe(z.enum(MATRIX_SOURCES, { message: 'must be "server", "simulation" or "off"' }))
    .optional(),
  // K-4 (Modulus D-16): where the clients (modulus.pub_clients) are read, and Modulus's web app for the deep links.
  MODULUS_SOURCE: z
    .string()
    .transform((v) => v.toLowerCase())
    .pipe(z.enum(MODULUS_SOURCES, { message: 'must be "server", "simulation" or "off"' }))
    .optional(),
  MODULUS_URL: httpUrl.optional(),
  // Norma 2.4: where the tasks and approvals of the whole suite are read (matrix.pub_taches).
  KEYSTONE_SUITE_TASKS: z
    .string()
    .transform((v) => v.toLowerCase())
    .pipe(z.enum(SUITE_TASKS_MODES, { message: 'must be "off", "simulation" or "views"' }))
    .optional(),
  // DK-3: the keys of the tools that reserve a number of the project chrono (`vector=<key>,modulus=<key>`).
  PROJECT_NUMBERS_KEYS: z
    .string()
    .superRefine((v, ctx) => {
      const r = parseReservationKeys(v);
      if (!r.ok) ctx.addIssue({ code: 'custom', message: r.error });
    })
    .optional(),
} as const;

export type ConfigVariable = keyof typeof VARS;
/** Every variable the configuration reads (the cache key of src/server/config/index.ts). */
export const CONFIG_VARIABLES = Object.keys(VARS) as ConfigVariable[];
/** Variables whose value is a secret (masked in logs, never echoed in messages). */
const SECRET_VARIABLES: ConfigVariable[] = [
  'CURSUS_API_KEY', 'KEYSTONE_API_KEY', 'CURSUS_EVENTS_KEY', 'VIGIE_API_KEY', 'ANTHROPIC_API_KEY', 'KEYSTONE_SESSION_SECRET', 'ENTRA_CLIENT_SECRET', 'MATRIX_TOKEN',
  'PROJECT_NUMBERS_KEYS',
];

type Values = { [K in ConfigVariable]: z.output<(typeof VARS)[K]> };

const blank = (v: string | undefined) => {
  const s = v?.trim();
  return s ? s : undefined;
};

/** Password of a postgres:// URL (masked in logs). */
function urlPassword(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const p = new URL(url).password;
    return p ? decodeURIComponent(p) : null;
  } catch {
    return null;
  }
}

/** True for a URL on this machine (localhost, 127.0.0.0/8, ::1). */
export function isLoopbackUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
    return host === 'localhost' || host === '::1' || /^127(\.\d{1,3}){3}$/.test(host);
  } catch {
    return false;
  }
}

/** postgres://user:***@host:5432/db — a database URL safe to print. */
export function redactUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.password) u.password = '***';
    return u.toString();
  } catch {
    return '[invalid URL]';
  }
}

/**
 * Validates `env` and builds the configuration. Never throws: errors (invalid values, production requirements) and warnings
 * come back with a configuration where every invalid variable has its default.
 */
export function parseConfig(env: Record<string, string | undefined>, opts: { cwd: string }): ConfigResult {
  const errors: ConfigIssue[] = [];
  const warnings: ConfigIssue[] = [];
  const values = {} as Record<ConfigVariable, unknown>;
  for (const name of CONFIG_VARIABLES) {
    const raw = blank(env[name]);
    const r = VARS[name].safeParse(raw);
    if (r.success) values[name] = r.data;
    else {
      values[name] = undefined;
      if (name === 'NODE_ENV') warnings.push({ variable: name, message: 'is not development, production or test; development is assumed' });
      else errors.push({ variable: name, message: r.error.issues[0]?.message ?? 'is invalid' });
    }
  }
  const v = values as Values;

  const runtime: RuntimeEnv = v.NODE_ENV ?? 'development';
  const production = runtime === 'production';
  const dataDir = v.KEYSTONE_DATA_DIR ? path.resolve(opts.cwd, v.KEYSTONE_DATA_DIR) : path.join(opts.cwd, '.data');
  const database: DatabaseConfig = v.DATABASE_URL
    ? { driver: 'postgres', url: v.DATABASE_URL, poolMax: v.DATABASE_POOL_MAX ?? DEFAULT_POOL_MAX }
    : { driver: 'pglite', dir: path.join(dataDir, 'pg') };
  if (!v.DATABASE_URL && v.DATABASE_POOL_MAX != null) warnings.push({ variable: 'DATABASE_POOL_MAX', message: 'is ignored without DATABASE_URL (PGlite has one connection)' });

  // Backups (R-004): off unless KEYSTONE_BACKUP_DIR is set. The folder must not be one Keystone prunes or rewrites (the files
  // store's orphan prune would delete the snapshots; the PGlite folder is the database itself).
  const backupDir = v.KEYSTONE_BACKUP_DIR ? path.resolve(opts.cwd, v.KEYSTONE_BACKUP_DIR) : null;
  const inside = (dir: string, parent: string) => {
    const rel = path.relative(parent, dir);
    return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
  };
  if (backupDir && (inside(backupDir, path.join(dataDir, 'files')) || inside(backupDir, path.join(dataDir, 'pg')) || inside(dataDir, backupDir)))
    errors.push({ variable: 'KEYSTONE_BACKUP_DIR', message: 'must be outside the data directory\'s files and pg folders (and must not contain the data directory)' });
  for (const name of ['KEYSTONE_BACKUP_EVERY_MIN', 'KEYSTONE_BACKUP_RETENTION'] as const)
    if (v[name] != null && !backupDir) warnings.push({ variable: name, message: 'is ignored without KEYSTONE_BACKUP_DIR (backups are off)' });
  const backupEveryMin = v.KEYSTONE_BACKUP_EVERY_MIN ?? BACKUP_DEFAULTS.everyMin;
  if (backupDir && backupEveryMin > BACKUP_DEFAULTS.rpoMin)
    warnings.push({ variable: 'KEYSTONE_BACKUP_EVERY_MIN', message: `is above ${BACKUP_DEFAULTS.rpoMin}: the ${BACKUP_DEFAULTS.rpoMin}-minute recovery point objective (I-1b) cannot be met` });

  // Cursus: production never presents the demo key to a Cursus elsewhere on the network. A Cursus on this machine (loopback
  // URL: the Mac app next to a local Cursus) may keep it, with a warning.
  const cursusKey = v.CURSUS_API_KEY ?? v.KEYSTONE_API_KEY ?? null;
  const localCursus = !!v.CURSUS_API_URL && isLoopbackUrl(v.CURSUS_API_URL);
  const strictCursus = production && !localCursus;
  const cursusApiKey = strictCursus ? (cursusKey === DEMO_CURSUS_API_KEY ? null : cursusKey) : (cursusKey ?? DEMO_CURSUS_API_KEY);
  if (strictCursus && v.CURSUS_API_URL && !cursusApiKey)
    errors.push({
      variable: 'CURSUS_API_KEY',
      message: cursusKey === DEMO_CURSUS_API_KEY ? 'is the Cursus demo key, refused in production' : 'is required in production when CURSUS_API_URL is set',
    });
  if (production && localCursus && cursusApiKey === DEMO_CURSUS_API_KEY)
    warnings.push({ variable: 'CURSUS_API_KEY', message: 'is the Cursus demo key: accepted for a Cursus on this machine only' });
  // R-029: the inbound events key. Production never accepts the demo key, whatever the address the call comes from.
  if (production && v.CURSUS_EVENTS_KEY === DEMO_CURSUS_EVENTS_KEY)
    errors.push({ variable: 'CURSUS_EVENTS_KEY', message: 'is the demo events key, refused in production' });
  const cursusEventsKey = production ? (v.CURSUS_EVENTS_KEY && v.CURSUS_EVENTS_KEY !== DEMO_CURSUS_EVENTS_KEY ? v.CURSUS_EVENTS_KEY : null) : (v.CURSUS_EVENTS_KEY ?? DEMO_CURSUS_EVENTS_KEY);

  // D12 / D13: Vigie's views and functions are on the shared server only (a PGlite database has no vigie schema).
  if (v.VIGIE_SOURCE === 'server' && !v.DATABASE_URL) errors.push({ variable: 'VIGIE_SOURCE', message: 'is "server" but DATABASE_URL is not set (Vigie’s views are read on the shared PostgreSQL server)' });
  const vigieSource: VigieSource = v.VIGIE_SOURCE && !(v.VIGIE_SOURCE === 'server' && !v.DATABASE_URL) ? v.VIGIE_SOURCE : v.DATABASE_URL ? 'server' : 'simulation';
  for (const name of ['VIGIE_API_URL', 'VIGIE_API_KEY'] as const)
    if (v[name]) warnings.push({ variable: name, message: 'is no longer read: Vigie is read through its views and written through its functions on the shared server (D12, D13; VIGIE_SOURCE)' });
  if (production)
    for (const [name, app] of [['NEXT_PUBLIC_CODEX_URL', 'Codex'], ['NEXT_PUBLIC_CURSUS_URL', 'Cursus'], ['NEXT_PUBLIC_VIGIE_URL', 'Vigie']] as const)
      if (!v[name]) warnings.push({ variable: name, message: `is not set: links open ${app} on localhost` });

  // R-199 / R-036: e-mail. The file transport writes into KEYSTONE_MAIL_DIR (default <data dir>/mail), never inside the stored
  // files (the orphan prune would delete the messages) nor the PGlite folder.
  const mailTransport: MailTransportMode = v.KEYSTONE_MAIL_TRANSPORT ?? 'none';
  const mailDir = mailTransport === 'file' ? (v.KEYSTONE_MAIL_DIR ? path.resolve(opts.cwd, v.KEYSTONE_MAIL_DIR) : path.join(dataDir, 'mail')) : null;
  if (mailDir && (inside(mailDir, path.join(dataDir, 'files')) || inside(mailDir, path.join(dataDir, 'pg'))))
    errors.push({ variable: 'KEYSTONE_MAIL_DIR', message: 'must be outside the data directory\'s files and pg folders' });
  if (mailTransport !== 'file' && v.KEYSTONE_MAIL_DIR != null) warnings.push({ variable: 'KEYSTONE_MAIL_DIR', message: 'is ignored unless KEYSTONE_MAIL_TRANSPORT=file' });
  if (production && mailTransport === 'file')
    warnings.push({ variable: 'KEYSTONE_MAIL_TRANSPORT', message: 'is "file": e-mails are written to a folder, not delivered (an SMTP relay or Microsoft 365 awaits IT, R-036)' });
  const entraOrigin = v.ENTRA_REDIRECT_URI ? new URL(v.ENTRA_REDIRECT_URI).origin : null;
  const publicUrl = v.KEYSTONE_PUBLIC_URL ?? entraOrigin ?? DEFAULT_PUBLIC_URL;
  if (production && mailTransport !== 'none' && !v.KEYSTONE_PUBLIC_URL && !entraOrigin)
    warnings.push({ variable: 'KEYSTONE_PUBLIC_URL', message: `is not set: the links of the e-mails open ${DEFAULT_PUBLIC_URL}` });

  // R-187: Arche's views are read on the shared server only (a PGlite database has no arche schema).
  if (v.ARCHE_SOURCE === 'server' && !v.DATABASE_URL) errors.push({ variable: 'ARCHE_SOURCE', message: 'is "server" but DATABASE_URL is not set (Arche’s views are read on the shared PostgreSQL server)' });
  const archeSource: ArcheSource = v.ARCHE_SOURCE && !(v.ARCHE_SOURCE === 'server' && !v.DATABASE_URL) ? v.ARCHE_SOURCE : v.DATABASE_URL ? 'server' : 'simulation';
  // Matrix D21: matrix.pub_filiales is read on the shared server only (a PGlite database has no matrix schema).
  if (v.MATRIX_SOURCE === 'server' && !v.DATABASE_URL) errors.push({ variable: 'MATRIX_SOURCE', message: 'is "server" but DATABASE_URL is not set (Matrix’s subsidiaries are read on the shared PostgreSQL server)' });
  const matrixSource: MatrixSource = v.MATRIX_SOURCE && !(v.MATRIX_SOURCE === 'server' && !v.DATABASE_URL) ? v.MATRIX_SOURCE : v.DATABASE_URL ? 'server' : 'simulation';
  // K-4: modulus.pub_clients is read on the shared server only (a PGlite database has no modulus schema).
  if (v.MODULUS_SOURCE === 'server' && !v.DATABASE_URL) errors.push({ variable: 'MODULUS_SOURCE', message: 'is "server" but DATABASE_URL is not set (Modulus’s clients are read on the shared PostgreSQL server)' });
  const modulusSource: ModulusSource = v.MODULUS_SOURCE && !(v.MODULUS_SOURCE === 'server' && !v.DATABASE_URL) ? v.MODULUS_SOURCE : 'off';
  if (production && modulusSource !== 'off' && !v.MODULUS_URL) warnings.push({ variable: 'MODULUS_URL', message: 'is not set: links open Modulus on localhost' });
  const reservationKeys = v.PROJECT_NUMBERS_KEYS ? parseReservationKeys(v.PROJECT_NUMBERS_KEYS) : null;
  if (production && !v.ARCHE_URL) warnings.push({ variable: 'ARCHE_URL', message: 'is not set: links open Arche on localhost' });

  // Demo mode in production (R-038): "View as" with no sign-in, the director by default. Refused with the production data
  // set (real people, no persona); otherwise allowed (the Mac app, demonstrations) with a warning when not chosen explicitly.
  if (production && v.KEYSTONE_AUTH !== 'entra') {
    if (v.KEYSTONE_SEED === 'production') errors.push({ variable: 'KEYSTONE_AUTH', message: 'must be "entra" with KEYSTONE_SEED=production (demo mode has no sign-in)' });
    else if (!v.KEYSTONE_AUTH) warnings.push({ variable: 'KEYSTONE_AUTH', message: 'is not set: demo mode ("View as", no sign-in) — set it to "entra" for real users, or "demo" explicitly' });
  }
  // Entra sign-in (R-038) needs its secret and app registration; without them every page would answer the sign-in error.
  if (v.KEYSTONE_AUTH === 'entra') {
    const missing: [ConfigVariable, unknown][] = [
      ['KEYSTONE_SESSION_SECRET', v.KEYSTONE_SESSION_SECRET], ['ENTRA_CLIENT_ID', v.ENTRA_CLIENT_ID], ['ENTRA_CLIENT_SECRET', v.ENTRA_CLIENT_SECRET],
      ['ENTRA_REDIRECT_URI', v.ENTRA_REDIRECT_URI], ['ENTRA_TENANT_ID', v.ENTRA_TENANT_ID ?? v.ENTRA_ISSUER],
    ];
    for (const [name, value] of missing)
      if (!value && !errors.some((e) => e.variable === name)) errors.push({ variable: name, message: name === 'ENTRA_TENANT_ID' ? 'is required with KEYSTONE_AUTH=entra (or ENTRA_ISSUER)' : 'is required with KEYSTONE_AUTH=entra' });
  }

  // Antivirus on uploads (R-175, platform default): explicit with the production data set, like KEYSTONE_AUTH — clamav with a
  // clamd service, or off by an explicit choice; a warning in other production runs (the Mac app, demonstrations); off in
  // development and tests. clamd has no default port: its usual 3310 is the smoke-test port of Keystone on the Mac.
  const scanMode: FileScanMode = v.KEYSTONE_FILE_SCAN ?? 'off';
  if (production && !v.KEYSTONE_FILE_SCAN && !errors.some((e) => e.variable === 'KEYSTONE_FILE_SCAN')) {
    if (v.KEYSTONE_SEED === 'production') errors.push({ variable: 'KEYSTONE_FILE_SCAN', message: 'must be set with KEYSTONE_SEED=production ("clamav" with a clamd service, or "off" explicitly)' });
    else warnings.push({ variable: 'KEYSTONE_FILE_SCAN', message: 'is not set: uploaded files are not checked by an antivirus — set it to "clamav", or "off" explicitly' });
  }
  let clamd: ClamdTarget | null = null;
  if (scanMode === 'clamav') {
    if (v.CLAMAV_SOCKET) clamd = { socket: v.CLAMAV_SOCKET };
    else if (v.CLAMAV_HOST && v.CLAMAV_PORT != null) clamd = { host: v.CLAMAV_HOST.replace(/^\[|\]$/g, ''), port: v.CLAMAV_PORT };
    else if (!errors.some((e) => e.variable.startsWith('CLAMAV_')))
      errors.push({ variable: v.CLAMAV_HOST ? 'CLAMAV_PORT' : 'CLAMAV_HOST', message: 'is required with KEYSTONE_FILE_SCAN=clamav (CLAMAV_HOST and CLAMAV_PORT, or CLAMAV_SOCKET)' });
  } else
    for (const name of ['CLAMAV_HOST', 'CLAMAV_PORT', 'CLAMAV_SOCKET'] as const)
      if (v[name] != null) warnings.push({ variable: name, message: 'is ignored unless KEYSTONE_FILE_SCAN=clamav' });

  const anthropic = v.ANTHROPIC_API_KEY ?? null;
  // R-173 (GDPR): meeting transcripts analysed by Claude leave the company for Anthropic, a sub-processor — with real data the
  // sub-processing agreement (DPA) must be signed. A reminder at start-up, no behaviour change.
  if (anthropic && v.KEYSTONE_AI !== 'off' && (production || v.KEYSTONE_SEED === 'production'))
    warnings.push({
      variable: 'ANTHROPIC_API_KEY',
      message: 'is set: meeting transcripts are sent to Anthropic for analysis — the sub-processing agreement (DPA) must be signed (GDPR)',
    });
  // R-013: a pinned date in production is a demonstration setting; real use needs the real clock.
  if (production && v.KEYSTONE_CLOCK?.kind === 'fixed')
    warnings.push({ variable: 'KEYSTONE_CLOCK', message: 'pins the business date in production: lateness, due dates and dated writes ignore the real date' });
  const secrets = [...SECRET_VARIABLES.map((n) => v[n] as string | undefined), ...Object.values(reservationKeys?.ok ? reservationKeys.keys : {}), urlPassword(v.DATABASE_URL), urlPassword(v.MATRIX_URL)].filter((s): s is string => !!s && s.length >= 4);

  return {
    errors,
    warnings,
    config: {
      env: runtime,
      production,
      dataDir,
      backup: { dir: backupDir, everyMin: backupEveryMin, retention: v.KEYSTONE_BACKUP_RETENTION ?? BACKUP_DEFAULTS.retention },
      fileScan: { mode: scanMode, explicit: v.KEYSTONE_FILE_SCAN != null, clamd },
      database,
      seed: v.KEYSTONE_SEED ?? 'demo',
      seedExplicit: v.KEYSTONE_SEED != null,
      clock: v.KEYSTONE_CLOCK ?? null,
      remindersAt: v.KEYSTONE_REMINDERS_AT ?? DEFAULT_REMINDERS_AT,
      mail: { transport: mailTransport, dir: mailDir, from: v.KEYSTONE_MAIL_FROM ?? DEFAULT_MAIL_FROM, publicUrl },
      readCache: v.KEYSTONE_READ_CACHE !== 'off',
      log: { level: v.LOG_LEVEL ?? 'info', format: v.LOG_FORMAT ?? (production ? 'json' : 'pretty') },
      cursus: { apiUrl: v.CURSUS_API_URL ?? null, apiKey: cursusApiKey, eventsKey: cursusEventsKey, directory: v.CURSUS_DIRECTORY === 'on' },
      vigie: { source: vigieSource },
      arche: { url: v.ARCHE_URL ?? DEFAULT_ARCHE_URL, source: archeSource },
      matrix: { source: matrixSource },
      modulus: { source: modulusSource, url: v.MODULUS_URL ?? DEFAULT_MODULUS_URL },
      suiteTasks: { mode: v.KEYSTONE_SUITE_TASKS ?? ((v.KEYSTONE_SEED ?? 'demo') === 'demo' ? 'simulation' : 'off') },
      projectNumbers: { keys: reservationKeys?.ok ? reservationKeys.keys : {} },
      ai: { anthropicApiKeySet: !!anthropic, enabled: !!anthropic && v.KEYSTONE_AI !== 'off', model: v.KEYSTONE_AI_MODEL ?? null, fallbacks: v.KEYSTONE_AI_FALLBACKS !== 'off' },
      secrets: [...new Set(secrets)],
    },
  };
}

/** "DATABASE_URL must be a postgres:// URL; CURSUS_API_KEY is required…" — one line per issue. */
export const formatIssues = (issues: ConfigIssue[]) => issues.map((i) => `${i.variable} ${i.message}`);
