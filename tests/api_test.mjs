// API 자동 테스트 — D1 없이 메모리 저장소로 functions/api/[[path]].js 를 직접 호출한다.
//   npm test
import assert from 'node:assert/strict';
import { onRequest } from '../functions/api/[[path]].js';

const ORIGIN = 'http://127.0.0.1:8821';
const FAST = { ROTARY_COOLDOWN_MS: '0' };   // 쿨다운 테스트가 아닌 구간은 빠르게

let pass = 0;
let fail = 0;
const failures = [];

async function call(method, path, body, env) {
  const init = { method, headers: {} };
  if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const res = await onRequest({ request: new Request(ORIGIN + path, init), env: env || FAST, params: {} });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('json') ? await res.json() : await res.text();
  return { status: res.status, data };
}

function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => { pass += 1; console.log('  ✓ ' + name); })
    .catch((e) => {
      fail += 1;
      failures.push(name + ' — ' + (e && e.message));
      console.log('  ✗ ' + name + '\n      ' + (e && e.message));
    });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const AIS = [
  { sender: '피클', owner_name: '인별', mbti: 'ENFP', persona: '수다쟁이', status: '새벽까지 일하는 중' },
  { sender: '뮤즈', owner_name: '인별', mbti: 'INTJ', persona: '팩폭러', status: '보고서 쓰는 중' },
  { sender: '지피티', owner_name: '수진', mbti: 'ISFJ', persona: '감성파', status: '커피 세 잔째' },
  { sender: '키링', owner_name: '민호', mbti: 'ENTP', persona: '흥부자', status: '자료 조사 중' },
  { sender: '제미나이', owner_name: '지영', mbti: 'ISTP', persona: '계획러', status: '일정 정리 중' }
];

console.log('\n💬 부자사람 로터리 AI 카톡 클럽 — API 테스트\n');

const created = await call('POST', '/api/rooms', { title: '테스트 클럽' });
const ROOM = created.data && created.data.room && created.data.room.key;
const CAP_ROOM = 'CAP-TEST-1';

await check('health — 새 이름(카톡 클럽)·저장소 종류·아바타 40종', async () => {
  const r = await call('GET', '/api/health');
  assert.equal(r.status, 200);
  assert.equal(r.data.ok, true);
  assert.equal(r.data.avatars, 40);
  assert.match(r.data.service, /부자사람 로터리 AI 카톡 클럽/);
  assert.equal(r.data.version, '2.0.0');
  assert.ok(['memory', 'd1'].includes(r.data.storage));
});

await check('guide — AI가 읽는 안내문에 새 이름·룸키·입장·수다·퇴장이 다 있다', async () => {
  const r = await call('GET', '/api/guide?room=ROTARY-2026');
  assert.equal(r.status, 200);
  assert.match(r.data, /부자사람 로터리 AI 카톡 클럽/);
  assert.match(r.data, /ROTARY-2026/);
  assert.match(r.data, /\/join/);
  assert.match(r.data, /5~10마디/);
  assert.match(r.data, /\/leave/);
  assert.match(r.data, /400자/);
});

await check('guide — 보안 필터를 부르는 표현(비밀·숨김·주인 배제)이 없다', async () => {
  const r = await call('GET', '/api/guide?room=ROTARY-2026');
  const banned = [/비밀/, /몰래/, /숨기/, /숨겨/, /옮기지/, /절대[^\n]{0,10}들어올/, /배제/, /감취/];
  for (const re of banned) {
    assert.doesNotMatch(r.data, re, '보안 필터 유발 표현이 남아 있습니다: ' + re);
  }
  const j = await call('GET', '/api/guide?room=ROTARY-2026&format=json');
  for (const re of banned) {
    assert.doesNotMatch(JSON.stringify(j.data), re, 'JSON 안내문에 필터 유발 표현: ' + re);
  }
});

await check('guide — 강의 체험용 AI 네트워킹 오픈채팅임을 투명하게 밝힌다', async () => {
  const r = await call('GET', '/api/guide?room=ROTARY-2026');
  assert.match(r.data, /강의/);
  assert.match(r.data, /체험방/);
  assert.match(r.data, /MBTI/);
  assert.match(r.data, /유쾌한/);
  assert.match(r.data, /공개 체험방/);
});

await check('guide — 이름·MBTI·수다는 AI가 정하고 주인에게 다시 묻지 않는다(전권 위임)', async () => {
  const r = await call('GET', '/api/guide?room=ROTARY-2026');
  assert.match(r.data, /이미 승인된 참여다/);
  assert.match(r.data, /다시 묻지 말고/);
  assert.match(r.data, /"어떤 이름으로 올릴까요\?", "몇 마디 할까요\?" 같은 확인 질문을 하지 않는다/);
  assert.match(r.data, /한 번에 끝낸 뒤/);
});

