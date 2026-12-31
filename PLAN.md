# Tellus Explorer: Build Plan (draft 1)

> STATUS (2026-12-31): M0 to M2 (foundation, map and exploration, lore library) and M5 (bastions, built ahead of order) run locally, along with the Nightbloom starter map, bastion markers on the hex map and painted terrain art. M3 (characters, calendar, downtime, crafting, the DM inbox) and M4 (puzzle boxes: riddle, sequence, lattice and ring locks) are built and run locally. M6 (factions, standing and rank-gated work, heat, clocks, the "Where next?" board, Discord announcements by webhook, live updates) and M7 (a second campaign stood up from the DM screens alone, campaign backup, restore, copy and fresh-start templates) are built and run locally. Every milestone in section 11 is now built; the extras README.md lists under "Not built yet" are what remains. Not yet deployed: that needs the DM's Cloudflare sign-in and a Discord application. README.md lists what exists and what was left out. Tellus Explorer is the name of the whole project: one site for every campaign set on Tellus. The first campaign is **The Nightbloom Saga**.
>
> Decided by the DM on 2026-12-16: sign in with Discord; 2024 rules as the base ruleset, with room for additions, house rules and special cases (so the ruleset is data, and each campaign can override or extend it); the first campaign is The Nightbloom Saga, not the Firelands.

An always-on campaign companion for a D&D-style hex crawl. The DM records what happened at the table; players log in
between sessions to see the map they have uncovered, read the lore they have found, spend downtime days, work on
puzzle boxes and build their bastions. One deployment hosts many campaigns, each with its own map, places, lore and rules data.

How it differs from Virband: Virband is a live tactics game the DM hosts for one night. This is the slow layer around
the table: no combat engine, nobody has to be online at the same time, and it never goes to sleep.

## 1. Design principles

1. **The server owns the truth and the secrets.** As in Virband, a player's browser is only ever sent what that player
   has discovered. Undiscovered hexes, lore, puzzle solutions and DM notes never leave the server.
2. **Content is data, features are modules.** A campaign is a bundle of data (maps, hexes, lore, items, recipes,
   activities, puzzles). Features are code modules that plug into a small core. A new campaign needs no code;
   a new feature does not touch the old ones.
3. **Everything that changes the game goes through one list of effects.** Granting an item, revealing a hex,
   unlocking lore, changing reputation: the same dozen "effect" verbs are used by downtime results, puzzle rewards,
   bastion orders and the DM's own grant button. One place to log, undo and notify.
4. **Protect the DM's time.** Every feature that sends the DM homework is designed to be answered in two clicks,
   or to resolve by itself from tables the DM wrote once. This is the main risk of the whole project (section 12).
5. **Phones first for players, desktop first for the DM.** Players will do downtime from the couch; the DM's editors
   need a big screen.

## 2. Hosting and stack

| Piece | Choice | Why |
| --- | --- | --- |
| App and API | One Cloudflare Worker, site files served as Workers Static Assets | Always on, no PC to leave running, one deploy |
| Database | D1 (SQLite) | Relational data, plain SQL migrations, easy export |
| Images | R2 | Map tiles, lore art, portraits, bastion art |
| Live updates (later) | One Durable Object per campaign, hibernating WebSockets | Only for "the map updates on everyone's phone as the DM reveals a hex" |
| Language | TypeScript everywhere, shared rules code between server and browser | Same as Virband |
| UI | Vite + React, SVG for maps and the bastion editor | Many forms and editors; Virband's hand-rolled DOM would not scale to this |
| Server routing | Hono, zod for validating every request | Small, well suited to Workers |
| CLI | `cf` 1.0 | Cloudflare's current default for new projects |
| Notifications | A Discord webhook per campaign, plus an in-app inbox | Your group already lives in Discord; no email system needed |

**Cost: $0 is realistic.** Free-plan limits read from Cloudflare's docs on 2026-12-16: Workers 100,000 requests a day and
10 ms of CPU per request; static files free and unlimited; D1 5 million rows read and 100,000 written a day, 500 MB per
database; R2 10 GB and free downloads; Durable Objects available on the free plan (SQLite storage only). A campaign of
six people will use well under 1% of that. Two things follow from the limits: images are shrunk and converted in the
browser before upload (so the Worker never does heavy CPU work and we do not need the paid Images product), and one
shared database holds every campaign. If it ever outgrows free, the paid plan is $5 a month.

