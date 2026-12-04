/** Runs the async functions passed to it one at a time, in call order; a failure does not stop the next one. */
export function createSerial() {
  let queue = Promise.resolve();
  return function serial(fn) {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
  };
}
