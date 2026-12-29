import { DurableObject } from 'cloudflare:workers';

/** Enough for a plan for every hole and some ideas. More than this waiting is a mistake, not advice. */
const MOST_WAITING = 60;

/** Something Claude suggested, waiting for the golfer to keep or refuse it on the phone. */
export interface Suggestion {
  kind: 'hole' | 'focus' | 'practice';
  courseId: string | null;
  hole: number | null;
  text: string;
}

const CODE_LIFETIME_MS = 10 * 60_000;
// With 31^8 possible codes this many guesses is still hopeless, and it stops a stranger from easily using them up.
const CODE_TRIES = 100;
// No letters or digits that look alike, because the code is read off a phone.
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/**
 * The one place golf data is kept. The phone works everything out and sends finished
 * summaries, so this holds text only and does no golf maths. It never receives GPS positions.
 * Claude's suggestions wait here in a table of their own, so they can never change what the phone sent.
 */
export class Locker extends DurableObject {
  private sql = this.ctx.storage.sql;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec('CREATE TABLE IF NOT EXISTS docs (name TEXT PRIMARY KEY, json TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL)');
    this.sql.exec(
      'CREATE TABLE IF NOT EXISTS suggestions (id TEXT PRIMARY KEY, about TEXT NOT NULL, json TEXT NOT NULL)',
    );
  }

  /** The first phone to connect owns this service. Returns false for any other phone. */
  claim(phone: string): boolean {
    if (!this.setting('phone')) this.set('phone', phone);
    return this.isPhone(phone);
  }

  isPhone(phone: string): boolean {
    return this.setting('phone') === phone;
  }

  /** Saves changed docs and drops any that the phone no longer has. */
  sync(changed: Record<string, string>, names: string[]): void {
    const keep = new Set(names);
    this.ctx.storage.transactionSync(() => {
      for (const [name, json] of Object.entries(changed))
        this.sql.exec('INSERT OR REPLACE INTO docs (name, json) VALUES (?, ?)', name, json);
      for (const { name } of this.sql.exec<{ name: string }>('SELECT name FROM docs').toArray())
        if (!keep.has(name)) this.sql.exec('DELETE FROM docs WHERE name = ?', name);
    });
    this.set('syncedAt', String(Date.now()));
  }

  read(name: string): { json: string | null; syncedAt: number | null } {
    const [row] = this.sql.exec<{ json: string }>('SELECT json FROM docs WHERE name = ?', name).toArray();
    return { json: row?.json ?? null, syncedAt: Number(this.setting('syncedAt')) || null };
  }

  /**
   * Holds suggestions for the phone. A newer plan for the same hole, or a newer focus, takes the place of one still
   * waiting. Returns false, and keeps none of them, when too many are waiting.
   */
  suggest(suggestions: Suggestion[]): boolean {
    return this.ctx.storage.transactionSync(() => {
      const waiting = new Map(
        this.sql
          .exec<{ id: string; about: string }>('SELECT id, about FROM suggestions')
          .toArray()
          .map(({ id, about }) => [about, id]),
      );
      const adding = new Map(
        suggestions.map((s) => [
          s.kind === 'hole' ? `hole ${s.hole} ${s.courseId}` : s.kind === 'focus' ? 'focus' : `practice ${s.text}`,
          s,
        ]),
      );
      if (new Set([...waiting.keys(), ...adding.keys()]).size > MOST_WAITING) return false;
      for (const [about, suggestion] of adding) {
        this.sql.exec('DELETE FROM suggestions WHERE about = ?', about);
        // Always a new id, so that an answer to the old one can't remove this one unseen.
        const id = crypto.randomUUID();
        const json = JSON.stringify({ id, ...suggestion });
        this.sql.exec('INSERT INTO suggestions (id, about, json) VALUES (?, ?, ?)', id, about, json);
      }
      return true;
    });
  }

  waiting(): string[] {
    return this.sql
      .exec<{ json: string }>('SELECT json FROM suggestions ORDER BY rowid')
      .toArray()
      .map(({ json }) => json);
  }

  /** Removes suggestions the golfer has kept or refused. */
  answered(ids: string[]): void {
    for (const id of ids) this.sql.exec('DELETE FROM suggestions WHERE id = ?', id);
  }

  /** A short code shown on the phone, to prove that whoever is signing in to Claude is holding it. */
  newCode(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(64));
    // Skipping the top of the range keeps every letter equally likely.
    const usable = [...bytes].filter((b) => b < 248).slice(0, 8);
    const code = usable.map((b) => CODE_LETTERS[b % CODE_LETTERS.length]).join('');
    this.set('code', JSON.stringify({ code, expires: Date.now() + CODE_LIFETIME_MS, tries: CODE_TRIES }));
    return code;
  }

  /** Works once. Too many wrong guesses cancel the code. */
  useCode(typed: string): boolean {
    const saved = this.setting('code');
    if (!saved) return false;
    const { code, expires, tries } = JSON.parse(saved) as { code: string; expires: number; tries: number };
    const right = Date.now() < expires && typed.toUpperCase().replace(/[^A-Z0-9]/g, '') === code;
    if (right || Date.now() >= expires || tries <= 1) this.sql.exec("DELETE FROM settings WHERE name = 'code'");
    else this.set('code', JSON.stringify({ code, expires, tries: tries - 1 }));
    return right;
  }

  /** Deletes everything, ready for a phone to connect again. */
  erase(): void {
    this.sql.exec('DELETE FROM docs');
    this.sql.exec('DELETE FROM suggestions');
    this.sql.exec('DELETE FROM settings');
  }

  private setting(name: string): string | null {
    const [row] = this.sql.exec<{ value: string }>('SELECT value FROM settings WHERE name = ?', name).toArray();
    return row?.value ?? null;
  }

  private set(name: string, value: string): void {
    this.sql.exec('INSERT OR REPLACE INTO settings (name, value) VALUES (?, ?)', name, value);
  }
}
