# Tidehallow

An original god game for the browser, built with Vite, Three.js and WebGL 2.
You shape an island for the Lanternkin, keep them above a tide that climbs higher each time, and drive out the Thornkin.

    npm install
    npm run dev      # play
    npm run build    # static build in dist/
    npm test         # simulation tests

Press **V** in the game, or use the cube button, to switch between the 3D view and a pixelated 2.5D one.

- `src/sim/`: rules, land, tides, powers and the rival AI. No browser code, so it runs in Node.
- `src/render/`: shaders, procedural models, effects and camera.
- `src/ui/`, `src/audio.js`: interface and synthesised sound.
- `test/balance.mjs`: plays AI against AI, e.g. `node test/balance.mjs 0.4 0.4 1 2`.

Tune costs in `POWERS`, settlement growth in `TIERS` (`src/sim/game.js`) and rival behaviour in `src/sim/ai.js`.