**Login.** My recommendation is "Sign in with Discord" plus invite links: the DM creates a campaign, sends an invite
link, the player signs in with Discord and claims a character. No passwords stored. It needs a free Discord developer
application (ten minutes, yours to create). Alternative if you would rather not: emailed one-time codes through
Cloudflare Access (free up to 50 people, no login code for me to write, but less friendly).

**Roles per campaign:** owner (DM), co-DM, player, spectator (read-only, for a friend following along).

## 3. How it is put together

```
shared/            pure code, no network: hex maths, dice, effects, visibility filter, rules for activities and puzzles
modules/
  core/            campaigns, members, roles, event log, DM inbox, notifications, uploads, import/export
  map/             maps, hexes, places, discovery, map tiles
  lore/            library entries, reveals, journal, handouts
  characters/      light character sheet, inventory, items, gold
  calendar/        campaign calendar, downtime days, clocks
  downtime/        activity engine + one file per kind of activity
  puzzles/         puzzle box engine + one folder per kind of puzzle
  bastion/         proposals, layout editor, facilities, orders
  factions/        guilds, reputation, contacts, heat
worker/            the Cloudflare Worker: mounts each module's routes
web/               the browser app: mounts each module's player screens and DM screens
tests/             rule tests, bots, and the leak test
```

Each module has the same five parts: its database tables (a migration file), its routes, its pure rules, its player
screens, its DM screens, and a description of the content it can import and export. Adding "ship management" or
"hireling expeditions" later is a new folder and a line in the module list.

**Content and state are kept apart.** Content is what the DM authors (this hex is dune, this recipe needs two
sandbloom, this lore entry reads so). State is what happened (the party found the hex, Fahar holds three sandbloom).
That split is what makes a campaign exportable as a file, reusable with another group, and shareable as a template.

**The event log.** Every change is written as an event: who, when, what, and the effects applied. It gives an audit
trail, an undo for the DM, the campaign timeline, the activity feed, and the Discord messages, all from one table.

**The effects** (the complete starting list): grant or remove item, add or remove gold, reveal lore (or a stage of it),
reveal hex or place, change reputation, add heat, add contact, grant puzzle box, grant downtime days, start or advance
a project, tick a clock, send a notification, raise a DM inbox item.

## 4. Map and exploration

- **Maps nest.** A map is one of three kinds: a **hex map** (the overworld, or the Vir hive), a **pin map** (a picture
  with marked places: a town, a temple district), or a **node map** (rooms joined by paths: a dungeon, a tunnel web).
  Any hex, pin or node can open a child map. That one rule covers "this hex is just wilderness", "this hex has a
  simple delve" and "this hex is a whole place you can walk around in".
- **What a hex can hold:**
  - *Wilderness:* terrain, a forage table, the DM's notes, and any number of features to find (a spring, a wreck, a shrine).
  - *A site (simple):* one card with art and text, a status (rumoured, found, cleared), and optionally a short chain
    of scenes. The fire hydra is a site.
  - *A location (detailed):* a child map with its own fog. Sanspire is a pin map; the hive is a hex map.
- **Five stages of knowing a hex:** hidden, rumoured (a "?" on the map), sighted (terrain known), visited, explored
  (every feature found). Features are discovered one by one.
- **Your own art.** The DM uploads a map picture and lines a hex grid up over it (size, offset, flat or pointy
  hexes). A campaign with no art yet gets drawn terrain hexes with icons, so nothing waits on artwork.
- **No peeking.** When the DM uploads a map, their browser cuts it into one small picture per hex. Players are only
  sent the pieces they have uncovered. If the whole picture were sent and merely covered up, anyone curious could find it.
- **Session mode for the DM:** a fast screen for the table or the morning after. Click hexes to reveal them, drop the
  party marker, mark a site cleared, hand out lore, items and puzzle boxes, advance the calendar, award downtime days,
  and write a three-line recap. Everything done in one sitting is grouped as "Session 14" in the timeline.
- **Travel helper:** pick a start and an end, see the days by terrain. A planning aid, not a rule enforcer.
- **Player pins and notes** on the map ("come back with rope"), private or shared with the party.
- Since this is not combat-centred, sites and locations record what was found and what changed. They do not run fights.

## 5. Lore library

- Entries with a title, text, pictures, tags and a category (people, places, factions, gods, history, creatures,
  items, rumours). Links between entries; a link to something undiscovered shows as "???".
- **Staged reveals.** An entry can have several stages: a rumour, what is commonly known, the truth. Each stage is
  unlocked separately, so learning more about the Vir rewrites the same page instead of adding a fifth one.
