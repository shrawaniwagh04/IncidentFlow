export { api, ApiError } from "../access-control/api";

export interface PersonRef { id: string; displayName: string }
export interface Member { user: PersonRef; active: boolean }
export interface Responder extends Member { label: string | null; addedAt: string }
export interface People { archived: boolean; commander: Member; responders: Responder[] }
export interface UserHit { id: string; displayName: string; email: string }

export const LABEL_SUGGESTIONS = ["Comms", "Ops", "Scribe"] as const;
export const MAX_LABEL = 40;
