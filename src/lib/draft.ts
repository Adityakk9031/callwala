// Holds the call being reviewed between New Call -> Confirm (too long for URL params).
import type { NewCall } from './service';

let draft: NewCall | null = null;
export const setDraft = (d: NewCall) => { draft = d; };
export const getDraft = () => draft;
export const clearDraft = () => { draft = null; };
