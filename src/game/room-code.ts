export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;

export function normalizeRoomCode(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, '');
}

export function isValidRoomCode(value: string): boolean {
  const code = normalizeRoomCode(value);
  return code.length === CODE_LENGTH && [...code].every((char) => ROOM_CODE_ALPHABET.includes(char));
}

export function createRoomCode(randomValues: Uint8Array = crypto.getRandomValues(new Uint8Array(CODE_LENGTH))): string {
  let code = '';
  for (let index = 0; index < CODE_LENGTH; index += 1) {
    const value = randomValues[index] ?? 0;
    code += ROOM_CODE_ALPHABET[value % ROOM_CODE_ALPHABET.length];
  }
  return code;
}
