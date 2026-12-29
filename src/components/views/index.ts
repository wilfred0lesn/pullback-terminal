// Terminals visninger. Hver visning ejer sin fil.
import type { View } from "@/lib/views";
import { alt } from "./Alt";
import { analyse } from "./Analyse";
import type { Screen } from "./ctx";
import { handler } from "./Handler";
import { marked } from "./Marked";
import { overblik } from "./Overblik";
import { sammenlign } from "./Sammenlign";

export const SCREENS: Record<View, Screen> = { overblik, sammenlign, marked, analyse, handler, alt };
export { Facts } from "./Facts";
export { OwnScreen } from "./OwnScreen";
export type * from "./ctx";
