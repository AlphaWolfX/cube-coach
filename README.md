# Cube Coach

A CFOP coach for the GAN16 ui Max smart cube. One codebase, two ways to run it:

- **iPhone app**, wrapped with Capacitor, using the phone's own Bluetooth
- **Web page**, opened in Bluefy on iPhone or in Chrome on a computer

So far it connects to the cube and follows its turns and tilt, on a plain test screen.

## Working on it

```sh
npm install
npm run dev      # add ?simulate to the address to use a pretend cube
npm test
```

| Folder | What's in it |
| --- | --- |
| `src/cube` | Cube state, how the cube is held, 3D view |
| `src/bluetooth` | One Bluetooth layer each for the web, the iPhone app and the simulator, and the session on top |
| `src/bluetooth/gan` | GAN protocol, adapted from [gan-web-bluetooth](https://github.com/afedotov/gan-web-bluetooth) (MIT) |
| `ios` | The iPhone project |

## iPhone build

Run the **iPhone app** workflow under Actions, then download `CubeCoach-iphone`. The app inside is unsigned, so install it with a tool that signs it with your own Apple account. Install over the old version to keep your data; deleting the app deletes what it saved.
