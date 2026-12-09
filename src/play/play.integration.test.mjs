import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';
import React from 'react';
import { transformWithOxc } from 'vite';
import { createBoard, placePiece, hasWon, isDraw } from '../../shared/gameRules.mjs';
import { createGameSocket } from './gameSocket.mjs';
import { chooseRobotColumn } from './robot.mjs';
import { GameRooms } from '../../service/gameRooms.mjs';
import { attachWebSocketServer } from '../../service/webSocketServer.js';
import { attachRoomMessages } from '../../service/roomMessages.js';

const serviceRequire = createRequire(new URL('../../service/package.json', import.meta.url));
const WebSocket = serviceRequire('ws');

// Real React components and WebSocket handlers; isolated identities/statistics, no Atlas.
test('React lobby, multiplayer games, rematches, retry, Profile, and robot mode work together', { timeout: 30000 }, async t => {
  const users = Object.fromEntries(['red', 'yellow'].map(id => [id, {
    _id: id, email: `${id}@example.com`, displayName: `${id} player`,
    stats: { wins: 0, losses: 0, draws: 0, currentWinStreak: 0 },
  }]));
  const backend = createServer((req, res) => {
    const id = req.headers.cookie?.match(/token=([^;]+)/)?.[1];
    if (req.url !== '/api/stats' || !users[id]) { res.writeHead(404).end(); return; }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(users[id].stats));
  });
  const wss = attachWebSocketServer(backend, { getUserByToken: async token => users[token] });
  const failedOnce = new Set(), saved = new Set();
  attachRoomMessages(wss, new GameRooms(), { saveResult: async match => {
    await new Promise(resolve => setTimeout(resolve, 20));
    if (!failedOnce.has(match.matchId)) {
      failedOnce.add(match.matchId);
      throw new Error('Simulated database outage');
    }
    if (saved.has(match.matchId)) return;
    saved.add(match.matchId);
    for (const color of ['red', 'yellow']) {
      const stats = users[match.players[color]].stats;
      if (match.result === 'draw') { stats.draws++; stats.currentWinStreak = 0; }
      else if (match.result === color) { stats.wins++; stats.currentWinStreak++; }
      else { stats.losses++; stats.currentWinStreak = 0; }
    }
  } });
  const roots = [], sockets = [];
  let dom;
  const keys = ['window', 'document', 'HTMLElement', 'HTMLInputElement', 'Event', 'MouseEvent', 'IS_REACT_ACT_ENVIRONMENT'];
  const descriptors = new Map(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  t.after(async () => {
    if (roots.length) React.act(() => roots.forEach(root => root.unmount()));
    for (const socket of sockets) socket.terminate();
    for (const socket of wss.clients) socket.terminate();
    await new Promise(resolve => backend.close(resolve));
    dom?.window.close();
    for (const [key, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  backend.listen(0, '127.0.0.1');
  await once(backend, 'listening');
  const host = `127.0.0.1:${backend.address().port}`;
  dom = new JSDOM('<!doctype html><div id="red"></div><div id="yellow"></div>', { url: `http://${host}/play` });
  for (const key of keys.slice(0, -1)) globalThis[key] = dom.window[key];
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const { createRoot } = await import('react-dom/client');

  // Compile JSX with the same transformer as Vite; inject only transport dependencies.
  async function component(file, name, dependencies) {
    const source = (await readFile(new URL(file, import.meta.url), 'utf8'))
      .replace(/^import .*;\n/gm, '').replace(`export function ${name}`, `function ${name}`);
    const compiled = await transformWithOxc(source, `${name}.jsx`, { jsx: { runtime: 'classic' } });
    return new Function(...Object.keys(dependencies), compiled.code + `\nreturn ${name};`)(...Object.values(dependencies));
  }
  let clientResultWrites = 0;
  async function mount(id) {
    const Play = await component('./play.jsx', 'Play', {
      React, createBoard, placePiece, hasWon, isDraw, chooseRobotColumn,
      recordResult: async () => { clientResultWrites++; },
      createGameSocket: options => createGameSocket({ ...options, location: { protocol: 'http:', host },
        WebSocketImpl: class extends WebSocket {
          constructor(url) {
            super(url, { headers: { Cookie: `token=${id}`, Origin: `http://${host}` } });
            this.on('error', () => {});
            this.on('message', data => {
              const message = JSON.parse(data.toString());
              if (message.type === 'room_state') this.lastRoom = message.room;
            });
            sockets.push(this);
          }
        },
      }),
    });
    const element = document.getElementById(id), root = createRoot(element);
    roots.push(root);
    React.act(() => root.render(React.createElement(Play, { user: users[id] })));
    return { root, element };
  }
  async function waitFor(check, message) {
    for (let i = 0; i < 400; i++) {
      if (check()) return;
      await React.act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
    }
    assert.fail(message);
  }
  function select(view, value) {
    React.act(() => {
      const select = view.element.querySelector('select');
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }
  function click(view, label) {
    const button = [...view.element.querySelectorAll('button')].find(button => button.textContent === label);
    assert.ok(button, `Button ${label} exists`);
    assert.equal(button.disabled, false, `Button ${label} is enabled`);
    React.act(() => button.dispatchEvent(new MouseEvent('click', { bubbles: true })));
  }
  function submitCode(view, code) {
    React.act(() => {
      const input = view.element.querySelector('input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, code);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    React.act(() => view.element.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  }
  const red = await mount('red'), yellow = await mount('yellow');
  const column = (view, col) => view.element.querySelector(`[aria-label="Choose column ${col + 1}"]`);
  const pieces = view => view.element.querySelectorAll('.board-slot-red,.board-slot-yellow').length;
  const board = view => [...view.element.querySelectorAll('[role="img"]')].map(cell => cell.getAttribute('aria-label'));
  select(red, 'friend'); select(yellow, 'friend');
  await waitFor(() => red.element.textContent.includes('Connected to multiplayer.') && yellow.element.textContent.includes('Connected to multiplayer.'), 'Both players connect');
  submitCode(yellow, 'ZZZZZZ');
  await waitFor(() => yellow.element.textContent.includes('does not exist'), 'Invalid room error appears');
  click(red, 'Create Room');
  await waitFor(() => red.element.querySelector('strong'), 'Room code received');
  await React.act(async () => { await new Promise(resolve => setTimeout(resolve, 1600)); });
  assert.ok(red.element.textContent.includes('Waiting for a friend to join...'));
  submitCode(yellow, red.element.querySelector('strong').textContent.toLowerCase());
  await waitFor(() => board(red).length === 42 && board(yellow).length === 42, 'Both boards appear');
  assert.deepEqual(board(red), board(yellow));
  assert.ok(red.element.textContent.includes('Your turn (Red)'));
  assert.ok(yellow.element.textContent.includes("red player's turn (Red)"));
  assert.equal(column(yellow, 0).disabled, true);

  async function move(view, col) {
    const count = pieces(red), button = column(view, col);
    assert.equal(button.disabled, false);
    React.act(() => button.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    assert.equal(pieces(view), count, 'Board waits for server state');
    await waitFor(() => pieces(red) === count + 1 && pieces(yellow) === count + 1, 'Both players receive move');
    assert.deepEqual(board(red), board(yellow));
  }
  async function finish(columns) {
    for (const [index, col] of columns.entries()) await move(index % 2 ? yellow : red, col);
    await waitFor(() => red.element.textContent.includes('Game result could not be saved.') && yellow.element.textContent.includes('Game result could not be saved.'), 'Both players see save failure');
    assert.ok([...red.element.querySelectorAll('button')].find(button => button.textContent === 'Request Rematch').disabled);
    click(red, 'Retry saving result');
    await waitFor(() => red.element.textContent.includes('Game result saved to both player profiles.') && yellow.element.textContent.includes('Game result saved to both player profiles.'), 'Retry saves both results');
  }
  await finish([0,6,1,6,2,5,3]);
  assert.ok(red.element.textContent.includes('You win!'));
  assert.ok(yellow.element.textContent.includes('You lose! red player wins.'));
  const firstMatchId = sockets[0].lastRoom.matchId;
  click(red, 'Request Rematch');
  await waitFor(() => yellow.element.textContent.includes('red player requested a rematch.'), 'Opponent gets rematch request');
  click(yellow, 'Decline Rematch');
  await waitFor(() => red.element.textContent.includes('Rematch declined.'), 'Decline is shown');
  assert.equal(pieces(red), 7);
  click(yellow, 'Request Rematch');
  await waitFor(() => red.element.textContent.includes('yellow player requested a rematch.'), 'Either player can request');
  click(red, 'Accept Rematch');
  await waitFor(() => pieces(red) === 0 && pieces(yellow) === 0, 'Both boards reset');
  assert.notEqual(sockets[0].lastRoom.matchId, firstMatchId);
  await React.act(async () => {
    sockets[0].send(JSON.stringify({ type: 'move', column: 0, matchId: firstMatchId }));
    await new Promise(resolve => setTimeout(resolve, 20));
  });
  await waitFor(() => red.element.textContent.includes('earlier match'), 'Stale move rejected');
  assert.equal(pieces(red), 0);
  await finish([6,0,6,1,5,2,5,3]);
  assert.ok(yellow.element.textContent.includes('You win!'));
  assert.ok(red.element.textContent.includes('You lose! yellow player wins.'));
  click(red, 'Request Rematch');
  await waitFor(() => yellow.element.textContent.includes('red player requested a rematch.'), 'Next rematch requested');
  click(yellow, 'Accept Rematch');
  await waitFor(() => pieces(red) === 0 && pieces(yellow) === 0, 'Third game reset');
  await finish([2,0,0,0,0,0,0,1,1,1,1,1,1,2,2,2,2,2,3,3,3,3,3,3,6,4,4,4,4,4,4,5,5,5,5,5,5,6,6,6,6,6]);
  assert.ok(red.element.textContent.includes('Draw!'));
  assert.ok(yellow.element.textContent.includes('Draw!'));
  assert.ok([...red.element.querySelectorAll('[aria-label^="Choose column"]')].every(button => button.disabled));
  assert.equal(clientResultWrites, 0, 'Multiplayer never calls robot result endpoint');
  assert.equal(saved.size, 3);

  click(red, 'Request Rematch');
  await waitFor(() => yellow.element.textContent.includes('red player requested a rematch.'), 'Pending request received');
  click(red, 'Leave Match');
  await waitFor(() => yellow.element.textContent.includes('Your opponent left the match.'), 'Departure cancels rematch');
  assert.ok(![...yellow.element.querySelectorAll('button')].some(button => button.textContent === 'Accept Rematch'));
  click(yellow, 'Leave Match');
  await waitFor(() => red.element.textContent.includes('Connected to multiplayer.') && yellow.element.textContent.includes('Connected to multiplayer.'), 'Both players reconnect to lobby');
  select(red, 'robot');
  const chooseDifficulty = value => React.act(() => {
    const select = red.element.querySelector('#robotDifficulty');
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  assert.equal(red.element.querySelector('#robotDifficulty').value, 'hard');
  chooseDifficulty('easy');
  click(red, 'Start Game');
  assert.ok(red.element.textContent.includes('Difficulty: Easy'));
  React.act(() => column(red, 0).dispatchEvent(new MouseEvent('click', { bubbles: true })));
  await waitFor(() => pieces(red) === 2, 'Robot responds independently');
  click(red, 'New Game');
  assert.equal(pieces(red), 0);

  assert.ok(red.element.textContent.includes('Difficulty: Easy'), 'New Game keeps the chosen difficulty');
  click(red, 'Leave Match');
  chooseDifficulty('medium');
  click(red, 'Start Game');
  assert.ok(red.element.textContent.includes('Difficulty: Medium'));
  for (let index = 0; index < 3; index++) {
    assert.equal(column(red,0).disabled,false);
    React.act(() => column(red,0).dispatchEvent(new MouseEvent('click',{bubbles:true})));
    await waitFor(() => red.element.querySelectorAll('.board-slot-yellow').length === index + 1, 'Medium robot responds');
  }
  assert.ok(red.element.querySelector('[aria-label="Row 3, column 1: yellow"]'), 'Medium blocks the vertical threat');
  click(red, 'Leave Match');
  chooseDifficulty('hard');
  click(red, 'Start Game');
  assert.ok(red.element.textContent.includes('Difficulty: Hard'));

  // Regression for the reported middle-column, then straight-right strategy.
  for (const [index, col] of [3,4,5,6].entries()) {
    if (red.element.textContent.includes('You lose!')) break;
    assert.equal(column(red,col).disabled,false);
    React.act(() => column(red,col).dispatchEvent(new MouseEvent('click',{bubbles:true})));
    assert.ok(!red.element.textContent.includes('You win!'));
    await waitFor(() => red.element.querySelectorAll('.board-slot-yellow').length === index + 1 ||
      red.element.textContent.includes('You lose!'), 'Robot responds to the middle-then-right sequence');
  }
  assert.ok(!red.element.textContent.includes('You win!'));

  const statistics = (await readFile(new URL('./statistics.js', import.meta.url), 'utf8')).replace(/export /g, '');
  for (const [id, view] of [['red', red], ['yellow', yellow]]) {
    const { getStats } = new Function('fetch', statistics + '\nreturn { getStats };')((url, options = {}) =>
      fetch(`http://${host}${url}`, { ...options, headers: { Cookie: `token=${id}` } }));
    const Profile = await component('../profile/profile.jsx', 'Profile', { React, getStats });
    React.act(() => view.root.render(React.createElement(Profile, { user: users[id], onUserChange: () => {} })));
    await waitFor(() => view.element.textContent.includes('Total games: 3'), 'Profile loads saved statistics');
    for (const label of ['Total wins: 1', 'Total losses: 1', 'Total draws: 1', 'Current win streak: 0']) assert.ok(view.element.textContent.includes(label));
  }
  await waitFor(() => sockets.every(socket => socket.readyState === WebSocket.CLOSED), 'Navigation closes old connections');
});
