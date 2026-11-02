import { AppError } from "../errors.js";

export function createLimiter(maxActive, maxQueued = maxActive * 10) {
  let active = 0;
  const queue = [];

  const runNext = () => {
    while (active < maxActive && queue.length) {
      const { task, resolve, reject } = queue.shift();
      active += 1;
      Promise.resolve()
        .then(task)
        .then(resolve, reject)
        .finally(() => {
          active -= 1;
          runNext();
        });
    }
  };

  return (task) =>
    new Promise((resolve, reject) => {
      if (active >= maxActive && queue.length >= maxQueued) {
        reject(new AppError(429, "Dịch vụ đang bận. Vui lòng thử lại sau."));
        return;
      }
      queue.push({ task, resolve, reject });
      runNext();
    });
}
