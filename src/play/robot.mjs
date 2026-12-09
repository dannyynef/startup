import { placePiece, hasWon } from '../../shared/gameRules.mjs';

function winningColumns(board, player) {
  return board[0].flatMap((_, column) => {
    const move = placePiece(board, column, player);
    return move && hasWon(move.board, move.row, column, player) ? [column] : [];
  });
}

function forkReplies(board) {
  return board[0].filter((_, column) => {
    const reply = placePiece(board, column, 'red');
    if (!reply) return false;
    // A fork matters only if Yellow cannot win immediately in response.
    return winningColumns(reply.board, 'red').length > 1 &&
      winningColumns(reply.board, 'yellow').length === 0;
  }).length;
}

// Finish a win, stop an immediate loss, avoid opponent forks, then favor the center.
export function chooseRobotColumn(board, difficulty = 'hard', random = Math.random) {
  if (!['easy', 'medium', 'hard'].includes(difficulty)) throw new Error('Unknown robot difficulty.');
  const moves = board[0].flatMap((_, column) => {
    const move = placePiece(board, column, 'yellow');
    return move ? [{ ...move, column }] : [];
  });
  if (!moves.length) return null;
  if (difficulty === 'easy') return moves[Math.floor(random() * moves.length)].column;

  let candidates = moves.filter(move => hasWon(move.board, move.row, move.column, 'yellow'));
  if (!candidates.length) {
    const threats = winningColumns(board, 'red');
    const evaluated = moves.map(move => ({ ...move, replyWins: winningColumns(move.board, 'red').length }));
    const safe = evaluated.filter(move => move.replyWins === 0);
    const blocks = evaluated.filter(move => threats.includes(move.column));
    candidates = safe.length ? safe : blocks.length ? blocks : evaluated;
    // If a loss is unavoidable, block as many immediate threats as possible.
    const fewestThreats = Math.min(...candidates.map(move => move.replyWins));
    candidates = candidates.filter(move => move.replyWins === fewestThreats);
    if (difficulty === 'hard') {
      // Look ahead one opponent move to avoid two winning openings at once.
      candidates = candidates.map(move => ({ ...move, forks: forkReplies(move.board) }));
      const fewestForks = Math.min(...candidates.map(move => move.forks));
      candidates = candidates.filter(move => move.forks === fewestForks);
    }
  }

  const center = (board[0].length - 1) / 2;
  const nearest = Math.min(...candidates.map(move => Math.abs(move.column - center)));
  const best = candidates.filter(move => Math.abs(move.column - center) === nearest);
  return best[Math.floor(random() * best.length)].column;
}
