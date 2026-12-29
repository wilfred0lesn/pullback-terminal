// Lab: tal med enhed, som de vises. Reglens egne tal (plain) skrives med de decimaler, de har i filen.
import { dk } from "@/lib/format";
import { signed } from "../personal/format";
import type { LabUnit } from "./types";

const DIGITS: Record<LabUnit, number> = { R: 3, pct_month: 2 };

/** Med fortegn og uden enhed: "+0.021" */
export const bare = (v: number, unit: LabUnit, sign = true) => (sign ? signed(v, DIGITS[unit]) : dk(v, DIGITS[unit]));

/** Med enhed og fortegn: "+0.021 R", "+0.55%/month" */
export const val = (v: number, unit: LabUnit, sign = true) => `${bare(v, unit, sign)}${unit === "R" ? " R" : "%/month"}`;

/** Et tal, som det er skrevet i reglen: 1.645 */
export const plain = (v: number) => String(v).replace("-", "−");
