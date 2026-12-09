const assert = require('node:assert/strict');
const { test } = require('node:test');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const path = require('node:path');
const { ObjectId } = require('mongodb');
const WebSocket = require('ws');
const DB = require('../database');

// Uses only these temporary accounts and match IDs, then removes them.
test('multiplayer results persist atomically, deduplicate retries, and survive restart', { timeout: 90000 }, async t => {
  const users = DB.db.collection('user');
  const matches = DB.db.collection('multiplayerMatch');
  const ids = [new ObjectId(), new ObjectId()];
  const tokens = [randomUUID(), randomUUID()];
  const matchIds = [];
  const sockets = [];
  let child, port;
  async function stopBackend() {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill('SIGTERM');
      await exited;
    }
  }
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    try {
      await stopBackend();
      await users.deleteMany({ _id: { $in: ids } });
      await matches.deleteMany({ _id: { $in: matchIds } });
    } finally { await DB.close(); }
  });
  await DB.connect();
  await users.insertMany(ids.map((_id, index) => ({
    _id, email: `multiplayer-test-${randomUUID()}@example.com`, token: tokens[index],
    displayName: `Test player ${index}`, joined: new Date().toISOString(),
    password: 'unused-test-account', stats: { wins: 0, losses: 0, draws: 0, currentWinStreak: 0 },
  })));
  async function startBackend() {
    child = spawn(process.execPath, [path.join(__dirname, '../index.js'), '0'], { stdio: ['ignore', 'pipe', 'pipe'] });
    port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Backend startup timed out')), 20000);
      let output = '';
      child.stdout.on('data', chunk => {
        output += chunk.toString();
        const match = output.match(/Listening on port (\d+)/);
        if (match) { clearTimeout(timer); resolve(Number(match[1])); }
      });
      child.once('error', () => { clearTimeout(timer); reject(new Error('Unable to start backend')); });
      child.once('exit', () => { clearTimeout(timer); reject(new Error('Backend exited before listening')); });
    });
  }
  async function stats(index) {
    const response = await fetch(`http://127.0.0.1:${port}/api/stats`, {
      headers: { Cookie: `token=${tokens[index]}` }, signal: AbortSignal.timeout(10000),
    });
    assert.equal(response.status, 200);
    return response.json();
  }
  await startBackend();
  async function connect(index) {
    const host = `127.0.0.1:${port}`;
    const socket = new WebSocket(`ws://${host}/ws`, { headers: { Cookie: `token=${tokens[index]}`, Origin: `http://${host}` } });
    sockets.push(socket);
    socket.on('error', () => {});
    const queue = [], waiters = [];
    socket.on('message', data => {
      const message = JSON.parse(data.toString());
      if (waiters.length) waiters.shift()(message);
      else queue.push(message);
    });
    await once(socket, 'open');
    return {
      send: message => socket.send(JSON.stringify(message)),
      next: () => queue.length ? Promise.resolve(queue.shift()) : new Promise(resolve => waiters.push(resolve)),
    };
  }
  const red = await connect(0), yellow = await connect(1);
  red.send({ type: 'create_room' });
  const waiting = await red.next();
  matchIds.push(waiting.room.matchId);
  yellow.send({ type: 'join_room', code: waiting.room.code });
  await Promise.all([red.next(), yellow.next()]);
  let final;
  for (const [index, column] of [0,6,1,6,2,5,3].entries()) {
    (index % 2 ? yellow : red).send({ type: 'move', column, matchId: waiting.room.matchId });
    const [a, b] = await Promise.all([red.next(), yellow.next()]);
    assert.equal(a.type, 'room_state');
    assert.deepEqual(a.room, b.room);
    final = a.room;
  }
  assert.equal(final.resultSaveStatus, 'saving');
  const [savedRed, savedYellow] = await Promise.all([red.next(), yellow.next()]);
  assert.equal(savedRed.room.resultSaveStatus, 'saved');
  assert.deepEqual(savedRed.room, savedYellow.room);
  let redStats = { wins: 1, losses: 0, draws: 0, currentWinStreak: 1 };
  let yellowStats = { wins: 0, losses: 1, draws: 0, currentWinStreak: 0 };
  assert.deepEqual(await stats(0), redStats);
  assert.deepEqual(await stats(1), yellowStats);
  const completed = { matchId: final.matchId, players: final.resultPlayers, result: final.result };
  await Promise.all(Array.from({ length: 5 }, () => DB.recordMultiplayerResult(completed)));
  assert.equal(await matches.countDocuments({ _id: final.matchId }), 1);
  assert.deepEqual(await stats(0), redStats);
  assert.deepEqual(await stats(1), yellowStats);
  await assert.rejects(DB.recordMultiplayerResult({ ...completed, result: 'yellow' }));

  const missingMatchId = randomUUID();
  matchIds.push(missingMatchId);
  await assert.rejects(DB.recordMultiplayerResult({
    matchId: missingMatchId, players: { red: ids[0].toString(), yellow: new ObjectId().toString() }, result: 'red',
  }));
  assert.equal(await matches.countDocuments({ _id: missingMatchId }), 0);
  assert.deepEqual(await stats(0), redStats, 'Missing opponent rolls back the winner update too');

  red.send({ type: 'request_rematch', matchId: final.matchId });
  const [requestedRed, requestedYellow] = await Promise.all([red.next(), yellow.next()]);
  assert.equal(requestedRed.room.rematch.status, 'pending');
  assert.deepEqual(requestedRed.room, requestedYellow.room);
  yellow.send({ type: 'respond_rematch', matchId: final.matchId, accept: true });
  const [rematchRed, rematchYellow] = await Promise.all([red.next(), yellow.next()]);
  assert.deepEqual(rematchRed.room, rematchYellow.room);
  const rematchId = rematchRed.room.matchId;
  matchIds.push(rematchId);
  assert.notEqual(rematchId, final.matchId);
  for (const [index, column] of [6,0,6,1,5,2,5,3].entries()) {
    (index % 2 ? yellow : red).send({ type: 'move', column, matchId: rematchId });
    const [a, b] = await Promise.all([red.next(), yellow.next()]);
    assert.deepEqual(a.room, b.room);
  }
  const [rematchSavedRed, rematchSavedYellow] = await Promise.all([red.next(), yellow.next()]);
  assert.equal(rematchSavedRed.room.resultSaveStatus, 'saved');
  assert.equal(rematchSavedRed.room.result, 'yellow');
  assert.deepEqual(rematchSavedRed.room, rematchSavedYellow.room);
  redStats = { wins: 1, losses: 1, draws: 0, currentWinStreak: 0 };
  yellowStats = { wins: 1, losses: 1, draws: 0, currentWinStreak: 1 };
  assert.deepEqual(await stats(0), redStats);
  assert.deepEqual(await stats(1), yellowStats);
  assert.equal(await matches.countDocuments({ _id: { $in: [final.matchId, rematchId] } }), 2);

  for (const socket of sockets) socket.terminate();
  await stopBackend();
  await startBackend();
  await DB.recordMultiplayerResult(completed);
  assert.deepEqual(await stats(0), redStats);
  assert.deepEqual(await stats(1), yellowStats);

  const drawId = randomUUID();
  matchIds.push(drawId);
  await DB.recordMultiplayerResult({ matchId: drawId, players: completed.players, result: 'draw' });
  assert.deepEqual(await stats(0), { ...redStats, draws: 1, currentWinStreak: 0 });
  assert.deepEqual(await stats(1), { ...yellowStats, draws: 1, currentWinStreak: 0 });
  const yellowWinId = randomUUID();
  matchIds.push(yellowWinId);
  const yellowWin = { matchId: yellowWinId, players: completed.players, result: 'yellow' };
  await Promise.all([DB.recordMultiplayerResult(yellowWin), DB.recordMultiplayerResult(yellowWin)]);
  assert.deepEqual(await stats(0), { wins: 1, losses: 2, draws: 1, currentWinStreak: 0 });
  assert.deepEqual(await stats(1), { wins: 2, losses: 1, draws: 1, currentWinStreak: 1 });
});
