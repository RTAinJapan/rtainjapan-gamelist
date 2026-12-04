/** Horaroのuser名 */
const HORARO_USER = "rtaij";
/** 1ページに表示するゲーム数の上限 */
let LIST_PAGENATION_NUM = 11;
/**
 * 描画に使うフォント
 * M+ に含まれない文字(例: 霆, 匣)は Noto Sans JP (Google Fonts, Bold) にフォールバックする
 */
const FONT_FAMILY = `"MPLUS1p-Bold", "Noto Sans JP", sans-serif`;
/** eventId未指定時のリダイレクト */
const REDIRECT_QUERY = "?eventId=rtaijw2026";

const loadImage = (src) => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = src;
  });
}

/** クエリパラメータ取得 */
const parseParam = () => {
  const queries = location.search.replace("?", "").split("&");
  let eventId = "";
  for (const q of queries) {
    const [key, value] = q.split("=");
    if (key === "eventId") {
      eventId = value;
    }

    if (key === "max" && value.match(/\d+/)) {
      LIST_PAGENATION_NUM = Number(value);
    }
  }
  if (!eventId) {
    alert("eventIdをクエリパラメータに指定してください");
    // window.location.reload = `${window.location}`;
    // throw new Error("query param Error");
    window.location.search = REDIRECT_QUERY;
  }
  return eventId;
}

/**
 * Horaroからゲーム情報を取得
 * @deprecated Horaro APIは終了した(410 "The API is not available in this archive anymore.")ため使用不可。getScheduleを使うこと
 */
const getHoraro = async (user, eventId) => {

  // データ取得
  const url = `https://rtain.jp/api/ajax/index.php?url=https://horaro.org/-/api/v1/events/${user}/schedules/${eventId}`;
  const res = await (await fetch(url)).json();
  // const res = await (await fetch("./test/test.json")).json();

  // indexを定義
  /** @type string[] */
  const columns = res.data.columns;
  const gameNameIndex = columns.findIndex(item => item === "ゲーム");
  const categoryIndex = columns.findIndex(item => item === "カテゴリ");
  const runnersIndex = columns.findIndex(item => item === "走者");

  // 必要なデータを抽出
  const tmplist = res.data.items.map(item => {
    /** @type string */
    const gameName = item.data[gameNameIndex];
    /** @type string */
    const category = item.data[categoryIndex];
    /** @type string */
    const runners = item.data[runnersIndex];

    /** @example "2023-08-10T12:00:00+09:00" */
    const scheduled = item.scheduled;
    console.log(runners);

    return {
      gameName: gameName.replace(/\\/g, ""),
      category: category.replace(/\\/g, ""),
      runners: runners.replace(/\\/g, ""),
      scheduled,
    }
  });

  // 日毎に分類
  let list = [];
  /** @type {number[]} 日のリスト。日付更新用トリガーとして記録 */
  const dateList = [];
  let index = -1;
  for (const item of tmplist) {
    const day = new Date(item.scheduled).getDate();
    if (!dateList.includes(day)) {
      dateList.push(day);
      index++;
      list.push([item]);
    } else {
      list[index].push(item);
    }
  }

  return list;
}

/**
 * 日時をJSTの日付キー(YYYY-MM-DD)に変換
 * @param {string} str 日時の文字列
 */
const toJstDayKey = (str) => {
  const d = new Date(new Date(str).getTime() + 9 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

/** rtain.jp のスケジュールページのデータ置き場 */
const SCHEDULE_DATA_BASE_URL = "https://rtain.jp/schedule/data/";

/**
 * rtain.jp のスケジュールページのデータ(JSON)を取得
 * CORS非対応なのでrtain.jpのプロキシ経由で取得する
 * @param {string} file ファイル名 (例: events.json)
 */
const fetchScheduleData = async (file) => {
  // スケジュールは進行にあわせて更新されるので、キャッシュされないようにする
  const dataUrl = `${SCHEDULE_DATA_BASE_URL}${file}?_=${Date.now()}`;
  const url = `https://rtain.jp/api/ajax/index.php?url=${encodeURIComponent(dataUrl)}`;
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`schedule data error: HTTP ${res.status} ${dataUrl}`);
  }
  return await res.json();
}

/**
 * rtain.jp のスケジュールページ(https://rtain.jp/schedule/)と同じデータからゲーム情報を取得
 * 本番中は実際の進行にあわせてこのデータが更新される
 * 各ゲームの開始時刻は、スケジュールページと同様に
 * イベント開始時刻から予定タイム(estimateSeconds)+セットアップ時間(setupSeconds)を積み上げて求める
 * @param {string} eventId イベントID (例: rtaijw2026)
 */
