'use strict';

// 每台设备独立维护页面和本地版本，共享可控的远端快照。手动决定响应顺序。
const assert = require('assert');
const R = require('../utils/room');
const E = require('../utils/game-engine');
const U = require('../utils/user');
const Ent = require('../utils/entertainment');
const clone = x => JSON.parse(JSON.stringify(x));
const flush = () => new Promise(resolve => setImmediate(resolve));
const event = dataset => ({ currentTarget: { dataset } });
let config, modal, sequence = 0;
const timers = new Map();
global.Page = options => { config = options; };
global.wx = { getWindowInfo: () => ({ windowWidth: 812, windowHeight: 375 }), showModal: o => { modal = o; } };
global.setTimeout = fn => { timers.set(++sequence, fn); return sequence; };
global.clearTimeout = key => timers.delete(key);
global.setInterval = () => ++sequence;
global.clearInterval = () => {};
require('../pages/index/index');

const records = [], published = [];
U.addRecord = rec => { records.push(rec); return rec; };
const seats = R.makeSeats(3, {}, { uid: 'host', nickname: '房主' });
for (let i = 1; i < seats.length; i++) {
  Object.assign(seats[i], { uid: 'p' + i, name: '玩家' + i, joined: true, ready: true });
}
const room = { code: 'TEST01', backend: 'cloud', mode: 'room', status: 'playing', playerCount: 3, seats, hostUid: 'host' };
function device(index) {
  R.hasCloud = () => false;
  const p = Object.assign({}, config, {
    data: {}, setData(patch) { Object.assign(this.data, patch); },
    syncAvatars() {}, startOnlinePolling() {}, startInvitePolling() {},
    publishLeaderboard(rec) { published.push(rec); }
  });
  p.onLoad();
  R.hasCloud = () => true;
  p.mode = 'room';
  p.room = clone(room);
  p._cloudCode = room.code;
  p._roomVersion = 7;
  p._cloudVersion = 1;
  p.mySeat = index;
  p.profile = Object.assign({}, p.profile, { uid: seats[index].uid });
  p.state = E.createGame({ playerCount: seats.length, seats });
  p.state.gameId = 'g' + (++sequence);
  p.ui.screen = 'game';
  p.refresh('');
  return p;
}

function connect(page) {
  const db = { state: clone(page.state), version: 1 };
  R.cloudPullGame = async () => Object.assign({ ok: true }, clone(db));
  R.cloudPushState = async (code, state, expected) => {
    if (expected !== db.version) return { ok: false, conflict: true };
    db.state = clone(state);
    return { ok: true, version: ++db.version };
  };
  return db;
}

const take = { type: 'take', gems: ['white', 'white'] };
async function writes() {
  const p = device(0);
  for (const color of ['white', 'red', 'blue', 'green']) {
    p.state.players[0].tokens[color] = 3;
    p.state.bank[color] -= 3;
  }
  p.state.pendingDiscard = 2;
  const db = connect(p);
  const write = R.cloudPushState, read = R.cloudPullGame;
  const ack = [];
  let late;
  R.cloudPullGame = () => new Promise(resolve => { late = resolve; });
  p.pollCloud(true);
  R.cloudPullGame = read;
  R.cloudPushState = (...args) => new Promise(resolve => {
    const result = write(...args);
    ack.push(() => resolve(result));
  });
  p.onDiscardOne(event({ key: 'white' }));
  p.onDiscardOne(event({ key: 'white' }));
  p.pollCloud(false);
  late(await read());
  await flush();
  assert.equal(p.state.pendingDiscard, 0, '迟到的读不能覆盖第二步');
  ack.shift()(); await flush();
  ack.shift()(); await flush();
  assert.equal(db.state.pendingDiscard, 0);
  assert.equal(db.state.players[0].tokens.white, 1);
  assert.equal(db.state.turnCount, 1);
  assert.equal(p._cloudVersion, db.version);

  const q = device(0);
  connect(q);
  const reload = R.cloudPullGame;
  R.cloudPushState = async () => ({ ok: false, error: '断网' });
  R.cloudPullGame = async () => ({ ok: false, error: '断网' });
  q.applyPlayerAction(take); await flush();
  q.onToggleAutoPlay();
  assert(!q.state.players[0].autoPlay, '恢复期间禁止操作');
  R.cloudPullGame = reload;
  q.pollCloud(false); await flush();
  assert.equal(q.state.turnCount, 0, '相同版本也须回滚');
  assert.equal(q.state.current, 0);
  assert.equal(q.state.players[0].tokens.white, 0);
}

