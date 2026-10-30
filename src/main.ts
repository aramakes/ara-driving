// Boot: load the shared profile and this game's save, build the game, run it in fixed steps.
import type { CatalogueItem, ChatterLine, Find, Goal, GuideLine, Landmark, Place, QuestText, RadioLine, Rank, Regular, Sky, Station, StoryPlace, TownEventCard, VoiceLine } from '../schemas/content.ts';
import { touch } from '../schemas/profile.ts';
import { getGameSave, getPlayer, putPlayer } from '../kit/profile.ts';
import catalogue from './data/catalogue.json';
import chatter from './data/chatter.json';
import events from './data/events.json';
import finds from './data/finds.json';
import goals from './data/goals.json';
import guideLines from './data/guide.json';
import landmarks from './data/landmarks.json';
import places from './data/places.json';
import quests from './data/quests.json';
import radioLines from './data/radio.json';
import ranks from './data/ranks.json';
import regulars from './data/regulars.json';
import skies from './data/skies.json';
import stations from './data/stations.json';
import stories from './data/stories.json';
import voiceLines from './data/voice.json';
import { InputRouter, FloatingJoystick, freshHeld } from './input/schemes.ts';
import { emptySave, GAME_ID, SAVE_KEY, saveErrors, type DriveSave } from './save.ts';
import { Game, STEP } from './sim/game.ts';
import { App, ProfileWallet } from './ui/app.ts';
import { RadioHost } from './ui/radio.ts';
import { Sound } from './ui/sound.ts';
import { SpeechBackend, VoiceGuide } from './ui/voice.ts';
import { View } from './view/scene.ts';

const touchDevice = matchMedia('(pointer: coarse)').matches;
const stored = await getGameSave<DriveSave>(SAVE_KEY);
const merged = stored ? { ...emptySave(touchDevice), ...stored } : null; // a save from before a field existed takes its default
const save = merged && !saveErrors(merged).length ? merged : emptySave(touchDevice);

let player = await getPlayer();
const wallet = new ProfileWallet(player);
const game = new Game({ places: places as Place[], quests: quests as QuestText[], regulars: regulars as Regular[], finds: finds as Find[], goals: goals as Goal[] }, wallet, { carId: save.car, fuel: save.fuel[save.car], damage: save.dmg[save.car], progress: save.progress, day: new Date().toLocaleDateString('en-CA'), events: events as TownEventCard[] });

const sound = new Sound();
const canvas = document.getElementById('scene') as HTMLCanvasElement;
const items = catalogue as CatalogueItem[];
const view = new View(canvas, game, (id) => items.find((c) => c.id === id), { landmarks: landmarks as Landmark[], skies: skies as Sky[], stories: stories as StoryPlace[] });
view.index = save.camera;
view.setQuality(save.graphics);
view.bodyStyle = save.body;
view.setCar(save.designs[save.car] ?? {}, save.driver);

const speech = new SpeechBackend();
let app: App;
const voice = new VoiceGuide(voiceLines as VoiceLine[], speech, (text, key) => app?.banner(text, key === 'fuel_critical'), () => sound.chime());
voice.muted = sound.muted = save.muted;
const router = new InputRouter(new FloatingJoystick(freshHeld()), (id) => app?.toast(`${id === 'tilt' ? 'Tilt' : id} is not available here`));
app = new App(game, view, wallet, save, router, voice, sound, items, new RadioHost(radioLines as RadioLine[]), stations as Station[], { guide: guideLines as GuideLine[], chatter: chatter as ChatterLine[], ranks: ranks as Rank[], stories: stories as StoryPlace[] });

let running = false;
const enter = async () => {
  await app.applyScheme(save.input);
  app.tuneRadio();
  app.guide.fire('take_job');
  if (!running) {
    player = touch(wallet.player, GAME_ID, new Date().toISOString());
    wallet.player = player;
    void putPlayer(player);
  }
  document.getElementById('title')!.style.display = 'none';
  document.getElementById('hud')!.hidden = false;
  running = true;
  app.refreshPoints();
};
const start = document.getElementById('start') as HTMLButtonElement;
start.onclick = async () => {
  // Sound and speech may only start inside a tap, as may the tilt permission.
  sound.unlock();
  speech.unlock();
  if (!save.picked) {
    document.getElementById('title')!.style.display = 'none';
    app.openPick(() => void enter()); // first run: spin the cars and pick one to start in
    return;
  }
  await enter();
};

let last = performance.now(), acc = 0;
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (running && !app.paused) {
    acc += dt;
    while (acc >= STEP) {
      game.step(router.step(STEP, Math.abs(game.player.speed) / game.player.vMax, document.hidden));
      acc -= STEP;
    }
  }
  view.frame(dt, router.intent.steer, router.intent.brake);
  if (running) app.frame(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

addEventListener('pagehide', () => app.store());
document.addEventListener('visibilitychange', () => { if (document.hidden) app.store(); });

// Test hook for the browser smoke run.
(window as unknown as { ara: unknown }).ara = { game, app, view, wallet };