const getSchedule = async (eventId) => {
  // イベント一覧からスケジュールのファイル名を引く
  let scheduleFile = `${eventId}.json`;
  try {
    const events = await fetchScheduleData("events.json");
    const event = (events.events || []).find(item => item.id === eventId);
    if (event && event.scheduleFile) {
      scheduleFile = event.scheduleFile;
    }
  } catch (e) {
    console.error("events.json load error", e);
  }

  const res = await fetchScheduleData(scheduleFile);
  // const res = await (await fetch("./test/schedule.json")).json();

  // 開始時刻を計算しつつ必要なデータを抽出
  let time = Date.parse(res.event.startsAt);
  const tmplist = res.runs.map(run => {
    const scheduled = new Date(time).toISOString();
    time += (run.estimateSeconds + run.setupSeconds) * 1000;

    return {
      gameName: (run.game || "").trim(),
      category: (run.category || "").trim(),
      runners: (run.runners || []).map(runner => runner.name.trim()).join(", "),
      scheduled,
    }
  });

  /** @type {object[][]} ゲームリスト。日付ごとの２次元配列 */
  let list = [];
  /** @type {string[]} 日のリスト(JST)。日付更新用トリガーとして記録 */
  const dateList = [];
  let index = -1;
  for (const item of tmplist) {
    const day = toJstDayKey(item.scheduled);
    if (!dateList.includes(day)) {
      dateList.push(day);
      index++;
      list.push([item]);
    } else {
      list[index].push(item);
    }
  }

  return list;
}

/** @type {{gameName:string; category:string;runners:string;scheduled:string;}[][]} */
var gameList = [];

const handleChangeDay = (day) => {
  replaceSelectPage();
  draw();
}

const handleChangeMax = (max) => {
  LIST_PAGENATION_NUM = max;
  replaceSelectPage();
  draw();
}

const handleChangePage = (page) => {
  draw();
}

/** x日目のプルダウンを生成 */
const insertSelectDays = () => {
  console.log("[insertSelectDays]");
  const days = window.gameList.length;
  const dom = document.getElementById("day");

  let str = "";
  for (let i = 0; i < days; i++) {
    str += `<option value="${i}">${i + 1}日目</option>`
  }

  dom.insertAdjacentHTML("afterbegin", str);
}

/** pageのリスト再生成 */
const replaceSelectPage = () => {
  console.log("[replaceSelectPage]");
  const day = document.getElementById("day").value;
  console.log(`day=${day}`);
  const gameNum = gameList[day].length;
  console.log(`gameNum=${gameNum}`);

  // option要素を全削除
  const dom = document.getElementById("page");
  while (dom.firstChild) {
    dom.removeChild(dom.firstChild);
  }

  // 追加
  let str = "";
  const pageNum = Math.ceil(gameNum / LIST_PAGENATION_NUM);
  console.log(`pageNum=${pageNum}`);
  for (let i = 0; i < pageNum; i++) {
    str += `<option value="${i}">${i + 1}</option>`;
  }
  dom.insertAdjacentHTML("afterbegin", str);
}


const drawString = (ctx, font, textAlign, textBaseline, color, text, x, y) => {
  ctx.font = font;
  ctx.textAlign = textAlign;
  ctx.textBaseline = textBaseline;
  ctx.fillStyle = color;
  // ctx.strokeStyle = "#FFFFFF#";
  ctx.fillText(text, x, y);
}

/**
 * 日付整形
 * @param {string} str 日時の文字列
 * @returns "8/10(木)" みたいな形式
 */
const toDateStr = (str) => {
  // 時刻はUTCで扱っているので、閲覧環境のタイムゾーンに依らずJSTで表示する
  const d = new Date(new Date(str).getTime() + 9 * 60 * 60 * 1000);
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const date = ["日", "月", "火", "水", "木", "金", "土"][d.getUTCDay()]

  return `${month}/${day}(${date})`;
}

/**
 * 
 * @param {string} text テキスト
 * @param {number} maxFontsize 最大のフォントサイズ 
 * @param {number} minFontsize 最小のフォントサイズ 
 * @param {number} maxWidth 最大幅
 * @returns {number}
 */
const calcFontSize = (text, fontFamily, maxFontsize, minFontsize, maxWidth) => {
  /** @type HTMLElement */
  const dom = document.getElementById("calcFont");
  while (dom.firstChild) {
    dom.removeChild(dom.firstChild);
  }
  dom.textContent = text;
  dom.style.width = "fit-content";
  dom.style.fontFamily = fontFamily;
  dom.style.fontSize = `${maxFontsize}px`;

  let fontSize = maxFontsize;
  let width = dom.clientWidth;
  // console.log(`maxWidth=${maxWidth} width=${width} fontSize=${fontSize} ${text}`);
  while (width > maxWidth && minFontsize < fontSize) {
    fontSize--;
    dom.style.fontSize = `${fontSize}px`;
    width = dom.clientWidth;
    // console.log(`maxWidth=${maxWidth} width=${width} fontSize=${fontSize}`);
  }

  console.log(`text=${text} size=${fontSize}px`);
  return fontSize;
}

