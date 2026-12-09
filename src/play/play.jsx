import React from 'react';
import { createBoard, placePiece, hasWon, isDraw } from '../../shared/gameRules.mjs';
import { recordResult } from './statistics';
import { createGameSocket } from './gameSocket.mjs';
import { chooseRobotColumn } from './robot.mjs';
import './play.css';

export function Play({ user }) {
  const [board, setBoard] = React.useState(createBoard);
  const [currentPlayer, setCurrentPlayer] = React.useState('red');
  const [result, setResult] = React.useState(null);
  const [saveError, setSaveError] = React.useState('');
  const [savingResult, setSavingResult] = React.useState(false);
  const [mode, setMode] = React.useState('robot');
  const [robotStarted, setRobotStarted] = React.useState(false);
  const [robotDifficulty, setRobotDifficulty] = React.useState('hard');
  const [roomCode, setRoomCode] = React.useState('');
  const [joinCode, setJoinCode] = React.useState('');
  const [roomState, setRoomState] = React.useState('idle');
  const [roomError, setRoomError] = React.useState('');
  const [connectionState, setConnectionState] = React.useState('closed');
  const [connectionVersion, setConnectionVersion] = React.useState(0);
  const [requestPending, setRequestPending] = React.useState(false);
  const [friendOpponent, setFriendOpponent] = React.useState('');
  const [playerColor, setPlayerColor] = React.useState(null);
  const roomConnection = React.useRef(null);
  const [friendMatchStarted, setFriendMatchStarted] = React.useState(false);
  const [movePending, setMovePending] = React.useState(false);
  const [resultSaveStatus, setResultSaveStatus] = React.useState('not_started');
  const movePendingRef = React.useRef(false);
  const [matchId, setMatchId] = React.useState(null);
  const [rematch, setRematch] = React.useState(null);
  const [rematchPending, setRematchPending] = React.useState(false);
  const rematchPendingRef = React.useRef(false);
  const opponent = mode === 'robot' ? 'Robot' : friendOpponent || 'Friend';
  const yourColor = mode === 'robot' ? 'red' : playerColor;
  const yourColorName = yourColor === 'red' ? 'Red' : 'Yellow';
  const opponentColorName = yourColor === 'red' ? 'Yellow' : 'Red';
  const showBoard = mode === 'robot' ? robotStarted : friendMatchStarted;
  const canPlay = mode === 'robot' ? robotStarted
    : friendMatchStarted && roomState === 'ready' && connectionState === 'open';
  const isYourTurn = currentPlayer === yourColor;

  React.useEffect(() => {
    if (mode !== 'friend') return;
    let active = true;
    const connection = createGameSocket({
      onStateChange: (state) => {
        if (!active) return;
        setConnectionState(state);
        if (state === 'closed') {
          setRequestPending(false);
          setRematch(null);
          rematchPendingRef.current = false;
          setRematchPending(false);
          movePendingRef.current = false;
          setMovePending(false);
          setRoomState(previous => previous === 'idle' ? 'idle' : 'disconnected');
        }
      },
      onRoomState: ({ room, color }) => {
        if (!active) return;
        setRoomCode(room.code);
        setPlayerColor(color);
        setFriendOpponent(previous => room.players[color === 'red' ? 'yellow' : 'red']?.displayName || previous);
        setRoomState(room.status === 'playing' ? 'ready' : room.status);
        setBoard(room.board);
        setCurrentPlayer(room.currentPlayer);
        setResult(room.result);
        setMatchId(room.matchId);
        setRematch(room.rematch);
        rematchPendingRef.current = false;
        setRematchPending(false);
        setResultSaveStatus(room.resultSaveStatus || 'not_started');
        if (room.status === 'playing' || room.status === 'finished') setFriendMatchStarted(true);
        movePendingRef.current = false;
        setMovePending(false);
        setRequestPending(false);
        setRoomError('');
      },
      onError: (error) => {
        if (!active) return;
        setRoomError(error.message);
        rematchPendingRef.current = false;
        setRematchPending(false);
        setRequestPending(false);
        movePendingRef.current = false;
        setMovePending(false);
      },
    });
    roomConnection.current = connection;
    connection.connect();
    return () => {
      active = false;
      roomConnection.current = null;
      connection.disconnect();
    };
  }, [mode, user.email, connectionVersion]);

  function changeMode(nextMode) {
    resetGame();
    setRobotStarted(false);
    setMode(nextMode);
    setRoomCode('');
    setJoinCode('');
    setRoomState('idle');
    setRoomError('');
    setFriendOpponent('');
    setPlayerColor(null);
    setMatchId(null);
    setRematch(null);
    rematchPendingRef.current = false;
    setRematchPending(false);
    setFriendMatchStarted(false);
    setResultSaveStatus('not_started');
    movePendingRef.current = false;
    setMovePending(false);
    setRequestPending(false);
    setConnectionState('closed');
    setConnectionVersion(version => version + 1);
  }

  function requestRoom(type, code) {
    if (requestPending) return;
    setRoomError('');
    const connection = roomConnection.current;
    if (connection?.state !== 'open') {
      setRoomError('Wait for the multiplayer connection before trying again.');
      return;
    }
    setRequestPending(true);
    const sent = type === 'create' ? connection.createRoom() : connection.joinRoom(code);
    if (!sent) setRequestPending(false);
  }

  function handleRematch(action, accept) {
    const connection = roomConnection.current;
    if (rematchPendingRef.current || connection?.state !== 'open') return;
    setRoomError('');
    rematchPendingRef.current = true;
    setRematchPending(true);
    const sent = action === 'request' ? connection.requestRematch(matchId) : connection.respondRematch(matchId, accept);
    if (!sent) {
      rematchPendingRef.current = false;
      setRematchPending(false);
    }
  }

  function joinRoom(event) {
    event.preventDefault();
    const code = joinCode.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) {
      setRoomError('Enter a six-character room code using letters and numbers.');
      return;
    }
    requestRoom('join', code);
  }

  const resultRecorded = React.useRef(false);

  React.useEffect(() => {
    if (mode !== 'robot' || !result || resultRecorded.current) return;
    // A ref prevents the same finished game being counted again on a rerender.
    resultRecorded.current = true;
    setSavingResult(true);
    recordResult(result === 'draw' ? 'draw' : result === 'red' ? 'win' : 'loss')
      .catch((error) => setSaveError(`Game result could not be saved: ${error.message}`))
      .finally(() => setSavingResult(false));
  }, [mode, result, user.email]);

  function resetGame() {
    resultRecorded.current = false;
    setSaveError('');
    setBoard(createBoard());
    setCurrentPlayer('red');
    setResult(null);
  }

  const dropPiece = React.useCallback((column) => {
    if (result || !canPlay) return;
    if (mode === 'friend') {
      if (currentPlayer !== playerColor || movePendingRef.current) return;
      const connection = roomConnection.current;
      if (connection?.state !== 'open') return;
      setRoomError('');
      movePendingRef.current = true;
      setMovePending(true);
      if (!connection.makeMove(column, matchId)) {
        movePendingRef.current = false;
        setMovePending(false);
      }
      // Both browsers wait for the authoritative board returned by the server.
      return;
    }
    const move = placePiece(board, column, currentPlayer);
    if (!move) return;
    const { board: nextBoard, row } = move;
    setBoard(nextBoard);
    if (hasWon(nextBoard, row, column, currentPlayer)) {
      setResult(currentPlayer);
    } else if (isDraw(nextBoard)) {
      setResult('draw');
    } else {
      setCurrentPlayer(currentPlayer === 'red' ? 'yellow' : 'red');
    }
  }, [board, currentPlayer, result, canPlay, mode, playerColor, matchId]);

  React.useEffect(() => {
    if (mode !== 'robot' || !canPlay || currentPlayer !== 'yellow' || result !== null) return;

    const timer = setTimeout(() => {
      const column = chooseRobotColumn(board, robotDifficulty);
      if (column !== null) dropPiece(column);
    }, 500);

    // Cancel a pending move when resetting, leaving the page, or changing turns.
    return () => clearTimeout(timer);
  }, [board, currentPlayer, result, dropPiece, canPlay, mode, robotDifficulty]);

  return (
    <main className="container-sm text-center">
        <h1 className="h4 mb-1">Play Connect 4</h1>

        {!showBoard && <section className="card w-100 shadow-sm mb-2" aria-label="Match setup">
          <div className="card-body py-2">
            <label htmlFor="gameMode" className="form-label">Opponent</label>
            <select id="gameMode" className="form-select mb-2" value={mode}
              onChange={(event) => changeMode(event.target.value)}>
              <option value="robot">Robot</option>
              <option value="friend">Friend (online)</option>
            </select>
            {mode === 'robot' && !robotStarted && (
              <>
                <label htmlFor="robotDifficulty" className="form-label">Difficulty</label>
                <select id="robotDifficulty" className="form-select mb-2" value={robotDifficulty}
                  onChange={(event) => setRobotDifficulty(event.target.value)} aria-describedby="robot-difficulty-help">
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
                <p id="robot-difficulty-help" className="small text-secondary">
                  {robotDifficulty === 'easy' ? 'A relaxed game with random moves.'
                    : robotDifficulty === 'medium' ? 'Looks for wins and blocks your immediate threats.'
                    : 'Looks for wins, blocks threats, and anticipates double threats.'}
                </p>
                <button type="button" className="btn btn-primary" onClick={() => {
                  resetGame();
                  setRobotStarted(true);
                }}>Start Game</button>
              </>
            )}
            {mode === 'friend' && (
              <>
                <p className="small">Create a room and share its code, or join a friend's room.</p>
                <p role="status">{connectionState === 'open' ? 'Connected to multiplayer.'
                  : connectionState === 'connecting' ? 'Connecting to multiplayer...'
                  : 'Disconnected from multiplayer.'}</p>
                {connectionState === 'closed' && (
                  <button type="button" className="btn btn-outline-primary btn-sm mb-2"
                    onClick={() => changeMode('friend')}>Reconnect</button>
                )}
                {roomState === 'idle' ? (
                  <>
                    <button type="button" className="btn btn-primary mb-2"
                      disabled={connectionState !== 'open' || requestPending}
                      onClick={() => requestRoom('create')}>Create Room</button>
                    <form onSubmit={joinRoom}>
                      <label htmlFor="roomCode" className="form-label">Room code</label>
                      <div className="d-flex gap-2">
                        <input id="roomCode" className="form-control" value={joinCode} maxLength={6}
                          onChange={(event) => setJoinCode(event.target.value.toUpperCase())} placeholder="ABC123" required
                          disabled={connectionState !== 'open' || requestPending} />
                        <button type="submit" className="btn btn-primary"
                          disabled={connectionState !== 'open' || requestPending}>Join Room</button>
                      </div>
                    </form>
                  </>
                ) : (
                  <>
                    <p className="mb-1">Room: <strong>{roomCode}</strong></p>
                    <p role="status">{roomState === 'waiting' ? 'Waiting for a friend to join...'
                      : roomState === 'ready' ? `${friendOpponent} joined. Match ready!`
                      : 'Your opponent or connection has disconnected. Leave this room to start again.'}</p>
                    <p className="small">You are {playerColor === 'red' ? 'Red' : 'Yellow'}.</p>
                    <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => changeMode('friend')}>Leave Room</button>
                  </>
                )}
                {requestPending && <p role="status">Waiting for the room response...</p>}
                {roomError && <p className="text-danger" role="alert">{roomError}</p>}
              </>
            )}
          </div>
        </section>}

        {showBoard && <>
        <section className="card w-100 text-center shadow-sm">
            <div className="card-body py-2">
                <p className="mb-1">{user.displayName || user.email} ({yourColorName}) vs {opponent} ({opponentColorName})</p>
                {mode === 'friend' && <p className="small mb-1">Room: <strong>{roomCode}</strong></p>}
                {mode === 'robot' && <p className="small mb-1">Difficulty: {robotDifficulty[0].toUpperCase() + robotDifficulty.slice(1)}</p>}
                <p className="mb-0" aria-live="polite">{result === 'draw'
                    ? 'Draw! The board is full.'
                    : result
                      ? result === yourColor ? 'You win!' : `You lose! ${opponent} wins.`
                      : !canPlay ? connectionState !== 'open'
                        ? 'Disconnected from multiplayer. Leave the match to reconnect.'
                        : 'Your opponent has disconnected. Leave the match to start again.'
                      : movePending ? 'Sending your move...'
                      : isYourTurn ? `Your turn (${yourColorName})`
                      : mode === 'robot' ? `${opponent} is thinking...`
                      : `${opponent}'s turn (${opponentColorName})`}</p>
                {mode === 'friend' && roomError && <p className="text-danger mb-0" role="alert">{roomError}</p>}
                {mode === 'friend' && result && resultSaveStatus === 'saving' && <p role="status">Saving game result...</p>}
                {mode === 'friend' && result && resultSaveStatus === 'saved' && <p role="status">Game result saved to both player profiles.</p>}
                {mode === 'friend' && result && resultSaveStatus === 'failed' && <div>
                  <p className="text-danger mb-1" role="alert">Game result could not be saved. Please retry before leaving the match.</p>
                  <button type="button" className="btn btn-outline-primary btn-sm"
                    disabled={connectionState !== 'open'} onClick={() => roomConnection.current?.retryResultSave()}>Retry saving result</button>
                </div>}
                {mode === 'friend' && result && roomState === 'disconnected' && <p role="status">
                  {connectionState === 'open' ? 'Your opponent left the match.' : 'Disconnected from multiplayer.'}
                </p>}
                {mode === 'friend' && result && roomState === 'finished' && connectionState === 'open' && <div className="mt-2">
                  {rematch?.status === 'pending' ? rematch.requestedBy === playerColor ? (
                    <p role="status">Waiting for {opponent} to accept your rematch.</p>
                  ) : (
                    <>
                      <p role="status">{opponent} requested a rematch.</p>
                      <button type="button" className="btn btn-primary btn-sm me-2" disabled={rematchPending}
                        onClick={() => handleRematch('respond', true)}>Accept Rematch</button>
                      <button type="button" className="btn btn-outline-secondary btn-sm" disabled={rematchPending}
                        onClick={() => handleRematch('respond', false)}>Decline Rematch</button>
                    </>
                  ) : (
                    <>
                      {rematch?.status === 'declined' && <p role="status">Rematch declined.</p>}
                      <button type="button" className="btn btn-primary btn-sm"
                        disabled={resultSaveStatus !== 'saved' || rematchPending}
                        onClick={() => handleRematch('request')}>Request Rematch</button>
                    </>
                  )}
                </div>}
                {savingResult && <p role="status">Saving game result...</p>}
                {saveError && <p className="text-danger mb-0" role="alert">{saveError}</p>}
            </div>
		</section>

		<section className="game-board-section text-center">
            <p className="small mb-1">Click the column where you want to place your next piece</p>
            <table className="connect-four-board">
                <caption className="visually-hidden">Connect Four board, six rows by seven columns</caption>
                <tbody>
                    {board.map((row, rowIndex) => (
                        <tr key={rowIndex}>
                            {row.map((piece, columnIndex) => (
                                <td key={columnIndex}>
                                    <span
                                        className={`board-slot${piece ? ` board-slot-${piece}` : ''}`}
                                        role="img"
                                        aria-label={`Row ${rowIndex + 1}, column ${columnIndex + 1}: ${piece || 'empty'}`}
                                    />
                                </td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
            <table className="connect-four-board bg-transparent shadow-none my-1" aria-label="Choose a column">
                <caption className="visually-hidden">Buttons for choosing a Connect Four column</caption>
                <tbody>
                    <tr>
                        {board[0].map((piece, column) => (
                            <td key={column}>
                                <button
                                    type="button"
                                    className="btn btn-outline-primary btn-sm w-100 px-0"
                                    aria-label={`Choose column ${column + 1}`}
                                    onClick={() => {
                                      if (canPlay && isYourTurn) dropPiece(column);
                                    }}
                                    disabled={!canPlay || result !== null || piece !== null || !isYourTurn || movePending}
                                >
                                    &#8593;
                                </button>
                            </td>
                        ))}
                    </tr>
                </tbody>
            </table>
		</section>
        <section className="text-center py-1">
            {mode === 'robot' && <button type="button" className="btn btn-warning" disabled={!canPlay || savingResult} onClick={resetGame}>New Game</button>}
            <button type="button" className="btn btn-outline-secondary ms-2" disabled={savingResult} onClick={() => changeMode(mode)}>Leave Match</button>
		</section>
        </>}
	</main>
  );
}
