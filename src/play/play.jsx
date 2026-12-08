import React from 'react';
import { createBoard, placePiece, hasWon, isDraw } from '../../shared/gameRules.mjs';
import { recordResult } from './statistics';
import { createGameSocket } from './gameSocket.mjs';
import './play.css';

export function Play({ user }) {
  const [board, setBoard] = React.useState(createBoard);
  const [currentPlayer, setCurrentPlayer] = React.useState('red');
  const [result, setResult] = React.useState(null);
  const [saveError, setSaveError] = React.useState('');
  const [savingResult, setSavingResult] = React.useState(false);
  const [mode, setMode] = React.useState('robot');
  const [robotStarted, setRobotStarted] = React.useState(false);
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
  const opponent = 'Robot';
  // Friend gameplay is connected to the server in the next implementation step.
  const canPlay = mode === 'robot' && robotStarted;

  React.useEffect(() => {
    if (mode !== 'friend') return;
    let active = true;
    const connection = createGameSocket({
      onStateChange: (state) => {
        if (!active) return;
        setConnectionState(state);
        if (state === 'closed') {
          setRequestPending(false);
          setRoomState(previous => previous === 'idle' ? 'idle' : 'disconnected');
        }
      },
      onRoomState: ({ room, color }) => {
        if (!active) return;
        setRoomCode(room.code);
        setPlayerColor(color);
        setFriendOpponent(room.players[color === 'red' ? 'yellow' : 'red']?.displayName || '');
        setRoomState(room.status === 'playing' ? 'ready' : room.status);
        setRequestPending(false);
        setRoomError('');
      },
      onError: (error) => {
        if (!active) return;
        setRoomError(error.message);
        setRequestPending(false);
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
    if (!result || resultRecorded.current) return;
    // A ref prevents the same finished game being counted again on a rerender.
    resultRecorded.current = true;
    setSavingResult(true);
    recordResult(result === 'draw' ? 'draw' : result === 'red' ? 'win' : 'loss')
      .catch((error) => setSaveError(`Game result could not be saved: ${error.message}`))
      .finally(() => setSavingResult(false));
  }, [result, user.email]);

  function resetGame() {
    resultRecorded.current = false;
    setSaveError('');
    setBoard(createBoard());
    setCurrentPlayer('red');
    setResult(null);
  }

  const dropPiece = React.useCallback((column) => {
    if (result || !canPlay) return;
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
  }, [board, currentPlayer, result, canPlay]);

  React.useEffect(() => {
    if (mode !== 'robot' || !canPlay || currentPlayer !== 'yellow' || result !== null) return;

    const availableColumns = board[0]
      .map((piece, column) => piece === null ? column : null)
      .filter((column) => column !== null);
    if (!availableColumns.length) return;

    const timer = setTimeout(() => {
      const column = availableColumns[Math.floor(Math.random() * availableColumns.length)];
      dropPiece(column);
    }, 500);

    // Cancel a pending move when resetting, leaving the page, or changing turns.
    return () => clearTimeout(timer);
  }, [board, currentPlayer, result, dropPiece, canPlay, mode]);

  return (
    <main className="container-sm text-center">
        <h1 className="h4 mb-1">Play Connect 4</h1>

        {!canPlay && <section className="card w-100 shadow-sm mb-2" aria-label="Match setup">
          <div className="card-body py-2">
            <label htmlFor="gameMode" className="form-label">Opponent</label>
            <select id="gameMode" className="form-select mb-2" value={mode}
              onChange={(event) => changeMode(event.target.value)}>
              <option value="robot">Robot</option>
              <option value="friend">Friend (online)</option>
            </select>
            {mode === 'robot' && !robotStarted && (
              <button type="button" className="btn btn-primary" onClick={() => {
                resetGame();
                setRobotStarted(true);
              }}>Start Game</button>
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

        {canPlay && <>
        <section className="card w-100 text-center shadow-sm">
            <div className="card-body py-2">
                <p className="mb-1">{user.displayName || user.email} (Red) vs {opponent} (Yellow)</p>
                <p className="mb-0" aria-live="polite">{result === 'draw'
                    ? 'Draw! The board is full.'
                    : result
                      ? result === 'red' ? 'You win!' : `You lose! ${opponent} wins.`
                      : !canPlay ? 'Create or join a friend room to play.'
                      : currentPlayer === 'red' ? 'Your turn (Red)' : `${opponent} is thinking...`}</p>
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
                                      if (canPlay && currentPlayer === 'red') dropPiece(column);
                                    }}
                                    disabled={!canPlay || result !== null || piece !== null || currentPlayer !== 'red'}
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
            <button type="button" className="btn btn-warning" disabled={!canPlay || savingResult} onClick={resetGame}>New Game</button>
            <button type="button" className="btn btn-outline-secondary ms-2" disabled={savingResult} onClick={() => changeMode(mode)}>Leave Match</button>
		</section>
        </>}
	</main>
  );
}
