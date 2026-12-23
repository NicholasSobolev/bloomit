import p5 from "p5/core";
import accessibility from "p5/accessibility";
import color from "p5/color";
import image from "p5/image";
import math from "p5/math";
import shape from "p5/shape";
import type from "p5/type";

// The full p5 build doubles the dashboard's download, so load only what the tree draws with.
// If a p5 function is missing at runtime, add the module that provides it here.
// Resizing the canvas calls into the accessibility module, so p5 needs it even though we never do.
for (const addon of [shape, accessibility, color, image, math, type]) addon(p5);

export default p5;
