# What Falls

**Rebuild your room, shake it 48 ways with recorded earthquakes, and see which fix helps most.**

![A bedroom after a simulated shake: the bookcase has tipped across the floor](submission/shots/1-after-the-shake.jpg)

**Live page:** https://runra111.github.io/what-falls/ · **Video:** https://youtu.be/BQrsdMjNJ0w

## The problem

In an earthquake, people are often hurt by their own furniture. The Tokyo Fire Department reports that [about 30 to 50% of people injured in recent earthquakes](https://www.tfd.metro.tokyo.lg.jp/content/000010466.pdf) were hurt by furniture that fell, tipped or moved. Official advice says to fix tall furniture to the wall, keep heavy things low and keep the bed clear. That is a long list for a real home, and it does not say what matters most in *your* room.

What Falls is for anyone who lives in a seismic area. Set up the room in about two minutes, press one button, and see what lands on the bed, what blocks the door, and which single change prevents the most trouble.

## Try it

1. Open the site. A furnished bedroom is ready. Change its size and furniture, or start from a kids' room, a studio or an empty room.
2. Choose how strong the shaking is, or one of six real earthquakes, and press **Shake this room**.
3. Watch the shake. Then open **All 48 shakes** to see every run side by side.
4. Press **Find what helps most**. The ranking fills in while the simulations run (about 40 to 80 seconds).
5. Press **Watch before and after** to see both rooms take the same shake.

Works in metric or imperial, with a layout for phone screens, with a keyboard, and offline after the first visit. The room stays on the device. **Copy link** puts the whole room in the link; nothing is uploaded.

## Run and test

Needs Node 24 or newer.

```
npm install
npm run dev            # http://localhost:8104
npm run build          # static site in dist/, works from any sub-path
npm test               # unit and physics tests
npm run test:browser   # main flow at 1440 and 390 px, after a build; needs Microsoft Edge or CHANNEL=chrome
npm run validate       # physics against theory, writes docs/validation.json
node scripts/evaluate.ts bedroom   # the whole search on one example room
```

`.github/workflows/pages.yml` tests, builds and deploys to GitHub Pages.

## How it works

1. **Shaking.** Twelve strong-motion recordings from six earthquakes (Darfield 2010, Christchurch 2011, Kaikoura 2016, Norcia 2016, Anchorage 2018, Ridgecrest 2019). Each shake takes one, turns it, and scales it to the chosen Mercalli intensity and floor.
2. **Room.** Furniture and contents become rigid boxes with mass, centre of gravity and friction. How full a piece is, and where the heavy things sit, sets how easily it tips.
3. **Physics.** [Rapier](https://rapier.rs) solves the contacts at 120 steps a second in web workers. The recorded motion acts in all three directions. Wall brackets are stiff damped springs that let go above their strength.
4. **Many shakes.** 48 shakes vary the recording, direction, strength within the band, friction, masses and bracket strength. A shake *ends badly* if something strikes the space above the bed with 20 J or more, or no 45 cm path is left to the door.
5. **Fixes.** Every fix that fits the room meets exactly the same shakes as the original room. All are screened on the 12 worst shakes, the best six run on all 48, and the winners are combined one at a time while each still helps.
6. **An honest check.** A plan chosen on 48 shakes can flatter itself. The page therefore runs both rooms again on 48 new shakes that played no part in the choice.

```
src/core/     room model, motions, bodies, simulation, ensemble and ranking (no browser code)
src/view/     3D model on the cutting mat (three.js), flat plan and wall of shakes (canvas)
src/pool.ts   worker pool; src/worker.ts runs one shake per message
src/main.ts   the tool; src/how.ts the method page with live checks
scripts/      recordings to motions.bin, validation, evaluation
tests/        core, physics, browser
```

## Is the physics right?

`docs/validation.json`, and live on the **How it works** page:

| Check | Engine | Theory |
|---|---|---|
| Push that tips a 2.1 × 0.6 m block | 0.2852 g | 0.2857 g (b/h) |
| Push that tips a 2 × 0.28 m block | 0.1396 g | 0.1400 g |
| Slide from 1.5 m/s, friction 0.4 | 28.5 cm | 28.7 cm |
| Energy gained by 14 dropped boxes | 0.045% | 0 |
| First impact of a rocking block | 0.517 s | 0.508 s |
| Shaken blocks that overturn, of 432 | 167 (39%) | 186 (43%), Housner's equation |

The verdict is the same in 383 of the 432 cases (89%). The engine loses energy slightly faster than Housner's equation, so it lets a few percent fewer tall pieces fall.

## Results on the example rooms

Intensity VIII, floor 3 of 5, 48 shakes (`docs/evaluation/`):

| Room | End badly | After the plan | On 48 new shakes | First fix |
|---|---|---|---|---|
| Bedroom | 16 | 1 (4 changes) | 14 → 2 | Bracket the bookcase |
| Kids' room | 9 | 0 (2 changes) | 9 → 0 | Move the wall shelf |
| Studio | 12 | 1 (2 changes) | 11 → 1 | Empty the wall shelf |

The first fix differs from room to room, which is the point of simulating yours. These are results of the model, not of real rooms.

## Limits

**This is an educational estimate, not an engineering assessment.** It compares layouts; it cannot say that a room is safe.

- The building never cracks or collapses in the model.
- No opening doors and drawers, breaking glass, carpets or adjustable feet.
- Furniture masses, loads and bracket strength (1,000 N each) are typical values, not measurements.
- Upper floors are only amplified (1 + 2z/h, as in ASCE 7-16); a real building also changes the rhythm of the shaking.
- Twelve recordings cannot stand for every earthquake. Turning acceleration into intensity has a wide scatter.
- 20 J is a yardstick borrowed from explosives safety, not a prediction of injury.
- The tool has not been tested against shake-table experiments or with users.

## Credits

Everything not made for this project, and what it is used for:

- **Recordings:** New Zealand GeoNet programme and its sponsors NHC, Earth Sciences NZ, LINZ, NEMA and MBIE; INGV; SCEDC / Southern California Seismic Network; US Geological Survey through EarthScope. Licences and links in [docs/SOURCES.md](docs/SOURCES.md).
- **Rapier** (Apache-2.0): rigid-body contacts. **three.js** (MIT): 3D drawing. **Geologica** (OFL-1.1): typeface.
- **Vite, TypeScript, Playwright**: build and tests. **ObsPy, NumPy, SciPy**: preparing the recordings.

No template, UI kit, 3D models or stock images are used. The furniture is generated in code.

## AI use

The code, texts and design were written with Claude Code (Anthropic) under the direction of the entrant, Arnur Kuyanov. The app itself uses no AI: every number comes from the simulation.

## Licence

MIT for the code. The recordings keep their own licences.
