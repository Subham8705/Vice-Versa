import csv
import json
from pathlib import Path

input_dir = Path("masters")
output_dir = Path("output")
output_dir.mkdir(exist_ok=True)

# 1. Convert every .txt file in masters/ to clean .csv
for txt_file in input_dir.glob("*.txt"):
  csv_file = output_dir / f"{txt_file.stem}.csv"
  with (
      open(txt_file, "r", encoding="utf-8-sig", errors="replace") as f_in,
      open(csv_file, "w", newline="", encoding="utf-8") as f_out,
  ):
    reader = csv.reader(f_in, delimiter="\t")
    writer = csv.writer(f_out)
    for row in reader:
      if len(row) >= 2 and any(cell.strip() for cell in row):
        writer.writerow([cell.strip() for cell in row])
  print(f"Converted: {txt_file.name} -> {csv_file.name}")

# 2. Find your Generic Master (or Substance Master) automatically
# Matches filenames containing "generic" (case-insensitive)
generic_files = [
    p for p in output_dir.glob("*.csv") if "generic" in p.stem.lower()
]
if not generic_files:
  print("ERROR: Could not find a Generic Master .txt file inside masters/.")
  raise SystemExit(1)

source_csv = generic_files[0]
print(f"Building dictionary.ts from: {source_csv.name}")

# 3. Read Column 0 (Identifier) and Column 1 (Generic Name), and freeze order by sorting ID
records = []
with open(source_csv, "r", encoding="utf-8") as f:
  reader = csv.reader(f)
  header = next(reader, None)  # skip header row
  for row in reader:
    if len(row) >= 2 and row[0].strip() and row[1].strip():
      records.append((row[0].strip(), row[1].strip()))

# Sort numerically when possible so the 16-bit index never shifts
records.sort(key=lambda x: (0, int(x[0])) if x[0].isdigit() else (1, x[0]))

codebook = {}
for idx, (orig_id, name) in enumerate(records, start=1):
  if idx > 65535:
    print("WARNING: Reached 65,535 uint16 limit. Stopping here.")
    break
  codebook[idx] = {"id": orig_id, "name": name}

ts_path = output_dir / "nrcesData.ts"
with open(ts_path, "w", encoding="utf-8") as f:
  f.write("export const CODEBOOK_VERSION = 1;\n\n")
  f.write("export const DRUG_CODEBOOK = ")
  json.dump(codebook, f, indent=2)
  f.write(" as const;\n")

print(f"SUCCESS! Generated {ts_path} with {len(codebook)} Indian NRCeS drugs.")




import csv
import json
import re
from pathlib import Path

# 1. Read the freshly generated output/nrcesData.ts to build: Generic ID -> wire drugId
nrces_text = (output_dir / "nrcesData.ts").read_text(encoding="utf-8")
generic_to_wire_id = {
    generic_id: int(wire_id)
    for wire_id, generic_id in re.findall(
        r'"(\d+)":\s*\{\s*"id":\s*"([^"]+)"',
        nrces_text,
    )
}


# 2. Parse BrandMaster.txt (tab-separated)
brand_file = next(
    (p for p in Path(".").rglob("*BrandMaster*") if p.is_file() and p.suffix.lower() in {".txt", ".csv"}),
    None,
)
if not brand_file:
    raise FileNotFoundError("Could not find BrandMaster.txt or BrandMaster.csv inside Vice-Versa/")
print(f"Building brandIndex.json from: {brand_file}")

brand_map: dict[str, int] = {}

with brand_file.open("r", encoding="utf-8-sig", errors="replace") as f:
    reader = csv.DictReader(f, delimiter="\t")
    for row in reader:
        raw_brand = (row.get("Brand Name") or "").strip()
        generic_id = (row.get("Generic Identifier") or "").strip()
        if not raw_brand or generic_id not in generic_to_wire_id:
            continue

        wire_id = generic_to_wire_id[generic_id]
        full_key = re.sub(r"\s+", " ", raw_brand.lower())
        brand_map[full_key] = wire_id

        # Also save a shorter spoken key: e.g. "Safedox 200 mg film-coated oral tablet" -> "safedox 200 mg"
        short_match = re.match(
            r"^([a-z0-9\- ]+?\d+(?:\.\d+)?\s*(?:mg|g|gm|mcg|ug|ml|iu|%))",
            full_key,
        )
        if short_match:
            short_key = short_match.group(1).strip()
            brand_map.setdefault(short_key, wire_id)

# 3. Export compact JSON (bundle in APK assets / load into IndexedDB)
out_path = output_dir / "brandIndex.json"
with out_path.open("w", encoding="utf-8") as out:
    json.dump(brand_map, out, separators=(",", ":"), ensure_ascii=False)

print(f"Saved {len(brand_map)} brand entries to {out_path} ({out_path.stat().st_size / 1024:.1f} KB)")
