#!/usr/bin/env python3
"""
convert.py - build data/bookmarks.json from Chrome's local "Bookmarks" file.

Title convention (Chrome bookmarks and the Raindrop mirror folder alike):

    "Plotly Documentation #data #viz #c-work"

    #c-<name>  -> category   (prefix is configurable, default "c-")
    #<name>    -> tag
    Both are removed from the display title and lower-cased.
    A hashtag only counts when it starts a word and begins with a letter,
    so "C#" and "#1" are left alone.

Sources:
    Everything lives in Chrome. Bookmarks under a folder listed in
    "raindrop_folders" (default "Raindrop") are marked source "raindrop",
    all others "chrome". Folder structure is otherwise ignored.

Dedupe:
    Bookmarks are merged by normalized URL (case of host, "www.", fragment,
    trailing slash, utm_* and a few tracking params are ignored). Categories,
    tags and sources are unioned; the earliest created date wins; the title
    of the first Chrome entry wins.

Usage:
    python convert.py
    python convert.py --input path/to/Bookmarks --output out.json
    python convert.py --config other-config.json

Standard library only (Python 3.8+).
"""

import argparse
import hashlib
import json
import os
import re
import sys
import unicodedata
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

DEFAULTS = {
    "chrome_bookmarks_file": "auto",
    "chrome_profile": "Default",
    "output": "../data/bookmarks.json",
    "raindrop_folders": ["Raindrop"],
    "category_prefix": "c-",
    "category_as_tag": False,
    "drop_query_params": ["fbclid", "gclid", "mc_cid", "mc_eid"],
}

WEBKIT_EPOCH = datetime(1601, 1, 1, tzinfo=timezone.utc)


# --------------------------------------------------------------------------
# Config and input location
# --------------------------------------------------------------------------

def load_config(path):
    cfg = dict(DEFAULTS)
    if path.exists() and path.stat().st_size > 0:
        with open(path, encoding="utf-8") as f:
            cfg.update(json.load(f))
    return cfg


def default_chrome_path(profile):
    home = Path.home()
    if sys.platform.startswith("win"):
        local = Path(os.environ.get("LOCALAPPDATA", home / "AppData" / "Local"))
        base = local / "Google" / "Chrome" / "User Data"
    elif sys.platform == "darwin":
        base = home / "Library" / "Application Support" / "Google" / "Chrome"
    else:
        base = home / ".config" / "google-chrome"
    return base / profile / "Bookmarks"


# --------------------------------------------------------------------------
# Parsing helpers
# --------------------------------------------------------------------------

def chrome_time_to_iso(value):
    """Chrome stores microseconds since 1601-01-01 UTC as a string."""
    try:
        us = int(value)
    except (TypeError, ValueError):
        return None
    if us <= 0:
        return None
    try:
        dt = WEBKIT_EPOCH + timedelta(microseconds=us)
    except OverflowError:
        return None
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def build_patterns(prefix):
    p = re.escape(prefix)
    category = re.compile(r"(?<!\S)#" + p + r"(\w[\w-]*)", re.IGNORECASE)
    tag = re.compile(r"(?<!\S)#([^\W\d_][\w-]*)")
    return category, tag


def clean_name(value):
    return unicodedata.normalize("NFC", value).lower().rstrip("-_")


def parse_title(raw, cat_re, tag_re):
    """Return (display_title, categories, tags) from a bookmark title."""
    raw = unicodedata.normalize("NFC", raw or "")
    categories = [clean_name(m) for m in cat_re.findall(raw)]
    text = cat_re.sub("", raw)
    tags = [clean_name(m) for m in tag_re.findall(text)]
    text = tag_re.sub("", text)
    title = re.sub(r"\s+", " ", text).strip()
    return title, unique(categories), unique(tags)


def unique(items):
    seen = set()
    out = []
    for item in items:
        if item and item not in seen:
            seen.add(item)
            out.append(item)
    return out


def normalize_url(url, drop_params):
    """Return (normalized_url, domain) or None if the URL is not http(s)."""
    parts = urlsplit(url.strip())
    scheme = parts.scheme.lower()
    if scheme not in ("http", "https"):
        return None
    host = (parts.hostname or "").lower()
    if not host:
        return None
    if host.startswith("www."):
        host = host[4:]
    domain = host
    try:
        port = parts.port
    except ValueError:
        port = None
    if port and not (scheme == "http" and port == 80) and not (scheme == "https" and port == 443):
        host = "%s:%d" % (host, port)
    path = parts.path or "/"
    if len(path) > 1:
        path = path.rstrip("/") or "/"
    drop = {p.lower() for p in drop_params}
    query = [
        (k, v)
        for k, v in parse_qsl(parts.query, keep_blank_values=True)
        if not k.lower().startswith("utm_") and k.lower() not in drop
    ]
    query.sort()
    return urlunsplit((scheme, host, path, urlencode(query), "")), domain


def walk(node, path, out):
    for child in node.get("children", []):
        kind = child.get("type")
        if kind == "folder":
            walk(child, path + [child.get("name", "")], out)
        elif kind == "url":
            out.append((child, path))


def collect(chrome_data):
    items = []
    for root in chrome_data.get("roots", {}).values():
        if isinstance(root, dict) and "children" in root:
            walk(root, [root.get("name", "")], items)
    return items


