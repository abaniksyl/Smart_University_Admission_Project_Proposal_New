(() => {
  // Sync aria-invalid with native :user-invalid state and provide fallback for older browsers
  const supportsUserInvalid = typeof CSS !== 'undefined' && CSS.supports('selector(:user-invalid)');
  const dirtyState = new WeakMap();

  function syncValidationState(target) {
    if (!target || typeof target.checkValidity !== 'function') return;
    if (supportsUserInvalid) {
      if (target.matches(':user-invalid')) {
        target.setAttribute('aria-invalid', 'true');
      } else {
        target.removeAttribute('aria-invalid');
      }
      return;
    }

    const valid = target.checkValidity();
    target.classList.toggle('user-invalid-fallback', !valid);
    if (!valid) {
      target.setAttribute('aria-invalid', 'true');
    } else {
      target.removeAttribute('aria-invalid');
    }
  }

  document.addEventListener(
    'blur',
    (e) => {
      const el = e.target;
      if (!el?.checkValidity) return;
      if (!supportsUserInvalid) {
        const state = dirtyState.get(el) || { interacted: false, blurred: false };
        state.blurred = true;
        dirtyState.set(el, state);
        if (state.interacted) syncValidationState(el);
      } else {
        syncValidationState(el);
      }
    },
    true
  );

  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!el?.checkValidity) return;
    if (!supportsUserInvalid) {
      const state = dirtyState.get(el) || { interacted: false, blurred: false };
      state.interacted = true;
      dirtyState.set(el, state);
      if (state.blurred) syncValidationState(el);
    } else if (el.hasAttribute('aria-invalid')) {
      syncValidationState(el);
    }
  });

  // Accessible Show/Hide password toggle
  for (const btn of document.querySelectorAll('[data-toggle-password]')) {
    btn.addEventListener('click', () => {
      const inputId = btn.getAttribute('data-toggle-password');
      const input = inputId ? document.getElementById(inputId) : null;
      if (!input) return;
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      btn.setAttribute('aria-pressed', showing ? 'false' : 'true');
      btn.textContent = showing ? 'Show password' : 'Hide password';
    });
  }

  // Mobile navbar toggle (no Bootstrap JS dependency required)
  const navToggle = document.querySelector('[data-nav-toggle]');
  const navMenu = document.getElementById('primary-nav');
  if (navToggle && navMenu) {
    navToggle.addEventListener('click', () => {
      const expanded = navToggle.getAttribute('aria-expanded') === 'true';
      navToggle.setAttribute('aria-expanded', expanded ? 'false' : 'true');
      navMenu.classList.toggle('show', !expanded);
    });
  }

  // Native <dialog> confirmation for destructive forms
  const dialog = document.getElementById('confirm-dialog');
  if (dialog) {
    const titleEl = document.getElementById('confirm-dialog-title');
    const messageEl = document.getElementById('confirm-dialog-message');
    const confirmBtn = document.getElementById('confirm-dialog-submit');
    let pendingForm = null;

    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = outside(e);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e)) dialog.close();
      });
    }

    document.addEventListener('submit', (e) => {
      const form = e.target;
      if (!(form instanceof HTMLFormElement) || !form.hasAttribute('data-confirm-message')) return;
      if (form.dataset.confirmed === 'true') {
        delete form.dataset.confirmed;
        return;
      }
      e.preventDefault();
      pendingForm = form;
      if (titleEl) titleEl.textContent = form.getAttribute('data-confirm-title') || 'Confirm action';
      if (messageEl) messageEl.textContent = form.getAttribute('data-confirm-message') || 'Are you sure?';
      if (confirmBtn) confirmBtn.textContent = form.getAttribute('data-confirm-action') || 'Confirm';
      dialog.showModal();
    });

    dialog.addEventListener('close', () => {
      const choice = dialog.returnValue;
      dialog.returnValue = '';
      if (choice === 'confirm' && pendingForm) {
        const formToSubmit = pendingForm;
        pendingForm = null;
        formToSubmit.dataset.confirmed = 'true';
        formToSubmit.submit();
        return;
      }
      pendingForm = null;
    });
  }
})();
