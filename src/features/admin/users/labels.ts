import { ROLE_LABEL } from "../roles";
import type { RoleFilter } from "./types";

/** The words for each role in the filter and on screen. A person with no administrator role is a regular member. */
export const ROLE_ENTRIES: Record<RoleFilter, string> = { member: "Regular member", ...ROLE_LABEL };
