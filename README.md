# ARA Driving

A low-poly 3D free-roam driving game for the ARA Games collection. Take jobs, earn Points, buy fuel, unlock cars and style your car and driver. Built phone-first with Three.js.

```
npm install
npm run dev        # play it
npm run check      # types and tests
npm run build
```

## Layout

- `src/sim/` the rules: town, routing, car, fuel, quests. No DOM, so tests and headless runs use the real game.
- `src/input/` the touch schemes and the router that turns them into one `DriveIntent`.
- `src/view/` Three.js: the town, the car and driver, the four cameras.
- `src/ui/` HUD, maps, garage, voice and sound.
- `src/data/` content made by the local model. Do not hand-edit it: change the prompt or validator in `prompts/` and `schemas/content.ts`, then regenerate with `npm run gen -- quests --replace id,id`.
- `kit/` and `schemas/profile.ts` are copied from the ARA Games hub; change them there first.

## Tools

- `node tools/balance.ts` drives full sessions in every car and prints what each one earns.
- `node --env-file=.env.llm tools/review.ts` has the local model review 40 headless sessions. Replay a flagged one with `node tools/review.ts --replay <session>` before acting on it.
- `node tools/smoke.ts` and `node tools/touch-test.ts` play the real build in a browser (run `npx vite preview --port 4179` first).

Points are the hub's shared `coins`. The game deploys to `/ara-driving/` on the same Pages host as the hub, so they share one profile.
