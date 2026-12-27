const $ = (id) => document.getElementById(id);

const STORAGE_KEY = "studyflow-data-v2";
const LEGACY_PREFIX = "studyflow-";

const ENERGY_STATE_KEY =
  "studyflow-energy-state";

// 日付を YYYY-MM-DD 形式で作る
function dateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

// 日付の表示用
function formatDate(key) {
  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.toLocaleDateString("ja-JP", {
    month: "long",
    day: "numeric",
    weekday: "short"
  });
}

// 1日分の初期データ
function emptyDay() {
  return {
    tasks: [],
    studyMinutes: 0,
    goal: ""
  };
}

// 全日分の記録
let records = {};
let storageAvailable = true;
let saveMessage = "";

// 記録データが正しい形か簡単に確認する
function validDay(day) {
  return day &&
    Array.isArray(day.tasks) &&
    Number.isSafeInteger(day.studyMinutes) &&
    day.studyMinutes >= 0 &&
    typeof day.goal === "string" &&
    day.tasks.every(task =>
      task &&
      typeof task.id === "string" &&
      typeof task.name === "string" &&
      typeof task.done === "boolean"
    );
}

function validRecords(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  return Object.entries(value).every(([key, day]) =>
    /^\d{4}-\d{2}-\d{2}$/.test(key) && validDay(day) &&
    (!day.energySessions || (Array.isArray(day.energySessions) && day.energySessions.every(id => typeof id === "string")))
  );
}

// 今日の日付を決める
let currentDate = dateKey();
let data = emptyDay();

// 保存済みデータを読み込む
function loadData() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);

    if (saved) {
      const parsed = JSON.parse(saved);

      if (validRecords(parsed)) {
        records = parsed;
      } else {
        saveMessage = "保存データの形式が違うため、新しい記録として開始しました。";
      }
    } else {
      // 以前のバージョンの今日のデータを引き継ぐ
      const legacy = localStorage.getItem(LEGACY_PREFIX + currentDate);

      if (legacy) {
        const parsed = JSON.parse(legacy);

        if (validDay(parsed)) {
          records[currentDate] = parsed;
        }
      }
    }
  } catch (error) {
    storageAvailable = false;
    saveMessage = "保存データを読み込めません。ブラウザ設定を確認してください。";
    console.warn(error);
  }

  if (!records[currentDate]) {
    records[currentDate] = emptyDay();
  }

  data = records[currentDate];
}

// すべての日付の記録を保存する
function saveData() {
  records[currentDate] = data;

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    storageAvailable = true;
    saveMessage = "";
  } catch (error) {
    storageAvailable = false;
    saveMessage = "保存できませんでした。バックアップを書き出してください。";
    console.warn(error);
  }

  updateBackupMessage();
}

// 今日の日付を表示する
$("todayDate").textContent = new Date().toLocaleDateString("ja-JP", {
  year: "numeric",
  month: "long",
  day: "numeric",
  weekday: "long"
}).toUpperCase();

// タスクを表示する
function renderTasks() {
  const list = $("taskList");
  list.replaceChildren();

  data.tasks.forEach((task) => {
    const item = document.createElement("div");
    item.className = "task-item" + (task.done ? " done" : "");

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "task-check";
    checkbox.checked = task.done;
    checkbox.setAttribute("aria-label", task.name + "を完了にする");

    checkbox.addEventListener("change", () => {
      if (dateKey() !== currentDate) { refreshDay(); return; }
      task.done = checkbox.checked;
      saveData();
      renderTasks();
      renderHistory();
    });

    const name = document.createElement("span");
    name.className = "task-name";
    name.textContent = task.name;

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "delete-button";
    deleteButton.textContent = "削除";

    deleteButton.addEventListener("click", async () => {
      if (!await askConfirm("タスクを削除しますか？", task.name, "削除する")) return;
      if (dateKey() !== currentDate) { refreshDay(); return; }
      data.tasks = data.tasks.filter(t => t.id !== task.id);
      saveData();
      renderTasks();
      renderHistory();
    });

    item.append(checkbox, name, deleteButton);
    list.appendChild(item);
  });

  const completed = data.tasks.filter(task => task.done).length;
  const total = data.tasks.length;

  $("completedCount").textContent = completed;
  $("totalCount").textContent = total;
  $("taskBadge").textContent = total + " TASKS";
  $("progressBar").style.width =
    (total === 0 ? 0 : completed / total * 100) + "%";
  $("emptyMessage").hidden = total > 0;
}

// =================================
// STREAK SYSTEM
// =================================

// 日付を1日ずらす
function shiftStudyDate(key, offset) {
  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(year, month - 1, day, 12);
  date.setDate(date.getDate() + offset);
  return dateKey(date);
}

// 勉強した日か確認する
function isStudiedDay(key) {
  return (records[key]?.studyMinutes || 0) >= 1;
}

// 現在の連続勉強日数
function calculateStreak() {
  let key = currentDate;
  let streak = 0;

  if (!isStudiedDay(key)) {
    key = shiftStudyDate(key, -1);
  }

  while (isStudiedDay(key)) {
    streak++;
    key = shiftStudyDate(key, -1);
  }

  return streak;
}

// 過去最高の連続勉強日数
function calculateBestStreak() {
  const days = Object.keys(records)
    .filter(key =>
      key <= currentDate && isStudiedDay(key)
    )
    .sort();

  let best = 0;
  let count = 0;
  let previous = null;

  for (const key of days) {
    if (
      previous &&
      shiftStudyDate(previous, 1) === key
    ) {
      count++;
    } else {
      count = 1;
    }

    best = Math.max(best, count);
    previous = key;
  }

  return best;
}

// 連続日数を画面に表示する
function renderStreak() {
  renderEvolution();

  const streak = calculateStreak();
  const best = calculateBestStreak();

  $("streakCount").textContent = streak;
  $("bestStreak").textContent = best;

  if (isStudiedDay(currentDate)) {
    $("streakMessage").textContent =
      "今日の勉強達成！";
  } else if (streak > 0) {
    $("streakMessage").textContent =
      "今日も自分のペースで続けよう！";
  } else {
    $("streakMessage").textContent =
      "今日から始めよう！";
  }

  const week = $("streakWeek");
  week.replaceChildren();

  getLastSevenDays().forEach(day => {
    const item = document.createElement("div");
    item.className = "streak-day";

    const label = document.createElement("span");
    label.textContent = day.label;

    const circle = document.createElement("div");
    circle.className = "streak-circle";

    if (day.minutes >= 1) {
      circle.classList.add("active");
      circle.textContent = "✓";
    } else {
      circle.textContent = "・";
    }

    item.append(label, circle);
    week.appendChild(item);
  });
}

// 勉強時間を画面に表示する
function renderStudyTime() {
  $("studyHours").textContent = Math.floor(data.studyMinutes / 60);
  $("studyMinutes").textContent = data.studyMinutes % 60;

  renderStreak();
}

