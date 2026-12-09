import csv
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import pandas as pd

from robot_dataset import FIELDS, clean, read_csv

ROOT = Path(__file__).resolve().parents[1]
SAMPLE = ROOT / "docs" / "sample.csv"


class PipelineTests(unittest.TestCase):
    def test_sample_exercises_all_rejection_reasons(self):
        accepted, rejected, report = clean(read_csv(SAMPLE))
        self.assertEqual(accepted["frame"].tolist(), [0, 2, 4, 0, 4])
        self.assertEqual(rejected["record"].tolist(), [4, 5, 6, 9, 10, 11])
        self.assertEqual(report["reasons"], dict.fromkeys([
            "conflicting_frame", "duplicate", "invalid_type", "missing_value",
            "nonincreasing_timestamp", "out_of_range"], 1))
        self.assertEqual(report["episodes"]["pick-01"]["missing_frame_ranges"], [[1, 1], [3, 3]])
        self.assertEqual(report["accepted_rows"] + report["rejected_rows"], report["input_rows"])

    def test_normalization_and_idempotence(self):
        data = pd.DataFrame([[" 001 ", "00", " 1e-3 ", "2", "-2", "0", "1"]], columns=FIELDS)
        accepted, rejected, _ = clean(data)
        self.assertEqual(accepted.iloc[0].tolist(), ["001", 0, 0.001, 2.0, -2.0, 0.0, 1.0])
        self.assertTrue(rejected.empty)
        pd.testing.assert_frame_equal(clean(accepted)[0], accepted)

    def test_empty_and_invalid_headers(self):
        self.assertEqual(clean(pd.DataFrame(columns=FIELDS))[2]["input_rows"], 0)
        with self.assertRaises(ValueError):
            clean(pd.DataFrame(columns=["episode_id"]))

    def test_large_gap_uses_a_range(self):
        data = pd.DataFrame([["e", "9007199254740991", "0", "0", "0", "0", "0"]], columns=FIELDS)
        self.assertEqual(clean(data)[2]["episodes"]["e"]["missing_frame_ranges"],
                         [[0, 9007199254740990]])

    def test_short_record_rejected_at_file_boundary(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "malformed.csv"
            path.write_text(",".join(FIELDS) + "\ne,0\n", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "record 2"):
                read_csv(path)

    def test_cli_writes_results_before_strict_failure(self):
        with tempfile.TemporaryDirectory() as temp:
            out = Path(temp) / "result"
            command = [sys.executable, str(ROOT / "robot_dataset.py"), str(SAMPLE), "--out", str(out)]
            self.assertEqual(subprocess.run(command + ["--strict"], capture_output=True).returncode, 1)
            self.assertEqual(json.loads((out / "report.json").read_text())["accepted_rows"], 5)
            with (out / "cleaned.csv").open(newline="") as stream:
                self.assertEqual(len(list(csv.DictReader(stream))), 5)
            self.assertEqual(subprocess.run(command, capture_output=True).returncode, 2)
