# Odd Even Cricket

Two-player online hand cricket in the browser. Spec: [projectspecs.md](projectspecs.md).

## Run

```bash
npm install
npm start          # http://localhost:3000
npm test
```

To play against yourself, open two tabs. Create a room in one and join with the code in the other.
A friend on the same Wi-Fi can open `http://<your-mac-ip>:3000`.

## Rules as built

- Toss: one player calls odd or even, both pick 1-6, the sum decides.
- Each side has one wicket and 1, 2 or 5 overs (host chooses).
- Different numbers: the batter's number is scored. Same number: out.
- 5 seconds per ball. Batter late: run out. Only the bowler late: the batter's runs count.
- Toss and bat/bowl choices have 10 seconds, then a choice is made automatically.
- Disconnect: 5 seconds to reconnect (the ball timer keeps running), then the other player wins.

## Layout

| File | What it does |
|---|---|
| `server/match.js` | Game rules, no I/O |
| `server/room.js` | Phases and timers for one room |
| `server/app.js` | HTTP, WebSocket, guest ids, room codes |
| `server/store.js` | Scores, history, leaderboard (JSON file) |
| `public/` | Web client |

A mobile app can use the same server: connect to `/ws` and exchange the same JSON messages.

## Hosting for free

[render.yaml](render.yaml) describes a Render free web service.

1. Create an empty repository on GitHub (no README or .gitignore).
2. In this folder: `git remote add origin <repository URL>`, then `git push -u origin main`.
3. On Render: New > Blueprint, connect the repository, then apply.
4. Open the `onrender.com` address Render shows, and share it with a friend.

Any other Node host with WebSocket support also works: build `npm ci`, start `npm start`,
and set `GUEST_SECRET` to a long random string.

Free tiers usually sleep when idle and wipe the disk on restart, so the leaderboard resets.
To keep it, replace `Store` with one backed by a hosted database.

## Scaling

Rooms live in memory, so run **one** instance. Running several would need room routing
(or shared room state) and a shared database.
