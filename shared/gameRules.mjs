export function createBoard() {
  return Array.from({ length: 6 }, () => Array(7).fill(null));
}

// Return the new board and landing position, or null for an invalid move.
export function placePiece(board, column, player) {
  if (!Number.isInteger(column) || column < 0 || column >= board[0].length ||
      !['red', 'yellow'].includes(player)) return null;

  let row = board.length - 1;
  while (row >= 0 && board[row][column] !== null) row--;
  if (row < 0) return null;

  const nextBoard = board.map((cells) => [...cells]);
  nextBoard[row][column] = player;
  return { board: nextBoard, row, column };
}

// Count matching pieces on both sides of the last move in each direction.
export function hasWon(board, row, column, player) {
  return [[0, 1], [1, 0], [1, 1], [1, -1]].some(([rowStep, columnStep]) => {
    let count = 1;
    for (const direction of [-1, 1]) {
      let nextRow = row + rowStep * direction;
      let nextColumn = column + columnStep * direction;
      while (
        nextRow >= 0 && nextRow < board.length &&
        nextColumn >= 0 && nextColumn < board[0].length &&
        board[nextRow][nextColumn] === player
      ) {
        count++;
        nextRow += rowStep * direction;
        nextColumn += columnStep * direction;
      }
    }
    return count >= 4;
  });
}

// Call after checking for a win: a winning final move is not a draw.
export function isDraw(board) {
  return board.every((row) => row.every((piece) => piece !== null));
}
