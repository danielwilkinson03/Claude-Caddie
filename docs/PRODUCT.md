# Product principles

## Who it's for
One golfer, Daniel, on a Pixel 9 Pro. It replaces 18Birdies and adds Claude at the center. He also shares it with a few friends (from 2026-12-31), each with their own data on their own Android phone. Features are still chosen for Daniel, so skip accounts, social features and onboarding flows, but nothing may assume Daniel's clubs, courses, phone or Claude setup. `README.md` is the friends' install guide. He can keep his group's scores for side games, on his own phone only.

## What it does
- Course maps with distances to greens, hazards and other targets
- Shot tracking and scorekeeping
- Club suggestions
- Claude, for questions, round analysis and ways to improve

## Principles
When two ideas conflict, the higher one wins.

1. **Honest beats complete.** A missing distance is better than a wrong one. Say when the app isn't sure.
2. **Easy on the course beats everything else a feature could offer.** Judge each in-round screen by whether it reads at a glance in bright sun and works one-handed. <!-- verify: one-handed -->
3. **Fewer taps beats more detail.** Logging a shot or score must be quick. Ask for optional detail after the round.
4. **No clutter in a round.** History, statistics, settings and long analysis stay off the in-round screens.
   Outside a round the opposite holds: the menus can be full of detail, as long as each page leads with what matters most.
5. **Claude is the center, not an add-on.** Claude can use rounds, shots and club data to answer, so new features should make their data available to it.
6. **Works without signal.** Playing a round never depends on a connection.
7. **Advice comes from Daniel's own game.** Base club suggestions and analysis on his recorded shots. When there are too few, say so.

## How Claude connects
- **Free, and the default:** the Claude app reads a copy of the golf summaries from a private service in Daniel's own free Cloudflare account (`server/`). **Ask Claude** sends the latest shots and opens the Claude app with the question typed in. Setup: `docs/CONNECT_CLAUDE.md`. Claude can send hole plans, a focus and practice ideas back, and Daniel keeps or refuses each one in the app. A kept hole plan shows in the course preview, and under **Ask Claude** on that hole, but never on the hole screen itself.
- **Paid, and off until Daniel adds a key in Settings:** chat inside this app, using Claude API credit, with a monthly limit he sets.

## Chosen next
Daniel picked these on 2026-12-28. Anything he adds to a round stays hidden until he turns it on or taps for it, or saves him taps.
- Game: strokes gained, first putt length, causes of big numbers, miss patterns, hole history, a scoring goal, club advice that avoids trouble
- Claude: a game plan before a round, three questions after one, and saving Claude's advice once he approves it
- Easier to use: the volume button marks a shot (off until he turns it on), moving to the next hole by itself, filling in forgotten shots
- On the course: flag position, club distances on the map, pointing to a hidden green, green tilt, rain and sunset, group scores and side games
- Later: entering scores by voice, a watch, replaying a round. He also wants tracking, club suggestions and tips through earbuds one day.
- Not wanted: a practice log, swing video, scheduled check-ins, paid voice chat in the app, automatic shot tracking

## Not now
- Tournament mode
- Ads of any kind (never)

## Needs Daniel's OK first
- Anything that costs money, including paid course data, paid maps and Claude usage
- Adding anything to the in-round screens beyond distances, map, club suggestion, shot tracking, score and Claude <!-- verify -->
- Removing a feature he uses
- Deleting or resetting saved data

