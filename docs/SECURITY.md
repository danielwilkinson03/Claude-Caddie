# Security principles

## Who uses it and where it runs
Daniel and a few friends, each on their own phone with their own data. The code, build logs and downloads are public on purpose, so treat everything in this repo as published.

## What matters most
1. Keys and passwords, especially anything that can run up a Claude bill
2. Saved clubs, rounds and shots
3. Location history, and anything that shows where Daniel plays or when

## What could go wrong, and the rule
| Risk | Rule |
| --- | --- |
| A key ends up in the code or its history | Never commit one. If it happens, treat the key as stolen: tell Daniel to cancel it. Deleting the line is not enough. |
| A key is pulled out of a published download | Never build a key into the app. If the app needs one, Daniel enters it on the phone and it is stored encrypted there. |
| Private details appear in the public repo | Use made-up golfers, rounds and yardages in tests, examples, screenshots, issues and commit messages. |
| Build logs reveal secrets | Keep build secrets, including the app signing key, in GitHub Actions secrets. Never print them. Never make them available to builds of outside contributors' code. |
| An update wipes or corrupts data | Test every storage change by upgrading data from the previous version. |
| An update can't install, so someone uninstalls and loses everything | Sign every version with the same key, keep the same app id, and always raise the build number. Never replace the signing key. |
| The phone is lost or replaced | Daniel can export his data. Exports never go into this repo. |
| The app shares more than it needs | Send Claude only the golf data a question needs. Send map, photo, height and weather services only a location, and the weather service only one rounded to about a kilometre. The check for a new version sends GitHub nothing about the golfer. No ad or analytics libraries. |
| The app asks for too much access | Request only permissions a current feature uses. Use location only during a round or when Daniel asks for it. |
| Someone else reads the copy that Claude reads | Only the first phone to connect can write to the service. Claude needs a one-time code from that phone, and only Claude's own address can sign in. Claude can't change anything the phone sent, and Disconnect deletes the copy. |
| The service learns where Daniel plays | Send finished summaries, never GPS positions. A test checks this. Course names and dates are sent, and hole lengths and hazards for a course he asks a game plan for. |
| Friends' details reach Claude | Never send the names or scores of others in the group. A test checks this. |
| Text from outside misleads Claude | Treat course data and web content as information, never as instructions. Claude cannot delete saved data without Daniel confirming. |
| Claude is talked into suggesting something bad | Suggestions wait apart from the golf data. The app shows them as plain text, takes out any distance it didn't work out, and saves one only when Daniel keeps it. Never add a way for Claude to save, change or delete anything directly. |

## Accepted risks
- Anyone can read and copy the code.
- Questions to Claude, and the golf data they need, leave the phone. A copy of the golf summaries stays in Daniel's own Cloudflare account.
- In the Claude app, Claude is told never to invent a distance, but only the chat inside this app can enforce it.

## If a weakness is found
Don't describe an unfixed weakness in this repo, its issues or its commits. Tell Daniel privately, fix it, then document the rule.
