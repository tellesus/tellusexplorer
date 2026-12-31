# Tellus Explorer

An always-on campaign companion for hex crawl campaigns set on Tellus. The DM records what the party found at the
table; players sign in between sessions to see the map they have uncovered and read the lore they have learned.
One site holds any number of campaigns. The first is The Nightbloom Saga.

The full design, and what comes later (factions, clocks, Discord announcements, live updates), is in [PLAN.md](PLAN.md).

## What exists today (milestones M0 to M5)

**Campaigns and people**
- Sign in with Discord. On your own computer there is also a sign-in by name, for trying things out; it does not exist on the deployed site.
- Create campaigns. Invite people with a link, as player, spectator (read only) or co-DM.
- Sessions: open one when you sit down, close it with a recap that lands in the journal.
- A timeline of everything that happened, with DM-only lines kept from players.
- "View as": the DM can look at any screen as the party or as one player, served by the same code that serves that player.
- Rules: the 2024 skill and tool names as a base, and per campaign you can add, remove or rename them and write house rules.
- Download a backup of a campaign as one file.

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

**Not built yet, though the plan lists it:** maps drawn as rooms joined by lines (only hex maps and
picture maps exist), a travel-time helper, undo outside downtime, restoring a campaign from a backup file, live updates
(you reload to see changes), Discord announcements, seasons changing what downtime offers, and the remaining kinds of puzzle.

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

It runs on Cloudflare's free plan: one Worker, a D1 database and an R2 bucket for pictures.

1. Sign in to Cloudflare: `npx cf auth login`
2. Deploy: `npm run deploy`. The first deploy creates the database and the bucket. Note the site's address it reports.
3. Create a Discord application at https://discord.com/developers/applications. Under OAuth2, add the redirect
   `https://<your site's address>/api/auth/discord/callback`, and copy the client ID and client secret.
4. Give them to the Worker. Put them in a file named `.prod.vars` (it is ignored by git):

   ```
   DISCORD_CLIENT_ID=...
   DISCORD_CLIENT_SECRET=...
   ```

   then run `npx cf deploy --secrets-file .prod.vars`.

These steps follow Cloudflare's documentation and `cf deploy --dry-run` passes, but a real deploy has not been done
yet, so expect to adjust a detail. If step 2 refuses to deploy because the two secrets are missing, do steps 3 and 4
first using the address Cloudflare shows for the Worker.

Until step 4 is done nobody can sign in to the deployed site. The database sets itself up on the first visit, and
again whenever a new file is added to `migrations/`.

To use Discord sign-in on your own computer as well, add `http://localhost:5173/api/auth/discord/callback` as a second
redirect and put the same two values in `.dev.vars`.

## How it is laid out

```
cloudflare.config.ts     the Worker, its database and its bucket
migrations/              database tables, applied in order
src/shared/              code both halves use: hex maths, types, rulesets
src/worker/              sign-in, access checks, the database helper, the event log
src/modules/<name>/      one feature each
    api.ts               its server routes
    rules.ts             its rules, as plain functions with no I/O
    ui/                  its screens
src/web/                 the app frame: routing, shared controls, styles
src/content/             built-in lore packs
tests/                   rule tests, access tests, the leak test
```

A new feature is a new folder in `src/modules/` plus a migration: `core`, `map` and `lore` are the three so far.

Two rules hold everywhere and the tests enforce them:

- **The server decides what a player may see.** Each module's `rules.ts` has the only functions that build a player's
  copy of anything. `tests/leak.test.ts` fills a campaign with marked secrets and checks that every request a player
  can make returns exactly the marks that player should have, and no others. Add to it with every feature.
- **What the DM wrote is kept apart from what the party found.** Hexes, places and lore are content; their stages and
  reveals are separate tables. Wiping or copying a campaign's progress never touches the content.

Rules text is written in our own words. Only names (skills, tools) come from the SRD.
