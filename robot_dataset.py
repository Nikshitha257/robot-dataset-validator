"""Validate and normalize flat robot manipulation telemetry."""
from __future__ import annotations

import argparse
import csv
import json
import re
from pathlib import Path

import numpy as np
import pandas as pd

FIELDS = ("episode_id", "frame", "timestamp_s", "x_m", "y_m", "z_m", "gripper")
RANGES = {"frame": (0, 2**53 - 1), "timestamp_s": (0, float("inf")),
          "x_m": (-2, 2), "y_m": (-2, 2), "z_m": (0, 2), "gripper": (0, 1)}
NUMBER = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?")
EPISODE = re.compile(r"[A-Za-z0-9_-]+")


def read_csv(path: Path) -> pd.DataFrame:
    with path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.reader(stream, strict=True)
        header = next(reader, [])
        if len(header) != len(set(header)) or not set(FIELDS) <= set(header):
            raise ValueError("CSV needs all required fields and unique column names.")
        rows = []
        for record, row in enumerate(reader, start=2):
            if len(row) != len(header):
                raise ValueError(f"CSV record {record} has the wrong number of fields.")
            rows.append(row)
    return pd.DataFrame(rows, columns=header)


def clean(data: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame, dict]:
    """Return canonical rows, one reason per rejected row, and a quality report."""
    if not data.columns.is_unique or not set(FIELDS) <= set(data.columns):
        raise ValueError("Input needs all required fields and unique column names.")
    source = data.loc[:, list(FIELDS)].reset_index(drop=True).astype("string").fillna("")
    normalized = source.apply(lambda column: column.str.strip())
    present = normalized.ne("").all(axis=1)
    episode_ok = normalized["episode_id"].str.fullmatch(EPISODE)
    values = pd.DataFrame(index=source.index)
    types_ok = episode_ok.copy()
    ranges_ok = pd.Series(True, index=source.index)
    for field, (low, high) in RANGES.items():
        column = normalized[field]
        numeric = pd.to_numeric(column.where(column.str.fullmatch(NUMBER)), errors="coerce").astype(float)
        types_ok &= np.isfinite(numeric)
        if field == "frame":
            types_ok &= column.str.fullmatch(r"[+-]?[0-9]+")
        ranges_ok &= numeric.between(low, high)
        values[field] = numeric

    valid = present & types_ok & ranges_ok
    rejected = {}
    for index in source.index[~valid]:
        rejected[index] = ("missing_value" if not present[index] else
                           "invalid_type" if not types_ok[index] else "out_of_range")

    candidates = values.loc[valid].copy()
    candidates["episode_id"] = normalized.loc[valid, "episode_id"]
    candidates["frame"] = candidates["frame"].astype("int64")
    accepted = []
    episode_quality = {}
    for episode, group in candidates.groupby("episode_id", sort=True):
        unique = group.drop_duplicates(subset=["frame"], keep="first")
        first_indices = dict(zip(unique["frame"], unique.index))
        for index in group.index.difference(unique.index):
            frame = group.at[index, "frame"]
            first = unique.loc[first_indices[frame]]
            rejected[index] = "duplicate" if group.loc[index].equals(first) else "conflicting_frame"

        previous_time = -float("inf")
        next_frame = 0
        missing = []
        for row in unique.sort_values("frame").itertuples():
            if row.timestamp_s <= previous_time:
                rejected[row.Index] = "nonincreasing_timestamp"
                continue
            accepted.append(row.Index)
            if row.frame > next_frame:
                missing.append([next_frame, row.frame - 1])
            next_frame = row.frame + 1
            previous_time = row.timestamp_s
        episode_quality[episode] = {"missing_frame_ranges": missing}

    output = candidates.loc[accepted, list(FIELDS)].reset_index(drop=True)
    indices = sorted(rejected)
    quarantine = source.loc[indices].assign(
        record=[index + 2 for index in indices], reason=[rejected[index] for index in indices])
    report = {
        "input_rows": len(source), "accepted_rows": len(output), "rejected_rows": len(quarantine),
        "reasons": quarantine["reason"].value_counts().sort_index().to_dict(),
        "episodes": episode_quality,
    }
    return output, quarantine, report


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--out", type=Path, required=True, help="New directory for the result")
    parser.add_argument("--strict", action="store_true", help="Exit 1 for rejected rows or gaps")
    args = parser.parse_args()
    try:
        cleaned, rejected, report = clean(read_csv(args.input))
        args.out.mkdir(parents=True, exist_ok=False)
        cleaned.to_csv(args.out / "cleaned.csv", index=False)
        rejected.to_csv(args.out / "rejected.csv", index=False)
        (args.out / "report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    except (OSError, ValueError, csv.Error) as error:
        parser.exit(2, f"error: {error}\n")
    print(f"{len(cleaned)} accepted, {len(rejected)} rejected")
    has_gaps = any(item["missing_frame_ranges"] for item in report["episodes"].values())
    return int(args.strict and (len(rejected) > 0 or has_gaps))


if __name__ == "__main__":
    raise SystemExit(main())
