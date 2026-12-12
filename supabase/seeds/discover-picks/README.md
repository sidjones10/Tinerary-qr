# Seed plans for discover ("tinerary picks")

Fifteen public, undated plans from Sid's lists of 11 and 12 Dec 2026, so discover
and place mode have something in them. Data: `plans.mjs`. Loader:
`scripts/seed-discover-picks.mjs` (prints SQL; connects to nothing).

## Loading

1. Sid creates the house account by signing up normally with an address he
   controls. Name: `tinerary picks`. Username: `tinerarypicks`. Not a test
   account, not a private account.
2. Thailand first:
   `node scripts/seed-discover-picks.mjs --only thailand > thailand.sql`, run
   it in production (Sid's go-ahead), then look at its page and discover card.
3. The rest: `node scripts/seed-discover-picks.mjs --except thailand`.

Running it twice is safe: a plan the house account already has (same title)
is skipped, never changed. Nothing is deleted. Answers are off on these plans
(`invitations_enabled = false`), so visitors can't join a house plan.

No cover photos are loaded. Add them at `/cover/<plan id>` from the house
account, using photos that are Sid's own or properly licensed.

Tests: `npx vitest run __tests__/discover-picks.test.ts` and
`scripts/test-discover-picks.sh` (throwaway Postgres).

## Web check (12 Dec 2026) and cover ideas

## knight out in mont saint-michel
trip · Mont-Saint-Michel, France · 2 days · 8 stops
- check: La Mère Poulard: still listed by the Mont-Saint-Michel tourist office; check hours and prices.
- cover ideas: the mount from the bridge at blue hour · an empty lane lit by lamps · the abbey cloister

## clothes shopping in singapore
trip · Singapore · 2 days · 10 stops
- changed: Design Orchard closed for renovation in April 2025 and reopened as DORS (Peak Singapore, 30 Jul 2025). Stop renamed.
- changed: Mustafa Centre went back to 24 hours on 6 Sep 2024. Note says "open 24 hours" instead of "open very late".
- check: DORS: reopened July 2025 after renovation; confirm it still runs at 250 Orchard Road.
- cover ideas: Haji Lane murals · a full hawker tray · shopping bags on the MRT

## oaxaca food tour
trip · Oaxaca, Mexico · 3 days · 11 stops
- cover ideas: a tlayuda folded over coals · the smoke aisle · mole negro on a white plate

## mexico city food tour
trip · Mexico City, Mexico · 3 days · 11 stops
- check: Panadería Rosetta, Contramar, El Vilsito, Los Cocuyos: all found in 2025–2026 sources (Michelin Guide listings, OpenTable). Check hours.
- cover ideas: al pastor on the spit · a tostada stall counter · churros and a cup of chocolate

## la food tour
trip · Los Angeles, CA · 2 days · 9 stops
- check: Angels Flight: not looked up; check it is running that day.
- cover ideas: shrimp tacos on a truck ledge · the Grand Central Market neon · a mole flight

## friend date: the post-breakup reset
event · Denver, CO · 1 days · 7 stops
- changed: Red Rocks: the official site says the park opens an hour before sunrise every day and is free on non-event days; on show days it stays open until about 2 p.m. Note changed from "free on non-show mornings".
- changed: Indian Hot Springs: added "the caves are adults only".
- check: Red Rocks: on show days the park closes around 2 p.m.; sunrise is fine. Closing times are set the week of the show.
- check: Indian Hot Springs: open per a June 2026 guide; weekend pool and cave entry is in timed sessions.
- cover ideas: Red Rocks steps at sunrise · two ice creams · steam off the hot springs

## miami weekend with the boys
trip · Miami, FL · 3 days · 10 stops
- cover ideas: the group on a boat deck · stone crab claws · Ocean Drive neon

## miami weekend with the girls
trip · Miami, FL · 3 days · 10 stops
- cover ideas: the Vizcaya gardens · a courtyard lunch table · beach towels in a row

## surf trip in florida
trip · Cocoa Beach, FL · 3 days · 9 stops
- check: Not looked up: Ron Jon, Sebastian Inlet, Kennedy Space Center hours.
- cover ideas: boards on a roof rack · the pier from the water · wax and a sunrise

## the outer banks
trip · Outer Banks, NC · 4 days · 11 stops
- changed: Cape Hatteras Lighthouse: NPS says the lighthouse will not open for climbing in 2026 (restoration). Note changed from "check whether the climb is open".
- changed: Hatteras–Ocracoke ferry: NC Board of Transportation approved a $10 one-way vehicle toll starting 1 Jan 2027 (NCDOT, 5 Nov 2026). It is no longer free. Crossing is about 70 minutes.
- changed: Pea Island: added a warning that storms close NC 12 there (closed Sep, Oct and Nov 2026).
- changed: Bodie Island Lighthouse: added the climbing season (late April to early November, NPS).
- check: Duck Donuts: the Duck, NC shop is still listed on duckdonuts.com; check hours (seasonal).
- check: Cape Hatteras Lighthouse: NPS says no climbing in 2026; check before relying on 2027.
- check: NC 12 on Pea Island closed several times in autumn 2026 after storms; reopened 29 Nov with a one-lane detour.
- cover ideas: a lighthouse against a flat sky · dune sunset silhouettes · the ferry rail

## thailand on a backpacker budget
trip · Bangkok, Thailand · 14 days · 14 stops
route: Bangkok, Chiang Mai and Koh Tao, Thailand (place set to the first city so place mode can match it)
- changed: Night train: long-distance trains left Hua Lamphong for Krung Thep Aphiwat in 2023. Added the station name.
- check: Not looked up: Wat Pho dress code and fee, Elephant Nature Park booking.
- cover ideas: a sleeper train bunk · temple roofs at sunset · a longtail boat on clear water

## cambodia, slow
trip · Siem Reap, Cambodia · 10 days · 13 stops
route: Siem Reap, Phnom Penh and Kampot, Cambodia (place set to the first city so place mode can match it)
- check: La Plantation: still listed (Lonely Planet, tour sites) but nothing dated 2026 found; check the tour is still free.
- check: Phare: shows on sale on pharecircus.org.
- cover ideas: Angkor Wat reflected at dawn · tree roots over a doorway · the Kampot river at dusk

## kazakhstan from almaty
trip · Almaty, Kazakhstan · 7 days · 11 stops
route: Almaty and the lakes, Kazakhstan (place set to the first city so place mode can match it)
- check: Arasan Baths: no closure news found (a 2024 plan to rebuild the Alma-Arasan spring is a different place, up the gorge). Check hours.
- cover ideas: the canyon from the rim · birch trunks in turquoise water · the cathedral through trees

## uzbekistan by train
trip · Tashkent, Uzbekistan · 10 days · 14 stops
route: Tashkent, Samarkand, Bukhara and Khiva, Uzbekistan (place set to the first city so place mode can match it)
- changed: Plov centre: added its local name, Besh Qozon, which is what signs and maps use.
- check: Besh Qozon (Central Asian Plov Centre): running in 2026 (27th anniversary festival, May 2026). Lunch hours not confirmed.
- cover ideas: the Registan lit at night · a train window over the steppe · a blue-tiled doorway

## santorini, the caldera and the port below it
trip · Santorini, Greece · 3 days · 11 stops
- changed: Swim off the rocks past the port: the Ammoudi to Agios Nikolaos route (the path round the cliff) is no longer permitted, under earthquake measures in force until at least 31 Mar 2027 (Euronews, 29 Apr 2026). Stop renamed "A swim at Ammoudi" with a note saying the path is closed.
- changed: Skaros Rock: one of the paths through the ruins is closed for safety. Added "stay off the paths marked closed".
- changed: Akrotiri: added its shorter Monday and Thursday hours.
- changed: Also found: cars are banned on the road down to Ammoudi port (Oia ring road junction) except municipal shuttles, until at least 31 Mar 2027. The plan already walks down.
- check: Sid's draft from general knowledge, not his own trip: swap in the real days and stops if they differ.
- check: Ammoudi Fish Tavern: listed on 2026 guides; Oia tavernas are seasonal, check it is open that month.
- check: Akrotiri: open since 11 Apr 2025 (closed after the Feb 2025 earthquakes); Mon/Thu 8:30–15:30, other days to 18:00–18:30 in season.
- check: Santo Wines: open all year; Nov–Mar Tue–Fri 10:00–18:00, weekends to 20:00, closed Mondays. A winter sunset tasting means getting there by 17:00.
- check: Catamarans with the hot springs stop mostly run April to October.
- cover ideas: Ammoudi from the steps (have it: santorini-card.jpg) · the rim trail looking back at Fira · black sand and blue water
