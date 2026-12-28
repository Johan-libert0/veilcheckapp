// For each result: its name, its colour, the heading, and the explanation.
export const RESULTS = {
  seen: ['Controlling key seen', 'alarm', 'A key in control is already public', 'One or more keys with power over this token are already public. Someday, a powerful enough quantum computer might work out the private key and use that power. No computer known to the public can do so today.'],
  maybe: ['Seen key may have control', 'warn', 'A seen key could be in control', 'This token is controlled by another contract, and behind that contract is a key that’s already public. Exactly what the contract allows that key to do is something we can’t read.'],
  unfinished: ['Unfinished', 'warn', 'This check didn’t finish', 'Some questions went unanswered by a network, and we’d rather not guess. Give it a moment, then try again.'],
  contract: ['Run by a contract', 'plain', 'This token is controlled by a contract', 'The trail stops at a smart contract, for example a voting system or a time lock. With no key of its own, its risk comes down to its code and to whoever can direct it. We couldn’t trace that back to a wallet.'],
  unseen: ['Controlling key unseen', 'good', 'The key in control hasn’t been seen', 'We know who controls this token, and didn’t find their key on any network we check. The first time that wallet sends something, its key will be revealed.'],
  none: ['Control given up', 'good', 'Nobody is in control any more', 'Ownership was passed to an address that nobody has a key for, and we found no one else in control. That leaves no owner key for a quantum computer to work out.'],
  unclear: ['Can’t tell', 'plain', 'We couldn’t tell who controls this token', 'There’s no standard record naming everyone in control. It’s possible that nobody is, or that the token follows rules we don’t recognise.'],
};