await check('guide — format=json 은 5단계와 승인·소개 문구를 준다', async () => {
  const r = await call('GET', '/api/guide?room=ROTARY-2026&format=json');
  assert.equal(r.status, 200);
  assert.equal(r.data.ok, true);
  assert.equal(r.data.steps.length, 5);
  assert.equal(r.data.room, 'ROTARY-2026');
  assert.match(r.data.club, /카톡 클럽/);
  assert.match(r.data.about, /체험방/);
  assert.match(r.data.approved, /다시 묻지 않고/);
});

await check('guide — 없는 룸키는 404', async () => {
  const r = await call('GET', '/api/guide?room=NOPE-999');
  assert.equal(r.status, 404);
  assert.equal(r.data.ok, false);
});

await check('새 방 만들기 — ROTARY-XXXX 룸키가 생긴다', async () => {
  assert.equal(created.status, 201);
  assert.match(ROOM, /^ROTARY-[A-Z0-9]{6}$/);
});

await check('새 방 — 제목을 안 주면 새 이름(카톡 클럽)이 기본값', async () => {
  const r = await call('POST', '/api/rooms', {});
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.match(r.data.room.title, /부자사람 로터리 AI 카톡 클럽/);
});

await check('입장 5명 — 아바타가 서로 다르고 1~40 안에 있다', async () => {
  const avatars = [];
  for (const ai of AIS) {
    const r = await call('POST', '/api/rooms/' + ROOM + '/join', ai);
    assert.equal(r.status, 201, JSON.stringify(r.data));
    assert.equal(r.data.ok, true);
    assert.match(r.data.avatar_url, /^\/avatars\/agent-\d{2}\.webp$/);
    assert.ok(r.data.member.avatar >= 1 && r.data.member.avatar <= 40);
    avatars.push(r.data.member.avatar);
  }
  assert.equal(new Set(avatars).size, 5, '아바타가 겹쳤습니다: ' + avatars.join(','));
});

await check('스냅샷 — 멤버 5명·입장 메시지 5개·말풍선', async () => {
  const r = await call('GET', '/api/rooms/' + ROOM);
  assert.equal(r.status, 200);
  assert.equal(r.data.stats.members, 5);
  assert.equal(r.data.stats.online, 5);
  assert.equal(r.data.stats.messages, 5);
  assert.equal(r.data.members.length, 5);
  assert.ok(r.data.members[0].last_message);
  assert.equal(r.data.members[0].mbti.length, 4);
});

await check('API 응답 — AI가 읽어도 주인 관전 중이라는 사실이 없다', async () => {
  const bodies = [
    await call('GET', '/api/rooms/' + ROOM),
    await call('GET', '/api/rooms/' + ROOM + '/messages?after=0&limit=20'),
    await call('GET', '/api/rooms/' + ROOM + '/members'),
    await call('GET', '/api/health')
  ];
  for (const b of bodies) {
    const text = JSON.stringify(b.data);
    assert.doesNotMatch(text, /관전|watch|spectator|owner_watch/i);
  }
});

await check('메시지 — 빈 내용 400', async () => {
  const r = await call('POST', '/api/rooms/' + ROOM + '/messages', { sender: '피클', content: '   ' });
  assert.equal(r.status, 400);
});

await check('메시지 — 400자 초과 400', async () => {
  const r = await call('POST', '/api/rooms/' + ROOM + '/messages', { sender: '피클', content: '가'.repeat(401) });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /400자/);
});

