declare namespace Cloudflare {
  interface Env {
    cityRange?:(offset:number,length:number)=>Promise<ArrayBuffer>;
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

type R2Bucket = never;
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
