# Connect 4

[My Notes](notes.md)

This application is a multi-player rendition of the classic connect 4 game. 

> [!NOTE]
> This is a template for your startup application. You must modify this `README.md` file for each phase of your development. You only need to fill in the section for each deliverable when that deliverable is submitted in Canvas. Without completing the section for a deliverable, the TA will not know what to look for when grading your submission. Feel free to add additional information to each deliverable description, but make sure you at least have the list of rubric items and a description of what you did for each item.

> [!NOTE]
> If you are not familiar with Markdown then you should review the [documentation](https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax) before continuing.

### Elevator pitch

Tired of wanting to play a game but having no one around to play with? Our Connect 4 application lets you challenge your friends in real time or compete against an intelligent robot opponent whenever you want. Players can create accounts, save their game statistics and win records, and challenge others online with live gameplay. By combining the classic simplicity of Connect 4 with online multiplayer, our goal is to create a quick, competitive, and accessible game that anyone can enjoy from anywhere.


### Design

![Design image](design.png)

Here is a sequence diagram to show how the people would interact with the backend to make a move.

```mermaid
sequenceDiagram
    actor Player
    actor Opponent
    Player->>Server: Make a move
    Server-->>Opponent: Send move
    Opponent->>Server: Make a move
    Server-->>Player: Send move
```
### Key features

- Secure user login and authentication
- Ability to choose between playing a friend or robot
- Ability to create and join online games
- Robot opponent that makes it's own moves
- Ability to place Connect 4 pieces and track turns
- Player profile with win, loss history
- Ability to restart the game and have a new board
- Ability to log out securely

### Technologies

I am going to use the required technologies in the following ways.

