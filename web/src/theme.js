// Before the first paint: the stored theme, or the system's; and the button that changes it. Each of
// the three interfaces reads the theme in its own way: ours by `dark`, Swagger UI by `dark-mode`.
const { classList } = document.documentElement;
const paint = (dark) => ['dark', 'dark-mode'].forEach((name) => classList.toggle(name, dark));
paint(localStorage.getItem('color-theme') ? localStorage.getItem('color-theme') === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
document.addEventListener('click', ({ target }) => {
  if (!target.closest('#theme')) return;
  paint(!classList.contains('dark'));
  localStorage.setItem('color-theme', classList.contains('dark') ? 'dark' : 'light');
});
