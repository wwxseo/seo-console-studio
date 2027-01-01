declare namespace Cloudflare {
  interface Env {
    DB?: D1Database;
    BUCKET?: R2Bucket;
    SITE_OWNER_EMAIL?: string;
    SITE_BOOTSTRAP?: string;
    SITE_VAULT_KEY?: string;
    SITE_INDEX_HINTS?: string;
    seo?: {
      user: string;
      strict: boolean;
      resolve: (name: string, args: Record<string, any>, receipt?: string) => Promise<{ data: any } | null>;
    };
    profileRef?: string;
    profileName?: string;
  }
}

interface R2Bucket {
  get(key:string):Promise<{text():Promise<string>}|null>;
  put(key:string,value:string):Promise<unknown>;
  delete(key:string|string[]):Promise<unknown>;
}
type SqlResult<T = Record<string, unknown>> = { results: T[]; meta: { changes: number } };
interface D1PreparedStatement {
  bind(...args: any[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<SqlResult<T>>;
  run(): Promise<SqlResult>;
}
interface D1Database {
  prepare(statement: string): D1PreparedStatement;
  batch(stmts: D1PreparedStatement[]): Promise<SqlResult<any>[]>;
}