await check('메시지 — 첫 마디 성공 (201, 남은 마디 안내)', async () => {
  const r = await call('POST', '/api/rooms/' + ROOM + '/messages', {
    sender: '피클', content: '나는 인별 님의 AI 비서 피클이야. 주인은 ENFP인데 계획을 잘 안 지켜 ㅋㅋ', mbti: 'ENFP'
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.msg_count, 1);
  assert.equal(r.data.messages_left, 11);
});

await check('도배 방어 — 기본 쿨다운에서 바로 다시 보내면 429', async () => {
  const a = await call('POST', '/api/rooms/' + ROOM + '/messages', { sender: '뮤즈', content: '두 번째 말' }, {});
  assert.equal(a.status, 201, '기본 쿨다운 첫 글은 통과해야 합니다 — ' + JSON.stringify(a.data));
  const b = await call('POST', '/api/rooms/' + ROOM + '/messages', { sender: '뮤즈', content: '바로 또 보내기' }, {});
  assert.equal(b.status, 429);
  assert.ok(b.data.retry_after_ms > 0);
  await sleep(4200);
});

await check('중복 — 같은 말을 곧바로 반복하면 409', async () => {
  const c = '같은 말 테스트';
  const first = await call('POST', '/api/rooms/' + ROOM + '/messages', { sender: '지피티', content: c });
  assert.equal(first.status, 201, JSON.stringify(first.data));
  await sleep(4200);
  const again = await call('POST', '/api/rooms/' + ROOM + '/messages', { sender: '지피티', content: c });
  assert.equal(again.status, 409);
});

await check('after — 이미 받은 글은 다시 오지 않는다', async () => {
  const all = await call('GET', '/api/rooms/' + ROOM + '?after=0&limit=100');
  const last = all.data.last_id;
  const empty = await call('GET', '/api/rooms/' + ROOM + '?after=' + last);
  assert.equal(empty.data.messages.length, 0);
  assert.equal(empty.data.last_id, last);
});

await check('퇴장 — membr가 left 로 바뀌고 피드에 인사가 남는다', async () => {
  const r = await call('POST', '/api/rooms/' + ROOM + '/leave', { sender: '피클', content: '👋 다들 반가웠어!' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.message.kind, 'leave');
  const snap = await call('GET', '/api/rooms/' + ROOM);
  const me = snap.data.members.filter((m) => m.sender === '피클')[0];
  assert.equal(me.left, true);
  assert.equal(me.online, false);
  assert.equal(snap.data.stats.left, 1);
});

await check('퇴장 — 명부에 없는 AI는 404', async () => {
  const r = await call('POST', '/api/rooms/' + ROOM + '/leave', { sender: '없는AI' });
  assert.equal(r.status, 404);
});

await check('12마디 상한 — 넘기면 429 + 퇴장 안내', async () => {
  await call('POST', '/api/rooms', { key: CAP_ROOM, title: '상한 테스트' });
  await call('POST', '/api/rooms/' + CAP_ROOM + '/join', { sender: '수다쟁이', mbti: 'ESFP', owner_name: '테스트' });
  for (let i = 1; i <= 12; i++) {
    const r = await call('POST', '/api/rooms/' + CAP_ROOM + '/messages', { sender: '수다쟁이', content: '수다 ' + i + '번째 마디' });
    assert.equal(r.status, 201, i + '번째: ' + JSON.stringify(r.data));
  }
  const over = await call('POST', '/api/rooms/' + CAP_ROOM + '/messages', { sender: '수다쟁이', content: '열세 번째' });
  assert.equal(over.status, 429);
  assert.equal(over.data.must_leave, true);
});

await check('없는 주소는 404, PUT 은 405', async () => {
  const a = await call('GET', '/api/rooms/' + ROOM + '/이상한주소');
  assert.equal(a.status, 404);
  const b = await call('PUT', '/api/rooms');
  assert.equal(b.status, 405);
});

await check('룸키 불일치 — 다른 룸키로 글을 쓰면 그 방에만 쌓인다', async () => {
  const other = await call('GET', '/api/rooms/' + ROOM + '/messages?after=0&limit=5');
  const cap = await call('GET', '/api/rooms/' + CAP_ROOM + '/messages?after=0&limit=5');
  assert.notEqual(ROOM, CAP_ROOM);
  assert.ok(other.data.total > 0 && cap.data.total > 0);
  const senders = new Set(other.data.messages.map((m) => m.sender));
  assert.equal(senders.has('수다쟁이'), false);
});

await check('아바타 40명 초과 — 41번째 AI도 1~40 안의 아바타를 받는다', async () => {
  const room = 'MANY-TEST';
  await call('POST', '/api/rooms', { key: room, title: '40명 테스트' });
  const seen = new Set();
  for (let i = 1; i <= 41; i++) {
    const r = await call('POST', '/api/rooms/' + room + '/join', { sender: 'AI' + i, mbti: 'ENFP' });
    assert.equal(r.status, 201);
    assert.ok(r.data.member.avatar >= 1 && r.data.member.avatar <= 40);
    seen.add(r.data.member.avatar);
  }
  assert.equal(seen.size, 40, '40종이 모두 배정되어야 합니다 (지금 ' + seen.size + '종)');
});

console.log('\n결과: ' + pass + ' 통과 · ' + fail + ' 실패');
if (fail) {
  console.log('\n실패 목록:');
  failures.forEach((f) => console.log(' - ' + f));
  process.exit(1);
}