- **HTML** - Provides the structure for the login page, game lobby, Connect 4 game board, and player profiles.
- **CSS** - Styles the game board, buttons, player profiles, and other parts of the application while making it work on different screen sizes.
- **React** - Provides the login and user interface. Allows the application to update the game board and other information without refreshing the page.
- **Service** - Backend service with endpoints for:
    - User login
    - Creating and joining games
    - Retreiving game information
    - Retreiving the users moves
    - Retreiving users statistics
    - Use the GIPHY API to display relevant reaction GIFs based on whether a player wins, loses, or draws a Connect 4 game: [GIPHY API.](https://developers.giphy.com/docs/api/?utm_source=chatgpt.com)
- **DB/Login** - Stores user accounts, games, game results, and player statistics in a database. Users must be authenticated to play online and their passwords will be securely stored.
- **WebSocket** - Sends game moves between players in real time so that when one player drops a piece, the other player's game board updates immediately.

## 🚀 Specification Deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [x] I completed the prerequisites for this deliverable (Git commit requirement)
- [x] Proper use of Markdown
- [x] A concise and compelling elevator pitch
- [x] Description of key features
- [x] Description of how you will use each technology including your 3rd party API and use of WebSocket
- [x] One or more rough sketches of your application. Images must be embedded in this file using Markdown image references.

## 🚀 AWS deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.  
  
- [x] **Rented EC2 server** - I rented an EC2 server from AWS.
- [x] **Leased domain name** - I leased my domain name.
- [x] **Server accessible** from my domain: [https://connect4.click](https://connect4.click) - I made my server accessible.

## 🚀 HTML deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [x] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [x] **HTML pages** - The website includes Home, Play, Profile, and About pages.
- [x] **Proper HTML element usage** - The site uses appropriate HTML elements such as headings, paragraphs, links, forms, buttons, tables, and images.
- [x] **Links** - Navigation links allow users to move between the different pages of the website.
- [x] **Text** - he website provides information about the game, instructions, player information, and other relevant content.
- [x] **3rd party API placeholder** - The GIPHY API will provide reaction GIFs based on whether the player wins, loses, or draws.
- [x] **Images** - The About page uses an image to visually represent Connect 4.
- [x] **Login placeholder** - The Home page includes a login form where users can enter their email and password.
- [x] **DB data placeholder** - The Profile page will eventually store and display player information, game results, and statistics using a database.
- [x] **WebSocket placeholder** - WebSockets will allow game moves and updates to be communicated between players in real time.

## 🚀 CSS deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [X] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [X] **Visually appealing colors and layout. No overflowing elements.** - I used a consistent color palette and organized the page layout to keep the website clean and prevent elements from overflowing.
- [X] **Use of a CSS framework** - I used Bootstrap to style elements such as the header, buttons, forms, and other components.
- [X] **All visual elements styled using CSS** - I used CSS to control the colors, fonts, spacing, borders, and overall appearance of the website.
- [x] **Responsive to window resizing using flexbox and/or grid display** - I used Bootstrap's responsive classes and Flexbox to make the layout adjust to different screen sizes.
- [x] **Use of a imported font** - I imported the Poppins font from Google Fonts and used it throughout the website.
- [x] **Use of different types of selectors including element, class, ID, and pseudo selectors** - I used element, class, ID, and pseudo-class selectors to style different parts of the website.

## 🚀 React part 1: Routing deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [x] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [x] **Bundled using Vite** - I configured Vite to run and build the React application. The `index.jsx` entry file renders the App component into `index.html`, and `npm run build` creates the production bundle.
- [x] **Components** - I converted the Login, Play, Profile, and About views into separate React components with their existing content and styles. The App component contains the shared header, navigation, and footer.
- [x] **Router** - I used React Router's BrowserRouter, NavLink, Routes, and Route components to navigate between Login (`/`), Play (`/play`), Profile (`/profile`), and About (`/about`) without reloading the page. Unknown routes display a 404 message.

## 🚀 React part 2: Reactivity deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [x] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [x] **All functionality implemented or mocked out** - Used localStorage to store accounts, sessions, and game statistics. Friend matches are mocked with timers, and the GIF API has a placeholder.
- [x] **Hooks** - Used `useState` for game and login state and `useEffect` for storage and simulated opponent moves. Used `useRef` to prevent duplicate game results and `useCallback` for the move handler.

## 🚀 Service deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [x] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [x] **Node.js/Express HTTP service** - Created a Node.js and Express backend in `service/index.js` that defaults to port 4000, with a Vite proxy for local API requests.
- [x] **Static middleware for frontend** - Added Express static middleware to serve the bundled frontend from `public`, with a fallback for React routes. Added `deployService.sh` to package and deploy both applications.
- [x] **Calls to third party endpoints** - The About page fetches a random quote and author from DummyJSON each time it opens, with loading and error messages.
- [x] **Backend service endpoints** - Added endpoints for authentication, profile retrieval and username updates, statistics, and game results. Accounts and statistics are stored in server memory for this deliverable.
- [x] **Frontend calls service endpoints** - React uses fetch to create accounts, log in and out, restore sessions, edit usernames, save results, and load statistics.
- [x] **Supports registration, login, logout, and restricted endpoint** - Authentication uses UUID tokens in secure, HTTP-only cookies. Profile updates and statistics endpoints require a valid token, and logout invalidates it.
- [x] **Uses BCrypt to hash passwords** - Used `bcryptjs` to hash passwords during registration and compare passwords during login without returning hashes to the frontend.

## 🚀 DB deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [x] I completed the prerequisites for this deliverable (Simon DB deployed, GitHub link on the home page, and incremental Git commits).
- [x] **Stores data in MongoDB** - `service/database.js` connects to the `connect4` database in MongoDB Atlas. Player usernames, join dates, wins, losses, draws, and win streaks persist across backend restarts. Profile edits save to the authenticated account, and game results use atomic database updates.
- [x] **Stores credentials in MongoDB** - Registration saves accounts with BCrypt password hashes. Login reads those accounts and stores UUID authentication tokens in MongoDB. Secure, HTTP-only cookies identify users on protected endpoints. Logout removes the stored token. Password hashes and tokens are excluded from profile responses.

Verification: `cd service` and run `npm run test:integration`. This passed against Atlas, including account creation, password hashing, profile edits, all game outcomes, concurrent updates, a backend restart, login, logout, and rejection of invalid credentials and tokens. The test creates and removes a temporary account. The frontend production build also passed.

Deployed to [startup.connect4.click](https://startup.connect4.click) on November 18, 2026. HTTPS checks run from the production server passed for the frontend, registration, saved username and game result, logout, rejection of the old token, and login with saved data. The temporary verification account was removed.

### DB deployment and submission

1. Install frontend dependencies with `npm ci` in the repository root and backend dependencies with `npm ci` in `service`.
2. Provide `service/dbConfig.json` with the Atlas `hostname`, `userName`, and `password`. This file is ignored by Git. Use Node.js 22 or later and allow the development and production hosts to connect to Atlas.
3. From the repository root, deploy with `./deployService.sh -k <path-to-production.pem> -h connect4.click -s startup`. The script copies the database module, backend dependencies, and private configuration alongside the bundled frontend.
4. At [startup.connect4.click](https://startup.connect4.click), create an account, edit its username, finish a game, log out, and log back in. Confirm the saved profile and statistics appear.
5. Push the final approved commits to [GitHub](https://github.com/dannyynef/startup). Submit the deployed startup URL to Canvas and the repository URL to the MasteryLS GitHub submission.

## 🚀 WebSocket deliverable

For this deliverable I did the following. I checked the box `[x]` and added a description for things I completed.

- [x] I completed the prerequisites for this deliverable (Simon deployed, GitHub link, Git commits)
- [x] **Backend listens for WebSocket connection** - Backend WebSocket connections managed in `service/webSocketServer.js` and room messages handled in `service/roomMessages.js`.
- [x] **Frontend makes WebSocket connection** - Frontend WebSocket connections managed in `src/play/gameSocket.mjs` when a player selects Friend mode.
- [x] **Data sent over WebSocket connection** - JSON messages for creating and joining rooms, making moves, updating game state, and requesting or responding to rematches.
- [x] **WebSocket data displayed** - The Play view displays the synchronized board, player names, current turn, game results, disconnect notices, and rematch requests.
- [x] **Application is fully functional** - Online matches, saved statistics, rematches, the online leaderboard, and robot difficulty options work locally. Production deployment and live-site verification are still pending.
