import { ipcRenderer } from "electron";

import { HARNESS_WIDGET_SIZE_CHANNEL } from "../ipc/harness-widget.ts";

// agy widget view의 preload. 내용 높이를 host(대화 줄)에 올리는 것뿐이다. main을 부르는 통로도 page에 내놓는 값도 없다.
// html은 높이를 고정하지 않으므로(widget은 vh를 쓰지 않는다) html 상자의 높이가 곧 내용 높이다.
let last = "";
const report = () => {
  const box = document.documentElement.getBoundingClientRect();
  const size = { width: Math.ceil(box.width), height: Math.ceil(box.height) };
  const text = `${size.width}x${size.height}`;
  if (text === last) return;
  last = text;
  ipcRenderer.sendToHost(HARNESS_WIDGET_SIZE_CHANNEL, size);
};
window.addEventListener("DOMContentLoaded", () => {
  new ResizeObserver(report).observe(document.documentElement);
  report();
});