- **Party knowledge and private knowledge.** Most lore is revealed to the whole party. Any reveal can instead go to
  one character (a secret only that player and the DM can see), and that player may choose to share it.
- **Rumours can be false,** and are marked as rumours until confirmed or debunked.
- **Journal and timeline:** session recaps, the campaign calendar, and each player's own notes. Search across all of it.
- "New since you last looked" markers.
- Seed content shared by every campaign on Tellus: the handouts kept in Virband's `setting/tellus.md` (the history of
  Tellus and the twelve gods), built in as a lore pack any campaign can bring in. `setting/firelands.md` and Virband's
  lore cards belong to the Firelands campaign and are not loaded for The Nightbloom Saga.

## 6. Characters, time and downtime

**A light character sheet,** not a full one: name, portrait, class and level, skill and tool bonuses (for the rolls),
languages, inventory, gold, downtime days. The player fills it in; the DM approves changes. The list of skills and
tools is campaign data, so a non-5e campaign can swap it out.

**The calendar.** Each campaign has its own calendar (month names, week length, seasons). The DM advances it. Downtime
days are a currency the DM awards ("ten days pass in Sanspire: everyone gets ten"). No real-world timers: nothing
finishes "in 8 hours", because that turns a campaign tool into a phone game.

**Where you are matters.** What a character can do depends on where the party is: the terrain of the hex and the
facilities of the settlement (a library, a market, a guild hall, a temple, a workshop).

**An activity is a data entry:** where it is offered, what it costs (days, gold, items), what is rolled (skill and
difficulty, or a table), what each result does (a list of effects with story text), and who settles it:

- **Automatic:** the server rolls, shows the dice, applies the result. The DM sees it in the feed and can undo it.
- **DM's call:** the player writes one or two lines of intent and spends the days. The DM gets an inbox card with the
  roll already made and buttons for the usual outcomes, and can type a line of story. Virband's lore cards work the same way.

**Starter set of activities:**

| Activity | What it does |
| --- | --- |
| Forage | Survival or Nature against the hex's table; yields alchemy and herbalism ingredients by terrain and season |
| Craft | A recipe: ingredients + tool + days + gold makes an item. Multi-day projects with a progress bar; two characters can share one |
| Brew and compound | Alchemy and herbalism recipes; unknown recipes can be discovered by experiment |
| Network | Make contacts, hear rumours (which become lore entries or "?" marks on the map) |
| Guild work | Earn coin and rank in a guild; rank unlocks services and jobs |
| Thieves' guild jobs | Casing, fencing, small heists: better pay, and **heat** that builds up and hands the DM story hooks |
| Research | At a library or temple: unlock a lore stage, or buy a hint for a puzzle box |
| Train | Learn a tool or language over many days |
| Work for wages | The safe option |
| Temple service | Favour with one of the gods of Tellus; small blessings |
| Carouse, gamble, pit-fight | Risky gold, contacts, complications (Garandos would approve) |
| Scout | Spend days to sight or rumour hexes next to where the party is based |
| Correspondence | Write to an NPC; the DM answers in character when they have time |
| Bastion work | Build, upgrade, and issue orders (section 8) |

**Factions.** Guilds, temples, courts and crews each have a reputation track per character, ranks, and contacts (named
NPCs you know there). Reputation gates activities and prices.

**Trading.** Players can hand items and gold to each other, and there is a party stash.

## 7. Puzzle boxes

A puzzle box is an item. Opening it in your inventory opens the puzzle.

- **A box is a stack of layers.** Each layer has a puzzle, optional requirements to even attempt it, and a reward
  (effects) when solved: usually "the next layer opens", sometimes lore, an item, a map reveal.
- **Requirements ("extra components"):** an item to socket (a gem, a key, a Vir reagent), a lore entry the party must
  know, a hex someone must have visited, a word learned at the table, a date on the campaign calendar, or a second
  character's half of the mechanism. A locked layer says what kind of thing is missing, in as much or as little
  detail as the DM writes ("a hexagonal socket, cold to the touch").
- **Simple boxes** are one layer, no requirements. The DM can award one in two clicks from a generator with a
  difficulty setting.
