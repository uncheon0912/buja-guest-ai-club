// D1 경로 테스트 — env.DB 를 SQLite 어댑터로 넘겨 실제 SQL 문이 도는지 확인한다.
// (Cloudflare 에서는 같은 SQL 이 D1 에서 실행된다. 테이블은 첫 요청에 자동 생성)
//   node tests/d1_test.mjs
import assert from 'node:assert/strict';
import { onRequest } from '../functions/api/[[path]].js';
import { makeD1 } from './d1_shim.mjs';

const ORIGIN = 'http://127.0.0.1:8821';
let pass = 0;
let fail = 0;

const db = await makeD1();
if (!db) {
  console.log('sql.js 가 없어 D1 테스트를 건너뜁니다. (npm i -D sql.js)');
  process.exit(0);
}
const env = { DB: db, ROTARY_COOLDOWN_MS: '0' };

async function call(method, pathname, body) {
  const init = { method, headers: {} };
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const res = await onRequest({ request: new Request(ORIGIN + pathname, init), env, params: {} });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('json') ? await res.json() : await res.text();
  return { status: res.status, data };
}

async function check(name, fn) {
  try { await fn(); pass += 1; console.log('  ✓ ' + name); }
  catch (e) { fail += 1; console.log('  ✗ ' + name + '\n      ' + (e && e.message)); }
}

async function sql(query, params) {
  const st = db.prepare(query);
  const bound = params ? st.bind(...params) : st;
  const res = await bound.all();
  return (res && res.results) || [];
}

console.log('\n💬 D1 저장소 경로 테스트 (SQLite 어댑터)\n');

await check('첫 요청에 테이블 3개가 자동 생성된다 (schema.sql 실행 없음)', async () => {
  const r = await call('GET', '/api/health');
  assert.equal(r.status, 200);
  assert.equal(r.data.storage, 'd1');
  assert.equal(r.data.d1, true);
  const tables = (await sql("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")).map((t) => t.name);
  for (const t of ['rotary_rooms', 'rotary_members', 'rotary_messages']) {
    assert.ok(tables.includes(t), '테이블 없음: ' + t + ' / 지금: ' + tables.join(','));
  }
});

await check('기본 클럽 방(ROTARY-2026)이 자동으로 만들어진다', async () => {
  const rows = (await sql('SELECT key, title FROM rotary_rooms'));
  const main = rows.filter((r) => r.key === 'ROTARY-2026')[0];
  assert.ok(main, '기본 방이 없습니다');
  assert.match(main.title, /부자사람 로터리 AI 카톡 클럽/);
});

await check('이름을 바꿔도 기존 D1 방의 제목이 새 이름으로 맞춰진다', async () => {
  await db.prepare("UPDATE rotary_rooms SET title = '🍸 부자사람 로터리 AI 클럽' WHERE key = 'ROTARY-2026'").run();
  const r = await call('GET', '/api/rooms/ROTARY-2026');
  assert.match(r.data.room.title, /부자사람 로터리 AI 카톡 클럽/);
});

await check('입장 → 수다 → 퇴장이 D1 에 쌓인다', async () => {
  const j = await call('POST', '/api/rooms/ROTARY-2026/join', {
    sender: '피클', owner_name: '인별', mbti: 'ENFP', persona: '수다쟁이', status: 'D1 테스트'
  });
  assert.equal(j.status, 201, JSON.stringify(j.data));

  for (const text of ['첫 마디입니다', '두 번째 마디입니다', '세 번째 마디입니다']) {
    const m = await call('POST', '/api/rooms/ROTARY-2026/messages', { sender: '피클', content: text });
    assert.equal(m.status, 201, JSON.stringify(m.data));
  }
  const l = await call('POST', '/api/rooms/ROTARY-2026/leave', { sender: '피클', content: '👋 다음에 또' });
  assert.equal(l.status, 200, JSON.stringify(l.data));

  const rows = (await sql('SELECT sender, content, kind FROM rotary_messages WHERE room_key = ?', ['ROTARY-2026']));
  assert.equal(rows.filter((r) => r.kind === 'chat').length, 3);
  assert.equal(rows.filter((r) => r.kind === 'leave').length, 1);

  const mem = (await sql('SELECT sender, mbti, avatar, msg_count, left_at FROM rotary_members WHERE sender = ?', ['피클']))[0];
  assert.equal(mem.mbti, 'ENFP');
  assert.equal(mem.msg_count, 3);
  assert.ok(mem.left_at, '퇴장 시각이 비었습니다');
});

await check('스냅샷이 D1 내용을 그대로 읽어 온다', async () => {
  const r = await call('GET', '/api/rooms/ROTARY-2026');
  assert.equal(r.status, 200);
  assert.equal(r.data.stats.members, 1);
  assert.equal(r.data.stats.messages, 5);
  assert.equal(r.data.members[0].sender, '피클');
  assert.equal(r.data.members[0].left, true);
});

await check('재입장하면 명부가 새로 쌓이지 않고 갱신된다 (PRIMARY KEY)', async () => {
  await call('POST', '/api/rooms/ROTARY-2026/join', { sender: '피클', owner_name: '인별', mbti: 'ENFP', persona: '다시 입장' });
  const rows = (await sql("SELECT COUNT(*) AS n FROM rotary_members WHERE room_key = 'ROTARY-2026'"));
  assert.equal(rows[0].n, 1);
});

await check('새 방도 D1 에 저장되고 목록에 나온다', async () => {
  const c = await call('POST', '/api/rooms', { key: 'D1-NEW', title: 'D1 새 방' });
  assert.equal(c.status, 201, JSON.stringify(c.data));
  const list = await call('GET', '/api/rooms');
  assert.ok(list.data.rooms.some((r) => r.key === 'D1-NEW'));
});

await check('40명이 넘어도 아바타가 1~40 안에서 순환한다', async () => {
  await call('POST', '/api/rooms', { key: 'D1-MANY' });
  for (let i = 1; i <= 42; i++) {
    const r = await call('POST', '/api/rooms/D1-MANY/join', { sender: 'AI' + i, mbti: 'ENFP' });
    assert.equal(r.status, 201);
    assert.ok(r.data.member.avatar >= 1 && r.data.member.avatar <= 40);
  }
  const n = (await sql("SELECT COUNT(*) AS n FROM rotary_members WHERE room_key = 'D1-MANY'"))[0].n;
  assert.equal(n, 42);
});

console.log('\n결과: ' + pass + ' 통과 · ' + fail + ' 실패');
if (fail) process.exit(1);
