# Connect the Claude app to your golf data

This lets you ask Claude about your golf in the Claude app, on your phone or computer. It costs nothing.

**How it works.** Claude can't reach into another app on your phone, so Claude Caddie sends a copy of your golf summaries to a small private service in your own Cloudflare account. Claude reads them there. Claude can look, and can suggest advice, but nothing is saved until you keep it in the app.

**What is sent:** course names, dates, scores, putts, penalties, your answers to the questions after a round, shot lengths, club distances, your distances to the green when you ask a question on the course, and the hole lengths, hazards and planned shots of a course you ask a game plan for. Advice you kept is sent too, so Claude can follow up. Your GPS positions are never sent.

You need a Claude account, the Claude Caddie app on your phone and a computer with a web browser. You do this once.

## 1. Create the service (computer)
Everyone needs their own service. Never share one, because it holds one golfer's data.

First, create a free account at [dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up). Choose the Free plan. Don't add a card. You also need a free [GitHub](https://github.com/signup) account.

**If you got Claude Caddie from Daniel:**
1. Open [this setup page](https://deploy.workers.cloudflare.com/?url=https://github.com/danielwilkinson03/Claude-Caddie/tree/main/server) and sign in to Cloudflare.
2. Connect your GitHub account when it asks. Cloudflare puts your own copy of the service there.
3. Leave the names it fills in as they are, and choose to create anything it says is new.
4. Select **Create and deploy** and wait for it to finish.
5. Copy the address it shows. It ends in `workers.dev`. Opening it should say "Claude Caddie is running."

**If you are Daniel**, who owns the repository:
1. Open **Workers & Pages**, then select **Create application** and **GitHub**.
2. Sign in to GitHub if asked. When it asks which repositories to allow, pick only **Claude-Caddie**.
3. Select **Claude-Caddie**, then fill in:
   - Project name: `claude-caddie` (exactly this)
   - Root directory, which may be under advanced settings: `server`
   - Leave everything else as it is.
4. Select **Save and Deploy** and wait for it to finish.
5. Copy the address it shows. It ends in `workers.dev`. Opening it should say "Claude Caddie is running."

## 2. Connect your phone
Do this straight after step 1, because the first phone to connect owns the service.
1. In Claude Caddie, open **Settings**.
2. Under **Claude**, type or paste the address and tap **Connect**. It should say "Connected."

## 3. Connect Claude (computer)
1. Go to [claude.ai/customize/connectors](https://claude.ai/customize/connectors) and choose **Add custom connector**.
2. Enter the address shown in Claude Caddie's Settings. It is the same address with `/mcp` at the end.
3. If it asks how to sign in, choose **OAuth** or **Sign in now**. Add the connector, then choose **Connect**.
4. A page asks for a code. On your phone, tap **Get a code** in Claude Caddie's Settings and type it in.
5. The first time Claude uses the connector, choose to always allow it. That is safe: it can only read your golf data and send suggestions, which wait for your OK in Claude Caddie.

It now works in the Claude app on your phone too, because connectors belong to your Claude account.

## 4. Try it
In Claude Caddie, tap **Ask Claude** and pick a question. The Claude app opens with it typed in. Tap send.

For a game plan, download the course first. Then tap **Ask Claude** and **Game plan from Claude**, and send the question. When Claude says it has sent the plan, go back to Claude Caddie and keep the holes you like. You need signal for this part. After that, the plan works without signal: look under **Courses**, or tap **Ask Claude** on the hole.

## Starting over
You need this if you reinstall Claude Caddie or change phones, or if it says the service is already connected to another copy of the app.

- If the old phone still works, tap **Disconnect** in its Settings, then do step 2 on the new one.
- If not, open the `claude-caddie` service in Cloudflare, delete it under its settings, and follow this guide again. If Claude Caddie still shows the old connection, tap **Disconnect**, then **Forget this service** if it asks. Your golf data isn't lost, because the service only holds a copy.