- **Puzzle kinds are plug-ins.** Each kind supplies four things: its settings form for the DM, its rules on the server
  (which check every move or answer), its screen for the player, and optionally a generator. Starter kinds:
  1. Cipher (the key is somewhere in the lore library)
  2. Ring lock (rotate concentric rings to line up symbols)
  3. Sliding tiles
  4. Lights-out grid
  5. Path or pipe connection (route the glowing line through the runes)
  6. Sequence lock (press the studs in the right order; feedback like a code-breaking game)
  7. Jigsaw from any picture the DM uploads (a torn map, a broken tablet)
  8. Riddle or word lock (typed answer, several accepted spellings)
  Later: nonogram, weights and scales, constellation tracing, a two-player box where each sees half.
- **Answers stay on the server.** The browser is sent the puzzle's current state, never its solution.
- **Brute force guard:** guess-style locks jam for a while after several wrong tries (DM-set).
- **Hints** cost a downtime day of research, or the DM can grant one.
- **Boxes can change hands,** and the DM can see everyone's progress and nudge a stuck layer open.
- It fits Tellus well: Old Empire arcanomechanical relics, modron clockwork, a contract box of Bureaos that opens only
  to the right sworn words, one of Randall's that is mostly a joke.

## 8. Bastions

**The bastion system is Bastionmaker** (found 2026-12-17): https://github.com/tellesus/Bastionmaker, live at
https://bastions.nextfic.com. It is the starting point for this module. What it already has:

- `public/js/engine.js`: a rules engine with no screen code and dice you can swap out for tests. It covers building,
  enlarging, walls, orders (cost, days, results into the stores), bastion events, attacks, defenders, lieutenants,
  gambling, and optional Ravenloft hauntings. 17 tests, all passing.
- `public/js/data.js`: 64 special facilities as data (29 Dungeon Master's Guide, 8 Forgotten Realms, 10 Eberron,
  8 Ravenloft, 9 Arcana Unleashed), with prerequisites, slot limits by level, the six basic rooms, and the event,
  treasure and haunting tables. Rules text is summarised, not copied.
- A map: each facility painted onto a 5-foot grid across named floors, within its space limit (4, 16 or 36 squares).
- Storage: one row per bastion holding the whole bastion as one piece of data, with a version number so two people
  can't overwrite each other.

What changes when it moves in here:

- Bastionmaker has no accounts (the campaign link is the key). Here a bastion belongs to a character, the DM approves
  it, and the server runs the turn and rolls the dice, so results can't be re-rolled in the browser.
- Its "days" become the campaign's downtime days, and its log lines go to the campaign timeline.
- The proposal step, art upload, DM approval and a place on the hex map are new (below).
- Factions and memberships in the prerequisites come from the campaign's rules settings, so Tellus groups can be
  added alongside or instead of the book ones.

- **Proposal:** the player picks a hex or a place on a map they have discovered, gives the bastion a name and a
  description, and uploads art. The DM gets an inbox card: approve, approve with edits, or send back with a note.
  Nothing a player uploads is visible to anyone but them and the DM until it is approved.
- **Layout editor:** an interactive floor plan on a square grid. Drag facilities out of a palette, resize within their
  allowed sizes, rotate, connect with doors and corridors, add floors, label rooms, drop decorations. The plan snaps,
  checks the space budget, and saves as data, so it can be drawn in any art style later.
- **Facilities and orders:** each facility is a data entry (size, cost, build time, what orders it accepts, what those
  yield). Orders are downtime activities, so they use the same days, dice, effects and DM inbox as everything else.
  A workshop in your bastion counts as a facility for crafting; a library for research.
- **Bastion turns** tick with the campaign calendar. Hirelings, defenders and events are DM-written tables.
- A bastion appears on the map for the whole party and has its own page: art, description, plan, history.
- **Uploads:** shrunk and converted in the browser, 5 MB limit, pictures only, location data stripped.

## 9. DM tools (beyond session mode)

- **One inbox** for everything waiting on the DM: bastion proposals, art, activities needing a ruling, character
  sheet changes, letters. Each card is answerable in place.
- **View as player:** see exactly what any one player sees. The quickest way to trust the fog.
- **Editors** for every kind of content, with duplicate and bulk paste (a forage table from a spreadsheet).
- **Grant anything to anyone,** with an optional line of story.
- **Undo** from the event log.
- **Clocks:** named counters that tick as days pass, shown to players or hidden ("The hive breeds: every 3 days").
  When one fills, the DM is told. This is Virband's hive generations, generalised.
- **Export and import** a whole campaign as one file: backups, moving hosts, templates, a blank copy for a new group.

## 10. What else I would include

Worth building:
- **"Where next?" board.** Known rumours and open leads in one list; players mark what interests them. It tells the
  DM what to prepare, which is worth more than most features here.
