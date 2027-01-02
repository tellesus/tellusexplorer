# Tellus Explorer

An always-on campaign companion for hex crawl campaigns set on Tellus. The DM records what the party found at the
table; players sign in between sessions to see the map they have uncovered and read the lore they have learned.
One site holds any number of campaigns. The first is The Nightbloom Saga.

The full design is in [PLAN.md](PLAN.md).

## What exists today (milestones M0 to M7)

**Campaigns and people**
- Sign in with Discord. On your own computer there is also a sign-in by name, for trying things out; it does not exist on the deployed site.
- Create campaigns. Invite people with a link, as player, spectator (read only) or co-DM.
- Sessions: open one when you sit down, close it with a recap that lands in the journal.
- A timeline of everything that happened, with DM-only lines kept from players.
- "View as": the DM can look at any screen as the party or as one player, served by the same code that serves that player.
- Rules: the 2024 skill and tool names as a base, and per campaign you can add, remove or rename them and write house rules.
- Pages refresh by themselves when someone else changes something they show. A player's browser is only told that something changed, and only when the change was for that player; it then asks the server for its own view as usual.

**Map and exploration**
- Hex maps of any size, hexes pointing up or sideways. Paint terrain by dragging.
- Five stages per hex: Hidden, Rumoured, Sighted, Visited, Explored. Brush them on, or move the party marker and the hex becomes Visited with its neighbours Sighted.
- Your own picture under the hexes. You line the grid up over it, and it is cut into one small picture per hex, so a player's browser is only ever sent the hexes that player has seen.
- Places in a hex: a feature, a site, or a location. Each is Hidden, Rumoured (players see a "?" and your rumour line), Found or Cleared.
- Any place can have its own map, either another hex map or a picture with marked places. Players can open it once the place is found. Maps nest as deep as you like.
- Notes on hexes, shared with the party or private.

**Library and journal**
- Lore entries told in stages (rumour, common knowledge, the truth…). Each stage is revealed separately, to the party or to one player as a secret that player can later share.
- `[[Entry Title]]` links between entries, and from hex, place and journal text. A reader who has not found the linked entry sees "???" and is never sent its name.
- Rumours can be marked as confirmed or false. New entries are badged. Search and shelves.
- The history of Tellus and its twelve gods, from the handouts, can be brought into any campaign with one button. It arrives hidden.
- A journal of session recaps and everyone's notes. Private notes are not shown to anyone else, the DM included.

**Party, calendar and downtime**
- Characters with a light sheet: class, level, skill and tool bonuses, languages, notes, a portrait. Everyone sees the card; the sheet, purse and pack are for its player and the DM. A player's changes to class, level, skills and tools wait for the DM's approval.
- Items exist per campaign. Characters carry them, hand them to each other, and share a party stash.
- A calendar the DM can rename (months, weekdays, seasons, the year). Moving it on can hand every character downtime days, and calls bastion turns as they come round.
- Downtime activities are data the DM writes: where each can be done (the land the party stands on, what the places there offer), what it costs, what is rolled and what each result gives. The server rolls. Most settle at once and the DM can undo any of them; an activity marked as the DM's call lands in the DM's inbox with the roll already made.
- Research reveals the next stage of a library entry, for stages the DM gave a research difficulty.
- Recipes and crafting projects: ingredients and gold up front, then days of work from anyone with the right tool.
- A starter set of activities, items and recipes can be added with one button, then changed.
- The DM's inbox: rulings, sheet changes and proposed bastions waiting, with a count on its tab.

