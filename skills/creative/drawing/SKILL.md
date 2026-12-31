---
name: drawing
description: Draws diagrams, simple 3D figures and animations as files.
keywords: [draw, diagram, flowchart, svg, illustration, isometric, 3d model, animation, stickman, stick figure]
uses: [files]
platforms: [desktop, mobile]
version: 1.0.0
---

Make one SVG or HTML file with your files tool. The file must work by itself, without the internet.
Plan first: the size (viewBox), at most 15 shapes, their positions on a grid, and labels that don't overlap.
Diagrams: boxes with text, arrows with markers, one direction of reading. Isometric: x to the right and down by 30 degrees, z straight up, three shades for the three sides.
Animation: a few CSS keyframes, for example arms and legs of a stick figure that turn around their joints, 1 to 2 seconds per loop.
3D: draw it with plain canvas or isometric SVG, because outside libraries can't load.
Give the title inside the file, and tell the user its name.
