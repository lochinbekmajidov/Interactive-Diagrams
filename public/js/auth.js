const root = document.body;

function setNotice(message, type = 'info') {
  const box = document.getElementById('authNotice');
  if (!box) return;
  box.textContent = message;
  box.dataset.state = type;
}

async function submitAuthForm(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const payload = Object.fromEntries(new FormData(form).entries());
  const isRegister = form.dataset.mode === 'register';
  const endpoint = isRegister ? '/api/auth/register' : '/api/auth/login';

  setNotice('Processing…', 'info');

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      throw new Error(data.error || 'Authentication failed.');
    }

    setNotice(isRegister ? 'Registration successful. Redirecting…' : 'Login successful. Redirecting…', 'success');
    window.setTimeout(() => {
      window.location.href = '/';
    }, 700);
  } catch (error) {
    setNotice(error.message || 'Authentication failed.', 'error');
  }
}

async function submitForgotPassword(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const email = form.email.value.trim();

  if (!email) {
    setNotice('Enter a valid email address.', 'error');
    return;
  }

  try {
    const res = await fetch('/api/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ email })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Unable to process request.');
    setNotice(data.message || 'Reset instructions were generated.', 'success');
    if (data.resetToken) {
      const formField = document.getElementById('resetToken');
      if (formField) formField.value = data.resetToken;
    }
  } catch (error) {
    setNotice(error.message || 'Unable to process reset request.', 'error');
  }
}

async function submitResetPassword(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const token = form.resetToken.value.trim();
  const newPassword = form.password.value.trim();

  if (!token || !newPassword) {
    setNotice('A reset token and a new password are required.', 'error');
    return;
  }

  try {
    const res = await fetch('/api/auth/reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ token, newPassword })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Unable to reset password.');
    setNotice(data.message || 'Password reset successfully.', 'success');
    window.setTimeout(() => {
      window.location.href = '/auth.html';
    }, 1000);
  } catch (error) {
    setNotice(error.message || 'Unable to reset password.', 'error');
  }
}

function initAuthPage() {
  const loginForm = document.getElementById('loginForm');
  const registerForm = document.getElementById('registerForm');
  const forgotForm = document.getElementById('forgotForm');
  const resetForm = document.getElementById('resetForm');

  if (loginForm) loginForm.addEventListener('submit', submitAuthForm);
  if (registerForm) registerForm.addEventListener('submit', submitAuthForm);
  if (forgotForm) forgotForm.addEventListener('submit', submitForgotPassword);
  if (resetForm) resetForm.addEventListener('submit', submitResetPassword);
}

initAuthPage();
