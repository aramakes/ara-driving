// Boot: load the shared profile and this game's save, build the game, run it in fixed steps.
import type { CatalogueItem, Place, QuestText, VoiceLine } from '../schemas/content.ts';
import { touch } from '../schemas/profile.ts';
import { getGameSave, getPlayer, putPlayer } from '../kit/profile.ts';
import catalogue from './data/catalogue.json';
import places from './data/places.json';
import quests from './data/quests.json';
import voiceLines from './data/voice.json';
import { InputRouter, FloatingJoystick, freshHeld } from './input/schemes.ts';
import { emptySave, GAME_ID, SAVE_KEY, saveErrors, type DriveSave } from './save.ts';
import { Game, STEP } from './sim/game.ts';
import { App, ProfileWallet } from './ui/app.ts';
import { Sound } from './ui/sound.ts';
import { SpeechBackend, VoiceGuide } from './ui/voice.ts';
import { View } from './view/scene.ts';

const touchDevice = matchMedia('(pointer: coarse)').matches;
const stored = await getGameSave<DriveSave>(SAVE_KEY);
const save = stored && !saveErrors(stored).length ? stored : emptySave(touchDevice);

let player = await getPlayer();
const wallet = new ProfileWallet(player);
const game = new Game({ places: places as Place[], quests: quests as QuestText[] }, wallet, { carId: save.car, fuel: save.fuel[save.car] });

const sound = new Sound();
const canvas = document.getElementById('scene') as HTMLCanvasElement;
const items = catalogue as CatalogueItem[];
const view = new View(canvas, game, (id) => items.find((c) => c.id === id));
view.index = save.camera;
view.setCar(save.designs[save.car] ?? {}, save.driver);

const speech = new SpeechBackend();
let app: App;
const voice = new VoiceGuide(voiceLines as VoiceLine[], speech, (text, key) => app?.banner(text, key === 'fuel_critical'), () => sound.chime());
voice.muted = sound.muted = save.muted;
const router = new InputRouter(new FloatingJoystick(freshHeld()), (id) => app?.toast(`${id === 'tilt' ? 'Tilt' : id} is not available here`));
app = new App(game, view, wallet, save, router, voice, sound, items);

let running = false;
const start = document.getElementById('start') as HTMLButtonElement;
start.onclick = async () => {
  // Sound and speech may only start inside a tap, as may the tilt permission.
  sound.unlock();
  speech.unlock();
  await app.applyScheme(save.input);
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
  view.frame(dt, router.intent.steer);
  if (running) app.frame(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

addEventListener('pagehide', () => app.store());
document.addEventListener('visibilitychange', () => { if (document.hidden) app.store(); });

// Test hook for the browser smoke run.
(window as unknown as { ara: unknown }).ara = { game, app, view, wallet };
