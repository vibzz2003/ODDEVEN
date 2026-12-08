# Odd Even Cricket

Online team hand cricket for 2 to 8 players, in the browser. Spec: [projectspecs.md](projectspecs.md).

## Run

```bash
npm install
npm start          # http://localhost:3000
npm test
```

To try it alone, open two tabs. Create a room in one, join with the code in the other, then press Start.
A friend on the same Wi-Fi can open `http://<your-mac-ip>:3000`.

## Rules as built

- Teams of 1 to 4. Both teams must be the same size. The host starts the match.
- Overs per innings: team size x 1 or x 2 (host chooses).
- One batter at a time; the next comes in on a wicket. The innings ends when all are out or the overs are done.
- Bowlers change every over, in the order they joined. Everyone else spectates.
- Toss: the captains (first in each team) play odd or even on the sum.
- Different numbers: the batter's number is scored. Same number: out.
- 5 seconds per ball. Batter late: run out. Only the bowler late: the batter's runs count.
- Disconnect: 5 seconds to reconnect, then the team plays on without them. An empty team forfeits.
- Chat is shared by everyone in the room and is not saved after the room closes.
- Rematch needs everyone still in the room.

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
