import React from 'react';

export function Leaderboard() {
  const [entries, setEntries] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState('');
  const [refresh, setRefresh] = React.useState(0);

  React.useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    async function load() {
      try {
        const response = await fetch('/api/leaderboard', { signal: controller.signal, cache: 'no-store' });
        const data = await response.json();
        if (!response.ok) throw new Error('Unable to load the online leaderboard. Please try again.');
        if (!Array.isArray(data) || !data.every(entry =>
          Number.isInteger(entry.rank) && entry.rank > 0 &&
          Number.isInteger(entry.wins) && entry.wins > 0 && typeof entry.displayName === 'string')) {
          throw new Error('Unable to load the online leaderboard. Please try again.');
        }
        if (!controller.signal.aborted) setEntries(data);
      } catch {
        if (!controller.signal.aborted) setError('Unable to load the online leaderboard. Please try again.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [refresh]);

  return (
    <main className="container py-4">
      <section className="w-100 mx-auto text-start" style={{ maxWidth: '48rem' }} aria-labelledby="leaderboard-heading">
        <div className="d-flex justify-content-between align-items-start gap-3 mb-3">
          <div>
            <p className="text-uppercase text-secondary small fw-semibold mb-1">Online matches</p>
            <h1 id="leaderboard-heading" className="h3 mb-2">Leaderboard</h1>
            <p className="text-secondary mb-0">The top 20 players by online wins.</p>
          </div>
          <button type="button" className="btn btn-outline-primary btn-sm flex-shrink-0"
            disabled={loading} onClick={() => setRefresh(value => value + 1)}>Refresh</button>
        </div>

        <div className="card shadow-sm w-100">
          <div className="card-body p-3 p-sm-4" aria-live="polite" aria-busy={loading}>
            {loading ? <p className="mb-0" role="status">Loading online leaderboard...</p>
              : error ? <div>
                <p className="text-danger" role="alert">{error}</p>
                <button type="button" className="btn btn-primary btn-sm"
                  onClick={() => setRefresh(value => value + 1)}>Try Again</button>
              </div>
              : entries.length === 0 ? <div className="text-center py-4">
                <h2 className="h5">No online wins yet</h2>
                <p className="text-secondary mb-0">Win an online match to join the leaderboard.</p>
              </div>
              : <>
                <div className="bg-warning-subtle border border-warning-subtle rounded p-3 mb-3">
                  <p className="small text-uppercase fw-semibold mb-1">{entries.filter(entry => entry.rank === 1).length > 1 ? 'Tied for the lead' : 'Leading the board'}</p>
                  <h2 className="h5 mb-1 text-break">{entries.filter(entry => entry.rank === 1).map(entry => entry.displayName).join(', ')}</h2>
                  <p className="mb-0">{entries[0].wins} online {entries[0].wins === 1 ? 'win' : 'wins'}</p>
                </div>
                <div className="table-responsive">
                  <table className="table align-middle mb-0">
                    <caption className="visually-hidden">Players ranked by completed online match wins. Equal win totals share a rank.</caption>
                    <thead><tr><th scope="col">Rank</th><th scope="col">Player</th><th scope="col" className="text-end">Online wins</th></tr></thead>
                    <tbody>{entries.map((entry, index) => <tr key={`${entry.rank}-${index}`}>
                      <th scope="row" className={entry.rank === 1 ? 'text-primary' : ''}>#{entry.rank}</th>
                      <td style={{ overflowWrap: 'anywhere' }}>{entry.displayName}</td>
                      <td className="text-end fw-semibold">{entry.wins}</td>
                    </tr>)}</tbody>
                  </table>
                </div>
              </>}
          </div>
        </div>
      </section>
    </main>
  );
}
