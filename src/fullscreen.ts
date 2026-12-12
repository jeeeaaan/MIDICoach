/** La vista ampliada también funciona si el navegador no admite pantalla completa. */
export function setupFullscreen(enter: HTMLButtonElement, exit: HTMLElement, prepare: () => void) {
  const body = document.body;
  let active = false;
  let playing = false;
  let timer = 0;

  function showControls(): void {
    if (!active) return;
    window.clearTimeout(timer);
    body.classList.remove("controls-hidden");
    if (playing) {
      timer = window.setTimeout(() => body.classList.add("controls-hidden"), 2500);
    }
  }

  function leave(): void {
    if (!active) return;
    active = false;
    window.clearTimeout(timer);
    body.classList.remove("immersive", "controls-hidden");
    if (document.fullscreenElement === document.documentElement) {
      void document.exitFullscreen().catch(() => {});
    }
    enter.focus();
  }

  enter.addEventListener("click", async () => {
    prepare();
    active = true;
    body.classList.add("immersive");
    showControls();
    if (!document.fullscreenEnabled) return;
    try {
      await document.documentElement.requestFullscreen();
      // El usuario pudo salir mientras el navegador procesaba la solicitud.
      if (!active && document.fullscreenElement) await document.exitFullscreen();
    } catch {
      // Mantener el piano ampliado dentro de la ventana.
    }
  });
  exit.addEventListener("click", leave);
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement) leave();
  });
  window.addEventListener("keydown", event => {
    if (event.key === "Escape") leave();
    if (event.key === "Tab") showControls();
  });
  window.addEventListener("pointermove", event => {
    if (event.pointerType === "mouse" && !event.buttons) showControls();
  });
  exit.closest("footer")?.addEventListener("pointerdown", showControls);

  return {
    leave,
    showControls,
    setPlaying(value: boolean) {
      playing = value;
      showControls();
    },
  };
}
