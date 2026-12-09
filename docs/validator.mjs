const fields = ["episode_id", "frame", "timestamp_s", "x_m", "y_m", "z_m", "gripper"];
const ranges = [[0, Number.MAX_SAFE_INTEGER], [0, Infinity], [-2, 2], [-2, 2], [0, 2], [0, 1]];
const number = /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/;

function parseCsv(text) {
  const records = [];
  let row = [], field = "", state = "start";
  const finishField = () => { row.push(field); field = ""; state = "start"; };
  const finishRow = () => { finishField(); records.push(row); row = []; };
  text = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (state === "quoted") {
      if (char !== '"') field += char;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else state = "closed";
    } else if (char === ",") finishField();
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      finishRow();
    } else if (state === "closed") throw new Error("Unexpected text after a quoted field.");
    else if (char === '"' && state === "start") state = "quoted";
    else { field += char; state = "plain"; }
  }
  if (state === "quoted") throw new Error("Unclosed quoted field.");
  if (row.length || state !== "start") finishRow();
  return records;
}

export function validate(text) {
  const [header = [], ...rows] = parseCsv(text);
  const positions = fields.map(field => header.indexOf(field));
  if (positions.includes(-1) || new Set(header).size !== header.length) {
    throw new Error("CSV needs all required fields and unique column names.");
  }
  const groups = new Map(), rejected = [], reasons = {};
  const reject = (raw, record, reason) => {
    rejected.push([...raw, record, reason]);
    reasons[reason] = (reasons[reason] ?? 0) + 1;
  };
  rows.forEach((row, index) => {
    const record = index + 2;
    if (row.length !== header.length) throw new Error(`CSV record ${record} has the wrong number of fields.`);
    const raw = positions.map(position => row[position]);
    const [episode, ...tokens] = raw.map(value => value.trim());
    const values = tokens.map(Number);
    if (!episode || tokens.includes("")) return reject(raw, record, "missing_value");
    if (!/^[A-Za-z0-9_-]+$/.test(episode) || !/^[+-]?[0-9]+$/.test(tokens[0]) ||
        tokens.some(token => !number.test(token)) || values.some(value => !Number.isFinite(value))) {
      return reject(raw, record, "invalid_type");
    }
    if (values.some((value, i) => value < ranges[i][0] || value > ranges[i][1])) {
      return reject(raw, record, "out_of_range");
    }
    if (!groups.has(episode)) groups.set(episode, new Map());
    const frames = groups.get(episode);
    const first = frames.get(values[0]);
    if (first) return reject(raw, record, first.values.every((value, i) => value === values[i]) ?
      "duplicate" : "conflicting_frame");
    frames.set(values[0], {values, raw, record});
  });
  const cleaned = [], episodes = Object.create(null);
  for (const episode of [...groups.keys()].sort()) {
    let previousTime = -Infinity, nextFrame = 0;
    const missing = [];
    for (const [frame, row] of [...groups.get(episode)].sort(([a], [b]) => a - b)) {
      const timestamp = row.values[1];
      if (timestamp <= previousTime) {
        reject(row.raw, row.record, "nonincreasing_timestamp");
        continue;
      }
      cleaned.push([episode, ...row.values]);
      if (frame > nextFrame) missing.push([nextFrame, frame - 1]);
      nextFrame = frame + 1;
      previousTime = timestamp;
    }
    episodes[episode] = {missing_frame_ranges: missing};
  }
  rejected.sort((a, b) => a[7] - b[7]);
  return { fields, cleaned, rejected, report: {
    input_rows: rows.length, accepted_rows: cleaned.length, rejected_rows: rejected.length, reasons, episodes
  }};
}

export function toCsv(header, rows, protectFormulas = false) {
  return [header, ...rows].map(row => row.map(value => {
    let cell = String(value);
    if (protectFormulas && typeof value === "string" && (/^[\t\r\n]/.test(cell) ||
        (/^[\s]*[=+@-]/.test(cell) && !number.test(cell.trim())))) cell = "'" + cell;
    return '"' + cell.replaceAll('"', '""') + '"';
  }).join(",")).join("\r\n") + "\r\n";
}