// 今日の目標を表示する
function renderGoal() {
  $("goalDisplay").textContent =
    data.goal || "今日の小さな努力が、未来を変える。";

 $("deleteGoalButton").hidden = !data.goal;
}
// タスクを追加する
$("taskForm").addEventListener("submit", (event) => {
  event.preventDefault();
  refreshDay();

  const input = $("taskInput");
  const name = input.value.trim();
  if (!name) return;

  data.tasks.push({
    id: Date.now() + "-" + Math.random().toString(36).slice(2),
    name,
    done: false
  });

  saveData();
  renderTasks();
  renderHistory();
  input.value = "";
  input.focus();
});

// 今日の目標を設定する
$("goalForm").addEventListener("submit", (event) => {
  event.preventDefault();
  refreshDay();

  const input = $("goalInput");
  const goal = input.value.trim();
  if (!goal) return;

  data.goal = goal;
  saveData();
  renderGoal();
  input.value = "";
});


// 目標削除の確認画面を開く
$("deleteGoalButton").addEventListener("click", () => {
  $("goalModal").hidden = false;
  $("cancelGoalDelete").focus();
});

let motivationTimer;

const motivationMessages = [
  "✨ 小さな一歩が、未来を変える。",
  "🔥 今日の努力は、明日の自信になる。",
  "🌱 自分のペースで成長しよう。",
  "🚀 未来の自分に、今日の努力を届けよう。",
  "💎 完璧じゃなくても、前進は前進。",
  "⚡ まずは5分から始めてみよう。",
  "🌟 昨日の自分より一歩前へ。",
  "☕ 休憩も大切。焦らず進もう。",
  "🎯 小さな目標から達成していこう。",
  "🏆 今日の挑戦には意味がある。"
];

let lastMotivationIndex = -1;

// キャンセルして目標を続ける
function cancelGoalDeletion() {
  $("goalModal").hidden = true;
  $("deleteGoalButton").focus();

 
let randomIndex;

do {
  randomIndex = Math.floor(
    Math.random() * motivationMessages.length
  );
} while (randomIndex === lastMotivationIndex);

lastMotivationIndex = randomIndex;

$("motivationToast").textContent =
  motivationMessages[randomIndex];

$("motivationToast").hidden = false;


  clearTimeout(motivationTimer);

  motivationTimer = setTimeout(() => {
    $("motivationToast").hidden = true;
  }, 3500);
}

$("cancelGoalDelete").addEventListener("click",
  cancelGoalDeletion
);

// Escキーでもキャンセルできる
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !$("goalModal").hidden) {
    cancelGoalDeletion();
  }
});

// 目標を削除する
$("confirmGoalDelete").addEventListener("click", () => {
  if (dateKey() !== currentDate) { $("goalModal").hidden = true; refreshDay(); return; }
  data.goal = "";
  saveData();
  renderGoal();
  renderHistory();

  $("goalModal").hidden = true;
  $("goalInput").focus();
});


// 勉強時間を記録する
$("timeForm").addEventListener("submit", (event) => {
  event.preventDefault();
  refreshDay();

  const input = $("minutesInput");
  const minutes = Number(input.value);

  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440 || data.studyMinutes + minutes > 1440) {
    $("timeMessage").textContent = "1〜1440分の整数を入力してください（1日の合計は1440分まで）。";
    return;
  }

 const firstStudyToday = data.studyMinutes < 1;

data.studyMinutes += minutes;
addSubjectMinutes(data, $("manualSubject").value, minutes);
saveData();
renderStudyTime();
renderChart();
renderHistory();

if (firstStudyToday) {
  showStreakCelebration();
}

  $("timeMessage").textContent = storageAvailable ? minutes + "分を記録したよ！" : "保存できませんでした。バックアップしてください。";
  input.value = "";
});

// 直近7日間のデータを作る
function getLastSevenDays() {
  const days = [];

  for (let offset = 6; offset >= 0; offset--) {
    const date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() - offset);

    const key = dateKey(date);
    const record = records[key] || emptyDay();

    days.push({
      key,
      label: (date.getMonth() + 1) + "/" + date.getDate(),
      minutes: record.studyMinutes,
      isToday: key === currentDate
    });
  }

  return days;
}

// 週間棒グラフを表示する
function renderChart() {
  const chart = $("weeklyChart");
  chart.replaceChildren();

  const days = getLastSevenDays();
  const total = days.reduce((sum, day) => sum + day.minutes, 0);
  const maxMinutes = Math.max(60, ...days.map(day => day.minutes));

  $("weeklyTotal").textContent =
    Math.floor(total / 60) > 0
      ? `${Math.floor(total / 60)}時間${total % 60}分`
      : `${total}分`;

  days.forEach((day) => {
    const column = document.createElement("div");
    column.className = "chart-day";

    const value = document.createElement("div");
    value.className = "chart-value";
    value.textContent = day.minutes + "分";

    const barArea = document.createElement("div");
    barArea.className = "chart-bar-area";

    const bar = document.createElement("div");
    bar.className = "chart-bar" + (day.isToday ? " today" : "");
    bar.style.height = day.minutes === 0
      ? "3px"
      : Math.max(5, day.minutes / maxMinutes * 100) + "%";

    bar.title = `${day.key}: ${day.minutes}分`;

    const label = document.createElement("div");
    label.className = "chart-label";
    label.textContent = day.label + (day.isToday ? " 今日" : "");

    barArea.appendChild(bar);
    column.append(value, barArea, label);
    chart.appendChild(column);
  });
}

// 日付ごとの履歴を表示する
function renderHistory() {
  const list = $("historyList");
  list.replaceChildren();

  const entries = Object.entries(records)
    .filter(([key, day]) =>
      key <= currentDate && validDay(day) &&
      (day.studyMinutes > 0 || day.tasks.length > 0 || day.goal)
    )
    .sort(([a], [b]) => b.localeCompare(a));

  entries.forEach(([key, day]) => {
    const item = document.createElement("div");
    item.className = "history-item";

    const details = document.createElement("div");

    const date = document.createElement("div");
    date.className = "history-date";
    date.textContent = key === currentDate
      ? formatDate(key) + "（今日）"
      : formatDate(key);

    const detail = document.createElement("div");
    detail.className = "history-detail";
    const completed = day.tasks.filter(task => task.done).length;
    detail.textContent =
      `タスク ${completed}/${day.tasks.length} 完了` +
      (day.goal ? " ・目標設定あり" : "");

    const time = document.createElement("div");
    time.className = "history-time";
    time.textContent = day.studyMinutes >= 60
      ? `${Math.floor(day.studyMinutes / 60)}時間${day.studyMinutes % 60}分`
      : `${day.studyMinutes}分`;

    details.append(date, detail);
    item.append(details, time);
    list.appendChild(item);
  });

  $("historyEmpty").hidden = entries.length > 0;
}

// バックアップの状態を表示する
function updateBackupMessage() {
  if (!storageAvailable) {
    $("backupMessage").textContent = saveMessage ||
      "保存に失敗しました。バックアップを試してください。";
  } else {
    $("backupMessage").textContent = saveMessage;
  }
}

