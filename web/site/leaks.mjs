// What may not be public: addresses that are no example, hardware addresses, private hosts and
// paths. The site is judged with it before it is published, and what a suite keeps as evidence when
// it is kept, because all of that is published too.
import { readFileSync } from 'node:fs';

// Addresses nobody owns, those of the documentation, and those of the networks the tests make. The
// last one is that of the recorded scan, tests/fixtures/lab.scan.
const example = /^(0\.|127\.0\.0\.|255\.|10\.(0|20|77)\.|192\.0\.2\.|198\.51\.100\.|203\.0\.113\.|172\.30\.77\.)/;
const address = /(?<![\w.-])\d{1,3}(?:\.\d{1,3}){3}(?![\w.-])/g;

// masscan's own help names addresses that may be somebody's as well. Its lines may stand where the
// help is shown; such an address anywhere else is a finding.
const source = readFileSync(new URL('../../src/main-conf.c', import.meta.url), 'latin1');
const help = [...source.matchAll(/^\s*"(.*)\\n"/gm)].map(([, line]) => line.trim()).filter((line) => line.match(address));

/** One sentence for each, without the word itself, because the log is public too. */
export function leaks(name, content) {
  const own = help.reduce((left, line) => left.replaceAll(line, ' '.repeat(line.length)), content);
  const addresses = (own.match(address) ?? []).filter((found) => !example.test(found) && found.split('.').every((part) => part < 256));
  const others = own.match(/\b[0-9a-f]{2}(?::[0-9a-f]{2}){5}\b|\/(?:Users|home)\/\w+|[\w-]+\.ts\.net\b|[\w-]+\.local\b(?!host)/gi) ?? [];
  return [...new Set([...addresses, ...others])].map((found) => `${name} holds something private, ${found.length} characters long, at ${own.indexOf(found)}`);
}
