// Feature 10.1 - verification page helpers.
// Checks file type and size before upload, shows a "checking" state while the
// server talks to the checking APIs, and refreshes while a check is pending.
(function () {
  const page = document.getElementById('verificationPage');
  if (page && page.dataset.status === 'pending') {
    setTimeout(() => window.location.reload(), 5000);
  }

  const form = document.getElementById('verifyForm');
  if (!form) return;

  const errorBox = document.getElementById('verifyFormError');
  const button = document.getElementById('verifySubmit');
  const ALLOWED = ['image/jpeg', 'image/png'];

  const showError = (message) => {
    errorBox.textContent = message;
    errorBox.classList.remove('d-none');
  };

  form.addEventListener('submit', (e) => {
    errorBox.classList.add('d-none');
    const inputs = form.querySelectorAll('input[type="file"]');

    for (const input of inputs) {
      const label = form.querySelector(`label[for="${input.id}"]`)?.textContent.trim() || 'document';
      const file = input.files[0];
      if (!file) {
        e.preventDefault();
        return showError(`Please choose an image for: ${label}.`);
      }
      if (!ALLOWED.includes(file.type)) {
        e.preventDefault();
        return showError(`${label}: only JPG and PNG images are accepted.`);
      }
      if (file.size > Number(input.dataset.maxBytes || 1048576)) {
        e.preventDefault();
        return showError(`${label}: the image is larger than 1 MB. Please use a smaller photo or scan.`);
      }
    }

    // Valid: show a "checking" state (the check takes a few seconds).
    button.disabled = true;
    button.querySelector('.spinner-border').classList.remove('d-none');
    button.querySelector('.label').textContent = 'Checking your documents...';
    return true;
  });
})();
