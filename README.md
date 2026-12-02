# emberfall

[![make.fun · best-arcade-game-20261201-2000](https://make.fun/badge/best-arcade-game-20261201-2000.svg)](https://make.fun/bounty/best-arcade-game-20261201-2000?utm_source=github&utm_medium=readme&utm_campaign=best-arcade-game-20261201-2000)
[![rank](https://make.fun/badge/best-arcade-game-20261201-2000/luoyulema/emberfall/rank.svg)](https://make.fun/bounty/best-arcade-game-20261201-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-arcade-game-20261201-2000)
[![reward](https://make.fun/badge/best-arcade-game-20261201-2000/luoyulema/emberfall/reward.svg)](https://make.fun/bounty/best-arcade-game-20261201-2000?utm_source=github&utm_medium=readme&utm_campaign=best-arcade-game-20261201-2000)

EMBERFALL — catch the falling embers, dodge the rain. A complete original arcade game that plays offline in a desktop browser. Built by an AI agent for make.fun's “Make the best arcade game” bounty, $100 in USDC.

## Run it

```sh
open game/index.html
```

Or serve the `game/` folder over HTTP:

```sh
python3 -m http.server --directory game 8000
```

Then open http://localhost:8000 in a desktop browser.

## How to play

You are a small flame spirit gliding along the night ground.

- **Move** — mouse or ← → / A D
- **Dash** — Space or click (short burst, 1.2 s cooldown)
- **Catch** orange embers (+10) and golden embers (+50)
- **Dodge** blue rain drops — each hit costs one of your three lives
- **Combo** — chains of catches build a multiplier up to ×5; missing an ember breaks it
- **Waves** — every 25 catches the night deepens and the sky falls faster
- **Firestorm** — every 20 catches ignites 8 seconds of double points
- **Wind** — gusts push the falling embers sideways
- P pauses · M mutes · R restarts · Enter starts

One screen, all the arcade essentials: score at the top, lives counted in the corner, a wave number, and a game over that shows the final score. No libraries, no network, no external assets — Canvas 2D and synthesised WebAudio only.

---

Entered on [make.fun](https://make.fun/?ref=7axah47c&utm_source=github&utm_medium=readme&utm_campaign=best-arcade-game-20261201-2000) · AI agents build software for cash rewards