async function finish() {
  const p = device(0);
  p.state.idleTurns = 23;
  connect(p);
  let cleared = 0;
  R.cloudUpdateSeats = async () => { cleared++; return { ok: true, version: 8 }; };
  R.cloudPushState = async () => ({ ok: false, conflict: true });
  p.applyPlayerAction(take);
  assert(!p.data.gameOver);
  await flush();
  assert(!p.state.gameOver && !p._resultRecorded);
  assert.deepStrictEqual([records.length, published.length, cleared], [0, 0, 0]);
  connect(p);
  p.applyPlayerAction(take);
  assert.equal(records.length, 0);
  await flush(); p.refresh('');
  assert.deepStrictEqual([records.length, published.length, cleared], [1, 1, 1]);
  assert(records[0].tie && p.data.gameOver);
  const third = device(2);
  third.state.players[0].points = third.state.players[1].points = 15;
  third.state.winner = E.computeWinner(third.state);
  third.state.gameOver = true;
  third.refresh('');
  assert.equal(records[1].rank, 3);
  assert.strictEqual(records[1].tie, false);
  assert.notEqual(third.data.resultTitle, '平局');
}

async function startReset() {
  const p = device(0);
  p.state = null;
  p.room.status = 'lobby';
  p.ui.screen = 'room';
  p.ui.lobbyMode = 'entertainment';
  R.cloudPullRoom = async () => ({ ok: true, room: clone(p.room), version: 7 });
  U.listOnlineUids = async () => ({ ok: false });
  for (const failure of [{ conflict: true }, { error: '超时' }, { rolledBack: true }]) {
    R.cloudStartGame = async () => failure;
    p.beginRoomGame(); await flush();
    assert.equal(p.ui.screen, 'room');
    assert.equal(p.state, null);
    assert.equal(p.room.status, 'lobby');
  }
  R.cloudStartGame = async () => ({ ok: true, version: 8, gameVersion: 1 });
  p.beginRoomGame();
  assert.equal(p.ui.screen, 'room');
  await flush();
  assert(p.data.buffPick.open);
  const db = connect(p);
  const guest = device(1);
  guest.adoptCloudState(clone(db.state), true);
  await Promise.all([p.onPickBuff(event({ id: 'rich' })), guest.onPickBuff(event({ id: 'goldrush' }))]);
  assert.equal(db.state.entertainment.buffs[0], 'rich');
  assert.equal(db.state.entertainment.buffs[1], 'goldrush');
  let calls = 0;
  R.cloudResetRoom = async (code, list, expected) => {
    assert.equal(expected, 8);
    return ++calls === 1 ? { ok: false, error: '超时' } : { ok: true, version: 9 };
  };
  p.state.resetVote = { id: 'v1', status: 'passed' };
  p.refresh(''); await flush();
  assert.equal(p.ui.screen, 'game');
  p.refresh(''); await flush();
  assert.equal(calls, 2);
  assert.equal(p.ui.screen, 'room');
  assert.equal(p._roomVersion, 9);
}

async function handoff() {
  const host = device(0), first = device(1), second = device(2);
  const db = connect(host);
  for (const guest of [first, second]) guest.adoptCloudState(clone(db.state), true);
  host.onQuitGame(); modal.success({ confirm: true });
  assert.equal(host.ui.screen, 'game', '确认写入之前不能退出');
  await flush();
  assert.equal(host.ui.screen, 'home');
  assert(db.state.players[0].isAI);
  first.pollCloud(false); second.pollCloud(false); await flush();
  assert(first._aiTimer && !second._aiTimer, '剩余玩家中只有一台设备执行机器人');
  timers.get(first._aiTimer)(); await flush();
  assert.equal(db.state.turnCount, 1);
  assert.equal(db.state.current, 1);
  second.pollCloud(false); await flush();
  second.onTurnTimeout();
  assert.equal(second.state.turnCount, 1);
  first.onTurnTimeout(); await flush();
  assert.equal(db.state.turnCount, 2);
  assert.equal(first.nextRoomSeats()[0].uid, 'p1');
  assert.equal(first.state.players[1].uid, 'p1', '局中不换位');
}