## Decided
- Course maps, greens and hazards come from OpenStreetMap: free, open licence (credit it on screen), and saved on the phone for use without signal. Volunteers draw it, so some courses are missing or incomplete, and the app must say so. A paid course database would need Daniel's OK.
- The picture under the map is a real aerial photo from the U.S. government's NAIP survey (USDA and USGS): free, no key, and allowed to be saved for use without signal. The usual satellite pictures, such as Google's, limit saving them, and paid ones need Daniel's OK. Photos cover the lower 48 states, are taken every few years, and can sit a few yards off the map, so the app never measures from a photo by itself. The green's mapped outline is drawn on the photo because green distances are measured to it. Where there is no photo, the drawn map shows.
- A course whose holes aren't on the map is set up on its photo: Daniel taps each tee and the middle of each green, and the app finds the green's edge from its colours. He accepts every edge or draws it himself, so nothing guessed becomes a distance. These distances always say "from photo", because the photo can sit a few yards off. The map comes first wherever it has a hole, and what he placed is kept through map updates. It needs photos, so it works in the lower 48 states.
- Wind and temperature come from Open-Meteo (free for personal use; credit and link it wherever its numbers show). Ground heights come from the open Terrain Tiles on AWS and are saved with the course.
- "Plays like" uses common rules of thumb: 1% longer per mph into the wind, 0.5% shorter per mph of helping wind, about 2 yards per 10°F on a 250 yard shot, and a yard for every yard up or down. It shows only from 40 to 280 yards and in winds up to 30 mph. In a stronger wind the app suggests no club. Weather over an hour old is dropped.
- Rain and sunset show on the Start round page only, never during a round, for the last course played or downloaded in up to two areas. Rain counts as possible from a 30% chance and likely from 60%, over the 4½ hours a round takes. Sunset is worked out on the phone, so it needs no signal, and holes before dark assume 15 minutes each. The page says the forecast can't warn about lightning, so never word it as safe to play.

- The course preview measures from the tee drawn on the map, or another tee box Daniel picks, never from GPS. It says so on screen, because tee markers move. It leaves out wind and hills. It opens from the Courses menu, under Look at the holes. Plans are saved per hole. During a round the hole map shows the planned spots still ahead, and nothing on a hole without a plan.
- Map tools sit behind one Tools button on the hole map. The flag is placed by eye, so it is always called "your flag spot", and the club suggestion doesn't aim at it. Club lines use the usual distances without wind or hills. The arrow to a hidden green is a rough direction, and says when the compass is unsure.
- Green slope is the overall tilt only, from the U.S. government's 3DEP laser surveys (USGS: free, no key), saved with the course. Where the survey is coarser than 3 metres, or a green falls more than one way, the app says it can't tell.
- The volume button: a quick press of either one marks a shot, only while the hole is on screen and no score or scorecard is open. Pressed inside a map tool, it closes the tool. A press held over a second, a second press within 3 seconds, and presses during a phone call are ignored. The buttons don't change the volume while this is on.
- Moving to the next hole: it needs accurate GPS on the next tee for a few seconds. It moves by itself when the hole has a score, or when he reached the green and the tee is over 40 yards from the hole he played. Otherwise it asks. A shot already marked on that tee goes with him, and going back undoes it all. It then asks for any score missing on the hole he left, including friends' scores, but only once for friends, and not for one whose scores he never enters.
- Side games: everyone plays off the golfer with the fewest strokes, and match play and the Nassau are Daniel against each friend. The app counts skins and holes, not money. Last time's group is filled in for the next round.
- A club's miss pattern needs 10 tracked shots of 50 yards or more on a downloaded course. The app can't know his aim, so it assumes his planned spot (if the plan was made before that round), the middle of the green when the club can reach it, or the middle of the hole. It says so on screen.
- The club suggestion changes only when a normal miss with the usual club finds water or sand and another club with 10 full shots does clearly better. It gives a rate, such as "about 1 in 5", from his own shots, and always says which club it replaced and why. With too few shots it only names water in range. A planned spot still ahead is the target instead of the green, with what it plays like when wind or hills change it. A ball he lost counts where he dropped the next one, so trouble can be a little more common than the rate says. Trees, out of bounds, the far side of a coastline, and hazards missing from the map can't be counted.

- Strokes gained compares with published tour averages (Mark Broadie), and shows beside each part what golfers with a similar total usually lose, because long shots cost every amateur the most. A hole counts only when all its shots, putts and the green's place are known. Without first putt lengths it splits off only the drive. Penalties get their own line, because the app doesn't know which shot caused them.
- Official versions are releases tagged `v1.0.<build>`, and only those are offered to friends. The home screen says when a newer one is out, never during a round. Android installs it over the old one.
- The goal's progress uses simple scorecard numbers, and calls a change real only when it is bigger than ordinary luck.

## Still to decide
