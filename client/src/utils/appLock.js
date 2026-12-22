// A PIN that hides the app on this device. It keeps out someone who picks up
// your unlocked computer; it is not a second layer of encryption.
const KEY = 'nexus:lock';
const ITERATIONS = 310000;

const hex = (bytes) => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');
const unhex = (text) => Uint8Array.from(text.match(/../g), h => parseInt(h, 16));

const derive = async (pin, salt) => {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' }, material, 256));
};

export const hasPin = () => {
  try {
    return Boolean(localStorage.getItem(KEY));
  } catch {
    return false;
  }
};

export const setPin = async (pin) => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  localStorage.setItem(KEY, JSON.stringify({ salt: hex(salt), hash: await derive(pin, salt) }));
};

export const checkPin = async (pin) => {
  const stored = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (!stored) return true;
  return (await derive(pin, unhex(stored.salt))) === stored.hash;
};

export const removePin = () => localStorage.removeItem(KEY);
