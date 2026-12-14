import { z } from "zod";

import { isIsoDay } from "./ranges";

/** A time zone name as the database accepts it (the database checks it again). */
export const timeZoneSchema = z.object({ zone: z.string().regex(/^[A-Za-z0-9_+./-]{1,64}$/) });

export const rangeQuerySchema = z.object({ from: z.string().refine(isIsoDay), to: z.string().refine(isIsoDay) });
