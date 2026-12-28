// Lets every address box take a name such as vitalik.eth. Our server looks it up on Ethereum.
export const isName = (text) => /^[^\s.]+(\.[^\s.]+)*\.eth$/i.test(text.trim());

// Gives the address behind a name, and anything else back as it was. Errors have `told` set when their words are meant for the visitor.
export async function toAddress(text) {
  if (!isName(text)) return text;
  const res = await fetch(`/api/name?name=${encodeURIComponent(text.trim())}`, { signal: AbortSignal.timeout(20_000) });
  const body = await res.json();
  if (!res.ok) throw Object.assign(new Error(body.error), { told: true });
  return body.address;
}
export const whyNot = (err) => (err.told ? err.message : 'We couldn’t look up that name. Check that you’re online, then try again.');
