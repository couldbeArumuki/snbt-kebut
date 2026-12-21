export function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SAFE_MATHML_TAG_RE = /^<\/?(?:math|mfrac|mn|mi|mo|mrow|msup|msub|msqrt|mspace)>$/;

export function renderMathTextHtml(str) {
  if (str == null) return '';
  const text = String(str);
  if (!text.includes('<math>')) return escapeHtml(text);

  let out = '';
  let lastIndex = 0;
  const re = /<math>[\s\S]*?<\/math>/g;
  let match;
  while ((match = re.exec(text)) !== null) {
    out += escapeHtml(text.slice(lastIndex, match.index));
    const fragment = match[0];
    const tags = fragment.match(/<[^>]*>/g) || [];
    const stripped = fragment.replace(/<[^>]*>/g, '');
    const allSafeTags = tags.length >= 2 && tags.every((t) => SAFE_MATHML_TAG_RE.test(t));
    const hasStrayBrackets = /[<>]/.test(stripped);
    out += (allSafeTags && !hasStrayBrackets) ? fragment : escapeHtml(fragment);
    lastIndex = re.lastIndex;
  }
  out += escapeHtml(text.slice(lastIndex));
  return out;
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function showToast(message, durationMs = 2600) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, durationMs);
}

export function openModal({ title, bodyHtml, actions = [], onMount }) {
  const root = document.getElementById('modal-root');
  if (!root) return () => {};
  const previousFocus = document.activeElement;

  const close = () => {
    document.removeEventListener('keydown', onKeyDown);
    root.innerHTML = '';
    if (previousFocus && typeof previousFocus.focus === 'function') {
      previousFocus.focus();
    }
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  };
  document.addEventListener('keydown', onKeyDown);

  root.innerHTML = `
    <div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <div class="modal-panel stack-md">
        <div class="row-between">
          <h2 id="modal-title" style="margin:0;font-size:18px;">${escapeHtml(title)}</h2>
          <button type="button" class="btn btn-ghost" id="modal-close-btn" aria-label="Tutup dialog" style="padding:6px 10px;">Tutup</button>
        </div>
        <div id="modal-body">${bodyHtml}</div>
        <div id="modal-actions" class="row-wrap" style="justify-content:flex-end;"></div>
      </div>
    </div>
  `;

  root.querySelector('#modal-close-btn').addEventListener('click', close);
  root.querySelector('.modal-backdrop').addEventListener('click', (e) => {
    if (e.target.classList.contains('modal-backdrop')) close();
  });

  const actionsContainer = root.querySelector('#modal-actions');
  for (const act of actions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `btn ${act.variant || 'btn-secondary'}`;
    btn.textContent = act.label;
    btn.addEventListener('click', () => act.onClick(close, btn));
    actionsContainer.appendChild(btn);
  }

  if (onMount) {
    onMount(root.querySelector('#modal-body'), close);
  }

  root.querySelector('#modal-close-btn').focus();
  return close;
}

export function renderLoadingSkeleton() {
  return `
    <div class="skeleton-page" aria-busy="true" aria-label="Memuat data">
      <div class="skeleton skeleton-title"></div>
      <div class="skeleton skeleton-card"></div>
      <div class="skeleton skeleton-card"></div>
    </div>
  `;
}

export function renderEmptyState({ title, description, actionLabel = '', actionId = '' }) {
  return `
    <div class="empty-state stack-sm">
      <svg class="empty-state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"></path>
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"></path>
      </svg>
      <h3 style="margin:0;font-size:17px;">${escapeHtml(title)}</h3>
      <p class="page-subtitle" style="margin:0;">${escapeHtml(description)}</p>
      ${actionLabel ? `<div style="margin-top:8px;"><button type="button" class="btn btn-primary" id="${escapeHtml(actionId)}">${escapeHtml(actionLabel)}</button></div>` : ''}
    </div>
  `;
}

export function renderErrorState({ title = 'Terjadi kesalahan', message, retryId = 'retry-btn' }) {
  return `
    <div class="error-state stack-sm" role="alert">
      <h3 style="margin:0;font-size:17px;color:var(--wrong);">${escapeHtml(title)}</h3>
      <p class="page-subtitle" style="margin:0;">${escapeHtml(message)}</p>
      <div style="margin-top:8px;">
        <button type="button" class="btn btn-primary" id="${escapeHtml(retryId)}">Coba Lagi</button>
      </div>
    </div>
  `;
}

export function getNameInitials(name) {
  const cleaned = String(name || '').trim();
  if (!cleaned) return 'SK';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function sanitizeExternalUrl(rawUrl, { httpsOnly = false } = {}) {
  const raw = String(rawUrl || '').trim();
  if (!raw || raw.length > 1000) return '';
  // Reject ASCII control chars or whitespace inside URL
  if (/[\u0000-\u001F\u007F\s]/.test(raw)) return '';
  try {
    const parsed = new URL(raw);
    if (httpsOnly) {
      if (parsed.protocol !== 'https:') return '';
    } else if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    return parsed.href;
  } catch {
    return '';
  }
}

export function sanitizeMediaUrl(rawUrl) {
  const raw = String(rawUrl || '').trim();
  if (!raw || raw.length > 1000) return '';
  if (/[\u0000-\u001F\u007F\s]/.test(raw)) return '';
  if (/^(\.\/|\/)?assets\/[a-zA-Z0-9_./-]+$/.test(raw) && !raw.includes('..')) {
    return raw.startsWith('/') ? `.${raw}` : (raw.startsWith('./') ? raw : `./${raw}`);
  }
  return sanitizeExternalUrl(raw);
}

if (typeof document !== 'undefined' && !globalThis.__snbtAvatarErrBound) {
  globalThis.__snbtAvatarErrBound = true;
  document.addEventListener('error', (ev) => {
    const target = ev?.target;
    if (target && target.tagName === 'IMG' && target.classList?.contains('avatar-img') && !target.closest('.brand-logo-wrap')) {
      target.remove();
    }
  }, true);
}

export function renderAvatarHtml({ name = '', photoUrl = '', className = 'avatar-pill', id = '' } = {}) {
  const cleanedName = String(name || '').trim();
  const initials = getNameInitials(cleanedName);
  const safeUrl = sanitizeExternalUrl(photoUrl, { httpsOnly: true });
  const idAttr = id ? ` id="${escapeHtml(id)}"` : '';
  const useBrandLogo = !safeUrl && (!cleanedName || cleanedName.toLowerCase() === 'snbt kebut');
  if (useBrandLogo) {
    return `<div${idAttr} class="${escapeHtml(className)} avatar-wrap brand-logo-wrap" aria-hidden="true"><img src="./assets/icons/brand-logo.jpg" alt="SNBT Kebut" class="avatar-img"></div>`;
  }
  const imgHtml = safeUrl
    ? `<img src="${escapeHtml(safeUrl)}" alt="${escapeHtml(cleanedName || 'Foto profil')}" class="avatar-img" loading="lazy" referrerpolicy="no-referrer">`
    : '';
  return `<div${idAttr} class="${escapeHtml(className)} avatar-wrap" aria-hidden="true"><span class="avatar-initials">${escapeHtml(initials)}</span>${imgHtml}</div>`;
}

