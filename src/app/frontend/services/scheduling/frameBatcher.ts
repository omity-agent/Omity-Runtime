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
export class FrameBatcher<T> {
  private items: T[] = [];
  private readonly frame = onNextFrame(() => {
    const { items } = this;
    this.items = [];
    this.flush(items);
  });
  constructor(private readonly flush: (items: T[]) => void) {}
  add(item: T) {
    this.items.push(item);
    this.frame.schedule();
  }
  cancel() {
    this.frame.cancel();
    this.items = [];
  }
}
