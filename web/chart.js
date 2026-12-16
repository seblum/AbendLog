import {asDate, offset, shortDate, valueText, waterLabels} from "./journal.js";

let observer;
export function unmountChart() {
  observer?.disconnect();
}

export function mountChart(canvas, entries, end, days, habit) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const byDay = new Map(entries.map(entry => [entry.date, entry]));
  const points = Array.from({length: days}, (_, i) => {
    const date = offset(end, i + 1 - days);
    return {date, value: byDay.get(date)?.[habit]};
  });
  let selected = -1;
  let plot;
  const sleep = habit === "sleepMinutes";
  const water = habit === "waterBand";
  const coffee = habit === "coffeeCups";
  const numbers = points.filter(p => p.value !== undefined).map(p => Number(p.value));
  const min = sleep && numbers.length ? Math.max(0, Math.floor(Math.min(...numbers) / 120) * 2 - 2) : 0;
  const max = sleep ? Math.min(24, Math.max(min + 4, numbers.length ? Math.ceil(Math.max(...numbers) / 120) * 2 : 10)) : water ? 4 : coffee ? Math.max(4, Math.ceil(Math.max(0, ...numbers) / 2) * 2) : 1;
  const ticks = sleep ? [min, (min + max) / 2, max] : water ? [0, 1, 2, 3, 4] : coffee ? [0, max / 2, max] : [0, 1];

  function draw() {
    const width = Math.round(canvas.clientWidth);
    const height = Math.round(canvas.clientHeight);
    if (!width || !height) return;
    const css = getComputedStyle(canvas);
    const color = name => css.getPropertyValue(name);
    const scale = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const left = water ? 37 : 31;
    const right = width - 18;
    const top = 12;
    const bottom = height - 23;
    const step = (right - left) / (days - 1);
    const x = i => left + i * step;
    const y = value => bottom - ((value - min) / (max - min)) * (bottom - top);
    plot = {left, step};
    ctx.font = "11px Inter, Arial, sans-serif";
    ctx.lineWidth = 1;
    for (const tick of ticks) {
      ctx.strokeStyle = color("--grid");
      ctx.beginPath();
      ctx.moveTo(left, y(tick));
      ctx.lineTo(right, y(tick));
      ctx.stroke();
      ctx.textAlign = "right";
      ctx.fillStyle = color("--muted");
      ctx.fillText(sleep ? tick + "h" : water ? waterLabels[tick] : coffee ? String(tick) : tick ? "Yes" : "No", left - 6, y(tick) + 3);
    }
    const labels = days === 7 ? [0, 1, 2, 3, 4, 5, 6] : [0, Math.floor(days / 3), Math.floor(2 * days / 3), days - 1];
    for (const i of labels) {
      ctx.textAlign = i === days - 1 && days > 7 ? "right" : i === 0 && days > 7 ? "left" : "center";
      const date = points[i].date;
      ctx.fillText(days === 7 ? asDate(date).toLocaleDateString("en-GB", {weekday: "narrow"}) : shortDate(date), x(i), height - 3);
    }
    const gradient = ctx.createLinearGradient(0, top, 0, bottom);
    gradient.addColorStop(0, "rgba(60,102,210,.26)");
    gradient.addColorStop(1, "rgba(60,102,210,.015)");
    if (sleep) {
      let segment = [];
      function drawSegment() {
        if (!segment.length) return;
        const path = new Path2D();
        segment.forEach(([px, py], i) => i ? path.lineTo(px, py) : path.moveTo(px, py));
        ctx.strokeStyle = color("--chart");
        ctx.lineWidth = 2.5;
        ctx.lineJoin = "round";
        ctx.stroke(path);
        path.lineTo(segment.at(-1)[0], bottom);
        path.lineTo(segment[0][0], bottom);
        path.closePath();
        ctx.fillStyle = gradient;
        ctx.fill(path);
        ctx.fillStyle = color("--chart");
        for (const [px, py] of segment) {
          ctx.beginPath();
          ctx.arc(px, py, days > 90 ? 1.2 : days > 7 ? 2.4 : 3.6, 0, 2 * Math.PI);
          ctx.fill();
        }
        segment = [];
      }
      points.forEach((point, i) => {
        if (point.value === undefined) drawSegment();
        else segment.push([x(i), y(point.value / 60)]);
      });
      drawSegment();
    } else {
      const radius = Math.max(1.2, Math.min(4, step * 0.3));
      points.forEach((point, i) => {
        if (point.value === undefined) return;
        const py = y(Number(point.value));
        ctx.beginPath();
        ctx.moveTo(x(i), bottom);
        ctx.lineTo(x(i), py);
        ctx.lineWidth = Math.min(9, Math.max(1, step * 0.45));
        ctx.strokeStyle = color("--bar");
        ctx.stroke();
        ctx.fillStyle = color("--chart");
        ctx.beginPath();
        ctx.arc(x(i), py, radius, 0, 2 * Math.PI);
        ctx.fill();
      });
    }
    if (selected !== -1) {
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = color("--muted");
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x(selected), top);
      ctx.lineTo(x(selected), bottom);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  function select(index) {
    selected = Math.max(0, Math.min(days - 1, index));
    const point = points[selected];
    document.getElementById("chart-value").textContent = shortDate(point.date, {day: "numeric", month: "short", year: "numeric"}) + " · " + valueText(habit, point.value);
    draw();
  }
  canvas.addEventListener("pointermove", e => {
    if (plot) select(Math.round((e.clientX - canvas.getBoundingClientRect().left - plot.left) / plot.step));
  });
  canvas.addEventListener("focus", () => select(selected < 0 ? days - 1 : selected));
  canvas.addEventListener("keydown", e => {
    if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
    e.preventDefault();
    select(selected + (e.key === "ArrowRight" ? 1 : -1));
  });
  draw();
  observer = new ResizeObserver(draw);
  observer.observe(canvas);
}
