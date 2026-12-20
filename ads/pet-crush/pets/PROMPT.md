# Pet Crush character art

Each character is made by an AI image tool from a real photo, using the same
style block so the set matches. Keep the original in `source/` and the game
tile (256×256 WebP, transparent, cropped with ~3% margin) next to this file.

| Character | Tile | Source |
|---|---|---|
| Dog | `dog.webp` | `source/dog.png` |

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
