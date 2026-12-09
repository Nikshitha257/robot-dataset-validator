# Robot Dataset Cleaning and Validation Tool

A Python, Pandas, and NumPy pipeline for validating robot manipulation telemetry before downstream analysis. It emits canonical telemetry, a quarantine CSV with source record numbers, and a machine-readable quality report. The browser demo runs the same core rules on CSV files locally and comes with a synthetic sample.

## Run the Python pipeline

Requires Python 3.10 or newer. Open the extracted project folder in VS Code and run these commands from its terminal.

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python robot_dataset.py docs/sample.csv --out results/sample
```

On Linux or macOS, activate with `source .venv/bin/activate`. Use a new output directory for each run.

| Output | Contents |
| --- | --- |
| `cleaned.csv` | Canonical rows sorted by episode ID and frame |
| `rejected.csv` | Original required-field values, CSV record number starting at 2, and the primary rejection reason |
| `report.json` | Total rows, counts per reason, and inclusive missing-frame ranges by surviving episode |

Use `--strict` to exit with code 1 after writing outputs if any rows were rejected or any gaps were found. Successful ordinary runs exit 0. Invalid input files, unusable output paths, and argument errors exit 2.

## Input schema

Input is UTF-8 CSV. Column order may vary and extra columns are ignored. A missing or duplicate header and a record with the wrong field count are file-level errors.

| Field | Rule |
| --- | --- |
| `episode_id` | Letters A–Z or a–z, digits, underscores, and hyphens. Leading zeros are preserved. |
| `frame` | Integer from 0 through 9,007,199,254,740,991 |
| `timestamp_s` | Finite, nonnegative seconds. Strictly increases in frame order within an episode. |
| `x_m`, `y_m` | Finite position in metres, from −2 through 2 |
| `z_m` | Finite position in metres, from 0 through 2 |
| `gripper` | Finite normalized opening, from 0 through 1 |

The sample workspace bounds are defined explicitly in the Python and browser validators. Change both definitions to match another robot's telemetry conventions.

## Cleaning policy

1. Trim whitespace and parse required fields into their canonical types.
2. Quarantine incomplete rows, malformed values, and out-of-range values.
3. Within each episode, keep the first valid row for a frame. Quarantine equivalent repetitions as duplicates and differing repetitions as conflicts.
4. Sort by frame and quarantine timestamps that are equal to or earlier than the previous accepted timestamp.
5. Report gaps from frame zero through the last accepted frame. Trailing gaps require an expected episode length, which this format does not include. No measurements are fabricated to fill gaps.

The bundled synthetic fixture has **11 input rows, 5 accepted rows, and 6 rejected rows**. It exercises missing values, bad types, invalid ranges, duplicate and conflicting records, timestamp order, and frame gaps. The demo is a CSV validator for the schema above. Convert robot logs to this schema before using it.

For programmatic reuse, import `read_csv` and `clean` from `robot_dataset.py`. The CLI preserves raw strings in the quarantine CSV for debugging. Import that file as text when opening it in a spreadsheet. The browser prefixes formula-like cells in downloadable CSVs.

## Tests

```bash
python -m unittest discover -s tests -v
node --test tests/browser.test.mjs
```

The browser tests require Node.js and the installed Python dependencies. CI runs both suites. The cross-runtime test compares the complete quality report and accepted dataset on the shared fixture.

## Browser demo

Launch locally with `python -m http.server 8000 --directory docs` and open [localhost:8000](http://localhost:8000). Click **Run sample** or choose your own CSV up to 2 MB. The static demo reads the selected file inside your browser and can download all three outputs.

The hosted demo is [available to the site owner](https://robot-dataset-validator-cfbe.treasuredcloth64.chatgpt.site). To publish a demo alongside your public GitHub repository, configure GitHub Pages to serve the `/docs` folder from `main`. The demo requires no separate Python server.

## Push from VS Code

Create an empty GitHub repository named `robot-dataset-validator` without a README, then run these commands from the extracted folder. Replace `YOUR_USERNAME` with your GitHub username.

```powershell
git init
git add .
git commit -m "Build robot dataset cleaning and validation tool"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/robot-dataset-validator.git
git push -u origin main
```
