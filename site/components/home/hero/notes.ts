/** The comments on the hero's screen: what a person says, what the agent answers, and the line it changes. */
export type NoteId = 'late' | 'count' | 'loud' | 'harbour' | 'night';
export interface Note { id: NoteId; say: string; did: string; cut?: string; add: string }

export const FILE = 'taste/pages/app/01-departures.html';

export const NOTES: Note[] = [
  { id: 'late', say: 'Late boats go first', did: 'Calder is at the top now', cut: '<tr class="boat">', add: '<tr class="boat late">' },
  { id: 'count', say: 'This is the number I look for', did: 'It is the biggest one now', cut: '<div class="stat">', add: '<div class="stat main">' },
  { id: 'loud', say: 'Too loud', did: 'Outlined it', cut: '<button class="btn btn-primary">', add: '<button class="btn">' },
  { id: 'harbour', say: 'Show me the harbour, not a table', did: 'Every boat is at its berth', cut: '<table class="boats">', add: '<figure class="harbour">' },
  { id: 'night', say: 'I work nights', did: 'Added a dark version', cut: '<html>', add: '<html data-theme="dark">' },
];