// 最初の画面を表示する
loadData();
renderTasks();
renderStudyTime();
renderGoal();
renderChart();
renderHistory();
updateBackupMessage();

// =================================
// EVOLUTION FLAME
// =================================


// =================================
// EVOLUTION FLAME - WEBGL
// =================================

// Canvas 2D flame for phones. Work in straight RGBA, without the WebGL
// compositor that can paint fully transparent fragments red on some devices.
function createFlamePixelRenderer(width, height) {
  const table = new Float32Array(128 * 128);
  let seed = 0x42f3a1b5;
  for (let i = 0; i < table.length; i++) {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    table[i] = (seed >>> 0) / 4294967296;
  }

  function noise(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y);
    let fx = x - ix, fy = y - iy;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const a = table[(ix & 127) | ((iy & 127) << 7)];
    const b = table[((ix + 1) & 127) | ((iy & 127) << 7)];
    const c = table[(ix & 127) | (((iy + 1) & 127) << 7)];
    const d = table[((ix + 1) & 127) | (((iy + 1) & 127) << 7)];
    const lo = a + (b - a) * fx, hi = c + (d - c) * fx;
    return lo + (hi - lo) * fy;
  }
  function fbm(x, y) {
    let result = 0, amplitude = 0.5;
    for (let k = 0; k < 5; k++) {
      result += amplitude * noise(x, y);
      x = x * 2.03 + 3.1;
      y = y * 2.03 + 1.7;
      amplitude *= 0.5;
    }
    return result;
  }

  const clamp = value => Math.max(0, Math.min(1, value));
  function smooth(lo, hi, value) {
    const t = clamp((value - lo) / (hi - lo));
    return t * t * (3 - 2 * t);
  }
  function hsv(h, s, v) {
    const channels = [5, 3, 1];
    return channels.map(offset => {
      const k = (offset + ((h % 1 + 1) % 1) * 6) % 6;
      return 255 * v * (1 - s * Math.max(0, Math.min(1, k, 4 - k)));
    });
  }

  const palette = new Uint8Array(256 * 3);
  let lastHue = NaN;
  function updatePalette(hue) {
    if (lastHue === hue) return;
    lastHue = hue;
    const outer = hsv(hue - .035, 1, .95);
    const middle = hsv(hue + .035, .95, 1);
    const inner = hsv(hue + .075, .45, 1);
    for (let i = 0; i < 256; i++) {
      const heat = i / 255;
      const a = smooth(0, .55, heat), b = smooth(.55, .95, heat);
      for (let c = 0; c < 3; c++) {
        const m = outer[c] + (middle[c] - outer[c]) * a;
        palette[i * 3 + c] = Math.round(m + (inner[c] - m) * b);
      }
    }
  }
  // Precompute the parts of the flame that do not change with time.
  const rows = [];
  for (let r = 0; r < height; r++) {
    const y = 1 - (r + .5) / height;
    const base = smooth(.035, .12, y);
    const top = 1 - smooth(.78, .98, y);
    const spread = .66 * Math.pow(1 - clamp((y - .07) / .88), .85) * smooth(.02, .20, y);
    rows.push({ y, envelope: base * top, spread });
  }
  const columns = [];
  for (let c = 0; c < width; c++) {
    const u = (c + .5) / width;
    columns.push({ x: (u - .5) * 2, edge: smooth(.025, .10, u) * (1 - smooth(.90, .975, u)) });
  }

  // The visual algorithm mirrors the desktop flame, but every transparent
  // pixel is explicitly written as RGBA (0,0,0,0).
  return function render(buffer, seconds, hue) {
    updatePalette(hue);
    const t = seconds * .85;
    buffer.fill(0);
    for (let r = 0; r < height; r++) {
      const {y, envelope, spread} = rows[r];
      if (envelope < .002) continue;
      const bend = Math.sin(y * 6 + t * 1.5) * y * .14;
      for (let c = 0; c < width; c++) {
        const { x, edge } = columns[c];
        if (edge < .002 || Math.abs(x + bend) > spread + .55) continue;
        const turbulence = fbm(x * 3.5, y * 4.5 - t);
        const detail = fbm(x * 7 + turbulence * 2, y * 6 - t * 1.8);
        const px = x + bend + (turbulence - .5) * y * .65;
        const energy = spread - Math.abs(px) + (turbulence - .5) * .42 + (detail - .5) * .18;
        const flame = smooth(-.035, .09, energy) * envelope;
        const glow = Math.exp(-Math.abs(energy) * 13) * envelope * .20;
        const a = Math.round(255 * clamp(flame + glow) * edge);
        if (a < 2) continue;
        const color = Math.round(255 * clamp(energy * 1.9 + detail * .7 - y * .4)) * 3;
        const index = (r * width + c) * 4;
        buffer[index] = palette[color];
        buffer[index + 1] = palette[color + 1];
        buffer[index + 2] = palette[color + 2];
        buffer[index + 3] = a;
      }
    }
  };
}

function initMobileFlame(canvas) {
  // Rendering directly into a transparent 2D canvas bypasses WebGL on phones.
  const ctx = canvas.getContext("2d", { alpha: true });
  if (!ctx) return false;
  // Low internal resolution keeps the soft flame texture and makes phone
  // rendering inexpensive; CSS preserves the existing display size.
  const width = 144, height = 168;
  canvas.width = width;
  canvas.height = height;
  canvas.style.background = "transparent";
  canvas.style.mixBlendMode = "normal";
  canvas.dataset.flameRenderer = "canvas2d-v3";
  const frame = ctx.createImageData(width, height);
  const draw = createFlamePixelRenderer(width, height);
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let lastDraw = -Infinity, lastHue = NaN, time = 0;

  function animate(now) {
    if (!document.hidden && canvas.isConnected && canvas.getClientRects().length) {
      const days = Number(document.getElementById("streakCount")?.textContent) || 0;
      const hue = days >= 365 ? .12 : days >= 100 ? .77 : days >= 30 ? .56 : .045;
      if (hue !== lastHue || (!motion.matches && now - lastDraw >= 45)) {
        if (!motion.matches && Number.isFinite(lastDraw)) {
          time += Math.min(0.1, Math.max(0, (now - lastDraw) / 1000));
        }
        draw(frame.data, time, hue);
        ctx.putImageData(frame, 0, 0);
        lastDraw = now;
        lastHue = hue;
      }
    }
    if (canvas.isConnected) requestAnimationFrame(animate);
  }
  requestAnimationFrame(animate);
  return true;
}

