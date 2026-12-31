# Giant sequoia grove

Original Blender models for the giant sequoia groves: two colossal sequoias and a young one, the white firs and sugar pines between them, a fallen giant, the Tunnel Log a road drives through, a burnt stump and a manzanita. Built entirely by `scripts/build-sequoia.py`; no textures or downloaded models.

![Five trees at one scale beside a car-sized box, two fallen logs, a burnt stump and a manzanita, and the seven far versions](sequoia-preview.jpg)

| Model | Size | Triangles | Far version |
| --- | --- | --- | --- |
| `Sequoia_Giant` | 64 m tall, 17 m crown | 3,475 | 136 |
| `Sequoia_Ancient` | 56 m tall, 18 m crown | 3,468 | 140 |
| `Sequoia_Young` | 27 m tall, 7.5 m crown | 1,189 | 66 |
| `Fir_White` | 26 m tall, 6 m crown | 1,013 | 66 |
| `Pine_Sugar` | 33 m tall, 12 m crown | 1,200 | 66 |
| `Log_Sequoia` | 27 m long, 5.7 m at the roots | 789 | 34 |
| `Log_Tunnel` | 47 m long, 10.3 m at the roots | 1,458 | 56 |
| `Stump_Sequoia` | 4.2 m tall, 6.5 m across | 430 | |
| `Bush_Manzanita` | 1.05 m tall, 1.5 m across | 200 | |

- **Files.** One GLB a model in `assets/nature/field-props/nature`, named in lower case with dashes: `sequoia-giant.glb`, `sequoia-giant-far.glb`. Each has one root at the ground contact, with the children `<Name>_Wood` and `<Name>_Foliage`: the logs and the stump have only the first, the manzanita only the second.
- **Trunks.** The great sequoias' bark is plates between deep furrows below about 10 to 17 m, single ridges above that, and plain higher still, so most of the detail is where a car passes. The giant has a fire scar on +Z; the ancient's hollow goes right through, from +Z to -Z, and a car drives through it: about 4 m wide up to 2 m high, narrowing to a point near 7 m (`HOLLOW` in `logs.mjs` is what the game leaves open).
- **Below the ground.** Trees and logs go on under y = 0 for slopes: 3.5 m for the great sequoias, 1.2 m for the other trees, and about 1 m for the logs and the stump.
- **The Tunnel Log.** It lies along Z, and the road goes through along X. The opening is 11 m wide (z -5.5 to 5.5) under a flat roof at 5.4 m, with at least 2.7 m of log above. Nothing of either version is inside it.
- **Breaking.** The two logs are cut into the lengths they break into as the rainforest's is (see its README), and split down the middle too. The tunnel log's middle cuts (z ±5.4) fall just inside the opening, so move them with it.
- **Far versions.** The same origin, height and outline as the full models. Their leaves are lumps fitted around the full crown, and their colours are its averages, corrected until renders of the two matched (`TUNE` in the script).
- **Faces.** All single-sided, with no gap that shows an inside, but for the manzanita's leaves, which are single sheets in a double-sided material.

## Rebuild

```sh
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python scripts/build-sequoia.py
node scripts/compress-models.mjs assets/nature/field-props/nature/{sequoia-{giant,ancient,young},fir-white,pine-sugar,log-{sequoia,tunnel}}{,-far}.glb assets/nature/field-props/nature/{stump-sequoia,bush-manzanita}.glb
```

The first writes `sequoia.blend` (editable, the far versions behind the full ones), renders `sequoia-preview.jpg` and exports the GLBs; it stops if a model is over its triangle limit. Add `-- --no-preview` to export the GLBs alone. The second packs them for the download. Every random choice is seeded, so an unchanged script gives the same files.
