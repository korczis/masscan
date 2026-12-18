// Before the first paint: the stored theme, or the system's.
document.documentElement.classList.toggle('dark', localStorage.getItem('color-theme')
  ? localStorage.getItem('color-theme') === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
