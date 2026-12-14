(function () {
  try {
    var saved = localStorage.getItem('pinnpointt-theme') || localStorage.getItem('pinnpointt_theme');
    var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    var mode = saved === 'light' || saved === 'dark' ? saved : prefersDark ? 'dark' : 'light';
    document.documentElement.classList.toggle('dark', mode === 'dark');
    document.documentElement.setAttribute('data-theme', mode);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', mode === 'dark' ? '#0E0F12' : '#FFFFFF');
    }
  } catch (e) {}
})();