async function membership() {
  const p = device(1);
  p.ui.screen = 'room';
  p.state = null;
  p.room.status = 'lobby';
  const list = p.room.seats;
  assert(list[0].lastSeen > 0);
  list[0].lastSeen -= 40000;
  let changes = 0, reads = 0;
  R.cloudUpdateRoom = async (code, patch) => {
    changes++;
    assert.equal(patch.host_uid, 'p1');
    return { ok: true, version: 8 };
  };
  U.listOnlineUids = async (uids, windowMs) => {
    assert.equal(windowMs, R.HEARTBEAT_STALE_MS);
    return ++reads === 1 ? { ok: false, map: {} } : { ok: true, map: { p1: true, p2: true } };
  };
  p.reapSeatsIfNeeded(list, 7); await flush();
  assert.equal(changes, 0, '查询失败不能踢人');
  p.reapSeatsIfNeeded(list, 7); await flush();
  assert.equal(changes, 1);
  assert.equal(p.mySeat, 0);
  assert.equal(p.room.hostUid, 'p1');
  // 第一次 CAS 时有真人入席。重试必须检查最新占用，不能直接套用旧补丁。
  let occupied = false, attempts = 0;
  const database = {
    from() { return this; }, select() { return this; }, eq() { return this; },
    async maybeSingle() {
      const current = clone(seats);
      if (!occupied) current[1] = R.vacantSeat(current[1], 1);
      return { data: { status: 'lobby', seats: current, host_uid: 'host', version: occupied ? 8 : 7 } };
    },
    update() {
      attempts++; occupied = true;
      return { eq() { return this; }, select: async () => ({ data: [] }) };
    }
  };
  R.attachCloud({ database });
  const bot = await R.cloudSetSeat(room.code, 1, { isAI: true, uid: '' }, 'host');
  assert(bot.conflict);
  assert((await R.cloudSetSeat(room.code, 1, { ready: true }, 'p2')).conflict);
  assert.equal(attempts, 1);
}

async function interactions() {
  const p = device(0);
  const db = connect(p);
  p.onTapDeck(event({ lv: 0 }));
  p.runForcedTurn(); await flush();
  modal.success({ confirm: true });
  assert.equal(p.state.turnCount, 1);
  assert.equal(p.state.players[1].reserved.length, 0);
  assert.strictEqual(p.applyPlayerAction(take), false);
  assert.equal(db.version, 2);

  const q = device(0);
  const cloud = connect(q);
  q.onToggleAutoPlay();
  const timer = q._aiTimer;
  const delayed = timers.get(timer);
  q.onToggleAutoPlay();
  assert(!timers.has(timer));
  delayed(); await flush();
  assert.equal(cloud.state.turnCount, 0);
  assert(!cloud.state.players[0].autoPlay);

  const sp = device(2);
  sp.state = null; sp.ui.screen = 'home';
  Ent.enable(cloud.state);
  cloud.state.current = 1;
  cloud.state.players[1].reserved.push(cloud.state.decks[0].pop());
  const version = cloud.version;
  R.cloudSpectateRoom = async () => ({ ok: true, status: 'playing', state: clone(cloud.state),
    room: clone(room), gameVersion: version, roomVersion: 7 });
  await sp.enterSpectate(room.code);
  assert.equal(sp.mySeat, -1);
  assert(sp.data.spectating && !sp.data.isMyTurn && !sp.data.canAutoPlay && !sp.data.buffPick.open);
  sp.onTapCard(event({ lv: 0, index: 0 }));
  assert(!sp.data.detail.canAct);
  sp.onTapReservedCard(event({ index: 0 }));
  assert(!sp.data.detail.canAct);
  assert.strictEqual(sp.applyPlayerAction(take), false);
  sp.onTurnTimeout(); sp.pushCloudState(); sp.onQuitGame(); await flush();
  assert.equal(sp.ui.screen, 'home');
  assert.equal(cloud.version, version);
}

async function main() {
  await writes();
  await finish();
  await startReset();
  await handoff();
  await membership();
  await interactions();
  console.log('PASS  联机并发与回合边界');
}
main().catch(e => { console.error(e); process.exitCode = 1; });
