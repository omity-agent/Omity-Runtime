export function onNextFrame(run: () => void) {
  let frame: number | undefined;
  const flush = () => {
    frame = undefined;
    run();
  };
  return {
    cancel: () => {
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
        frame = undefined;
      }
    },
    schedule: () => {
      frame ??= requestAnimationFrame(flush);
    },
  };
}
