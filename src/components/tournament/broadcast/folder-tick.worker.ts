// A clock for the folder broadcast. Browsers slow the timers of a tab in the
// background down to one a minute; a worker's keep their pace, so the moves
// go on while the arbiter works in another tab.

let timer: ReturnType<typeof setInterval> | undefined;

self.onmessage = (event: MessageEvent<number>) => {
  clearInterval(timer);
  timer = setInterval(() => self.postMessage(null), event.data);
};
