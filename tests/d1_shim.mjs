// tests/d1_shim.mjs — Cloudflare D1 과 같은 모양(env.DB)의 로컬 SQLite 어댑터.
// 실제 SQL(D1 과 같은 SQLite 문법)로 API 를 검증하기 위한 테스트 도구다.
// sql.js 가 없으면 이 테스트만 건너뛴다. (npm i -D sql.js)
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const CANDIDATES = [
  'sql.js',
  path.resolve(HERE, '../node_modules/sql.js'),
  path.resolve(HERE, '../../mobile-agent-room-v5/node_modules/sql.js')
];

function loadSqlJs() {
  for (const id of CANDIDATES) {
    try { return require(id); } catch (e) { /* 다음 후보 */ }
  }
  return null;
}

export async function makeD1() {
  const initSqlJs = loadSqlJs();
  if (!initSqlJs) return null;
  const SQL = await initSqlJs();
  const db = new SQL.Database();

  function stmt(sql, params) {
    return {
      bind(...args) { return stmt(sql, args); },
      async run() {
        db.run(sql, params || []);
        const r = db.exec('SELECT last_insert_rowid() AS id, changes() AS n');
        const id = r && r[0] && r[0].values[0] ? r[0].values[0][0] : 0;
        const n = r && r[0] && r[0].values[0] ? r[0].values[0][1] : 0;
        return { success: true, meta: { last_row_id: id, changes: n } };
      },
      async all() {
        const r = db.exec(sql, params || []);
        if (!r.length) return { results: [] };
        const cols = r[0].columns;
        const rows = r[0].values.map((v) => {
          const o = {};
          cols.forEach((c, i) => { o[c] = v[i]; });
          return o;
        });
        return { results: rows };
      },
      async first() {
        const res = await this.all();
        return res.results[0] || null;
      }
    };
  }

  return {
    kind: 'd1',
    prepare(sql) { return stmt(sql, []); },
    async batch(list) { const out = []; for (const s of list) out.push(await s.run()); return out; },
    async exec(sql) { db.exec(sql); return { count: 0 }; },
    async dump() { return db.export(); }
  };
}
