// What every part of the site shares: the published data, the address, and the moment a figure
// comes near.
// The pages stand under `root`, the files under `files`: a page of another language has its own
// pages and shares the files.
export const { root, files = root } = document.documentElement.dataset;
export const { lang } = document.documentElement;
export const dark = () => document.documentElement.classList.contains('dark');
export const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const data = async (name) => (await fetch(`${files}data/${name}`)).json();
export const near = (el, run) => new IntersectionObserver((seen, watch) => {
  if (seen.some((s) => s.isIntersecting)) { watch.disconnect(); run(); }
}, { rootMargin: '300px' }).observe(el);

/** A choice the reader makes is in the address, so it can be shared. Other choices stay. */
export const query = {
  get: (name, other) => new URLSearchParams(location.search).get(name) ?? other,
  set(name, value) {
    const now = new URL(location.href);
    if (value === '' || value === null) now.searchParams.delete(name); else now.searchParams.set(name, value);
    history.replaceState(null, '', now);
  },
};

/** What every figure can do: fill the screen, by button, Escape and address, and follow the theme. */
export const frame = {
  full: false,
  start(draw) {
    near(this.$root, async () => {
      await draw();
      this.$root.dataset.ready = '';
      document.addEventListener('dark-mode', draw);
      if (query.get('full') === this.$root.id) this.toggle();
    });
  },
  toggle() {
    this.full = !this.full;
    query.set('full', this.full ? this.$root.id : null);
    document.documentElement.classList.toggle('overflow-hidden', this.full);
    // The page behind a full screen cannot be reached by keyboard.
    for (let el = this.$root; el !== document.body; el = el.parentElement) {
      for (const other of el.parentElement.children) if (other !== el) other.inert = this.full;
    }
    this.$nextTick(() => this.sized?.());
  },
};

/** Hands the reader a file made here. */
export function give(name, type, content) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}
