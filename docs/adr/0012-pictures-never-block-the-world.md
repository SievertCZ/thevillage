# ADR-0012: Pictures never block the world

Status: accepted

## Context

Every inhabitant and every place should have a face, and it should be the same
face every time. Rendering one takes seconds on a warm GPU and minutes on a
cold one, and the renderer may not exist at all: it can be a ComfyUI pod that is
switched off, a hosted API behind a key nobody has set, or nothing.

A world that waits for a picture stops being a world. A tick that awaits a GPU
freezes thirty inhabitants because somebody wanted a portrait.

There is a second, quieter risk. The obvious way to store a rendered image is to
keep the URL the provider hands back. Those URLs expire. A village that forgets
what its people look like the day a CDN rotates its links is worse than one that
never had portraits.

## Decision

Rendering is strictly downstream and strictly optional.

**Never on the critical path.** The world writes a request to `render_queue` and
moves on. A separate timer drains that queue outside the tick. `src/visual/generate.ts`
is a separate command rather than something the server does on boot, because
rendering costs money and GPU time and should happen when somebody asks.

**Always a picture anyway.** `src/visual/identity.ts` draws a deterministic
woodcut medallion from the subject's own id: available the instant a character
exists, free, and identical forever. It is the standing visual, not an apology
for a missing one. A rendered image replaces it when one arrives.

**One interface, several providers.** `src/visual/render.ts` speaks to either
the atelier (noir-core `/v1/images/*`, the `noir.render/1` contract, which is
ComfyUI on our own hardware) or fal.ai. World knows nothing below that contract -
not ComfyUI, not PuLID, not workflow nodes - exactly as ATLAS does not.

**Keep what was rendered.** Images are downloaded into `data/art/` and served
from there. The provider's URL is never the world's copy.

**Seeded on identity.** The render seed is `hash(characterId)`, and the prompt is
composed by code from the same deterministic traits that drive the drawn
portrait. Identity layers - locked features, then age band, then permanent
marks - are frozen at creation; only status and the moment may vary between
renders. That is what keeps a face the same face.

**Vision never feeds back.** Appearance is downstream of the simulation and never
an input to it. No decision, relationship or price may depend on what somebody
looks like.

## Consequences

- The world runs identically with no renderer configured. That is a supported
  state, reported honestly by `/api/visual`, not a degraded one.
- A failed render is recorded and abandoned rather than retried forever.
- Art is disk-resident, so a world can be handed to somebody complete with its
  faces.
- Switching from fal.ai to our own ComfyUI is a change of environment variables,
  not of code.
