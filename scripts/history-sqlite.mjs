// Offline export reader. Open a new file only. No server or credentials required.
import { DatabaseSync } from 'node:sqlite';
import { createReadStream, closeSync, openSync, unlinkSync, existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { gunzipSync } from 'node:zlib';
import { strict as assert } from 'node:assert';
const [target, ...files] = process.argv.slice(2);
if (!target || !files.length || !target.endsWith('.sqlite')) {
  console.error('node scripts/history-sqlite.mjs output.sqlite site1.jsonl [site2.jsonl ...]');
  process.exit(2);
}
process.umask(0o077);
if (existsSync(target)) throw Error('输出文件已存在，请换一个文件名。');
closeSync(openSync(target, 'wx', 0o600));
const db = new DatabaseSync(target);
const valid = (n) => Number.isSafeInteger(n) && n >= 0;
try {
  db.exec('BEGIN IMMEDIATE');
  db.exec(
    'CREATE TABLE properties(site TEXT PRIMARY KEY,exported TEXT,work_json TEXT);' +
      'CREATE TABLE daily(site TEXT,dataset TEXT,channel TEXT,date TEXT,clicks INTEGER,impressions INTEGER,position REAL,source TEXT,collected INTEGER,metrics_json TEXT,PRIMARY KEY(site,dataset,channel,date));' +
      'CREATE TABLE windows(id INTEGER PRIMARY KEY,site TEXT,dataset TEXT,channel TEXT,start TEXT,end TEXT,source TEXT,collected INTEGER,row_count INTEGER,clipped INTEGER,report_json TEXT,UNIQUE(site,dataset,channel,start,end));' +
      'CREATE TABLE search_rows(window_id INTEGER,row_no INTEGER,query TEXT,page TEXT,day TEXT,country TEXT,device TEXT,appearance TEXT,clicks INTEGER,impressions INTEGER,position REAL,PRIMARY KEY(window_id,row_no));' +
      'CREATE INDEX query_idx ON search_rows(query);CREATE INDEX page_idx ON search_rows(page);' +
      'CREATE VIEW monthly AS SELECT site,dataset,channel,substr(date,1,7) AS month,count(*) AS observed_days,sum(clicks) AS clicks,sum(impressions) AS impressions,100.0*sum(clicks)/nullif(sum(impressions),0) AS ctr_pct,sum(position*impressions)/nullif(sum(CASE WHEN position IS NOT NULL THEN impressions END),0) AS position FROM daily GROUP BY site,dataset,channel,substr(date,1,7);',
  );
  const work = db.prepare('INSERT INTO properties VALUES(?,?,?)');
  const day = db.prepare('INSERT INTO daily VALUES(?,?,?,?,?,?,?,?,?,?)');
  const window = db.prepare(
    'INSERT INTO windows(site,dataset,channel,start,end,source,collected,row_count,clipped,report_json) VALUES(?,?,?,?,?,?,?,?,?,?)',
  );
  const metric = db.prepare('INSERT INTO search_rows VALUES(?,?,?,?,?,?,?,?,?,?,?)');
  for (const file of files) {
    const lines = createInterface({
      input: createReadStream(file, { encoding: 'utf8' }),
      crlfDelay: Infinity,
    });
    let index,
      done = false,
      days = 0,
      windows = 0;
    const key = (x) => JSON.stringify([x.dataset, x.channel, x.start, x.end]);
    const expected = new Map();
    for await (const line of lines) {
      if (!line.trim()) continue;
      const r = JSON.parse(line);
      if (!index) {
        assert.equal(r.kind, 'manifest');
        assert.equal(r.version, 1);
        assert.ok(r.site && Array.isArray(r.days) && Array.isArray(r.windows));
        index = r;
        for (const w of index.windows) expected.set(key(w), w);
        continue;
      }
      assert.equal(r.site, index.site);
      if (r.kind === 'work') {
        assert(!done);
        done = true;
        work.run(
          r.site,
          index.exported,
          JSON.stringify({ stored: r.stored, edits: r.edits, groups: r.groups }),
        );
      } else if (r.kind === 'daily') {
        for (const x of r.days) {
          day.run(
            r.site,
            r.dataset,
            r.channel,
            x.date,
            x.clicks ?? null,
            x.impressions ?? null,
            x.position ?? null,
            x.source,
            x.collected,
            JSON.stringify(x),
          );
          days++;
        }
      } else if (r.kind === 'window') {
        const meta = expected.get(key(r));
        assert.ok(meta && r.collected === meta.collected && meta.row_count === r.count);
        expected.delete(key(r));
        assert.ok(valid(r.count) && r.encoding === 'gzip+base64url-parts' && r.parts.length <= 26);
        const buf = Buffer.concat(r.parts.map((x) => Buffer.from(x, 'base64url')));
        const body = JSON.parse(gunzipSync(buf, { maxOutputLength: 96_000_000 }).toString('utf8'));
        const rows = body.rows;
        delete body.rows;
        const id = window.run(
          r.site,
          r.dataset,
          r.channel,
          r.start,
          r.end,
          r.source,
          r.collected,
          r.count,
          Number(!!r.clipped),
          JSON.stringify(body),
        ).lastInsertRowid;
        if (Array.isArray(rows)) {
          assert.equal(rows.length, r.count);
          for (const [i, x] of rows.entries())
            metric.run(
              id,
              i,
              x.query ?? null,
              x.page ?? null,
              x.date ?? null,
              x.country ?? null,
              x.device ?? null,
              x.searchAppearance ?? null,
              x.clicks,
              x.impressions,
              x.position ?? null,
            );
        }
        windows++;
      } else throw Error('未知备份记录。');
    }
    assert.ok(index && done);
    assert.equal(
      days,
      index.days.reduce((s, d) => s + d.days, 0),
    );
    assert.equal(windows, index.windows.length);
    assert.equal(expected.size, 0);
  }
  db.exec('COMMIT');
  assert.equal(db.prepare('PRAGMA quick_check').get().quick_check, 'ok');
  console.log(
    'SQLite OK',
    Object.fromEntries(
      ['properties', 'daily', 'windows', 'search_rows'].map((k) => [
        k,
        db.prepare('SELECT count(*) AS n FROM ' + k).get().n,
      ]),
    ),
  );
  db.close();
} catch (e) {
  try {
    db.exec('ROLLBACK');
  } catch {}
  db.close();
  unlinkSync(target);
  throw e;
}
