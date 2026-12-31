# Temperate rainforest

Original Blender scenery for a temperate rainforest, after the Hoh and Quinault valleys and the Columbia Gorge: five great trees, a mossy snag, two young trees and what lies on the forest floor. Built entirely by `scripts/build-rainforest.py`; no textures or downloaded models.

![Twelve models to one scale beside an alpine pine and a car, then each by itself, and the six far versions](rainforest-preview.jpg)

| Model | File (`../field-props/nature/`) | Height | Across | Triangles | Far version |
| --- | --- | --- | --- | --- | --- |
| `Spruce_Sitka` | `spruce-sitka.glb` | 31 m | 8 × 9.1 m | 1,296 | 68 |
| `Fir_Douglas` | `fir-douglas.glb` | 35 m | 8 × 7.5 m | 1,230 | 68 |
| `Cedar_Red` | `cedar-red.glb` | 27 m | 8.2 × 8.8 m | 1,288 | 70 |
| `Hemlock_Western` | `hemlock-western.glb` | 25 m | 6.9 × 6.6 m | 1,148 | 68 |
| `Maple_Bigleaf` | `maple-bigleaf.glb` | 14.6 m | 13.5 × 12.3 m | 1,588 | 79 |
| `Snag_Mossy` | `snag-mossy.glb` | 12 m | 2.9 m | 320 | 26 |
| `Maple_Vine` | `maple-vine.glb` | 4.6 m | 5.2 × 4.7 m | 478 | |
| `Hemlock_Young` | `hemlock-young.glb` | 5.5 m | 3.4 × 3 m | 412 | |
| `Log_Nurse` | `log-nurse.glb` | 2 m with its seedlings | 11 m long | 430 | |
| `Stump_Mossy` | `stump-mossy.glb` | 2.3 m, 3 m with its huckleberry | 4.3 × 3.7 m | 326 | |
| `Boulder_Mossy` | `boulder-mossy.glb` | 1.7 m | 2.3 × 2.5 m with its fern | 210 | |
| `Fern_Clump` | `fern-clump.glb` | 0.9 m | 2.1 × 1.9 m | 169 | |

- **Parts.** Each file has one root at its ground contact, named as the model, over meshes named `_Wood`, `_Foliage` or `_Stone`. The game tells trunk from leaves by those names: under this much moss, several trunks are greener than they are brown.
- **Below ground.** Trunks go on 1.2 m under y = 0, the log and the boulder about 0.6 m, so a slope never shows their undersides. The two young trees stop at y = 0, because they break.
- **Young trees.** `Maple_Vine` and `Hemlock_Young` are one mesh each. When a car breaks one, `treeSections` (`nature-models.mjs`) sorts its pieces by colour: bark must stay at least as red as it is green, and under 0.3.
- **The log.** `logSections` (`nature-models.mjs`) cuts it into the six lengths it breaks into, at `cuts` in `prop-types.mjs`, and closes the ends in `wood`. The trunk must stay one closed piece along Z, and the largest; seedlings and roots go whole with the length under them.
- **Colours.** Vertex colours, the surfaces' own, in linear RGB. The game bakes the shade.
- **Solids.** Everything is closed and single-sided, except the fern's fronds (single sheets, two-sided) and the far versions' trunks and limbs (open where nothing shows).
- **Far versions.** `Spruce_Sitka_Far` and the rest stand in from about 170 m out. Their crowns are shaped from the full models' own boughs, and their colours are set so that both look the same once the game has baked its shade into them. After changing a great tree, compare the two again: the numbers in `FAR` were fitted to the trees as they are.

## Rebuild

```sh
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python scripts/build-rainforest.py
node scripts/compress-models.mjs assets/nature/field-props/nature/spruce-sitka.glb …
```

The first writes the eighteen `.glb` files, `rainforest.blend` (editable, the models laid out in rows) and the preview; add `-- --models` to leave out the preview, or `-- Fern_Clump Log_Nurse` to export only those. The second packs the files it is given, so give it each one that was rebuilt. The same script always builds the same models.