/** canvas描画 */
const draw = async () => {
  /** @type {HTMLCanvasElement} */
  const canvas = document.getElementById("gamelist");
  const dayIndex = Number(document.getElementById("day").value);
  const pageIndex = Number(document.getElementById("page").value);
  const targetGames = gameList[dayIndex].filter((v, i) => {
    const minNum = pageIndex * LIST_PAGENATION_NUM;
    const maxNum = (pageIndex + 1) * LIST_PAGENATION_NUM;
    return minNum <= i && i < maxNum;
  });
  const targetGameLen = targetGames.length;
  const isMultiPage = gameList[dayIndex].length > LIST_PAGENATION_NUM;
  const date = toDateStr(targetGames[0].scheduled)

  // フォントの読み込み完了を待つ(未完了のままcanvasに描くと代替フォントで描画されてしまう)
  // Noto Sans JP は unicode-range で分割配信されているので、描画する文字を含む分だけ読み込む
  const drawTexts = [
    "0123456789日目-",
    date,
    ...targetGames.map(game => `${game.gameName}${game.category} / Runner: ${game.runners}`),
  ].join("");
  try {
    await Promise.all([
      document.fonts.load(`30px "MPLUS1p-Bold"`, drawTexts),
      document.fonts.load(`30px "Noto Sans JP"`, drawTexts),
    ]);
  } catch (e) {
    console.error("font load error", e);
  }

  const HEADER_HEIGHT = 250;
  const FOOTER_HEIGHT = 50 - 10;
  const WIDTH = 800;
  const height = HEADER_HEIGHT + targetGameLen * (80 + 10) + FOOTER_HEIGHT;

  // canvasのサイズを設定
  canvas.width = WIDTH;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  const now = new Date().getTime();

  // canvasの背景
  const backgroundImg = await loadImage("./img/gamelist_background.png?" + now);
  const pattern = ctx.createPattern(backgroundImg, 'repeat');
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, WIDTH, height);

  // ヘッダー
  const hedaerImage = await loadImage("./img/gamelist_head.png?" + now);
  ctx.drawImage(hedaerImage, 0, 0);

  // 日付表示
  // summer: 37,48,58
  // winter: 57,38,31
  const TEXT_COLOR = "rgb(57,38,31)";
  // x日目
  if (!isMultiPage) {
    drawString(ctx, `100px ${FONT_FAMILY}`, "center", "bottom", TEXT_COLOR, Number(dayIndex) + 1, 600, 45 + 94); // ほんとは85だけど下が揃わないので
    drawString(ctx, `40px ${FONT_FAMILY}`, "left", "bottom", TEXT_COLOR, "日目", 640, 45 + 85);
  } else {
    drawString(ctx, `100px ${FONT_FAMILY}`, "center", "bottom", TEXT_COLOR, Number(dayIndex) + 1, 580, 45 + 94); // ほんとは85だけど下が揃わないので
    drawString(ctx, `40px ${FONT_FAMILY}`, "left", "bottom", TEXT_COLOR, `日目-${pageIndex + 1}`, 620, 45 + 85);
  }
  // 日付
  drawString(ctx, `30px ${FONT_FAMILY}`, "center", "bottom", TEXT_COLOR, date, 650, 150 + 35);

  // ゲームリスト
  for (let i = 0; i < targetGames.length; i++) {
    const game = targetGames[i];
    const category_runner = `${game.category} / Runner: ${game.runners}`;
    const y = 250 + i * 90;
    const center_x = 400;

    // 背景色
    ctx.beginPath()
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillRect(50, y, 700, 80);
    ctx.closePath();

    console.log(`----------------------\n ${game.gameName}`);
    // ゲーム情報
    const title_y = y + 30;
    const fontFamily = FONT_FAMILY;
    let text = game.gameName;
    let size = calcFontSize(text, fontFamily, 30, 10, 700);
    drawString(ctx, `${size}px ${fontFamily}`, "center", "middle", TEXT_COLOR, text, center_x, title_y);

    // カテゴリ、走者
    const runners_y = y + 80 - 18;
    let len = category_runner.length;
    text = category_runner;
    size = calcFontSize(text, fontFamily, 18, 8, 695);
    console.log(`category size=${size}`);
    drawString(ctx, `${size}px ${fontFamily}`, "center", "middle", TEXT_COLOR, category_runner, center_x, runners_y);
  }
}

const init = async () => {
  console.log("init");
  const eventId = parseParam();

  // Horaro APIは終了したので、rtain.jpのスケジュールページのデータから取得する
  // (trackerは本番中の進行にあわせた更新がされないので使わない)
  // gameList = await getHoraro(HORARO_USER, eventId);
  gameList = await getSchedule(eventId);
  console.log(gameList);
  insertSelectDays();
  replaceSelectPage();

  draw();
}

init();