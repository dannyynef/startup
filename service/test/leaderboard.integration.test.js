const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { ObjectId } = require('mongodb');
const DB = require('../database');
const { getOnlineLeaderboard } = require('../leaderboard');

test('leaderboard counts online wins only, ranks ties, caps results, and excludes private fields', { timeout: 30000 }, async t => {
  const suffix = randomUUID().replaceAll('-', '');
  const users = DB.db.collection(`leaderboard_test_users_${suffix}`);
  const matches = DB.db.collection(`leaderboard_test_matches_${suffix}`);
  t.after(async () => {
    try {
      for (const collection of [matches, users]) {
        try { await collection.drop(); } catch (error) { if (error.code !== 26) throw error; }
      }
    } finally { await DB.close(); }
  });
  await DB.connect();
  assert.deepEqual(await getOnlineLeaderboard(matches, users.collectionName), []);
  const [a,b,c,robotOnly,deleted] = Array.from({ length: 5 }, () => new ObjectId());
  await users.insertMany([
    { _id:a, displayName:'Alex', email:'private-a@example.com', token:'secret-token', password:'secret-hash', stats:{wins:100} },
    { _id:b, displayName:'Blair', stats:{wins:500} },
    { _id:c, displayName:'Casey', stats:{wins:2} },
    { _id:robotOnly, displayName:'Robot Only', stats:{wins:1000} },
  ]);
  const win = id => ({ _id:randomUUID(), red:id.toString(), yellow:robotOnly.toString(), result:'red' });
  await matches.insertMany([
    win(a),win(a),win(a),win(b),win(b),
    { _id:randomUUID(), red:robotOnly.toString(), yellow:c.toString(), result:'yellow' },
    { _id:randomUUID(), red:a.toString(), yellow:c.toString(), result:'yellow' },
    { _id:randomUUID(), red:a.toString(), yellow:b.toString(), result:'draw' },
    win(deleted), win(deleted), win(deleted), win(deleted),
    { _id:randomUUID(), red:'invalid-player-id', yellow:a.toString(), result:'red' },
  ]);
  assert.deepEqual(await getOnlineLeaderboard(matches,users.collectionName),[
    {rank:1,displayName:'Alex',wins:3},
    {rank:2,displayName:'Blair',wins:2},
    {rank:2,displayName:'Casey',wins:2},
  ]);
  // Existing profile counters never determine online standings.
  await users.updateOne({_id:robotOnly},{$set:{'stats.wins':1000000}});
  assert.equal((await getOnlineLeaderboard(matches,users.collectionName)).length,3);
  await users.updateOne({_id:a},{$set:{displayName:'New Name'}});
  assert.equal((await getOnlineLeaderboard(matches,users.collectionName))[0].displayName,'New Name');
  const extra = Array.from({length:25},(_,index)=>({_id:new ObjectId(),displayName:`Extra ${index}`}));
  await users.insertMany(extra);
  await matches.insertMany(extra.map(user=>win(user._id)));
  const top = await getOnlineLeaderboard(matches,users.collectionName);
  assert.equal(top.length,20);
  assert.equal(top[0].wins,3);
  assert.ok(top.every((entry,index)=>index===0||entry.wins<=top[index-1].wins));
  assert.ok(top.every(entry=>Object.keys(entry).sort().join(',')==='displayName,rank,wins'));
});
