# Cube Coach

A CFOP coach for the GAN16 ui Max smart cube. One codebase, two ways to run it:

- **iPhone app**, wrapped with Capacitor, using the phone's own Bluetooth
- **Web page**, opened in Bluefy on iPhone or in Chrome on a computer

It connects to the cube, guides scrambles, times and saves solves, shows each step of CFOP filling in live, replays a solve and shows a better way, trains the cross, F2L, OLL and PLL on the real cube, and backs everything up.

## Working on it

```sh
npm install
npm run dev      # add ?simulate to the address to use a pretend cube, or ?gallery to see every component
npm test
```

With `?simulate`, the three dots at the top open the pretend cube's buttons: every turn as the cube is drawn, wide ones, slices and the whole cube too, the next turn that's asked for, scrambles, wrong turns, whole solves, one with a mistake in it, one step the best way or a long way round, the turns a drill asks for, the next part of today's session, dropouts and failed saves. The same things can be called on `simulate` in the console.

| Folder | What's in it |
| --- | --- |
| `src/cube` | Cube state, how the cube is held, 3D view |
| `src/bluetooth` | One Bluetooth layer each for the web, the iPhone app and the simulator, and the session on top |
| `src/bluetooth/gan` | GAN protocol, adapted from [gan-web-bluetooth](https://github.com/afedotov/gan-web-bluetooth) (MIT) |
| `src/scramble` | Random scrambles, and the guide that catches wrong turns. Solver from [cubejs](https://github.com/ldez/cubejs) (MIT) |
| `src/solve` | Timing, averages and what is recorded for each solve |
| `src/storage` | Solves on this device, and their backups |
| `src/cross`, `src/f2l`, `src/lastlayer` | What to teach about each step |
| `src/review` | Taking a solve apart, and what cost the most |
| `src/training` | What to practise next, and the rules of a drill |
| `src/progress` | Averages, trends, charts and csTimer import |
| `src/cues` | Voice, vibration and the metronome |
| `src/ui` | Design tokens and components, including the step ring |
| `src/app` | What every page shares: the router, the one cube on screen, and the app's state as signals |
| `src/pages` | The screens |
| `ios` | The iPhone project |

## Your data

Solves are saved on the device the moment they end. Turn on backup in Settings to copy them, after each session, to a private repository of your own called `cube-coach-data`. Backup files are only ever added, never changed. The app refuses to back up to a public repository.

## iPhone build

Run the **iPhone app** workflow under Actions. Once it has gone through the finished app in a simulated iPhone, it replaces [the download](https://github.com/AlphaWolfX/cube-coach/releases/download/test-app/CubeCoach.ipa). That app is unsigned, so install it with a tool that signs it with your own Apple account. Install over the old version to keep your data; deleting the app deletes what it saved.
