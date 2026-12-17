const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";

/** A random id: 14 characters is about 70 bits, plenty for rows; invites use 20. */
export function newId(length = 14): string {
	const bytes = crypto.getRandomValues(new Uint8Array(length));
	let out = "";
	for (const b of bytes) out += ALPHABET[b & 31];
	return out;
}
