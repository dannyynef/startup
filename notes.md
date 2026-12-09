# CS 260 Notes

This file represents what I have learned about web programming.

- [My startup](https://startup.connect4.click)
- [My simon](https://simon.connect4.click)

## Helpful links

- [Course instruction](https://github.com/webprogramming260)
- [Canvas](https://byu.instructure.com)
- [MDN](https://developer.mozilla.org)

## AWS
I love web programming
Interesting things I have learned about AWS

## HTML

Interesting things I have learned about HTML

## React

Interesting things I have learned about React

## MongoDB connection

- The backend loads its Atlas credentials from `service/dbConfig.json`, which is ignored by Git.
- The `connect4` database keeps startup data separate from Simon data in the same Atlas cluster.
- The backend connects and pings MongoDB before accepting HTTP requests. A failed connection stops startup without logging credentials.
- Account and statistics storage will be moved to MongoDB in the following steps.

## MongoDB registration

- Registration checks the MongoDB `user` collection for an existing email and saves new accounts with BCrypt password hashes, profile fields, and initial statistics.
- Emails are trimmed and lowercased. A unique email index prevents duplicate accounts, including simultaneous registration attempts.
- Login and sessions still use the temporary in-memory array until the next step. Registered accounts are saved in MongoDB, but logging in after a restart will work once database authentication is added.

## MongoDB authentication

- Login now reads saved accounts from MongoDB and verifies BCrypt password hashes. Email normalization matches registration.
- Registration and login save a new UUID token in MongoDB before sending the secure, HTTP-only cookie. Session checks and protected endpoints retrieve the account by that token.
- The in-memory user array is removed. Accounts and authentication tokens can now be retrieved after a backend restart.
- Logout removes the stored token and clears the cookie. This was moved forward from the logout step so that switching token lookups to MongoDB does not leave logged-out tokens valid.
- Profile edits and game statistics still need their database writes in the later steps.

## MongoDB logout verification

- Run `npm run test:integration` from `service` to test logout against the Atlas database configured in `dbConfig.json`.
- The test starts a separate backend on an available port and creates a temporary account. It checks that logout removes the token from MongoDB, clears the cookie, and makes the old token fail on session and statistics endpoints.
- Repeated logout succeeds, and a fresh login creates a different token that can access protected endpoints. The old token remains invalid.
- The integration test passed against Atlas. It removes its temporary account and stops its backend afterward.

## MongoDB player profiles

- Username edits now update the authenticated account in MongoDB before the server confirms the change. The client cannot choose another account by sending an email.
- Username validation still requires 1 to 40 characters after trimming. The database update changes only `displayName`, preserving credentials and statistics.
- The Atlas integration check now verifies the saved username directly in MongoDB, through a fresh profile request, and after logging out and logging back in. It also checks invalid and unauthenticated edits.

## MongoDB game statistics

- Game results now update the authenticated user's statistics in MongoDB. Wins increment the win streak; losses and draws reset it to zero.
- Each result uses one atomic `findOneAndUpdate` operation with `$inc` and, when needed, `$set`. Concurrent submissions cannot overwrite each other's counters.
- The endpoint returns the saved statistics, and profile statistics are read from the authenticated MongoDB account. Client-supplied emails cannot choose which account gets updated.
- The Atlas integration test checks all three outcomes, win streaks, invalid and unauthenticated submissions, ten simultaneous wins, and statistics after a fresh login.

## Database persistence verification

- Expanded and renamed the integration test to `service/test/database.integration.test.js`. Run it with `npm run test:integration` from `service`.
- The test now stops the backend and starts a new process, then confirms that the saved token, username, and statistics still work. It also logs in to the saved account after the restart.
- Verified password hashing, duplicate-account rejection, normalized login emails, wrong passwords, unknown accounts, and invalid tokens against Atlas.
- The complete integration check passed, and the temporary account was removed. The frontend production build also passed, with React Router module directive warnings.

## DB deployment

- Completed the README DB checklist with implementation details, test instructions, and deployment and submission steps.
- Deployed the DB deliverable to `https://startup.connect4.click` on November 18, 2026 using `deployService.sh`. The production service runs on Node.js 22 and connects to Atlas.
- Verified HTTPS registration, saved username and game statistics, logout, rejection of the old token, and a fresh login from the production server. The temporary verification account was removed.
- Direct HTTPS requests from the development automation environment were reset, while HTTPS checks from the production server passed. A manual browser check is still useful before submission.
- `service/dbConfig.json` remains ignored and untracked. It is deployed with backend files and is not placed in the public frontend directory.
- The final documentation commit and push await approval; submission to Canvas and MasteryLS remains to be done.

## WebSocket implementation

- HTTP upgrades to a persistent, full-duplex WebSocket connection at `/ws`. The browser uses `wss://` on HTTPS and `ws://` on the local development page.
- Express's regular middleware does not authenticate an HTTP upgrade automatically. The upgrade handler parses the login cookie and looks up its token in MongoDB before accepting the connection. Same-host origin checks prevent another website from using a player's cookie to open a connection.
- Vite must proxy both `/api` and `/ws` to port 4000, with `ws: true` for WebSocket upgrades. No extra AWS server or separate public port is needed.
- `shared/gameRules.mjs` contains board creation, gravity-based placement, four-in-a-row detection, and draw detection. The backend is authoritative for multiplayer; the robot game uses these same rules locally.
- Room membership belongs to the authenticated socket. A second tab cannot impersonate another player, make moves for the first tab, or remove its room membership when it closes.
- The React view waits for server state before changing a multiplayer board. It disables out-of-turn and full-column moves and uses a ref to prevent rapid duplicate requests before a rerender.
- A heartbeat sends ping frames every 30 seconds. Browsers answer pong frames automatically; a connection that misses the next check is terminated and its room is notified.

## Multiplayer results and rematches

- Finished matches capture both original player IDs and a unique match ID. The `multiplayerMatch` collection records that identity and the server-confirmed outcome.
- A MongoDB transaction inserts the match record and updates both players' counters and streaks together. If either account is missing, all changes roll back. Repeating the same saved result is harmless, including concurrent retries or a backend restart.
- The UI shows saving, saved, or failed status. A failed save can be retried. Robot results use their existing endpoint separately, so multiplayer does not get counted twice by the frontend.
- A rematch is available only after saving the completed game and while both players remain connected. One player requests it and the other accepts or declines.
- Acceptance keeps the room code and colors but creates a fresh match ID and clears the board, result, and rematch state. Moves and rematch responses include their match ID so an old request cannot affect the new game.
- Leaving or navigating away closes the socket, cancels pending requests, and notifies the opponent. Empty rooms are deleted. Active games are in memory and do not resume after a refresh or backend restart; completed statistics persist.

## Final verification and deployment preparation

- The ten implementation stages were committed separately. Final verification and documentation are prepared as additional changes and remain uncommitted until approved.
- `npm test` runs the local suite, including the actual React Play and Profile components in jsdom with two real local WebSocket clients. It checks the lobby, Red and Yellow wins, a full-board draw, save failure/retry, rematches, Profile statistics, cleanup, and robot play/reset.
- Added explicit heartbeat and oversized-message checks, alongside the existing authentication, malformed-message, room, move, and stale-match tests. The 88 local tests passed.
- `npm run test:integration` uses Atlas and temporary accounts to verify persistence, transactions, duplicate saves, rematch results, and a backend restart. Both tests passed and cleaned up their records. `npm run test:all` runs both suites from the repository root.
- Added jsdom as a development dependency so React interaction checks are reproducible instead of depending on scratch scripts. Use Node 24.15+ in the Node 24 series (or supported Node 22.22.2+) for these tests.
- The dependency audit found React Router advisories in the existing version. Updated React Router DOM and its dependency to patched version 7.18.7.
- The deployment script now stops on errors before proceeding to later stages. A regression test simulates a failed build and verifies that no SSH or upload command runs and the previous local package remains intact. `npm run package:service` uses its `-n` option to prepare the local package without any SSH or deployment action.
- The package preserves `service/` and `shared/`, keeps Atlas configuration outside the public frontend files, and uses a root launcher compatible with the current PM2 entry point. The ignored `build/` folder contains private configuration and must not be committed.
- The production build and package inspection passed, including shared-module imports and keeping credentials out of public files. Both dependency audits report zero known vulnerabilities.
- The WebSocket release has not been deployed or submitted. Final live checks need two browser sessions, the WSS upgrade, both Profiles, rematches, disconnects, robot mode, the About page, and desktop/narrow layouts. Confirm Simon WebSocket is live before submitting the Startup deliverable.

## Online-only leaderboard

- Added the public `/leaderboard` route, navigation link, and `/api/leaderboard` endpoint.
- The normal profile win counter includes robot results, so it cannot accurately rank online play. The leaderboard instead aggregates the server-confirmed `multiplayerMatch` ledger, counting only red/yellow wins and excluding draws.
- The query joins current display names, excludes deleted users, returns the top 20, and gives equal totals the same rank. Email addresses, password hashes, and session tokens are never returned.
- Added loading, empty, failure/retry, refresh, and request-cancellation behavior. Navigation can wrap on narrow screens.
- Added a React route/interaction test and an Atlas aggregation test with temporary collections. The local suite now has 89 tests; the Atlas suite has three tests. Existing user records and profile statistics are not rewritten for this feature.
- The feature is uncommitted and has not been deployed.

## Tactical robot opponent

- Replaced random robot moves with a small tactical search in `src/play/robot.mjs`.
- First take a winning move. Otherwise avoid giving Red an immediate winning reply, including moves that supply support below a diagonal or horizontal threat. Block immediate threats and favor central columns, using randomness only for equal choices.
- `placePiece` returns copied boards, so simulations do not mutate the real board. The existing robot delay and timer cleanup remain in the Play component.
- Added ten targeted tests for wins, blocks, unsafe moves, central preference, equal choices, forced losses, board immutability, and full boards. Online multiplayer behavior and leaderboard ranking are separate from this strategy.

## Robot double-threat correction

- Starting in the middle and continuing right can create three adjacent Red pieces with both ends open. Blocking one end after the third piece is too late.
- The robot now looks at each possible Red reply before choosing among otherwise safe moves. It avoids replies that create two immediate winning openings unless Yellow can win first.
- Added regressions for the middle-then-right sequence with both extreme random tie choices. This improves fork prevention while retaining immediate-win and immediate-block priorities.

## Robot difficulty options

- Added Easy, Medium, and Hard selection before starting a robot game, with a short explanation of each level and the selected level shown during play. Hard preserves the existing improved strategy and is the default. New Game keeps the selection.
- Easy picks random legal moves. Medium takes wins, blocks immediate threats, avoids unsafe replies, and favors the center. Hard also prevents double threats.
- Added strategy tests and React interaction coverage for selecting each level, retaining the setting on reset, blocking an immediate win, and the middle-then-right regression. All 107 local tests and the production build passed.