**Puzzle boxes**
- A box is a stack of layers. Each layer has a puzzle, optional keys from elsewhere in the campaign (an item to fit, something the party must have learned, a hex somebody visited, a word, a date, a second character's help), hints and a reward.
- Four kinds of puzzle so far: a riddle or word lock, a sequence lock that says how close each try came, a rune lattice, and a ring lock with geared rings. Every move is judged on the server; a player's browser is never sent an answer.
- Hints cost downtime days. Locks that take guesses can seize for a while after too many wrong ones. The DM can free a lock, set a layer back, open it, or give a hint for nothing.
- A "quick box" makes a solvable one-lock box at a chosen difficulty and hands it over in one step. The box builder can also have any layer's puzzle made for it.
- Whoever holds a box works on it; a box in the stash is anybody's. Rewards use the same list of effects as downtime: gold, items, lore, a hex, a recipe, another box.

**Bastions**
- Players propose a bastion and the DM approves it; rooms are placed on a snap-to-grid plan with art by size, and bastion turns issue orders. See PLAN.md section 8.
- A bastion can change hands: its owner offers it to another player, as a gift or in trade for one of theirs, and it passes over when they accept. The DM can found one for a player, or give any bastion to someone outright.

**The living world** (the World tab)
- Factions: guilds, temples, courts, crews. Each character earns standing with each one, standing brings the ranks the DM named, and a downtime activity can be kept for those of a given rank. A faction the party has not heard of is not sent to players, nor is the work it offers.
- People worth knowing, inside a faction or on their own. Meeting one can be what makes a hidden faction known.
- Heat: unwelcome attention per character, raised by risky work and cooled by lying low.
- Clocks: counters for whatever is on its way. One can tick by itself as the calendar moves; when it fills it lands in the DM's inbox with the DM's own note on what happens. Players see only the clocks the DM shows.
- Standing, heat, meeting someone and ticking a clock are all things a downtime result or a puzzle reward can give.
- "Where next?": every unsettled rumour, every place heard of or left unfinished, and any lead someone wrote down, sorted by how many players want to chase it.
- An example guild, thieves' crew, two people and five kinds of work can be brought in with one button, to learn from or rename.

**Discord**
- Paste a channel's webhook address on the Table tab and the party's news is posted there as it happens. Only what every player is told is posted, never DM-only or one-player lines. Kinds of news can be switched off. The address is kept on the server and never sent back to a browser or put in a backup.

**Keeping and moving a campaign** (the Table tab and the home page)
- Download a backup: one file holding the whole campaign and its pictures, or plain JSON without them.
- Bring a campaign in from a file, here or on another copy of the site. It always becomes a new campaign with you as its DM; nothing existing is overwritten.
- Either way there are two ways to bring it: everything as it was (a restore, or a move to another host), or a fresh start for a new group, which keeps maps, places, lore, items, downtime, puzzle boxes, factions and clocks, hides all of it again and leaves out what happened in play.
- "Make a copy" does the same in one step. The owner can delete a campaign for good.

**Not built yet, though the plan mentions it:** maps drawn as rooms joined by lines (only hex maps and
picture maps exist), a travel-time helper, undo outside downtime, seasons changing what downtime offers, and the
remaining kinds of puzzle. A picture transfer that is interrupted cannot be picked up where it stopped: the new
campaign is left without the pictures that did not arrive, and you bring the file in again.

## Run it on your computer

Needs a current Node.js (it was built and tested on v26).

```sh
npm install
npm run dev
```

Open http://localhost:5173 and sign in with any name. To try it as a player, make an invitation on the Table tab and
open the link in a private window, signing in under another name.

Local data lives in `.cloudflare/state`. Delete that folder to start again from nothing.

```sh
npm test            # the rule tests, the access tests and the leak test
npm run typecheck
```

## Put it online

It runs on Cloudflare's free plan: one Worker, a D1 database, an R2 bucket for pictures, and one Durable Object per campaign that carries live updates.

1. Sign in to Cloudflare: `npx cf auth login`
2. Turn on R2 for the account, once, in the Cloudflare dashboard (R2 Object Storage in the left menu). Cloudflare
   only allows this from the dashboard. You do not need to create a bucket.
3. Create a Discord application at https://discord.com/developers/applications. The site's address will be
   `https://tellus-explorer.<your account's workers.dev name>.workers.dev`. On the application's OAuth2 page, add the
   redirect `https://<your site's address>/api/auth/discord/callback`. The client ID is the application ID. The
   client secret comes from Reset Secret on that same page; it is not the public key shown on the first page.
4. Put both in a file named `.prod.vars` (it is ignored by git):

   ```
   DISCORD_CLIENT_ID=...
   DISCORD_CLIENT_SECRET=...
   ```

5. Deploy: `npx cf deploy --secrets-file .prod.vars`. The first deploy creates the database and the bucket and
   reports the site's address. It refuses to run without the two secrets.

Later deploys are just `npm run deploy`; the secrets stay. To change one, edit `.prod.vars` and run step 5 again.

The database sets itself up on the first visit, and
again whenever a new file is added to `migrations/`.

Posting news to a Discord channel is separate from sign-in and needs no application: each DM pastes a channel's
webhook address on their campaign's Table tab.

To use Discord sign-in on your own computer as well, add `http://localhost:5173/api/auth/discord/callback` as a second
redirect and put the same two values in `.dev.vars`.

## How it is laid out

```
cloudflare.config.ts     the Worker, its database, its bucket and the live-update object
migrations/              database tables, applied in order
src/shared/              code both halves use: hex maths, types, rulesets
src/worker/              sign-in, access checks, the database helper, the event log, live updates, Discord
src/modules/<name>/      one feature each
    api.ts               its server routes
    rules.ts             its rules, as plain functions with no I/O
    ui/                  its screens
src/web/                 the app frame: routing, shared controls, styles
src/content/             built-in lore packs
tests/                   rule tests, access tests, the leak test, live and transfer tests
```

A new feature is a new folder in `src/modules/` plus a migration. So far: `core`, `map`, `lore`, `characters`, `downtime`, `puzzles`, `bastion`, `factions`, `clocks` and `board`.

Two rules hold everywhere and the tests enforce them:

- **The server decides what a player may see.** Each module's `rules.ts` has the only functions that build a player's
  copy of anything. `tests/leak.test.ts` fills a campaign with marked secrets and checks that every request a player
  can make returns exactly the marks that player should have, and no others. Add to it with every feature.
- **What the DM wrote is kept apart from what the party found.** Hexes, places and lore are content; their stages and
  reveals are separate tables. Wiping or copying a campaign's progress never touches the content.

Rules text is written in our own words. Only names (skills, tools) come from the SRD.
