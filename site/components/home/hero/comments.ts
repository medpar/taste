/** The review of this page, in order. Comment n fixes pair n of the hero. */
export const COMMENTS = [
  { on: 'Background', say: 'No gradient.', did: ['Took it out', 'The sheet follows your light or dark setting'] },
  { on: 'Badge', say: 'Announcing what? Cut it.', did: ['Removed the badge'] },
  { on: 'Headline', say: 'Say what it does.', did: ['New headline, set left'] },
  { on: 'Paragraph', say: 'Which agent? Which files? Be specific.', did: ['Names the agents and what they edit'] },
  { on: 'Buttons', say: 'Give me a command I can copy.', did: ['One guide, one download, one command'] },
  { on: 'Cards', say: 'Three cards that say nothing. Show the app.', did: ['Removed three cards', 'Put a real screen there'] },
];

/** How long each beat of one comment lasts, in ms. A comment takes about a second and a half. */
export const BEAT = { open: 500, reach: 400, edit: 540, rest: 160 };
