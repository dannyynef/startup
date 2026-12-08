import test from 'node:test';
import assert from 'node:assert/strict';
import { createBoard, placePiece, hasWon, isDraw } from './gameRules.mjs';

test('new boards have independent rows and reset without retaining pieces', () => {
  const board = createBoard();
  assert.equal(board.length, 6);
  assert.ok(board.every(row => row.length === 7 && row.every(cell => cell === null)));
  board[5][0] = 'red';
  assert.equal(board[4][0], null);
  assert.equal(createBoard()[5][0], null);
});

test('pieces stack from the bottom without mutating the previous board', () => {
  const board = createBoard();
  const first = placePiece(board, 2, 'red');
  const second = placePiece(first.board, 2, 'yellow');
  assert.equal(first.row, 5);
  assert.equal(second.row, 4);
  assert.equal(second.board[5][2], 'red');
  assert.equal(second.board[4][2], 'yellow');
  assert.equal(board[5][2], null);
  assert.equal(first.board[4][2], null);
});

test('full columns and invalid columns or players are rejected', () => {
  let board = createBoard();
  for (let i = 0; i < 6; i++) board = placePiece(board, 0, i % 2 ? 'yellow' : 'red').board;
  assert.equal(placePiece(board, 0, 'red'), null);
  for (const column of [-1, 7, 1.5, '2', NaN, undefined]) {
    assert.equal(placePiece(board, column, 'red'), null);
  }
  assert.equal(placePiece(board, 1, 'blue'), null);
});

for (const [name, cells] of [
  ['horizontal', [[5,0],[5,1],[5,2],[5,3]]],
  ['vertical', [[5,0],[4,0],[3,0],[2,0]]],
  ['rising diagonal', [[5,0],[4,1],[3,2],[2,3]]],
  ['falling diagonal', [[2,0],[3,1],[4,2],[5,3]]],
]) {
  test(`${name} wins are detected from a middle piece`, () => {
    const board = createBoard();
    for (const [row, column] of cells) board[row][column] = 'red';
    assert.equal(hasWon(board, cells[1][0], cells[1][1], 'red'), true);
    board[cells[0][0]][cells[0][1]] = 'yellow';
    assert.equal(hasWon(board, cells[1][0], cells[1][1], 'red'), false);
  });
}

test('a full board without four in a row is a draw', () => {
  const board = Array.from({ length: 6 }, (_, row) =>
    Array.from({ length: 7 }, (_, col) => (Math.floor(col / 2) + row) % 2 ? 'yellow' : 'red'));
  assert.equal(isDraw(createBoard()), false);
  assert.equal(isDraw(board), true);
  for (let row = 0; row < 6; row++) {
    for (let col = 0; col < 7; col++) assert.equal(hasWon(board, row, col, board[row][col]), false);
  }
  board[5][0] = null;
  assert.equal(isDraw(board), false);
});
