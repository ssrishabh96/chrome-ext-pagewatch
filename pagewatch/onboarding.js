/**
 * PageWatch — Onboarding Controller
 * Manages the three-step onboarding flow shown on first install.
 */

function nextStep(step) {
  document.querySelectorAll('.onboard-step').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.dot').forEach(d => d.classList.remove('active'));

  const stepEl = document.querySelector(`.onboard-step[data-step="${step}"]`);
  const dotEl = document.querySelector(`.dot[data-dot="${step}"]`);

  if (stepEl) stepEl.classList.add('active');
  if (dotEl) dotEl.classList.add('active');
}

function finish() {
  // Close the onboarding tab
  window.close();
}

// Keyboard navigation
document.addEventListener('keydown', (e) => {
  const currentStep = document.querySelector('.onboard-step.active');
  if (!currentStep) return;

  const step = parseInt(currentStep.dataset.step, 10);

  if (e.key === 'ArrowRight' || e.key === 'Enter') {
    if (step < 3) nextStep(step + 1);
    else finish();
  } else if (e.key === 'ArrowLeft') {
    if (step > 1) nextStep(step - 1);
  }
});
