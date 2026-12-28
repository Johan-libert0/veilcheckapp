// Some wording changes on token launch day. Pages hold both versions:
//   <!-- before launch -->…<!-- end --> and <!-- after launch -->…<!-- end -->
// and {{names}} that are filled in from the token's settings. Only the right version is ever sent.
export function stage(text, token) {
  const pick = (_, when, words) => ((when === 'after') === Boolean(token) ? words : '');
  return text
    .replace(/^[ \t]*<!-- (before|after) launch -->\r?\n([\s\S]*?)^[ \t]*<!-- end -->\r?\n/gm, pick) // whole lines
    .replace(/<!-- (before|after) launch -->([\s\S]*?)<!-- end -->/g, pick) // inside a line
    .replace(/\{\{(\w+)\}\}/g, (whole, name) => (token && Object.hasOwn(token, name) ? String(token[name]) : whole));
}
