// SECRETS COME FROM THE VAULT, NOT FROM A FILE THAT HAS TO BE CARRIED AROUND.
//
// The keys this world needs live in the ATLAS integration vault
// (atlas.noir.how/integrations). A new machine needs exactly one thing to
// reach them: its own machine key in `~/.atlas/worker-token` (or the
// ATLAS_WORKER_TOKEN variable). With that in place, `loadVault()` asks the
// vault for each secret at start-up and puts it into `process.env` - nothing
// is written to disk, and there is no `.env` to copy between computers.
//
// The rules, in order:
//
//   1. No machine key = this module does nothing at all. Not one request.
//      The world then runs exactly as it did before (procedural portraits, no
//      author door, no cloud escalation) - a working state, not a broken one.
//   2. A value already in the environment - a real variable, or a line in a
//      local `.env` read by `loadEnv()` first - always wins. The vault only
//      fills what is missing.
//   3. The vault being slow, down or unreachable never stops the world. Each
//      lookup has a short timeout and a failure is one line on stderr.
//   4. A secret's VALUE is never logged. Only the names of what was loaded.
//
// `WORLD_VAULT=0` switches the lookup off even when a machine key is present
// (an offline run, a test).
//
// Only secrets belong here. Plain settings (ATELIER_PROVIDER, QWEN_BASE_URL,
// ports, model names) stay in the environment or `.env` - they are not worth
// a network call and there is nothing to protect.

import { existsSync, readFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';

export type VaultSecret = {
  /** The environment variable the rest of the code already reads. */
  envKey: string;
  /** The integration's provider in the vault. */
  provider: string;
  /** The integration's exact name in the vault. */
  name: string;
};

/**
 * What this world takes from the vault.
 *
 * `ANTHROPIC_API_KEY` names a key of this project's own. Until that
 * integration holds a value the lookup comes back empty and the variable
 * stays unset, which means "no cloud escalation" - the shared platform key is
 * deliberately NOT a fallback here.
 */
export const VAULT_SECRETS: readonly VaultSecret[] = [
  { envKey: 'WORLD_AUTHOR_TOKEN', provider: 'custom', name: 'Living Village — WORLD_AUTHOR_TOKEN' },
  { envKey: 'FAL_KEY', provider: 'custom', name: 'fal.ai (image gen)' },
  { envKey: 'ANTHROPIC_API_KEY', provider: 'anthropic', name: 'Living Village — ANTHROPIC_API_KEY' },
];

const DEFAULT_BASE_URL = 'https://atlas.noir.how/api/v1';
const DEFAULT_TIMEOUT_MS = 5_000;

export type VaultOptions = {
  env?: Record<string, string | undefined>;
  secrets?: readonly VaultSecret[];
  /** Overrides reading the machine key from the environment / home directory. */
  machineKey?: string | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  warn?: (line: string) => void;
};

export type VaultResult = {
  /** Variables the vault filled in. */
  loaded: string[];
  /** Variables the vault has no value for (integration missing or empty). */
  missing: string[];
  /** Variables whose lookup failed (network, timeout, refused). */
  failed: string[];
};

/** The machine's own key to the vault, or null when this machine has none. */
export function machineKey(env: Record<string, string | undefined> = process.env): string | null {
  const fromEnv = (env.ATLAS_WORKER_TOKEN ?? '').trim();
  if (fromEnv) return fromEnv;
  // An unreadable key (a directory, no permission) is the same as no key:
  // the world starts without the vault rather than not starting at all.
  try {
    const file = join(homedir(), '.atlas', 'worker-token');
    if (!existsSync(file)) return null;
    return readFileSync(file, 'utf8').trim() || null;
  } catch {
    return null;
  }
}

/**
 * The machine key opens the whole vault, so it only ever travels over https
 * (plain http is allowed to this machine alone, for a local ATLAS).
 */
export function safeVaultBase(raw: string): string | null {
  try {
    const u = new URL(raw);
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '[::1]';
    if (u.protocol === 'https:' || (u.protocol === 'http:' && local)) return raw.replace(/\/$/, '');
  } catch {
    // not a URL at all
  }
  return null;
}

/**
 * Fill the missing secrets from the vault. Never throws, never logs a value.
 */
export async function loadVault(options: VaultOptions = {}): Promise<VaultResult> {
  const env = options.env ?? process.env;
  const result: VaultResult = { loaded: [], missing: [], failed: [] };
  if (env.WORLD_VAULT === '0') return result;

  const key = options.machineKey !== undefined ? options.machineKey : machineKey(env);
  if (!key) return result;

  const wanted = (options.secrets ?? VAULT_SECRETS).filter((s) => !env[s.envKey]);
  if (wanted.length === 0) return result;

  const doFetch = options.fetchImpl ?? fetch;
  const warn = options.warn ?? ((line: string) => console.error(line));
  const base = safeVaultBase(env.ATLAS_BASE_URL || DEFAULT_BASE_URL);
  if (!base) {
    warn('  Vault: ATLAS_BASE_URL is not an https address - the machine key stays here, nothing loaded.');
    result.failed.push(...wanted.map((s) => s.envKey));
    return result;
  }
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  await Promise.all(
    wanted.map(async (s) => {
      try {
        const res = await doFetch(`${base}/integrations/internal/resolve`, {
          method: 'POST',
          headers: { 'x-worker-token': key, 'content-type': 'application/json' },
          body: JSON.stringify({ provider: s.provider, name: s.name, consumer: `thevillage (${hostname()})` }),
          // A redirect would carry the machine key to wherever it points.
          redirect: 'error',
          signal: AbortSignal.timeout(timeoutMs),
        });
        // The vault answers an unknown name with an empty secret rather than
        // an error; a 404 means the same thing. Neither is a failure.
        if (res.status === 404) {
          result.missing.push(s.envKey);
          return;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as { secret?: unknown };
        const secret = typeof body.secret === 'string' ? body.secret.trim() : '';
        if (!secret) {
          result.missing.push(s.envKey);
          return;
        }
        env[s.envKey] = secret;
        result.loaded.push(s.envKey);
      } catch (e) {
        result.failed.push(s.envKey);
        const why = e instanceof Error ? (e.name === 'TimeoutError' ? 'timeout' : e.message) : 'unknown error';
        warn(`  Vault: ${s.envKey} not loaded (${why}) - continuing without it.`);
      }
    }),
  );
  return result;
}

/** One line for the start-up log: names only, or null when there is nothing to say. */
export function describeVault(result: VaultResult): string | null {
  if (result.loaded.length === 0 && result.missing.length === 0) return null;
  const parts: string[] = [];
  if (result.loaded.length) parts.push(`loaded ${[...result.loaded].sort().join(', ')}`);
  if (result.missing.length) parts.push(`no value for ${[...result.missing].sort().join(', ')}`);
  return `  Vault: ${parts.join('; ')}.`;
}

/**
 * What an entry point calls, right after `loadEnv()`: fill the missing
 * secrets and say in one line which names arrived.
 */
export async function loadSecrets(options: VaultOptions = {}): Promise<VaultResult> {
  const result = await loadVault(options);
  const line = describeVault(result);
  if (line) console.log(line);
  return result;
}
