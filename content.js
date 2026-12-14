// Shows subtitles from a saved .srt file on top of the YouTube player.

let currentId = null; // which video we have loaded subtitles for
let cues = [];        // [{start, end, text}, ...]

const getVideoId = () => new URLSearchParams(location.search).get("v");

// "00:01:23,500" -> 83.5 seconds
function parseTime(t) {
  const m = t.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  return +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000;
}

// Turn the text of an .srt file into a list of cues
function parseSrt(text) {
  return text
    .replace(/\r/g, "")
    .trim()
    .split(/\n\n+/)
    .map((block) => {
      const lines = block.split("\n");
      const i = lines.findIndex((l) => l.includes("-->"));
      if (i < 0) return null;
      const [a, b] = lines[i].split("-->");
      return { start: parseTime(a), end: parseTime(b), text: lines.slice(i + 1).join("\n") };
    })
    .filter(Boolean);
}
globalThis.__ys = { parseSrt }; // only so the parser can be tested

function setCues(text) {
  cues = parseSrt(text);
}

// Create the subtitle box and the "Load subtitles" button inside the player
function buildUI(player) {
  const style = document.createElement("style");
  style.textContent = `
    #ys-overlay { position:absolute; left:50%; bottom:12%; transform:translateX(-50%);
      max-width:80%; text-align:center; color:#fff; background:rgba(0,0,0,.65);
      padding:2px 10px; border-radius:4px; white-space:pre-line;
      pointer-events:none; z-index:60; display:none; line-height:1.3; }
    #ys-btn { position:absolute; top:12px; left:12px; z-index:61; opacity:0;
      background:rgba(0,0,0,.7); color:#fff; border:1px solid #fff; border-radius:4px;
      padding:4px 8px; cursor:pointer; font-size:13px; }
    #movie_player:hover #ys-btn { opacity:1; }`;
  document.head.appendChild(style);

  const overlay = document.createElement("div");
  overlay.id = "ys-overlay";
  player.appendChild(overlay);

  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".srt";
  input.style.display = "none";
  input.addEventListener("change", async () => {
    const file = input.files[0];
    if (!file) return;
    const text = await file.text();
    setCues(text);
    // remember this file for this video, so next time it loads by itself
    chrome.storage.local.set({ ["subs_" + getVideoId()]: text });
    input.value = "";
  });

  const btn = document.createElement("button");
  btn.id = "ys-btn";
  btn.textContent = "Load subtitles (.srt)";
  btn.addEventListener("click", () => input.click());
  player.appendChild(btn);
  player.appendChild(input);
}

// Runs a few times a second: keeps UI present, picks the right cue
function tick() {
  const player = document.getElementById("movie_player");
  const video = document.querySelector("video.html5-main-video");
  const id = getVideoId();
  if (!player || !video || !id) return;

  if (!document.getElementById("ys-overlay")) buildUI(player);

  // user moved to a different video -> reset and try loading saved subtitles
  if (id !== currentId) {
    currentId = id;
    cues = [];
    chrome.storage.local.get("subs_" + id, (r) => {
      if (r["subs_" + id] && id === currentId) setCues(r["subs_" + id]);
    });
  }

  const overlay = document.getElementById("ys-overlay");
  const t = video.currentTime;
  const cue = cues.find((c) => t >= c.start && t <= c.end);
  if (cue) {
    overlay.textContent = cue.text;
    overlay.style.fontSize = Math.max(16, player.clientWidth / 38) + "px"; // bigger in fullscreen
    overlay.style.display = "block";
  } else {
    overlay.style.display = "none";
  }
}

setInterval(tick, 250);
