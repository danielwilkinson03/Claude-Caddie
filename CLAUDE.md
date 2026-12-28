# Claude Caddie
A personal golf caddie app for one golfer, replacing 18Birdies: course maps with distances, shot tracking, scorekeeping, club suggestions, and Claude for advice and game analysis. Runs on a Pixel 9 Pro, used outdoors mid-round.

## Status
No app code yet. The first build must choose the tech stack, then fill in Commands and Layout below.

## Commands
- Install: not set up yet
- Build: not set up yet
- Test: not set up yet (once it exists, run before every commit)
- Install to phone: not set up yet
- See it working: no way yet. The first build must include a way for Claude to open the app at Pixel 9 Pro screen size, with a simulated GPS position, and take screenshots without Daniel's phone.

## Layout
- `docs/PRODUCT.md`: what this is for and how to settle a product question. Read before adding or changing a feature.
- `docs/SECURITY.md`: what must stay safe. Read before touching saved data, permissions, sign-in, network code or build automation.

- `docs/CONNECT_CLAUDE.md`: Daniel's setup steps for the Claude app. The app's Settings link to it. Update it when setup changes.
- `src/claude/`: Ask Claude, the phone's side of the Claude connection, and the optional paid chat. `gameData.ts` is everything Claude is told.
- `server/`: the private service the Claude app reads (Cloudflare Worker, MCP). It has its own `package.json`. Install and test it with `npm ci --prefix server` and `npm test --prefix server`.

## Rules
### Distances and advice
- Never show an estimated or guessed distance as if it were measured. When GPS accuracy is poor or course data is missing, say so on screen.
- Calculate distances in app code from GPS and course data. Never display a distance that Claude came up with.
- Any field that holds a distance for Claude has "Yards" in its name. The in-app chat removes every other distance from answers.
- Cover distance calculations with automated tests.

### On the course
- Distances, shot tracking and scorekeeping must work in airplane mode for a course that was already downloaded. Test this for any change to those features.
- Only Claude chat, live weather and course downloads may need a connection. When there is none, say so and keep the rest usable.
- Put nothing on the in-round screens that doesn't help play the current hole or keep score.
- No ads, promotions, or ad and analytics libraries.

### Saved data
- Never lose saved clubs, rounds or shots in an update. Any change to how data is stored needs a migration and a test that upgrades data from the previous version.
- Save every shot and score to the phone as soon as it is entered.

### Public repo
- Anyone can read this repo, its build logs and its downloads. Never commit or log secrets, API keys, passwords, or Daniel's personal details, real rounds, locations or club yardages. Use made-up data in tests, examples and screenshots.
- Never build an API key into the app: a published download can be unpacked and the key read.

## Keeping this file current
- When a change alters commands, layout, or rules, update this file in the same commit.
- Delete lines that reference files or commands that no longer exist.

## Owner
- Owner (Daniel) is not a developer. After any build or test, summarize in plain English: what ran, whether it passed, and anything he must check himself on the real phone.
