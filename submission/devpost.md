# What Falls

**Tagline:** Shake your room before an earthquake does

**Track:** the event text we have names no separate tracks; choose the general entry.

**Links:** live page https://runra111.github.io/what-falls/, repository https://github.com/runra111/what-falls, video https://youtu.be/BQrsdMjNJ0w

## Inspiration

In an earthquake, people are often hurt by their own furniture. The Tokyo Fire Department reports that about 30 to 50% of people injured in recent earthquakes were hurt by furniture that fell, tipped or moved.

Official guides give good advice: fix tall furniture, keep heavy things low, keep the bed clear. But the list is long and every room is different. If you do only one thing this weekend, which one should it be?

## What it does

What Falls is for anyone who lives in a seismic area.

1. **Set up your room.** Sizes, bed, wardrobe, shelves, fridge, what is loaded where. Metric or imperial. About two minutes.
2. **Press "Shake this room".** The room shakes 48 times with recorded earthquakes. You see what falls, what lands on the bed and what blocks the door.
3. **Press "Find what helps most".** The tool tries each simple fix against the same 48 shakes, ranks them and combines the best.
4. **Watch before and after.** Both rooms take the same earthquake side by side.

In the example bedroom, 16 of 48 shakes end badly. After four changes, 1 does. On 48 new shakes that played no part in the choice, 14 become 2. In the studio the best first step is different: empty the shelf above the sofa.

**How to try it:** open the live site and press "Shake this room". No account, no install. The layout fits phone screens, and it works offline after the first visit. So far it was tested in Microsoft Edge on Windows only.

It is an educational estimate, not an engineering assessment.

## How we built it

- **Real shaking.** Twelve open strong-motion recordings from six earthquakes in New Zealand, Italy, California and Alaska, filtered and packed into 160 KB.
- **Rigid-body physics.** Each piece becomes a solid with its own mass, centre of gravity and friction. The Rapier engine runs in web workers at 120 steps a second. Wall brackets are springs that tear out above their strength.
- **An ensemble, not one animation.** Each shake varies the recording, direction, strength, friction, masses and brackets. Counts come with 95% ranges.
- **Fair ranking.** Every fix meets exactly the same shakes as the original room, so the difference comes from the fix and not from luck.
- **The model.** three.js draws a scale model on a cutting mat with a true-scale grid. All furniture is generated in code. Soft light builds up over 72 passes when the picture is still.

There is no server. Everything runs in the browser, and the whole room fits in a link.

## Challenges we ran into

- **Is the physics right?** A bookcase rocking on its edge is a hard case for a game engine. We compared it with results that can be worked out separately: the push that tips a block (within 1%), sliding distance (within 1%), energy, and Housner's 1963 rocking equation. Over 432 shaken blocks the engine and the equation agree 89% of the time. The engine lets slightly fewer blocks fall: 39% against 43%. You can run these checks on the "How it works" page.
- **Fooling ourselves.** A plan picked on 48 shakes may only suit those 48. So the tool tests the result on 48 new ones and shows that number as well.
- **Speed.** Ranking fixes means hundreds of simulated earthquakes. All fixes are screened on the 12 worst shakes, and the best six get the full test.

## Accomplishments that we're proud of

- The best first fix changes from room to room, and the tool finds it by simulation, not from a fixed list.
- The same room gives the same count in every test run, in the browser and in Node, so a shared link shows the same result.
- The limits are stated in the product, next to the numbers.

## What we learned

One simulated earthquake says very little: small changes in friction or direction decide whether a bookcase stands. Many shakes and a fair comparison say much more.

## What's next for What Falls

- Compare the model with published shake-table tests of furniture.
- Recordings from more countries, where the licence allows it.
- Opening doors and drawers, and more kinds of furniture.
- More languages.

## Built with

typescript, three.js, rapier, webassembly, web-workers, vite, python, obspy

## Not created by us, and what it was used for

- **Earthquake recordings:** New Zealand GeoNet programme and its sponsors NHC, Earth Sciences NZ, LINZ, NEMA and MBIE (CC BY 3.0 NZ); INGV networks IV and 3A (CC BY 4.0); SCEDC / Southern California Seismic Network; US Geological Survey network NP through EarthScope. Used as the shaking.
- **Rapier** (Apache-2.0): contact physics. **three.js** (MIT): 3D drawing. **Geologica** (OFL): typeface.
- **Vite, TypeScript, Playwright, ObsPy, NumPy, SciPy:** build, tests, preparing the recordings.
- **Safety advice** is linked to its publishers: Natural Hazards Commission (New Zealand), Ready.gov and Earthquake Country Alliance (USA), Civil Protection Department (Italy), Tokyo Fire Department (Japan).
- **AI:** the code, texts and design were written with Claude Code (Anthropic) under the entrant's direction. The app itself uses no AI.
- **Video:** screen recordings of the real app. The fix search is sped up, and the video says so. The rumble was synthesised from the same recorded shaking, and the narration was generated with ElevenLabs (elevenlabs.io).

No template or UI kit was used. All work was done after 14 December 2026.
