#!/usr/bin/env python3
"""Build a read-only candidate directory from an immutable Datenanfragen.de revision."""
import argparse
from collections import Counter
import hashlib
import io
import json
from pathlib import Path
import re
import tarfile
import tempfile
from urllib.request import Request, urlopen

PROJECT = Path(__file__).resolve().parents[1]
REPO = "https://github.com/datenanfragen/data"
PIN = "19bf3b550709a05e4199e3ab8b6cac59449dd7e8"
PIN_DATE = "2026-11-29T17:20:41Z"
PIN_SHA256 = "638fc51b0a06456b24b3dbcfdb506dc5877b78fa74dc6b3e7e577748df658eaf"
EU = frozenset("AT BE BG HR CY CZ DE DK EE ES FI FR GR HU IE IT LT LU LV MT NL PL PT RO SE SI SK".split())
# Different branches can be separate controllers, e.g. az-direct vs. az-direct-at.
CROSSWALK = {
    "acxiom": "acxiom-de",
    "apollo-io": "apollo",
    "az-direct": "az-direct",
    "deutsche-post-direkt": "post-direkt",
    "eyeota": "eyeota",
    "herold": "herold-at",
    "kaspr": "kaspr-fr",
    "lusha": "lusha",
}


def fetch(url, limit):
    req = Request(url, headers={"User-Agent": "Privacy-Studio-Catalog/1.0"})
    with urlopen(req, timeout=60) as response:
        payload = response.read(limit + 1)
    if len(payload) > limit:
        raise ValueError(f"Quelldatei überschreitet das Limit von {limit} Bytes.")
    return payload


def fetch_revision(ref):
    data = json.loads(fetch(f"https://api.github.com/repos/datenanfragen/data/commits/{ref}", 3_000_000))
    commit = data["sha"]
    if not re.fullmatch(r"[a-f0-9]{40}", commit) or (ref != "master" and ref != commit):
        raise ValueError("GitHub hat eine unerwartete Revision geliefert.")
    return commit, data["commit"]["committer"]["date"]


def source_rows(archive, revision):
    root = f"data-{revision}/"
    records = []
    with tarfile.open(fileobj=io.BytesIO(archive), mode="r:gz") as tar:
        schema = json.load(tar.extractfile(root + "schema.json"))
        if "addresses" not in schema["properties"]["categories"]["items"]["enum"]:
            raise ValueError("Das Quellschema verwendet die Kategorie 'addresses' nicht mehr.")
        license_text = tar.extractfile(root + "LICENSE").read(500)
        if b"CC0 1.0 Universal" not in license_text:
            raise ValueError("Die erwartete CC0-1.0-Lizenz wurde nicht gefunden.")
        for member in tar:
            match = re.fullmatch(re.escape(root) + r"companies/([a-z0-9-]+)\.json", member.name)
            if not match:
                continue
            if not member.isfile() or member.size > 2_000_000:
                raise ValueError(f"Unerwarteter Datensatz: {member.name}")
            raw = tar.extractfile(member).read()
            record = json.loads(raw)
            if record["slug"] != match[1]:
                raise ValueError(f"Slug und Dateiname widersprechen sich: {member.name}")
            # git hash-object uses an object header and the unmodified file bytes.
            record["_blob"] = hashlib.sha1(f"blob {len(raw)}\0".encode() + raw).hexdigest()
            records.append(record)
    if not records or len({row["slug"] for row in records}) != len(records):
        raise ValueError("Unternehmensverzeichnis ist leer oder enthält doppelte Slugs.")
    return records


