// The install script as the site publishes it: without a word from the reader it builds the commit
// the site was built from, so what is installed is what that site describes and what CI tested.
const open = '${MASSCAN_REF:-master}';

export function installer(script, commit) {
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error(`${commit} is no commit`);
  if (script.split(open).length !== 2) throw new Error(`scripts/install.sh has to hold ${open} once`);
  return script.replace(open, () => `\${MASSCAN_REF:-${commit}}`);
}
