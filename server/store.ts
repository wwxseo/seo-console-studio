import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, mkdirSync, chmodSync } from 'node:fs';
import { join } from 'node:path';

// Only synchronous SQLite statements run inside a transaction. Never yield a
// partially applied batch to another HTTP request on this process.
class Query implements D1PreparedStatement {
  constructor(
    readonly sql: DatabaseSync,
    readonly text: string,
    readonly values: any[] = [],
  ) {}
  bind(...values: any[]) {
    return new Query(this.sql, this.text, values);
  }
  private get stmt() {
    return this.sql.prepare(this.text);
  }
  async first<T = Record<string, any>>() {
    return (this.stmt.get(...this.values) ?? null) as T | null;
  }
  async all<T = Record<string, any>>() {
    return { results: this.stmt.all(...this.values) as T[], meta: { changes: 0 } };
  }
  exec(): SqlResult {
    const stmt = this.stmt;
    if (stmt.columns().length) return { results: stmt.all(...this.values), meta: { changes: 0 } };
    return { results: [], meta: { changes: Number(stmt.run(...this.values).changes) } };
  }
  async run() {
    return this.exec();
  }
}
export class Store implements D1Database {
  readonly sql: DatabaseSync;
  constructor(dir: string, memory = false) {
    if (!memory) mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = memory ? ':memory:' : join(dir, 'studio.sqlite');
    this.sql = new DatabaseSync(file);
    if (!memory) chmodSync(file, 0o600);
    this.sql.exec(
      'PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, installed INTEGER NOT NULL)',
    );
    for (const name of readdirSync('drizzle')
      .filter((n) => n.endsWith('.sql'))
      .sort()) {
      this.tx(() => {
        if (this.sql.prepare('SELECT name FROM _migrations WHERE name=?').get(name)) return;
        this.sql.exec(readFileSync(join('drizzle', name), 'utf8'));
        this.sql.prepare('INSERT INTO _migrations VALUES(?,?)').run(name, Date.now());
      });
    }
  }
  tx<T>(work: () => T) {
    this.sql.exec('BEGIN IMMEDIATE');
    try {
      const value = work();
      this.sql.exec('COMMIT');
      return value;
    } catch (e) {
      this.sql.exec('ROLLBACK');
      throw e;
    }
  }
  prepare(statement: string) {
    return new Query(this.sql, statement);
  }
  async batch(items: D1PreparedStatement[]) {
    return this.tx(() =>
      items.map((q) => {
        if (!(q instanceof Query) || q.sql !== this.sql) throw Error('Unknown statement');
        return q.exec();
      }),
    );
  }
  close() {
    this.sql.close();
  }
}
