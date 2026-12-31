# Claude Caddie
A personal golf caddie app for one golfer (Daniel), who also shares it with friends, replacing 18Birdies: course maps with distances, shot tracking, scorekeeping, club suggestions, and Claude for advice and game analysis. Runs on a Pixel 9 Pro, used outdoors mid-round.

## Commands
Needs Node 24 or newer. The Android build also needs Java 21 and the Android SDK (`ANDROID_HOME`).
- Install: `npm ci`
- Develop in a browser: `npm run dev`
- Test: `npm run typecheck` and `npm test` (run before every commit). One file: `npx vitest run src/round/round.test.ts`
- See it working: `npm run screens` builds the app, plays part of a round at Pixel 9 Pro size with simulated GPS and no connection, checks the result, and saves pictures to `screens/`. Extend `scripts/screens.mjs` when you add or change a screen. Needs Playwright, installed globally or with `NODE_PATH` set.
- See the course maps working: `npm run check:course` (part of `npm run screens`, needs a build first) downloads a made-up course, then plays it with every connection blocked. Its course is `src/course/fakeCourse.ts`.
- See the course preview working: `npm run check:preview` (also part of `npm run screens`, needs a build first) plans a hole with every connection blocked.
- See the Claude connection working: `npm run check:claude` (needs a build and `npm ci --prefix server` first, and is not part of `npm run screens`) runs the real service on this computer and plays Claude's side, from game plan to saved advice.
- See group scores and side games working: `npm run check:games` (also part of `npm run screens`, needs a build first) plays 18 holes with made-up friends and every connection blocked.
- See placing holes on the photo working: `npm run check:draw` (also part of `npm run screens`, needs a build first) sets up a course whose holes aren't on the map, then plays it with every connection blocked.
- See every on-course feature on at once: `npm run check:together` (also part of `npm run screens`, needs a build first) looks for features that get in each other's way. Add a new round feature to it.
- Build for Android: `npm run android:sync`, then in `android/` run `./gradlew testDebugUnitTest assembleDebug`. This makes "Caddie Test", which installs beside the real app with its own data.
- Install to phone: each merge to `main` publishes a signed `claude-caddie.apk` on the repo's Releases page, tagged `build-<number>` and marked as a pre-release. When the merge changes `docs/RELEASE_NOTES.md`, it becomes an official version for Daniel's friends instead: tagged `v1.0.<number>`, marked as the latest, with those notes. The app offers friends only those (`src/update.ts`), so change that file only when Daniel asks for a release, and rewrite it to say what is new, in plain English. To withdraw an official version, delete its release but keep its tag, or the next merge becomes official by mistake. Pull requests only get a test build. If Android refuses an update to the real app, don't suggest uninstalling it, because that erases the data on that phone.

