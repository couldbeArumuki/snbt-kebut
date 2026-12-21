(function () {
  try {
    var raw = localStorage.getItem('snbt_kebut_settings_v1');
    var cfg = raw ? JSON.parse(raw) : {};
    var theme = cfg.theme === 'light' ? 'light' : 'dark';
    var style = cfg.uiStyle === 'ringan' ? 'ringan' : 'glass';
    var root = document.documentElement;
    root.setAttribute('data-theme', theme);
    root.setAttribute('data-style', style);
    var isStandalone = Boolean(
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      window.navigator.standalone === true
    );
    var isMobile = window.innerWidth <= 639;
    var meta = document.getElementById('meta-theme-color');
    if (isStandalone || isMobile) {
      root.classList.add('is-boot-splash');
      if (meta) meta.setAttribute('content', theme === 'light' ? '#F4EBE2' : '#110B08');
    } else if (meta) {
      meta.setAttribute('content', theme === 'light' ? (style === 'ringan' ? '#F3F6FA' : '#EAF0F7') : '#000000');
    }
  } catch (e) {}
})();