function initEvolutionFlame() {
  const canvas = document.getElementById("flameCanvas");
  if (!canvas) return;

  // The iPhone can composite WebGL alpha incorrectly even after a shader fix.
  // Select 2D before requesting a WebGL context on every phone/tablet.
  const mobile = window.matchMedia("(max-width: 680px), (pointer: coarse)").matches
    || /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (mobile && initMobileFlame(canvas)) return;

  canvas.width = 360;
  canvas.height = 420;
  canvas.style.backgroundColor = "transparent";
  canvas.dataset.flameRenderer = "webgl-v3";

  const gl = canvas.getContext("webgl", {
    alpha: true,
    premultipliedAlpha: true
  });

  if (!gl) {
    if (initMobileFlame(canvas)) return;
    const fallback = document.createElement("div");
    fallback.id = "flameCanvas";
    fallback.className = "flame-fallback";
    fallback.setAttribute("role","img");
    fallback.setAttribute("aria-label","連続勉強日数を表す炎");
    canvas.replaceWith(fallback);
    return;
  }

  const vertexSource = `
    attribute vec2 position;

    void main() {
      gl_Position = vec4(position, 0.0, 1.0);
    }
  `;

  const fragmentSource = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
      precision highp float;
    #else
      precision mediump float;
    #endif

    uniform float u_time;
    uniform vec2 u_resolution;
    uniform float u_hue;

    float hash(vec2 p) {
      return fract(
        sin(dot(p, vec2(127.1, 311.7)))
        * 43758.5453
      );
    }

    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);

      vec2 u = f * f * (3.0 - 2.0 * f);

      return mix(
        mix(hash(i),
            hash(i + vec2(1.0, 0.0)), u.x),
        mix(hash(i + vec2(0.0, 1.0)),
            hash(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }

    float fbm(vec2 p) {
      float value = 0.0;
      float amplitude = 0.5;

      for (int i = 0; i < 5; i++) {
        value += amplitude * noise(p);
        p = p * 2.03 + vec2(3.1, 1.7);
        amplitude *= 0.5;
      }

      return value;
    }

    vec3 hsv(float h, float s, float v) {
      vec3 p = abs(
        fract(vec3(h) +
        vec3(0.0, 0.6667, 0.3333))
        * 6.0 - 3.0
      );

      return v * mix(
        vec3(1.0),
        clamp(p - 1.0, 0.0, 1.0),
        s
      );
    }

    void main() {
      vec2 uv = gl_FragCoord.xy / u_resolution;

      float x = (uv.x - 0.5) * 2.0;
      float y = uv.y;

      float t = u_time * 0.85;

      float turbulence = fbm(
        vec2(x * 3.5, y * 4.5 - t)
      );

      float detail = fbm(
        vec2(
          x * 7.0 + turbulence * 2.0,
          y * 6.0 - t * 1.8
        )
      );

      float bend =
        sin(y * 6.0 + t * 1.5)
        * y * 0.14;

      float px = x + bend
        + (turbulence - 0.5) * y * 0.65;

      float height = clamp(
        (y - 0.07) / 0.88, 0.0, 1.0
      );

      float width =
        0.66 * pow(1.0 - height, 0.85);

      width *= smoothstep(0.02, 0.20, y);

      float shape = width - abs(px);

      float energy = shape
        + (turbulence - 0.5) * 0.42
        + (detail - 0.5) * 0.18;

      float base =
        smoothstep(0.035, 0.12, y);

      float top =
        1.0 - smoothstep(0.78, 0.98, y);

      float flame =
        smoothstep(-0.035, 0.09, energy)
        * base * top;

      float heat = clamp(
        energy * 1.9
        + detail * 0.7
        - y * 0.4,
        0.0, 1.0
      );

      vec3 outer = hsv(
        u_hue - 0.035, 1.0, 0.95
      );

      vec3 middle = hsv(
        u_hue + 0.035, 0.95, 1.0
      );

      vec3 inner = hsv(
        u_hue + 0.075, 0.45, 1.0
      );

      vec3 color = mix(
        outer, middle,
        smoothstep(0.0, 0.55, heat)
      );

      color = mix(
        color, inner,
        smoothstep(0.55, 0.95, heat)
      );

      float glow =
        exp(-abs(energy) * 13.0)
        * base * top * 0.20;

      float alpha = clamp(
        flame + glow, 0.0, 1.0
      );

      // Fade the final few pixels along every canvas edge.
      float edge = smoothstep(0.0, 0.045, uv.x)
        * (1.0 - smoothstep(0.955, 1.0, uv.x))
        * smoothstep(0.0, 0.035, uv.y)
        * (1.0 - smoothstep(0.965, 1.0, uv.y));
      alpha *= edge;
      // RGB must also be zero wherever alpha is zero.
      gl_FragColor = vec4(color * alpha, alpha);
    }
  `;

  function createShader(type, source) {
    const shader = gl.createShader(type);

    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (!gl.getShaderParameter(
      shader, gl.COMPILE_STATUS
    )) {
      console.error(gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }

    return shader;
  }

  const vertex = createShader(
    gl.VERTEX_SHADER, vertexSource
  );

  const fragment = createShader(
    gl.FRAGMENT_SHADER, fragmentSource
  );

  if (!vertex || !fragment) return;

  const program = gl.createProgram();

  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);

  if (!gl.getProgramParameter(
    program, gl.LINK_STATUS
  )) {
    console.error(gl.getProgramInfoLog(program));
    return;
  }

  gl.useProgram(program);

  const buffer = gl.createBuffer();

  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);

  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([
      -1, -1,
       1, -1,
      -1,  1,
       1,  1
    ]),
    gl.STATIC_DRAW
  );

  const position = gl.getAttribLocation(
    program, "position"
  );

  gl.enableVertexAttribArray(position);

  gl.vertexAttribPointer(
    position, 2, gl.FLOAT, false, 0, 0
  );

  const timeLocation = gl.getUniformLocation(
    program, "u_time"
  );

  const resolutionLocation = gl.getUniformLocation(
    program, "u_resolution"
  );

  const hueLocation = gl.getUniformLocation(
    program, "u_hue"
  );

  gl.viewport(0, 0, canvas.width, canvas.height);

  gl.uniform2f(
    resolutionLocation,
    canvas.width,
    canvas.height
  );

  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;

  function animate(time) {
    const days = Number(
      document.getElementById("streakCount")
        .textContent
    ) || 0;

    let hue = 0.045;

    if (days >= 365) {
      hue = 0.12;
    } else if (days >= 100) {
      hue = 0.77;
    } else if (days >= 30) {
      hue = 0.56;
    }

    gl.uniform1f(timeLocation, time / 1000);
    gl.uniform1f(hueLocation, hue);

    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    if (!reducedMotion) {
      requestAnimationFrame(animate);
    }
  }

  animate(0);
}

initEvolutionFlame();

// =================================
// STREAK CELEBRATION SYSTEM
// =================================

let flameHome = null;
let flameNext = null;
let celebrationTimer;
let celebrationFocus = null;

function showStreakCelebration(testDays) {
  if (!$("streakCelebration").hidden) return;
  const streak = testDays ?? calculateStreak();
 $("evolutionAnnouncement").hidden = true;
$("celebrationFlame").classList.remove("evolving");
clearTimeout(evolutionTimer);
  const overlay = $("streakCelebration");
  const flame = $("flameCanvas");
  $("celebrationTitle").textContent = "連続勉強達成！";

  celebrationFocus = document.activeElement;

  // WebGLの炎を達成画面に移動
  if (flame) {
    flameHome = flame.parentNode;
    flameNext = flame.nextSibling;
    $("celebrationFlame").appendChild(flame);
  }

  $("celebrationCount").textContent =
    Math.max(0, streak - 1);

  const messages = [
    "今日の努力が、未来を変える。",
    "小さな積み重ねが、大きな力になる。",
    "今日も一歩、前へ進めた。",
    "自分のペースで成長しよう。",
    "今日の挑戦には意味がある。"
  ];

  $("celebrationMessage").textContent =
    messages[Math.floor(Math.random() * messages.length)];

  overlay.hidden = false;

  renderEvolution(streak);
$("streakCount").textContent = streak;
 
$("closeCelebration").focus();

  // 日数のカウントアップ
  clearTimeout(celebrationTimer);

 
$("celebrationCount").classList.remove("bounce");
$("celebrationFlame").classList.remove("impact");

celebrationTimer = setTimeout(() => {
  $("celebrationCount").textContent = streak;

  // 数字のバウンス
  $("celebrationCount").classList.add("bounce");

  // 炎の発光
  $("celebrationFlame").classList.add("impact");
  
  playEvolution(streak);
  // 光の衝撃波
  const wave = document.createElement("div");
  wave.className = "celebration-shockwave";

  $("celebrationParticles").appendChild(wave);

  setTimeout(() => wave.remove(), 1000);

}, 900);


  // 光の粒子を生成
  const particles = $("celebrationParticles");
  particles.replaceChildren();

  for (let i = 0; i < 70; i++) {
    const particle = document.createElement("div");

    particle.className = "celebration-particle";

    const angle = Math.random() * Math.PI * 2;
    const distance = 100 + Math.random() * 400;

    particle.style.setProperty(
      "--x",
      Math.cos(angle) * distance + "px"
    );

    particle.style.setProperty(
      "--y",
      Math.sin(angle) * distance + "px"
    );

    particle.style.animationDelay =
      Math.random() * 0.5 + "s";

    particle.style.width =
      3 + Math.random() * 6 + "px";

    particle.style.height = particle.style.width;

    particles.appendChild(particle);
  }
}

// 達成画面を閉じる
function closeStreakCelebration() {
  clearTimeout(celebrationTimer);

  const flame = $("flameCanvas");

  if (flame && flameHome) {
    flameHome.insertBefore(flame, flameNext);
  }

  $("streakCelebration").hidden = true;
  clearTimeout(evolutionTimer);
$("evolutionAnnouncement").hidden = true;
$("celebrationFlame").classList.remove("evolving");
renderStreak();
  $("celebrationParticles").replaceChildren();

  celebrationFocus?.focus();
}

$("closeCelebration").addEventListener(
  "click",
  closeStreakCelebration
);

document.addEventListener("keydown", event => {
  if (
    event.key === "Escape" &&
    !$("streakCelebration").hidden
  ) {
    closeStreakCelebration();
  }
});

// =================================
// STREAK EVOLUTION SYSTEM
// =================================

function renderEvolution(testDays) {
  const days = testDays ?? calculateStreak();

  let rank = "BLAZE";
  let color = "#ff9d35";
  let glow = "#ff6600";
  let background = "#48200c";

  if (days >= 365) {
    rank = "LEGEND";
    color = "#ffdf69";
    glow = "#ffc400";
    background = "#493509";

  } else if (days >= 100) {
    rank = "PHANTOM";
    color = "#b76aff";
    glow = "#9d00ff";
    background = "#32104d";

  } else if (days >= 30) {
    rank = "AZURE";
    color = "#38bfff";
    glow = "#0088ff";
    background = "#092e52";
  }

  $("streakRank").textContent = rank;

  document.documentElement.style.setProperty(
    "--evolution-color", color
  );

  document.documentElement.style.setProperty(
    "--evolution-glow", glow
  );

  document.documentElement.style.setProperty(
    "--evolution-bg", background
  );
}

renderEvolution();

// =================================
// SPECIAL EVOLUTION SYSTEM
// =================================

const evolutionMilestones = {
  30: {
    name: "AZURE",
    description: "覚醒の蒼炎"
  },
  100: {
    name: "PHANTOM",
    description: "幻想の紫炎"
  },
  365: {
    name: "LEGEND",
    description: "伝説の黄金炎"
  }
};

let evolutionTimer;

function playEvolution(days) {
  const milestone = evolutionMilestones[days];
  const announcement = $("evolutionAnnouncement");
  const flame = $("celebrationFlame");

  clearTimeout(evolutionTimer);

  announcement.hidden = true;
  flame.classList.remove("evolving");

  $("celebrationTitle").textContent =
    "連続勉強達成！";

  if (!milestone) return;

  $("celebrationTitle").textContent =
    "EVOLUTION";

  $("evolutionName").textContent =
    milestone.name;

  $("evolutionDescription").textContent =
    milestone.description;

  flame.classList.remove("impact");
  flame.classList.add("evolving");

  evolutionTimer = setTimeout(() => {
    if (!$("streakCelebration").hidden) {
      announcement.hidden = false;
    }
  }, 1800);
}

// APP TAB SYSTEM

const navTabs = document.querySelectorAll(".nav-tab");
const appPages = document.querySelectorAll(".app-page");

function switchAppTab(tabName) {

  const targetPage = document.getElementById(
    "page-" + tabName
  );

  if (!targetPage) return;

  appPages.forEach(page => {
    page.classList.remove("active");
    page.hidden = true;
  });

  navTabs.forEach(tab => {
    tab.classList.remove("active");
    tab.removeAttribute("aria-current");
  });

 targetPage.hidden = false;
targetPage.classList.add("active");

if (tabName === "focus") {
  renderEnergyTimer();
  renderEnergyProgress();
}

  const activeTab = document.querySelector(
    `.nav-tab[data-tab="${tabName}"]`
  );

  if (activeTab) {
    activeTab.classList.add("active");
    activeTab.setAttribute("aria-current", "page");
  }

  window.scrollTo(0, 0);
}

navTabs.forEach(tab => {
  tab.addEventListener("click", () => {
    switchAppTab(tab.dataset.tab);
  });
});

switchAppTab("home");

// =========================
// ENERGY CORE PARTICLES
// =========================

function initEnergyParticles() {

  const canvas = $("energyParticles");
  const core = $("energyCore");
  const panel = $("energyPanel");

  if (!canvas || !core || !panel) return;

  const ctx = canvas.getContext("2d");

  if (!ctx) return;

  canvas.width = 600;
  canvas.height = 600;

  const particles = [];

  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  );

  for (let i = 0; i < 90; i++) {

    particles.push({
      angle: Math.random() * Math.PI * 2,
      radius: 170 + Math.random() * 90,
      speed: 0.001 + Math.random() * 0.003,
      size: 0.8 + Math.random() * 2.5,
      alpha: 0.3 + Math.random() * 0.7,
      phase: Math.random() * Math.PI * 2
    });

  }

  let energyFrame = 0;

  function drawEnergyParticles() {

    if ($("page-focus").hidden) {
      requestAnimationFrame(drawEnergyParticles);
      return;
    }

    ctx.clearRect(0, 0, 600, 600);

    const rgb = getComputedStyle(panel)
      .getPropertyValue("--energy-rgb")
      .trim();

    const paused =
      core.classList.contains("paused") ||
      reducedMotion.matches;

    if (!paused) {
      energyFrame += 0.008;
    }

    particles.forEach(particle => {

      if (!paused) {
        particle.angle += particle.speed;
      }

      const wave = Math.sin(
        energyFrame + particle.phase
      ) * 15;

      const radius = particle.radius + wave;

      const x = 300 +
        Math.cos(particle.angle) * radius;

      const y = 300 +
        Math.sin(particle.angle) * radius;

      const brightness =
        particle.alpha *
        (0.7 + Math.sin(
          energyFrame * 2 + particle.phase
        ) * 0.3);

      // 光のにじみ

      const glow = ctx.createRadialGradient(
        x, y, 0,
        x, y, particle.size * 5
      );

      glow.addColorStop(
        0,
        `rgba(${rgb}, ${brightness})`
      );

      glow.addColorStop(
        1,
        `rgba(${rgb}, 0)`
      );

      ctx.fillStyle = glow;

      ctx.beginPath();
      ctx.arc(
        x, y,
        particle.size * 5,
        0, Math.PI * 2
      );
      ctx.fill();

      // 粒子の中心

      ctx.fillStyle =
        `rgba(255, 255, 255, ${brightness})`;

      ctx.beginPath();
      ctx.arc(
        x, y,
        particle.size,
        0, Math.PI * 2
      );
      ctx.fill();

    });

    requestAnimationFrame(drawEnergyParticles);

  }

  drawEnergyParticles();

}

initEnergyParticles();

// =========================
// ENERGY CORE TIMER SYSTEM
// =========================

const energyModes = {

  focus: {
    minutes: 25,
    label: "FOCUS MODE",
    color: "#b993ff",
    glow: "#9146ff",
    rgb: "145, 70, 255"
  },

  short: {
    minutes: 5,
    label: "SHORT BREAK",
    color: "#38e8bf",
    glow: "#00b894",
    rgb: "0, 184, 148"
  },

  long: {
    minutes: 15,
    label: "LONG BREAK",
    color: "#38bfff",
    glow: "#0088ff",
    rgb: "0, 136, 255"
  }

};

let energyMode = "focus";
let energyTotal = 25 * 60 * 1000;
let energyRemaining = energyTotal;
let energyRunning = false;
let energyInterval = null;
let energyEndTime = 0;
let energySessionId = null;
let energySubject = "未分類";
// タイマーの表示を更新

function renderEnergyTimer() {

  const seconds = Math.ceil(
    energyRemaining / 1000
  );

  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;

  $("energyTime").textContent =
    String(minutes).padStart(2, "0") +
    ":" +
    String(remainder).padStart(2, "0");

  renderEnergyProgress();

  $("focusSubject").disabled = !!energySessionId && energyRemaining > 0;
  $("energyCore").classList.toggle(
    "paused",
    !energyRunning &&
    energyRemaining < energyTotal
  );

  if (energyRunning) {

    $("energyStart").textContent = "Ⅱ PAUSE";

  } else if (
    energyRemaining > 0 &&
    energyRemaining < energyTotal
  ) {

    $("energyStart").textContent = "▶ RESUME";

  } else {

    $("energyStart").textContent =
      energyMode === "focus"
        ? "▶ START FOCUS"
        : "▶ START BREAK";

  }

}

// タイマー終了



function finishEnergyTimer() {

  clearInterval(energyInterval);

  energyInterval = null;
  energyRunning = false;
  energyRemaining = 0;

  const result = recordEnergyStudy();

  energySessionId = null;

  renderEnergyTimer();

  $("energyStart").textContent = "✓ COMPLETE";

  saveEnergyState();
  if (typeof onTimerFinished === "function") onTimerFinished(result);
  else if (result) showFocusComplete(result);

}


// 残り時間を計算

function tickEnergyTimer() {

  energyRemaining = Math.max(
    0,
    energyEndTime - Date.now()
  );

  if (energyRemaining <= 0) {

    finishEnergyTimer();

  } else {

    renderEnergyTimer();

  }

}

// タイマー開始

function startEnergyTimer() {

  if (energyRunning) return;

  if (energyRemaining <= 0) {
    energyRemaining = energyTotal;
  }

 if (!energySessionId) {
  energySubject = $("focusSubject").value || "未分類";
  energySessionId =
    Date.now() + "-" +
    Math.random().toString(36).slice(2);
}

energyRunning = true;

energyEndTime =
  Date.now() + energyRemaining;

  energyInterval = setInterval(
    tickEnergyTimer,
    200
  );

  renderEnergyTimer();

}

// 一時停止

function pauseEnergyTimer() {

  if (!energyRunning) return;

  tickEnergyTimer();
  if (!energyRunning) return;

  clearInterval(energyInterval);

  energyInterval = null;
  energyRunning = false;

  renderEnergyTimer();

}

// リセット

function resetEnergyTimer() {

  energySessionId = null;

  clearInterval(energyInterval);

  energyInterval = null;
  energyRunning = false;

  energyTotal =
    energyModes[energyMode].minutes * 60 * 1000;

  energyRemaining = energyTotal;

  renderEnergyTimer();

}

// モード切り替え


 function setEnergyMode(mode, confirmed = false) {

  if (!energyModes[mode]) return;

  if (mode === energyMode && !confirmed) return;

  if (
    !confirmed &&
    (
      energyRunning ||
      (energyRemaining > 0 &&
       energyRemaining < energyTotal)
    )
  ) {

    openEnergyConfirm(mode);
    return;

  }

  energyMode = mode;

  const settings = energyModes[mode];
  const panel = $("energyPanel");

  panel.style.setProperty(
    "--energy-color", settings.color
  );

  panel.style.setProperty(
    "--energy-glow", settings.glow
  );

  panel.style.setProperty(
    "--energy-rgb", settings.rgb
  );

  $("energyModeLabel").textContent =
    settings.label;

  document.querySelectorAll(".energy-mode")
    .forEach(button => {

      button.classList.toggle(
        "active",
        button.dataset.mode === mode
      );

    });

  resetEnergyTimer();

}

// ボタン操作

$("energyStart").addEventListener("click", () => {

  if (energyRunning) {
    pauseEnergyTimer();
  } else {
    startEnergyTimer();
  }

});

$("energyReset").addEventListener("click", async () => {
  if ((energyRunning || (energySessionId && energyRemaining > 0)) && !await askConfirm("タイマーをリセットしますか？","途中の時間は記録されません。","リセット")) return;
  resetEnergyTimer();
  saveEnergyState();

});

document.querySelectorAll(".energy-mode")
  .forEach(button => {

    button.addEventListener("click", () => {

      setEnergyMode(button.dataset.mode);

    });

  });

renderEnergyTimer();

// =========================
// ENERGY CORE SETTINGS
// =========================

const ENERGY_SETTINGS_KEY =
  "studyflow-energy-settings";

function loadEnergySettings() {

  try {

    const saved = JSON.parse(
      localStorage.getItem(ENERGY_SETTINGS_KEY)
    );

    if (!saved) return;

    for (const mode of ["focus", "short", "long"]) {

      const value = saved[mode];
      const max = mode === "focus" ? 120 : 60;

      if (
        Number.isInteger(value) &&
        value >= 1 &&
        value <= max
      ) {
        energyModes[mode].minutes = value;
      }

    }

  } catch (error) {
    console.warn("タイマー設定の読み込みに失敗", error);
  }

}

function renderEnergySettings() {

  $("focusDuration").value =
    energyModes.focus.minutes;

  $("shortDuration").value =
    energyModes.short.minutes;

  $("longDuration").value =
    energyModes.long.minutes;

}

$("saveEnergySettings").addEventListener("click", () => {

  const focus = Number($("focusDuration").value);
  const short = Number($("shortDuration").value);
  const long = Number($("longDuration").value);

  if (
    !Number.isInteger(focus) ||
    !Number.isInteger(short) ||
    !Number.isInteger(long) ||
    focus < 1 || focus > 120 ||
    short < 1 || short > 60 ||
    long < 1 || long > 60
  ) {

    showEnergyToast("正しい時間を入力してください。");
    return;

  }

  if (
    energyRunning ||
    (energyRemaining > 0 &&
     energyRemaining < energyTotal)
  ) {

    showEnergyToast("タイマーをリセットしてから設定できます。");
    return;

  }

 // 設定に変更がなければ何もしない

if (
  focus === energyModes.focus.minutes &&
  short === energyModes.short.minutes &&
  long === energyModes.long.minutes
) {
  return;
}

  try { localStorage.setItem(ENERGY_SETTINGS_KEY, JSON.stringify({ focus, short, long })); }
  catch(e) { showEnergyToast("端末に設定を保存できませんでした。"); return; }
energyModes.focus.minutes = focus;
energyModes.short.minutes = short;
energyModes.long.minutes = long;

  resetEnergyTimer();

showEnergyToast("タイマー設定を保存しました！");

});

loadEnergySettings();
renderEnergySettings();
resetEnergyTimer();

// =========================
// ENERGY CORE AUTO SAVE
// =========================



function saveEnergyState() {

  try { localStorage.setItem(
    ENERGY_STATE_KEY,
    JSON.stringify({
      mode: energyMode,
      total: energyTotal,
      remaining: energyRemaining,
     running: energyRunning,
endTime: energyEndTime,
sessionId: energySessionId, subject: energySubject
    })
  ); } catch (e) { /* 保存不能でもタイマーは動作を継続 */ }

}

function restoreEnergyState() {

  try {

    const saved = JSON.parse(
      localStorage.getItem(ENERGY_STATE_KEY)
    );

    if (!saved || !energyModes[saved.mode]) return;

    if (
      !Number.isFinite(saved.total) ||
      saved.total < 60000 || saved.total > 7200000 || saved.total % 60000 !== 0 ||
      !Number.isFinite(saved.remaining) ||
      saved.remaining < 0 ||
      saved.remaining > saved.total ||
      !Number.isFinite(saved.endTime)
    ) return;

    setEnergyMode(saved.mode, true);

// 開始前のタイマーは最新の設定時間を使う
if (
  !saved.running &&
  saved.remaining === saved.total &&
  !saved.sessionId
) {
  resetEnergyTimer();
  saveEnergyState();
  return;
}

energyTotal = saved.total;
energyRemaining = saved.remaining;

energySessionId = saved.sessionId || null;
energySubject = typeof saved.subject === "string" ? saved.subject : "未分類";
if ([...$("focusSubject").options].some(o => o.value === energySubject)) $("focusSubject").value = energySubject;
energyEndTime = saved.endTime;

    if (saved.running) {

      energyRemaining = Math.min(saved.total, Math.max(0, saved.endTime - Date.now()));

      if (energyRemaining > 0) {

        startEnergyTimer();

      } else {

        finishEnergyTimer();

      }

    } else {

      renderEnergyTimer();

      if (energyRemaining === 0) {
        $("energyStart").textContent = "✓ COMPLETE";
      }

    }

  } catch (error) {

    console.warn("タイマーの復元に失敗", error);

  }

}



$("energyStart").addEventListener(
  "click", saveEnergyState
);

$("energyReset").addEventListener(
  "click", saveEnergyState
);

$("saveEnergySettings").addEventListener(
  "click", saveEnergyState
);

document.querySelectorAll(".energy-mode")
  .forEach(button => {

    button.addEventListener(
      "click", saveEnergyState
    );

  });

// The absolute deadline is persisted on start/pause/reset; no polling write is needed.

// Start, pause, reset, mode change and completion persist synchronously.

// ENERGY CORE TOAST

let energyToastTimer;

function showEnergyToast(message) {

  let toast = document.getElementById("energyToast");

  if (!toast) {

    toast = document.createElement("div");
    toast.id = "energyToast";
    toast.className = "energy-toast";
    toast.setAttribute("role", "status");

    toast.innerHTML = `
      <div class="energy-toast-title">
        ✓ SETTINGS SAVED
      </div>
      <div class="energy-toast-message"></div>
    `;

    document.body.appendChild(toast);

  }

  toast.querySelector(
    ".energy-toast-message"
  ).textContent = message;

  clearTimeout(energyToastTimer);

  toast.classList.remove("show");

  void toast.offsetWidth;

  toast.classList.add("show");

  energyToastTimer = setTimeout(() => {

    toast.classList.remove("show");

  }, 3000);

}

// =========================
// ENERGY SETTINGS CHANGE CHECK
// =========================

function updateEnergySaveButton() {

  const focus = Number($("focusDuration").value);
  const short = Number($("shortDuration").value);
  const long = Number($("longDuration").value);

  // 入力された時間が正しいか確認

  const valid =
    Number.isInteger(focus) &&
    Number.isInteger(short) &&
    Number.isInteger(long) &&
    focus >= 1 && focus <= 120 &&
    short >= 1 && short <= 60 &&
    long >= 1 && long <= 60;

  // 保存済みの設定と比較

  const changed =
    focus !== energyModes.focus.minutes ||
    short !== energyModes.short.minutes ||
    long !== energyModes.long.minutes;

  // 変更がある場合だけボタンを有効化

  $("saveEnergySettings").disabled =
    !valid || !changed;

}

// 入力内容が変わるたびに確認

[
  "focusDuration",
  "shortDuration",
  "longDuration"
].forEach(id => {

  $(id).addEventListener(
    "input",
    updateEnergySaveButton
  );

});

// 保存後にグレーアウト

$("saveEnergySettings").addEventListener(
  "click",
  updateEnergySaveButton
);

// 初期表示

updateEnergySaveButton();

// =========================
// ENERGY AUTO STUDY RECORD
// =========================

function recordEnergyStudy() {

  if (energyMode !== "focus") return;

  if (!energySessionId) return;

  // 二重記録を防止
  const alreadyRecorded = Object.values(records)
    .some(day =>
      Array.isArray(day.energySessions) &&
      day.energySessions.includes(energySessionId)
    );

  if (alreadyRecorded) return;

  const minutes = Math.round(energyTotal / 60000);
  refreshDay();
  const completedDay = dateKey(new Date(energyEndTime || Date.now()));
  const day = records[completedDay] || (records[completedDay] = emptyDay());
  const firstStudyToday = completedDay === currentDate && day.studyMinutes < 1;

  // セッションの記録を準備
  if (!Array.isArray(day.energySessions)) {
    day.energySessions = [];
  }

  // 勉強時間とIDを記録
  day.studyMinutes += minutes;
  day.energySessions.push(energySessionId);
  addSubjectMinutes(day, energySubject, minutes);

  saveData();

  // 各画面を更新
 renderStudyTime();
renderChart();
renderHistory();
renderEnergySessions();

  return { minutes, count: day.energySessions.length,
    firstStudyToday, saved: storageAvailable };

}

// =========================
// ENERGY CONFIRM SYSTEM
// =========================

let pendingEnergyMode = null;
let energyConfirmFocus = null;

function openEnergyConfirm(mode) {

  pendingEnergyMode = mode;
  energyConfirmFocus = document.activeElement;

  $("energyConfirmModal").hidden = false;

  $("cancelEnergySwitch").focus();

}

function closeEnergyConfirm() {

  $("energyConfirmModal").hidden = true;

  pendingEnergyMode = null;

  energyConfirmFocus?.focus();

}

$("cancelEnergySwitch").addEventListener(
  "click",
  closeEnergyConfirm
);

$("confirmEnergySwitch").addEventListener(
  "click",
  () => {

    const mode = pendingEnergyMode;

    closeEnergyConfirm();

    if (mode) {
      setEnergyMode(mode, true);
      saveEnergyState();
    }

  }
);

document.addEventListener("keydown", event => {

  if (
    event.key === "Escape" &&
    !$("energyConfirmModal").hidden
  ) {
    closeEnergyConfirm();
  }

});

// =========================
// ENERGY SESSION COUNTER
// =========================

function renderEnergySessions() {

  const count = Array.isArray(data.energySessions)
    ? data.energySessions.length
    : 0;

  // 本日の集中回数
  $("energySessionCount").textContent = count;

  // 次のセッション番号
  $("energySession").textContent =
    "SESSION " +
    String(count + 1).padStart(2, "0");

  // セッションドット
  const completed =
    count === 0 ? 0 : ((count - 1) % 4) + 1;

  $("energySessionDots").textContent =
    Array.from(
      { length: 4 },
      (_, i) => i < completed ? "●" : "○"
    ).join(" ");

}

// FOCUS COMPLETION
const focusComplete = document.createElement("dialog");
focusComplete.id = "focusComplete";
focusComplete.setAttribute("aria-labelledby", "focusCompleteTitle");
focusComplete.innerHTML = `<div class="fc-particles" aria-hidden="true"></div>
<div class="fc-content"><div class="fc-orb" aria-hidden="true"><span>✓</span></div>
<p class="fc-kicker">SESSION COMPLETE</p><h2 id="focusCompleteTitle">集中完了！</h2>
<div class="fc-minutes"><span id="fcMinutes">+0</span> <small>MIN</small></div>
<p id="fcStatus"></p><p id="fcXP"></p><p id="fcCount"></p>
<button id="fcBreak" type="button"></button><button id="fcClose" type="button">閉じる</button></div>`;
document.body.appendChild(focusComplete);
let focusCompleteResult = null;
let focusCompleteFrame = 0;
function showFocusComplete(result) {
  if (focusComplete.open) return;
  if (!$('energyConfirmModal').hidden) closeEnergyConfirm();
  focusCompleteResult = result;
  const mode = result.count % 4 === 0 ? 'long' : 'short';
  $('fcXP').textContent = result.saved ? '+'+result.minutes+' XP' : '';
  $('fcCount').textContent = `TODAY  /  ${result.count} SESSION${result.count === 1 ? '' : 'S'}`;
  $('fcStatus').textContent = result.saved ? '勉強時間を自動記録しました' : '記録の保存に失敗しました。バックアップを確認してください。';
  $('fcBreak').textContent = `${mode === 'long' ? '長い' : '短い'}休憩を開始する (${energyModes[mode].minutes}分)`;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const particles = focusComplete.querySelector('.fc-particles');
  particles.replaceChildren();
  if (!reduced) for (let i=0; i<36; i++) {
    const dot = document.createElement('i');
    const angle = i * Math.PI * 2 / 36;
    const distance = 100 + Math.random()*180;
    dot.style.setProperty('--dx', Math.cos(angle)*distance+'px');
    dot.style.setProperty('--dy', Math.sin(angle)*distance+'px');
    dot.style.animationDelay = Math.random()*.2+'s';
    particles.append(dot);
  }
  $('fcMinutes').textContent = '+' + (reduced ? result.minutes : 0);
  focusComplete.showModal();
  if (!reduced) {
    const start = performance.now();
    function count(now) {
      const t = Math.min(1,(now-start)/900);
      $('fcMinutes').textContent = '+' + Math.round(result.minutes*(1-Math.pow(1-t,3)));
      if(t<1 && focusComplete.open) focusCompleteFrame=requestAnimationFrame(count);
    }
    focusCompleteFrame=requestAnimationFrame(count);
  }
}
function dismissFocusComplete(startBreak=false) {
  const result = focusCompleteResult;
  if (!result) return;
  focusCompleteResult = null;
  cancelAnimationFrame(focusCompleteFrame);
  focusComplete.close();
  if (startBreak) {
    switchAppTab('focus');
    setEnergyMode(result.count % 4 === 0 ? 'long' : 'short', true);
    startEnergyTimer();
    saveEnergyState();
  }
  if (result.firstStudyToday && $('streakCelebration').hidden) showStreakCelebration();
}
$('fcBreak').addEventListener('click',()=>dismissFocusComplete(true));
$('fcClose').addEventListener('click',()=>dismissFocusComplete());
focusComplete.addEventListener('cancel',event=>{event.preventDefault();dismissFocusComplete();});

renderEnergySessions();
// タイマーの初期化がすべて終わってから復元
// State restoration runs after systems.js initializes selectors and storage.

// Draw the progress ring from the actual clock, without CSS catch-up.
function renderEnergyProgress() {
  const remaining = energyRunning
    ? Math.max(0, energyEndTime - Date.now())
    : energyRemaining;
  const progress = Math.max(0, Math.min(1, remaining / energyTotal));
  $("energyProgressRing").style.strokeDashoffset = 829.38 * (1 - progress);
}
function animateEnergyProgress() {
  if (!$('page-focus').hidden && energyRunning) renderEnergyProgress();
  requestAnimationFrame(animateEnergyProgress);
}
requestAnimationFrame(animateEnergyProgress);
