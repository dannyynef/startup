// The match ledger contains only server-confirmed online games, never robot results.
async function getOnlineLeaderboard(matches, userCollectionName) {
  const rows = await matches.aggregate([
    { $match: { result: { $in: ['red', 'yellow'] } } },
    { $project: { winner: { $cond: [{ $eq: ['$result', 'red'] }, '$red', '$yellow'] } } },
    { $group: { _id: '$winner', wins: { $sum: 1 } } },
    { $lookup: {
      from: userCollectionName,
      let: { playerId: { $convert: { input: '$_id', to: 'objectId', onError: null, onNull: null } } },
      pipeline: [
        { $match: { $expr: { $eq: ['$_id', '$$playerId'] } } },
        { $project: { _id: 0, displayName: 1 } },
      ],
      as: 'player',
    } },
    { $unwind: '$player' },
    { $sort: { wins: -1, _id: 1 } },
    { $limit: 20 },
  ]).toArray();
  let rank = 0;
  return rows.map((row, index) => {
    if (index === 0 || row.wins !== rows[index - 1].wins) rank = index + 1;
    return { rank, displayName: typeof row.player.displayName === 'string' && row.player.displayName.trim() ? row.player.displayName : 'Player', wins: row.wins };
  });
}

module.exports = { getOnlineLeaderboard };
