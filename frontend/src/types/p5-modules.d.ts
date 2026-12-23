// p5 ships these entry points without types.
declare module "p5/core" {
  import p5 from "p5";
  export default p5;
}
declare module "p5/color" {
  import type p5 from "p5";
  export default function addon(target: typeof p5): void;
}
declare module "p5/accessibility" {
  export { default } from "p5/color";
}
declare module "p5/image" {
  export { default } from "p5/color";
}
declare module "p5/math" {
  export { default } from "p5/color";
}
declare module "p5/shape" {
  export { default } from "p5/color";
}
declare module "p5/type" {
  export { default } from "p5/color";
}