def build(archive, revision, revision_date, curated, reviews):
    archive_hash = hashlib.sha256(archive).hexdigest()
    if revision == PIN and archive_hash != PIN_SHA256:
        raise ValueError("Der heruntergeladene Start-Snapshot hat eine unerwartete Prüfsumme.")
    rows = source_rows(archive, revision)
    curated_ids = {row["id"] for row in curated}
    decisions = {review["sourceId"]: review for review in reviews}
    candidates = []
    reviewed_outside = {}
    counts = Counter()
    countries = Counter()
    quality = Counter()
    for row in rows:
        slug = row["slug"]
        categories = sorted(row.get("categories", []))
        source_regions = sorted(code.upper() for code in row["relevant-countries"])
        regions = sorted(EU.intersection(source_regions))
        general = "ALL" in source_regions
        is_eu_scope = bool(regions or general)
        curated_id = CROSSWALK.get(slug)
        review = decisions.get("dade-" + slug)
        valid_review = review if review and review["sourceBlob"] == row["_blob"] else None
        if valid_review and valid_review["decision"] == "verified":
            curated_id = valid_review["id"]
        if curated_id not in curated_ids:
            curated_id = None
        if is_eu_scope:
            counts["euOrInternationalCompanyRecords"] += 1
        if "addresses" not in categories:
            if is_eu_scope and "ads" in categories:
                counts["advertisingRecordsWithoutAddressesInScope"] += 1
            if is_eu_scope and "credit agency" in categories:
                counts["creditRecordsWithoutAddressesInScope"] += 1
            if curated_id:
                reviewed_outside[slug] = curated_id
            continue
        counts["allAddressesRecords"] += 1
        if not is_eu_scope:
            counts["addressesWithoutEuOrInternationalScope"] += 1
            continue
        source_url = f"{REPO}/blob/{revision}/companies/{slug}.json"
        scope = "eu-countries" if regions else "international"
        counts["explicitEuRecords" if regions else "internationalOnlyRecords"] += 1
        countries.update(regions)
        quality[row.get("quality", "verified")] += 1
        candidates.append({
            "id": f"dade-{slug}",
            "name": row["name"],
            "category": "Adressdaten",
            "regions": regions,
            "sourceRegions": source_regions,
            "sourceCategories": categories,
            "scope": scope,
            "url": source_url,
            "sources": [source_url] + [url for url in row["sources"] if url.startswith(("https://", "http://"))],
            "curatedId": curated_id,
            "reviewStatus": ("verified" if curated_id else valid_review["decision"] if valid_review else "pending"),
            "reviewNote": valid_review["reason"] if valid_review else None,
            "reviewSource": valid_review["source"] if valid_review else None,
            "sourceQuality": row.get("quality", "verified"),
            "sourceBlob": row["_blob"],
            "dispatch": "disabled",
        })
    candidates.sort(key=lambda item: item["id"])
    overlaps = sorted({item["curatedId"] for item in candidates if item["curatedId"]})
    return {
        "snapshot": {
            "repository": REPO, "revision": revision, "revisionDate": revision_date,
            "archiveSha256": archive_hash, "license": "CC0-1.0",
            "licenseUrl": f"{REPO}/blob/{revision}/LICENSE",
            "schemaUrl": f"{REPO}/blob/{revision}/schema.json",
            "filter": "categories includes addresses; relevant-countries intersects EU-27 or includes all",
        },
        "summary": {
            "sourceCompanyRecords": len(rows),
            **dict(sorted(counts.items())),
            "candidateRecords": len(candidates),
            "curatedOverlap": overlaps,
            "additionalCandidates": sum(item["curatedId"] is None and item["reviewStatus"] != "excluded" for item in candidates),
            "excludedAfterReview": sum(item["reviewStatus"] == "excluded" for item in candidates),
            "curatedOutsideCategory": dict(sorted(reviewed_outside.items())),
            "curatedNotMatchedInSource": sorted(curated_ids.difference(overlaps, reviewed_outside.values())),
            "explicitEuCountries": sum(number > 0 for number in countries.values()),
            "euCountryDenominator": len(EU),
            "explicitCountryCounts": {code: countries[code] for code in sorted(EU)},
            "sourceQualityCounts": dict(sorted(quality.items())),
        },
        "candidates": candidates,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    refs = parser.add_mutually_exclusive_group()
    refs.add_argument("--latest", action="store_true", help="Resolve master once, then download its immutable revision.")
    refs.add_argument("--revision", help="Refresh to a full, immutable 40-character Git commit SHA.")
    parser.add_argument("--archive", type=Path, help="Local GitHub source .tar.gz for the selected revision.")
    parser.add_argument("--output", type=Path, default=PROJECT / "data/candidates.json")
    args = parser.parse_args()
    if args.revision and not re.fullmatch(r"[0-9a-f]{40}", args.revision):
        parser.error("--revision requires a 40-character lowercase Git commit SHA.")
    revision = args.revision or PIN
    revision_date = PIN_DATE
    if args.latest or revision != PIN:
        revision, revision_date = fetch_revision("master" if args.latest else revision)
    archive = (args.archive.read_bytes() if args.archive else
               fetch(f"https://codeload.github.com/datenanfragen/data/tar.gz/{revision}", 50_000_000))
    curated = json.loads((PROJECT / "data/brokers.json").read_text(encoding="utf-8"))
    review_file = PROJECT / 'data/source-reviews.json'
    reviews = json.loads(review_file.read_text(encoding='utf-8')) if review_file.exists() else []
    data = build(archive, revision, revision_date, curated, reviews)
    payload = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=args.output.parent,
                                     suffix=".tmp", delete=False) as handle:
        temporary_path = Path(handle.name)
    try:
        temporary_path.write_text(payload, encoding="utf-8")
        temporary_path.replace(args.output)
    finally:
        temporary_path.unlink(missing_ok=True)
    print(f"{revision}: {len(data['candidates'])} Kandidaten, "
          f"{data['summary']['additionalCandidates']} zusätzlich zum Betriebskatalog.")


if __name__ == "__main__":
    main()
