import test from 'node:test';
import assert from 'node:assert/strict';
import { createBoard, placePiece, hasWon } from '../../shared/gameRules.mjs';
import { chooseRobotColumn } from './robot.mjs';

function stack(board, column, players) {
  for (const [index, player] of players.entries()) board[5 - index][column] = player;
}

function redCanWin(board) {
  return board[0].some((_, column) => {
    const move = placePiece(board, column, 'red');
    return move && hasWon(move.board, move.row, column, 'red');
  });
}

test('takes its own immediate win before blocking an opponent win', () => {
  const board = createBoard();
  stack(board,0,['yellow','yellow','yellow']);
  stack(board,1,['red','red','red']);
  stack(board,2,['red']);
  assert.equal(chooseRobotColumn(board,'hard',()=>0),0);
});

test('blocks an immediate vertical loss even when it is away from the center', () => {
  const board = createBoard();
  stack(board,0,['red','red','red']);
  stack(board,5,['yellow']);
  stack(board,6,['yellow','yellow']);
  assert.equal(chooseRobotColumn(board,'hard',()=>0),0);
});

test('blocks an immediate horizontal loss', () => {
  const board = createBoard();
  for(const col of [0,1,2])board[5][col]='red';
  stack(board,5,['yellow']);
  stack(board,6,['yellow','yellow']);
  assert.equal(chooseRobotColumn(board,'hard',()=>0),3);
});

test('recognizes a diagonal threat with supporting pieces below it', () => {
  const board = createBoard();
  stack(board,0,['red']);
  stack(board,1,['yellow','red']);
  stack(board,2,['yellow','yellow','red']);
  stack(board,3,['red','yellow','red']);
  assert.equal(chooseRobotColumn(board,'hard',()=>0),3);
});

test('avoids a center move that would support an immediate opponent win', () => {
  const board = createBoard();
  stack(board,0,['yellow','red']);
  stack(board,1,['red','red']);
  stack(board,2,['yellow','red']);
  assert.equal(redCanWin(board),false);
  assert.equal(redCanWin(placePiece(board,3,'yellow').board),true);
  const chosen = chooseRobotColumn(board,'hard',()=>0);
  assert.notEqual(chosen,3);
  assert.equal(redCanWin(placePiece(board,chosen,'yellow').board),false);
});

test('prefers the center on a quiet board', () => {
  assert.equal(chooseRobotColumn(createBoard(),'hard',()=>0),3);
});

test('uses randomness only between equally good columns', () => {
  const board = createBoard();
  stack(board,3,['red','yellow','red','yellow','red','yellow']);
  assert.equal(chooseRobotColumn(board,'hard',()=>0),2);
  assert.equal(chooseRobotColumn(board,'hard',()=>0.99),4);
});

test('still blocks a threat when two immediate losses cannot both be prevented', () => {
  const board = createBoard();
  stack(board,0,['red','red','red']);
  stack(board,6,['red','red','red']);
  assert.ok([0,6].includes(chooseRobotColumn(board,'hard',()=>0)));
});

test('never changes the input board while considering possible moves', () => {
  const board = createBoard();
  stack(board,2,['red','yellow']);
  const original = structuredClone(board);
  chooseRobotColumn(board,'hard',()=>0);
  assert.deepEqual(board,original);
});

test('handles a single remaining column and a full board', () => {
  const board = Array.from({length:6},(_,row)=>Array.from({length:7},(_,col)=>(Math.floor(col/2)+row)%2?'yellow':'red'));
  assert.equal(chooseRobotColumn(board),null);
  board[0][6]=null;
  assert.equal(chooseRobotColumn(board),6);
});


for (const random of [() => 0, () => 0.99]) {
  test(`prevents the middle-then-right double threat with tie choice ${random()}`, () => {
    let board = createBoard();
    for (const column of [3,4,5,6]) {
      const human = placePiece(board,column,'red');
      assert.ok(human);
      board = human.board;
      assert.equal(hasWon(board,human.row,column,'red'),false);
      const robotColumn = chooseRobotColumn(board,'hard',random);
      if (robotColumn === null) break;
      const robot = placePiece(board,robotColumn,'yellow');
      board = robot.board;
      if (hasWon(board,robot.row,robotColumn,'yellow')) break;
      assert.equal(redCanWin(board),false,'Robot blocks the remaining immediate threat');
    }
  });
}

test('Easy chooses random legal moves instead of forcing tactical priorities', () => {
  const board=createBoard();
  stack(board,0,['yellow','yellow','yellow']);
  stack(board,1,['red','red','red']);
  assert.equal(chooseRobotColumn(board,'easy',()=>0.99),6);
});

test('Easy never chooses a full column', () => {
  const board=createBoard();
  stack(board,3,['red','yellow','red','yellow','red','yellow']);
  for(const value of [0,0.25,0.5,0.75,0.99]) {
    const col=chooseRobotColumn(board,'easy',()=>value);
    assert.notEqual(col,3);
    assert.ok(placePiece(board,col,'yellow'));
  }
});

test('Medium takes an immediate winning move', () => {
  const board=createBoard();
  stack(board,0,['yellow','yellow','yellow']);
  stack(board,1,['red','red','red']);
  assert.equal(chooseRobotColumn(board,'medium',()=>0.99),0);
});

test('Medium blocks immediate losses', () => {
  const board=createBoard();
  stack(board,0,['red','red','red']);
  assert.equal(chooseRobotColumn(board,'medium',()=>0.99),0);
});

test('Hard looks ahead to prevent a fork that Medium does not anticipate', () => {
  const board=createBoard();
  stack(board,3,['red','yellow']);
  stack(board,4,['red']);
  assert.equal(chooseRobotColumn(board,'medium',()=>0),3);
  assert.notEqual(chooseRobotColumn(board,'hard',()=>0),3);
});

test('all difficulties return null for a full board and reject unknown levels', () => {
  const board=Array.from({length:6},()=>Array(7).fill('red'));
  for(const difficulty of ['easy','medium','hard']) assert.equal(chooseRobotColumn(board,difficulty),null);
  assert.throws(()=>chooseRobotColumn(createBoard(),'unknown'),/Unknown robot difficulty/);
});