- **Discord messages** for the things people want to hear about: a project finished, the DM answered, new lore, a
  layer opened.
- **Live reveal.** During a session, hexes the DM reveals appear on everyone's screen at once.
- **Weather and season** from the calendar, feeding forage tables and travel days.
- **Complications.** A small chance on many activities of a twist the DM can pick up (a rival, a debt, a tail).
- **Titles and firsts** ("first to sight the Widebloom"), kept light.
- **A Virband bridge,** later: after a Virband night, bring the gold, reagents and lore cards across, so Vir remains
  become alchemy ingredients here.

Worth leaving out, at least at first:
- A full character sheet or a D&D Beyond link (no dependable way in, and your table already has sheets).
- Any combat.
- Real-time timers and daily login rewards.
- Automatic moderation (you said the DM moderates; agreed).
- AI-written content. It could draft rumour text for the DM one day, but nothing depends on it.

## 11. Milestones

Each one ends with something your group can use.

| # | Milestone | Done means |
| --- | --- | --- |
| M0 | Foundation | Deployed on Cloudflare. Sign in, create a campaign, invite players, roles, event log, DM inbox shell, view-as-player, export |
| M1 | Map and exploration | Upload a map, align hexes, paint terrain, sites and child maps, the five discovery stages, session mode, sliced tiles |
| M2 | Lore library | Entries, staged and private reveals, links, search, journal and recaps. **First real use at your table** |
| M3 | Characters and downtime | Light sheets, inventory, calendar, the activity engine with forage, craft, network, research and wages |
| M4 | Puzzle boxes | The box engine, requirements, four puzzle kinds, the simple-box generator, hints |
| M5 | Bastions | Proposals with art, the layout editor, facilities and orders (built on Bastionmaker's engine and data) |
| M6 | The living world | Factions, guild and thieves' guild work, heat, clocks, Discord messages, live reveal, the "Where next?" board |
| M7 | Second campaign | Stand up a different campaign from scratch using only the DM screens; fix whatever that exposes; templates |

M0 to M2 is the smallest thing worth having and is where I would stop and let you run a session or two before going on.

## 12. Risks and my honest feedback

1. **DM workload is the thing most likely to kill this.** Five players each sending three free-form downtime requests
   a week is fifteen pieces of homework. The plan leans on automatic results from tables you write once, with the
   DM's-call path kept for the interesting cases. I would start with most activities automatic and see how it feels.
2. **Scope.** This is three or four products (a map tracker, a wiki, a downtime game, a puzzle arcade, a base builder).
   Virband's own notes say its features got far ahead of its playtesting. The milestone order is chosen so that
   stopping after any one still leaves a finished tool.
3. **Content takes longer than code.** Forage tables, recipes, lore entries and hand-made puzzle boxes are your hours,
   not mine. Generators, templates, duplicate and bulk paste are in the plan for that reason, and I can draft starter
   tables from your handouts for you to edit.
4. **Good puzzles are hard to make.** Generated ones are fine as small rewards. The memorable multi-layer boxes will be
   hand-built for story moments, perhaps three or four a campaign. I would not promise more than that.
5. **Hidden information leaks are easy to cause by accident.** There will be an automatic "leak test" that plays a
   campaign with bots and fails if any reply to a player mentions something they have not discovered, as Virband's map test does.
6. **Rules text.** Like Virband, everything is written in our own words and the rules are data. Skill names and the
   like are fine; book text is not copied in.
7. **Downtime can unbalance the table** if one player grinds gold. Days are only ever awarded by the DM, everything is
   logged, and anything above a value you set can require approval.

## 13. Questions for you (my default in brackets)

Answered 2026-12-16: 2 (Discord), 3 (2024 rules, extensible), 6 (no: The Nightbloom Saga). Answered 2026-12-17: 1 (Bastionmaker). Answered 2026-12-31: 5 (yes: most downtime resolves automatically, and the DM can undo). Still open: 4, 7.


1. ~~Where is the bastion system?~~ Answered 2026-12-17: github.com/tellesus/Bastionmaker (see section 8).
2. Login with Discord, or emailed codes? [Discord]
3. Which rules does your table use for downtime and crafting: 2014, 2024, or house rules? [activities as data, tuned to your answer]
4. Should discoveries be shared by the whole party, with secrets as the exception? [yes]
5. Should most downtime resolve automatically, with the DM able to undo? [yes]
6. Is the first campaign the Firelands, using the map in Virband's `setting/` folder? [answered: no, it is The Nightbloom Saga]
7. Stay at $0 hosting? [yes]
