# ARA Driving roadmap

## Next
- [ ] Check performance on a real phone (the readout is on screen). A PC holds 60 fps at about 430,000 triangles.
- [ ] Hand more to Qwen: street furniture models and cockpit colours, through the generate, check and review loop.
- [ ] Drive into the holes you make in buildings, and save that damage.
- [ ] Finish the research pass: prices, pay, weather and day length.
- [ ] More street variety: dormers, bay windows, deeper loading bays, shop signs.
- [ ] Stations for the emergency services on the map: a fire station, an ambulance station and a police station crews drive out of.
- [ ] Pedestrian stages at signalled junctions, and people waiting at bus stops and getting on.
- [ ] Marks for the player's own driving: running a red, not stopping at a zebra, or blocking a blue light.

## Decided
These differ from real cars and roads on purpose. Played and approved on 2026-10-30, so leave them unless asked.
- Braking at 16 m/s², about twice a real car's. It feels right here.
- Roads 12 m wide against a real 7.3 m.
- Top speeds of 110 to 165 km/h, for now.
- Pedestrians always get out of the way, and are never hit. Drivers always stop at a zebra, where 97% do in life.
- Blue-light crews arrive in under two minutes, against 8-9 minutes in life, so you get to see them come.
- Fuel at 2 L/km in a hatchback against a real 6 L/100 km, cut to a third after play. A tank lasts about 20 km, and fuel is 7-15% of what a run earns.

## Joining up with ARA World

ARA World is a separate game: a side-view world of about 50 places on floors, 12 characters
and 11 houses, built in 2D with Pixi from her own notes. ARA Driving is a 3D town in Three.js. Both are on the ARA Games
host and already share one player profile and one wallet, so the bridge exists.

**The aim:** one town you can drive around and step out into. Drive to a place in ARA Driving, go inside, and you're in
that place in ARA World; come out and your car is where you left it.

**The approach:** keep two games joined by links, not one merged game. The engines are different and each suits what it
does, and ARA World is hers, with her notes as its spec. Nothing here should change how her game works without her say.

### Stage 1: a shared map of places
- [ ] A shared list matching ARA World's places to plots in the town, kept in one file both games can check.
- [ ] Name the town's plots after her places, so the map and the job text use her names.
- [ ] Match up the districts. Hers are homes, downtown, shopping, fun, nature, travel, care and sky; this town has four.
      Most fit (shopping and downtown to Old Town and the Business Quarter, homes to the Garden Suburb). Nature and sky
      don't, and may want new areas at the town's edge.

### Stage 2: drive there, go inside
- [ ] ARA World opens straight at a named place from a link, and offers a way back.
- [ ] A "Go inside" button when you park at a matched place in ARA Driving.
- [ ] Return to the car where you left it, with the game state saved first.
- [ ] Test on the tablet and phone, including going offline.

### Stage 3: shared people and things
- [ ] Her characters as passengers and as the people on the pavements.
- [ ] Deliveries that arrive in ARA World: drive a parcel, and it's in her post box.
- [ ] Things bought in one game show up in the other, through the shared profile.
- [ ] Her house as your home plot: where you park, and where a tow brings you.

### Stage 4: one world
- [ ] A shared map screen, with the same places and districts in both games.
- [ ] Places that exist in both: the train station, the bus stop and the shops, matching inside and out.
- [ ] One start screen in the hub that opens the world, and either way of playing it.

### Her decisions
These belong to her, and need asking before work starts:
- [ ] Which places go where in the town, and whether any stay hidden.
- [ ] Whether her characters appear in the driving game, and which ones.
- [ ] How crashes should work when her world is joined up. The driving game has wrecks and smoke, and her game is
      gentle, so a softer mode may be right when you've come from ARA World.
- [ ] Whether her hidden places (like the Kingdom in the Clouds) can be reached by car at all.

### Things to watch
- Both games write to the same profile, so a change to its shape has to go through the hub first (`kit/` is copied from there).
- ARA World is built for a tablet and ARA Driving for a phone, and links between them have to work on both.
- Both generate content with Qwen, so a shared place list needs one validator, not two that can disagree.
