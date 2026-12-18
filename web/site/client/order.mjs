// masscan's order of probes: the Black-Rock permutation of src/crypto-blackrock.c, so that the
// page draws what masscan does and not something like it. tests/web/site.test.mjs compares it with
// `masscan -sL`. The table and the number of rounds come from the C source (SBOX, ROUNDS).
const mask = (1n << 64n) - 1n;

/** The inner function of the Feistel network: a table lookup per byte, then a mix. */
function read(round, half, seed) {
  const r = BigInt(round);
  const value = half ^ (((seed << r) & mask) ^ (seed >> (64n - r)));
  const byte = (n) => BigInt(SBOX[Number(((value >> (n * 8n)) ^ seed ^ r) & 0xffn)]);
  const low = (n) => byte(n) | (byte(n + 1n) << 8n);
  const high = (n) => (byte(n) << 16n) | (byte(n + 1n) << 24n);
  return (low(0n) ^ high(2n) ^ (low(4n) << 23n) ^ ((high(6n) << 33n) & mask));
}

/** How the range splits in two, nearly its square root each. Small ranges have their own. */
function split(range) {
  const small = [[0, 0], [1, 1], [1, 2], [2, 2], [2, 3], [2, 3], [2, 3], [3, 3], [3, 3]];
  let [a, b] = small[range] ?? [Math.trunc(Math.sqrt(range) - 2), Math.trunc(Math.sqrt(range) + 3)];
  while (a * b <= range) b += 1;
  return [BigInt(a), BigInt(b)];
}

/** A function from a probe's number to its place in the range; each place comes once. */
export function shuffle(range, seed, rounds = ROUNDS) {
  const [a, b] = split(range);
  const key = BigInt(seed);
  const once = (m) => {
    let [left, right] = [m % a, m / a];
    for (let round = 1; round <= rounds; round += 1) {
      [left, right] = [right, ((left + read(round, right, key)) & mask) % (round % 2 ? a : b)];
    }
    return rounds % 2 ? a * left + right : a * right + left;
  };
  return (index) => {
    let place = once(BigInt(index));
    while (place >= BigInt(range)) place = once(place);
    return Number(place);
  };
}
