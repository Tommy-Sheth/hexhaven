# Hexhaven

A Catan-style strategy game for 3 to 6 players, with bots, a 3D island and two ways to play together.

## Play in the browser

**https://tommy-sheth.github.io/hexhaven/**

Solo, bots and hotseat (one shared screen) work there with nothing to install. The site rebuilds on every push to `main`.

**Online rooms do not work on that link.** GitHub Pages only serves files, and multiplayer needs the Node server. Follow the steps below.

---

## Multiplayer: run the server

### 1. What you need

- One laptop that runs the server and stays on for the whole game
- [Node.js](https://nodejs.org/) 20.19 or newer in the 20 line, or 22.12 or newer (check with `node -v`)
- [Git](https://git-scm.com/downloads) (check with `git --version`)
- The other players' phones or laptops on the **same network** as the server laptop

You do **not** need an API key or a `.env` file for multiplayer.

### 2. First time only

```bash
git clone https://github.com/Tommy-Sheth/hexhaven.git
cd hexhaven
npm install
```

### 3. Every time you want to play

```bash
cd hexhaven
npm run host
```

Wait a few seconds until the terminal shows something like this (your numbers will differ):

```
[Hexhaven] Engine 1.0.0-m1 listening on http://localhost:3000 (WS /ws ready)

Around one table:   open http://192.168.1.23:3000/?table on this laptop
On your own device: open http://192.168.1.23:3000 and create a room
```

- **Keep this terminal window open.** Closing it ends the server and every game on it.
- Use the printed `192.168…` / `10.…` address, **not** `localhost`. Phones cannot reach `localhost`.
- If it also prints `Other addresses on this machine` and the first one does not work, try those.
- If your computer asks whether to let Node.js accept incoming connections, **allow it** (on Windows, tick *Private networks*).
- To stop the server, press `Ctrl` + `C`.

Now pick one of the two modes.

### Mode A: around one table (shared island, cards on phones)

1. On the server laptop, open the `/?table` address.
2. Choose the number of players (3 to 6) and press **Open the table**. Two QR codes appear.
3. The **first player** scans the code marked for them, types a name and presses **Take a seat**. This player is the host.
4. **Everyone else** scans the second code, types a name, presses **Take a seat**, then **I'm ready**.
5. For any empty seat, the host presses **Add bot**.
6. The host presses **Start the game**. It stays greyed out until every seat is filled and everyone is ready.

The laptop shows the island and never shows anyone's cards. Each phone shows only its owner's hand.

### Mode B: everyone on their own device

**Host**

1. Open the plain address (without `/?table`).
2. Press **Play**, then **Live Multiplayer Rooms**.
3. Choose the number of players and set each other seat to open (for a person) or to a bot.
4. Press **Create Live Room**. Note the room code, for example `HEX-5V5V`.

**Everyone else**, either of these:

- Open `http://<server address>:3000/?room=HEX-5V5V` (with your address and code), type a name, press **Take a seat**, then **I'm ready**.
- Or open the plain address, press **Play** → **Live Multiplayer Rooms**, enter the room code and your name, press **Join Room**, then **Mark Ready**.

The host then presses **Start Match**.

> The **Copy invite link** button may do nothing on a plain `http://` address, because browsers block clipboard access there. Send the address and room code by message.

### Reconnecting and room limits

- If a phone sleeps or refreshes, reopen the same link in the same browser. It returns to the same seat.
- A host who joined through **Create Live Room** must stay in the same browser tab.
- Nobody new can join after the match starts.
- If the host is offline for 60 seconds, another player can take over as host.
- Rooms are held in memory. Restarting the server deletes them all. A room with nobody connected is removed after 2 hours.

### Use another port

If port 3000 is busy (`EADDRINUSE`):

```bash
PORT=4000 npm run host              # macOS / Linux
```

```powershell
$env:PORT=4000; npm run host        # Windows PowerShell
```

Then use `:4000` in every address.

### Troubleshooting

| Problem | What to do |
|---|---|
| A phone cannot open the page | Check it is on the same Wi-Fi and you typed `http://`, not `https://`. Turn off mobile data and VPN. |
| Still cannot open it | College, hostel and public Wi-Fi often block devices from reaching each other. Turn on one phone's hotspot and connect the laptop and all players to it. |
| QR codes point to `localhost` | Open the table page using the printed network address instead. |
| `npm run host` fails on a version error | Update Node.js to a version listed above. |
| "Room not found" | The server was restarted or the room expired. Create a new room. |
| Island is blank | Use a current Chrome, Edge, Safari or Firefox with hardware acceleration (WebGL) turned on. |

---

## Multiplayer over the internet

For players on different networks, run the same server on a host that supports Node.js **and WebSockets**. Use these settings:

| Setting | Value |
|---|---|
| Build command | `npm install --include=dev && npm run build` |
| Start command | `npm start` |
| Environment variable | `NODE_ENV=production` |
| Port | read from `PORT` (most hosts set it for you) |
| Instances | exactly **1** (rooms live in that one process) |
| Address | the game must be at the root of its domain, not in a sub-folder |

Players then use your host's `https://` address in place of the `192.168…` one, with the same steps as Mode A or Mode B.

On [Render's free plan](https://render.com/docs/free) the server sleeps after 15 minutes without traffic, takes about a minute to wake, and loses all rooms when it sleeps or redeploys.

---

## Rules

The defaults follow the CATAN base game rules (10 points to win; development cards, including progress cards, may be played before rolling).

- **5 to 6 players:** *Special Building Phase* (the original rule, default) or *Paired Players* (the newer official rule).
- **Optional variants**, off unless you choose them: Friendly Robber, 36-card dice deck, 8 or 12 points to win.
- **Board:** the default *Pro Balanced* layout adds fairness limits on top of the usual random setup. Choose *Official Spiral* for the rulebook's number-token order.

---

## Development

```bash
npm run dev            # server with hot reload on http://localhost:3000
npm run lint           # type check
npm run build:static   # the browser-only build that GitHub Pages serves
```

The optional Gemini coach (solo and bot games only) reads `GEMINI_API_KEY` from a `.env` file; see `.env.example`.

`npm run build` rewrites the tracked `server.js`. If a later `git pull` complains about it, run `git checkout server.js` first.
