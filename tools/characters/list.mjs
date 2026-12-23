globalThis.localStorage ??= { getItem: () => null, setItem() { } }; globalThis.sessionStorage ??= { getItem: () => null, setItem() { } };
export const { CHARS, FACES } = await import('../../js/profile.js');
