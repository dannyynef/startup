const { MongoClient, ObjectId } = require('mongodb');
const config = require('./dbConfig.json');
const { getOnlineLeaderboard } = require('./leaderboard');

const userName = encodeURIComponent(config.userName);
const password = encodeURIComponent(config.password);
const url = `mongodb+srv://${userName}:${password}@${config.hostname}`;
const client = new MongoClient(url, { serverSelectionTimeoutMS: 10000 });
const db = client.db('connect4');
const userCollection = db.collection('user');
const matchCollection = db.collection('multiplayerMatch');

async function connect() {
  try {
    await client.connect();
    await db.command({ ping: 1 });
    await userCollection.createIndex({ email: 1 }, { unique: true });
    console.log('Connected to the connect4 database');
  } catch (error) {
    await client.close();
    throw error;
  }
}

function getUser(email) {
  return userCollection.findOne({ email });
}

async function addUser(user) {
  await userCollection.insertOne(user);
}

function getUserByToken(token) {
  return userCollection.findOne({ token });
}

async function setUserToken(email, token) {
  await userCollection.updateOne({ email }, { $set: { token } });
}

async function removeUserToken(token) {
  await userCollection.updateOne({ token }, { $unset: { token: 1 } });
}

async function updateDisplayName(email, displayName) {
  await userCollection.updateOne({ email }, { $set: { displayName } });
}

function statisticsUpdate(result) {
  return result === 'win'
    ? { $inc: { 'stats.wins': 1, 'stats.currentWinStreak': 1 } }
    : {
        $inc: { [result === 'loss' ? 'stats.losses' : 'stats.draws']: 1 },
        $set: { 'stats.currentWinStreak': 0 },
      };
}

async function recordResult(email, result) {
  const user = await userCollection.findOneAndUpdate({ email }, statisticsUpdate(result), { returnDocument: 'after' });
  return user?.stats;
}

// Multiplayer results come only from the server's completed match, not a browser.
async function recordMultiplayerResult({ matchId, players, result }) {
  if (typeof matchId !== 'string' || !matchId || !['red', 'yellow', 'draw'].includes(result) ||
      !players || typeof players.red !== 'string' || typeof players.yellow !== 'string' ||
      !ObjectId.isValid(players.red) || !ObjectId.isValid(players.yellow) ||
      players.red === players.yellow) {
    throw new Error('Invalid completed multiplayer match.');
  }
  const outcome = { red: players.red, yellow: players.yellow, result };
  function verifyExisting(existing) {
    if (existing.red !== outcome.red || existing.yellow !== outcome.yellow || existing.result !== result) {
      throw new Error('Match result does not match the saved result.');
    }
  }
  const session = client.startSession();
  try {
    await session.withTransaction(async () => {
      const existing = await matchCollection.findOne({ _id: matchId }, { session });
      if (existing) {
        verifyExisting(existing);
        return;
      }
      // The unique _id makes the result durable and safe to retry after a restart.
      await matchCollection.insertOne({ _id: matchId, ...outcome, completedAt: new Date() }, { session });
      for (const color of ['red', 'yellow']) {
        const playerResult = result === 'draw' ? 'draw' : result === color ? 'win' : 'loss';
        const updated = await userCollection.updateOne(
          { _id: new ObjectId(players[color]) }, statisticsUpdate(playerResult), { session },
        );
        if (updated.matchedCount !== 1) throw new Error('Match participant no longer exists.');
      }
    });
  } catch (error) {
    // Two attempts can race on the same match ID. Accept only an identical result.
    if (error.code !== 11000) throw error;
    const existing = await matchCollection.findOne({ _id: matchId });
    if (!existing) throw error;
    verifyExisting(existing);
  } finally {
    await session.endSession();
  }
}

function getLeaderboard() {
  return getOnlineLeaderboard(matchCollection, userCollection.collectionName);
}

async function close() {
  await client.close();
}

module.exports = { connect, db, getUser, addUser, getUserByToken, setUserToken, removeUserToken, updateDisplayName, recordResult, recordMultiplayerResult, getLeaderboard, close };
