# Pet Crush character art

Each character is made by an AI image tool from a real photo, using the same
style block so the set matches. Keep the original in `source/` and the game
tile (256×256 WebP, transparent, cropped with ~3% margin) next to this file.

| Character | Tile | Source |
|---|---|---|
| Dog | `dog.webp` | `source/dog.png` |
| Cat | `cat.webp` | `source/cat.png` |
| Person 1 (curls, beanie, glasses) | `person1.webp` | `source/person1.png` |
| Person 2 ("Stonks" parody) | `person2.webp` | `source/person2-stonks.png` |
| Mushroom | `mushroom.webp` | `source/mushroom.png` |
| Cinnabon | `cinnabon.webp` | `source/cinnabon.png` |

## Prompt

Attach the photo and paste this. Only the SUBJECT block changes per character.

```
Create a cute emoji-style sticker of the [dog/cat/person] in the attached photo. It must clearly look like THIS specific [dog/cat/person], not a generic one.

STYLE (keep exactly the same for every sticker in this set):
- Modern 3D-cartoon emoji look, like a premium sticker pack: soft rounded shapes, smooth gentle shading, subtle glossy highlights.
- Head and top of shoulders only, facing the viewer, centered.
- Slightly chibi proportions: head a bit larger, eyes a bit bigger and more expressive than real life, but keep the real face shape and markings.
- Thick clean white outline around the whole silhouette, like a die-cut sticker.
- Fully transparent background (PNG). No scenery, no shadow on the ground, no text, no frame.
- Square image, at least 1024×1024. The character fills about 85% of the canvas with even margins.
- Bright, friendly colors; it must still read clearly when shrunk to 48×48 pixels.

SUBJECT (copy these details from the photo):
- ...

Give me one finished image. Don't change the style between attempts. If you're unsure about a detail, follow the photo.
```

### Dog subject block

- Black short-medium coat with a white chest and white on the front of the neck.
- Light grey/silver speckling on the muzzle and on the bridge of the nose; a few grey hairs on the chin.
- Warm amber-brown eyes with a soft, slightly worried "puppy eyes" look upward, brows a little raised.
- Ears that are semi-folded: they lift at the base and then flop forward and outward.
- Matte black nose, closed mouth, calm sweet expression.
- Keep her head shape: broad skull, medium-length muzzle that narrows toward the nose.

### Cat subject block

Sent in the same chat, starting with: "Same style as the dog sticker, exactly: same 3D-cartoon emoji look, same chibi proportions, same thick white die-cut outline, transparent background, square, character filling ~85% of the canvas."

- Brown-grey tabby with white: tabby fur on the top of the head, ears, cheeks and sides of the face, with dark tabby stripes and a classic "M" marking on the forehead.
- A white blaze that starts narrow between the eyes, runs up the forehead, and widens down over the nose bridge into a fully white muzzle, chin and chest.
- Big white chest/bib below the chin.
- Soft pink nose.
- Large round yellow-green / hazel eyes with a dark outline, calm and slightly curious gaze looking straight at the viewer.
- Large upright pointed ears, pinkish inside, with light tufts.
- Long white whiskers, closed mouth, content, slightly serious expression.
- Keep the face shape: rounded cheeks and a short muzzle.

### Person 1 subject block

- Long, very curly hair: loose ringlets in warm light brown / caramel with golden highlights, falling past the shoulders on both sides of the face.
- A blue-grey ribbed knit beanie worn slightly back on the head.
- Large thin gold metal glasses with geometric (hexagon-shaped) frames.
- Fair skin with rosy cheeks.
- A big, happy open-mouth smile showing the top teeth; eyes slightly squinted from smiling, warm brown.
- Soft rounded face shape, natural eyebrows.
- Slight playful head tilt is fine, but keep the face toward the viewer.
- Shoulders only: dark brown/black and tan rain jacket with a white fleece collar peeking out.

### Person 2 subject block ("Stonks" parody)

Special one: same sticker format, but a parody of the "Stonks" meme. The word "STONKS" is meant for an in-game pop-up, not the image.

- Render him in the glossy, smooth, slightly plastic 3D look of the "Stonks" meme character, keeping his real face recognizable.
- Dark navy business suit, white shirt and a tie. Smug, self-satisfied "genius investor" expression.
- Behind his shoulder, a bold bright stock-chart arrow zig-zags up and to the right, glowing orange-red, with a hint of a blue grid, all inside the sticker silhouette. No text.
- Short dark brown curly hair, short trimmed dark beard and mustache, thick dark eyebrows (one slightly raised), light olive skin.
- One eye squinted more than the other (skeptical, knowing look), closed-lip confident half-smile, slim face with defined cheekbones.

### Mushroom (no photo)

Make a sticker of a single cute mushroom: classic toadstool with a round, glossy bright red cap with clean white spots and a short chubby cream-white stem. Viewed from slightly below the front, centered, slightly chibi and plump. Soft highlights on the cap, gentle shadow under the cap. No face, no text, no grass or ground.

### Cinnabon (no photo)

Make a sticker of a single Cinnabon-style cinnamon roll: big, fluffy, golden-brown, with a clearly visible spiral swirl of dark cinnamon and thick white cream-cheese icing melting over the top and dripping down the sides. Three-quarter top view so the spiral reads clearly, centered, slightly chibi and plump. Warm colors, glossy highlights on the icing. No face, no plate, no text, no brand logo.
