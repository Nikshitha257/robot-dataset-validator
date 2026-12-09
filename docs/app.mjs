import {validate, toCsv} from "./validator.mjs";

const get = id => document.getElementById(id);
const maxBytes = 2_000_000;
let result;

async function run(load, name) {
  get("status").textContent = "Validating…";
  get("results").hidden = true;
  get("sample").disabled = get("input").disabled = true;
  try {
    result = validate(await load());
    const report = result.report;
    for (const name of ["input_rows", "accepted_rows", "rejected_rows"]) {
      get(name).textContent = report[name].toLocaleString();
    }
    const reasons = Object.entries(report.reasons);
    get("reasons").replaceChildren(...reasons.map(([reason, count]) => {
      const item = document.createElement("li");
      item.textContent = `${reason.replaceAll("_", " ")} · ${count}`;
      return item;
    }));
    if (!reasons.length) get("reasons").textContent = "No rejected rows.";
    const gaps = Object.entries(report.episodes).flatMap(([episode, item]) =>
      item.missing_frame_ranges.map(([start, end]) => `${episode} · ${start === end ? start : `${start}–${end}`}`));
    get("gaps").textContent = gaps.length
      ? gaps.slice(0, 12).join("\n") + (gaps.length > 12 ? "\nSee the JSON report for all gaps." : "")
      : "No gaps in accepted episodes.";
    get("results").hidden = false;
    get("status").textContent = `Validated ${name}`;
  } catch (error) {
    result = undefined;
    get("status").textContent = error.message;
  } finally {
    get("sample").disabled = get("input").disabled = false;
    get("input").value = "";
  }
}

get("sample").addEventListener("click", () => run(async () => {
  const response = await fetch("./sample.csv");
  if (!response.ok) throw new Error("Could not load the sample.");
  return response.text();
}, "synthetic sample"));

get("input").addEventListener("change", event => {
  const file = event.target.files[0];
  if (file) run(() => {
    if (file.size > maxBytes) throw new Error("Choose a CSV of 2 MB or less.");
    return file.text();
  }, file.name);
});

for (const id of ["cleaned", "rejected", "report"]) {
  get(id).addEventListener("click", () => {
    if (!result) return;
    const {fields, cleaned, rejected, report} = result;
    const downloads = {
      cleaned: () => toCsv(fields, cleaned, true),
      rejected: () => toCsv([...fields, "record", "reason"], rejected, true),
      report: () => JSON.stringify(report, null, 2) + "\n"
    };
    const json = id === "report";
    const url = URL.createObjectURL(new Blob([downloads[id]()], {
      type: json ? "application/json" : "text/csv;charset=utf-8"
    }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${id}.${json ? "json" : "csv"}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}
get("sample").click();
