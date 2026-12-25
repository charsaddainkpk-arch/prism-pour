# Performance notes

Measured here (Node, desktop CPU; mobile will be slower, so treat these as upper-bound-friendly numbers):
- Generation + verification per level: average well under 20 ms; slowest of 3,000 levels 113 ms.
- Full 3,000-level validation sweep: about 1.5 s total.
- Level generation and hint solving run in a Web Worker when available; the main thread only paints.
- Rendering is on demand: the rAF loop runs only during animations, shakes, hint pulses and tutorial guidance. An idle board costs no frames.
- Gradients are cached (capped at 200 entries). No canvas blur filters; the only `backdrop-filter` is avoided on large panels.
- No external fonts, images or libraries are loaded. The bundle is plain source files and two PNG icons; total transfer size has not been measured yet.

Not yet measured: frame rate on a low-end 4 GB Android device, memory over long sessions, and Lighthouse scores. These require a device run.