## Layout
React and TypeScript, built with Vite and wrapped as an Android app with Capacitor. The web code is the app; `android/` is a thin shell.
- `src/types.ts`: shapes shared by every part, including everything that is saved
- `src/ui/`: the pieces every screen shares. `Tabs.tsx` is the main menu, `TabScreen` a page in it, `Screen` a page opened from one, and `Sheet` a panel within thumb reach. Colours are the variables in `src/styles.css`. Menus are soft blue tiles. The round screen (`.live`) is a full-screen map with floating controls, and orange means playing. Scorecards look like paper ones (`PaperCard`).
- `src/home/`: the home screen
- `src/update.ts`: asks GitHub for the newest official version, and `UpdateNotice.tsx` offers it on the home screen and in Settings, never while a round is going
- `src/settings.ts`: switches Daniel can turn on or off. Read them with `useSettings()`, and show each in `SettingsScreen.tsx` with `Switch`. Add a switch there only once it does something.
- `src/round/`: the in-round screen, scorecard, shots and finished rounds. Scoring and shot logic is in `round.ts`, with no screen code in it. `ShotMap.tsx` is where he taps to show a shot he forgot to mark, and `Debrief.tsx` asks the questions after a round. `screenOn.ts` keeps the screen on and over the lock screen (`RoundScreenPlugin` on the phone). `volumeButton.ts` marks a shot with the volume buttons (`VolumePress` on the phone decides what counts as a press). `nextHole.ts` decides when he has reached the next tee: it asks unless he has clearly finished the hole.
- `src/games/`: friends' scores and side games (skins, match play, Nassau). `games.ts` is the scoring, with no screen code. In a round played alone it shows nothing after the first score. Friends' names and scores never go to Claude, and strokes are only placed by real hole handicaps, never guessed.
- `src/clubs/`: the bag, club distances and the club suggestion. `misses.ts` compares each tracked shot with an assumed aim, so always say on screen that the aim is assumed. `trouble.ts` replays those shots from where he stands to see how many reach water or sand, and `advice.tsx` puts that on the hole screen and in the preview.
- `src/course/`: course maps, course downloads and distance calculation. `geo.ts` is the maths, `osm.ts` reads OpenStreetMap data, `distances.ts` decides what can honestly be shown. Saved courses are raw map data (`pack.ts`), so better reading needs no migration. `PreviewScreen.tsx` is for looking at a course before playing it: it never uses GPS, `plan.ts` is its maths, and plans are saved as `holePlans` by the map's own hole id. `picture.tsx` has the drawing it shares with the in-round map. `history.ts` is his record on one hole. `photos.ts` saves aerial photos of each course as files on the phone, outside `src/storage/` and backups, and places them under the map; the drawn map shows where there is no photo. Photos are only a picture: distances come from the map data, or from what he placed on a photo and accepted. `MapTools.tsx` is the one Tools button on the in-round map, and holds the flag (`GreenSheet.tsx`), the club lines and the arrow to a hidden green (`FindGreen.tsx`); `tools.ts` is their maths. `slopes.ts` works out each green's overall tilt from US Geological Survey heights and saves null when the data can't tell. `compass.ts` reads the phone's compass (`CompassPlugin` on the phone). `notes.ts` holds what Daniel adds himself (pars, marked greens, ratings, courses without a map), kept apart from the map so a new download never replaces it. `DrawScreen.tsx` is where he places holes the map doesn't have, by tapping the photo: `outline.ts` finds a green's or bunker's edge from its colours, and `drawing.ts` turns what he placed (`courseDrawings`) into ordinary holes with `fromPhoto`. A hole placed for him, such as from a file, is `unchecked` until he accepts it, and is labelled so wherever its distances show. Get a property's holes with `coursesIn()`, which has both, or `mapOf()` for the map alone.
- `src/claude/`: Ask Claude, the phone's side of the Claude connection, and the optional paid chat. Everything Claude is told comes from `gameData.ts`, `coursePlan.ts` and `src/stats/insights.ts`. `advice.ts` and `suggestions.ts` handle what Claude suggests: it is held in memory, loses any distance the app didn't work out, and is saved only when Daniel keeps it.
- `server/`: the private service the Claude app reads (Cloudflare Worker, MCP). It has its own `package.json`. Install and test it with `npm ci --prefix server` and `npm test --prefix server`.
- `src/conditions/`: weather, wind and the plays-like estimate. `playsLike.ts` is the maths, `weather.ts` asks Open-Meteo, `elevation.ts` saves ground heights with each course so hills count without signal. The number is an estimate: only ever show it with the words "plays like" beside the measured one. `outlook.ts` and `StartOutlook.tsx` are the rain and sunset lines on the Start round page: sunset is worked out on the phone, and neither is shown during a round.
- `src/stats/`: the statistics screen, handicap and his goal. `strokesGained.ts` and `bigNumbers.ts` say where strokes go and count a hole only when enough of it was recorded. `baseline.ts` holds the published averages they compare with. Tapped spots may be used there, because it is an estimate that never shows a distance. `insights.ts` is what Claude is told about all of it.
- `src/gps/`: the one GPS watcher. Use `useGps()`, and `isAccurate()` before showing any distance as measured.
- `src/storage/`: saved data. Use `store` and `useList`. Everything in it goes into backups, so keys never go here.
- `android/app/src/main/java/`: `DocDatabase`, the SQLite file on the phone, and its bridge to the web code
- `README.md`: how friends install and update the app. Update it when those steps change.
- `docs/PRODUCT.md`: what this is for and how to settle a product question. Read before adding or changing a feature.
- `docs/SECURITY.md`: what must stay safe. Read before touching saved data, permissions, sign-in, network code or build automation.
- `docs/CONNECT_CLAUDE.md`: setup steps, for Daniel and for friends, for the Claude app. The app's Settings link to it. Update it when setup changes.

## Rules
### Distances and advice
- Never show an estimated or guessed distance as if it were measured. When GPS accuracy is poor or course data is missing, say so on screen.
- Calculate distances in app code from GPS and course data. Never display a distance that Claude came up with.
- A hole with `fromPhoto` was placed on an aerial photo, which can sit a few yards off. Always say so beside its distances.
- Any field that holds a distance for Claude has "Yards" in its name. The in-app chat removes every other distance from answers, except numbers Daniel gave himself: what he typed, his answers after a round, and how long a first putt looked.
- Cover distance calculations with automated tests.

### On the course
- Distances, shot tracking and scorekeeping must work in airplane mode for a course that was already downloaded. Test this for any change to those features.
- Only Claude chat, live weather and course downloads may need a connection. When there is none, say so and keep the rest usable.
- The tab bar and anything else from the menus stay off the in-round screens. The scorecard button is the one way out of a round.
- Put nothing on the in-round screens that doesn't help play the current hole or keep score.
- No ads, promotions, or ad and analytics libraries.

### Saved data
- Never lose saved clubs, rounds or shots in an update. Any change to how data is stored needs a migration in `src/storage/migrations.ts` and a test that upgrades data from the previous version (`test/fixtures/`).
- Save every shot and score to the phone as soon as it is entered.
- A position Daniel taps on a map has `tapped: true`. It is never a measurement: `measure()` gives no distance for it, and it stays out of club distances.

### Public repo
- Anyone can read this repo, its build logs and its downloads. Never commit or log secrets, API keys, passwords, or Daniel's personal details, real rounds, locations or club yardages. Use made-up data in tests, examples and screenshots.
- Never build an API key into the app: a published download can be unpacked and the key read.

## Keeping this file current
- When a change alters commands, layout, or rules, update this file in the same commit.
- Delete lines that reference files or commands that no longer exist.

## Owner
- Owner (Daniel) is not a developer. After any build or test, summarize in plain English: what ran, whether it passed, and anything he must check himself on the real phone.