# --------------------------------------------------------------------------
# Main conversion
# --------------------------------------------------------------------------

def convert(chrome_data, cfg):
    cat_re, tag_re = build_patterns(cfg["category_prefix"])
    raindrop_names = {n.casefold() for n in cfg["raindrop_folders"]}

    raw_items = collect(chrome_data)
    stats = {"read": len(raw_items), "skipped": 0, "merged": 0, "from_raindrop": 0}

    prepared = []
    for node, path in raw_items:
        norm = normalize_url(node.get("url", ""), cfg["drop_query_params"])
        if norm is None:
            stats["skipped"] += 1
            continue
        key, domain = norm
        source = "raindrop" if any(p.casefold() in raindrop_names for p in path) else "chrome"
        if source == "raindrop":
            stats["from_raindrop"] += 1
        title, categories, tags = parse_title(node.get("name", ""), cat_re, tag_re)
        prepared.append({
            "key": key,
            "url": node["url"].strip(),
            "domain": domain,
            "title": title or domain,
            "created": chrome_time_to_iso(node.get("date_added")),
            "categories": categories,
            "tags": tags,
            "source": source,
        })

    # Chrome entries first, so their title/URL win when a duplicate is merged.
    prepared.sort(key=lambda b: b["source"] == "raindrop")

    merged = {}
    for b in prepared:
        entry = merged.get(b["key"])
        if entry is None:
            merged[b["key"]] = {
                "id": "b_" + hashlib.sha1(b["key"].encode("utf-8")).hexdigest()[:10],
                "title": b["title"],
                "url": b["url"],
                "domain": b["domain"],
                "created": b["created"],
                "categories": list(b["categories"]),
                "tags": list(b["tags"]),
                "sources": [b["source"]],
            }
            continue
        stats["merged"] += 1
        entry["categories"] = unique(entry["categories"] + b["categories"])
        entry["tags"] = unique(entry["tags"] + b["tags"])
        entry["sources"] = unique(entry["sources"] + [b["source"]])
        if b["created"] and (not entry["created"] or b["created"] < entry["created"]):
            entry["created"] = b["created"]

    bookmarks = list(merged.values())
    for b in bookmarks:
        if cfg["category_as_tag"]:
            b["tags"] = unique(b["tags"] + b["categories"])
        b["categories"].sort()
        b["tags"].sort()

    # Newest first; bookmarks without a date go last.
    bookmarks.sort(key=lambda b: b["title"].casefold())
    bookmarks.sort(key=lambda b: b["created"] or "", reverse=True)

    def count(field):
        counts = {}
        for b in bookmarks:
            for name in b[field]:
                counts[name] = counts.get(name, 0) + 1
        return dict(sorted(counts.items(), key=lambda kv: (-kv[1], kv[0])))

    result = {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "categories": count("categories"),
        "tags": count("tags"),
        "bookmarks": bookmarks,
    }
    return result, stats


def write_json_atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")
    os.replace(tmp, path)


def print_report(result, stats, output):
    bookmarks = result["bookmarks"]
    no_category = sum(1 for b in bookmarks if not b["categories"])
    rare_tags = [t for t, n in result["tags"].items() if n == 1]
    print("Read %d bookmarks (%d from the Raindrop folder)" % (stats["read"], stats["from_raindrop"]))
    print("Skipped (not http/https): %d" % stats["skipped"])
    print("Duplicates merged: %d" % stats["merged"])
    print("Unique bookmarks: %d" % len(bookmarks))
    print("Without category: %d" % no_category)
    print("Categories: %d | Tags: %d (%d used once)" % (
        len(result["categories"]), len(result["tags"]), len(rare_tags)))
    if rare_tags:
        shown = ", ".join("#" + t for t in rare_tags[:20])
        more = " ..." if len(rare_tags) > 20 else ""
        print("Tags used once (check for typos): %s%s" % (shown, more))
    print("Written to %s" % output)


def main():
    here = Path(__file__).resolve().parent
    ap = argparse.ArgumentParser(description="Convert Chrome bookmarks to bookmarks.json")
    ap.add_argument("--config", type=Path, default=here / "config.json")
    ap.add_argument("--input", type=Path, help="Chrome 'Bookmarks' file (overrides config)")
    ap.add_argument("--output", type=Path, help="output JSON (overrides config)")
    args = ap.parse_args()

    config_path = args.config.resolve()
    cfg = load_config(config_path)
    base = config_path.parent

    if args.input:
        source = args.input
    elif cfg["chrome_bookmarks_file"] != "auto":
        source = base / cfg["chrome_bookmarks_file"]
    else:
        source = default_chrome_path(cfg["chrome_profile"])
    output = args.output if args.output else base / cfg["output"]

    if not source.exists():
        sys.exit(
            "Chrome bookmarks file not found: %s\n"
            "Set 'chrome_profile' (for example \"Profile 1\") or 'chrome_bookmarks_file' "
            "in config.json, or pass --input." % source
        )

    with open(source, encoding="utf-8") as f:
        chrome_data = json.load(f)

    result, stats = convert(chrome_data, cfg)
    write_json_atomic(output, result)
    print_report(result, stats, output)


if __name__ == "__main__":
    main()
