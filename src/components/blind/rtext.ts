import { isNum, rMult, tone } from "@/lib/format";

/** R med to decimaler uden "-0.00R", og farven efter det viste tal */
const round = (x: number) => (isNum(x) ? Math.round(x * 100) / 100 + 0 : x);
export const r2 = (x: number) => rMult(round(x));
export const rTone = (x: number) => tone(round(x));
