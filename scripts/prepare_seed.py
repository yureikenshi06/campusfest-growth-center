"""Convert the provided Attendee_Dataset.xlsx into deduplicated seed CSVs.

Only import-retry copies are removed here (same stable source ID). Every person
type is kept: the app excludes internal/staff/test people in its own analytics
queries, so the cleaning rules stay visible and testable.

    python scripts/prepare_seed.py data/raw/Attendee_Dataset.xlsx data/seed
"""
import sys, os
import pandas as pd

SHEETS = {
    "campaigns": ("Campaigns", "campaign_id"),
    "daily": ("Daily Marketing", "activity_id"),
    "people": ("People", "person_id"),
    "interactions": ("Interest and Engagement", "interaction_id"),
    "registrations": ("Registrations", "registration_id"),
    "history": ("Registration History", "history_id"),
    "checkins": ("Check-ins", "event_id"),
    "targets": ("Targets", None),
    "event": ("Event", None),
}

def main(src, out):
    os.makedirs(out, exist_ok=True)
    xl = pd.ExcelFile(src)
    for name, (sheet, idc) in SHEETS.items():
        df = xl.parse(sheet)
        n0 = len(df)
        if idc:
            df = df.drop_duplicates(subset=[idc], keep="first")
        for c in df.columns:
            if pd.api.types.is_datetime64_any_dtype(df[c]):
                df[c] = df[c].dt.strftime("%Y-%m-%d %H:%M:%S")
        df.to_csv(os.path.join(out, f"{name}.csv"), index=False)
        print(f"{name}: {n0} -> {len(df)} rows")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
