export function attachButtonWithInstantFeedback(button: HTMLElement, onClick: () => void): void {
  let pressed = false;
  const release = () => {
    if (!pressed) return;
    pressed = false;
    button.classList.remove("pressed");
  };
  button.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    pressed = true;
    button.classList.add("pressed");
  });
  for (const ev of ["pointerup", "pointercancel", "pointerleave", "blur"] as const) button.addEventListener(ev, release);
  button.addEventListener("click", () => {
    release();
    onClick();
    try { navigator.vibrate?.(10); } catch { /* ignore */ }
  });
}
