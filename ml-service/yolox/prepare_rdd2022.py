"""Validate RDD2022 Pascal VOC annotations, map classes, and create leakage-safe COCO splits.

Mapping version: rdd2022_v1
  - D00, D10, D20 -> road_crack (category_id = 0)
  - D40           -> pothole    (category_id = 1)

Leakage-safe grouping & splitting:
  1. Images are grouped by `(country, non_numeric_prefix)` and sorted by numeric frame index.
  2. Consecutive frames with `gap <= max_frame_gap` (default 20) form a connected sequence component,
     so boundary pairs like `00009` and `00010` NEVER get separated by arbitrary modulo buckets.
  3. If a `(country, prefix)` has >= 5 distinct connected components, entire components are assigned
     to train/val/test by deterministic SHA-256 hash.
  4. If a `(country, prefix)` is a dense contiguous sequence (e.g. India_000000..India_007705), it is
     partitioned contiguously (train | guard | val | guard | test) and frames within `boundary_guard`
     of a cutpoint are dropped so no two frames across different splits are ever within `boundary_guard`.
  5. Every split writes standard Megvii YOLOX COCO directories (`train2017/`, `val2017/`, `test2017/`)
     populated with symlinks (or copies via `--copy-images`) matching `annotations/instances_*.json`.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

MAPPING_VERSION = "rdd2022_v1"
LABEL_MAP: dict[str, tuple[int, str]] = {
    "D00": (0, "road_crack"),
    "D10": (0, "road_crack"),
    "D20": (0, "road_crack"),
    "D40": (1, "pothole"),
}
CATEGORIES = [
    {"id": 0, "name": "road_crack", "supercategory": "road_damage"},
    {"id": 1, "name": "pothole", "supercategory": "road_damage"},
]
SPLIT_IMAGE_DIRS = {
    "train": "train2017",
    "val": "val2017",
    "test": "test2017",
}

_FRAME_NUM_RE = re.compile(r"(\d+)$")


@dataclass
class FrameItem:
    country: str
    prefix: str
    frame_num: int | None
    xml_path: Path
    image_path: Path


def split_stem(stem: str) -> tuple[str, int | None]:
    m = _FRAME_NUM_RE.search(stem)
    if m:
        return stem[: m.start()], int(m.group(1))
    return stem, None


def _hash_split(key: str, train_ratio: float, val_ratio: float) -> str:
    digest = hashlib.sha256(key.encode("utf-8")).digest()
    unit = int.from_bytes(digest[:8], "big") / float(1 << 64)
    if unit < train_ratio:
        return "train"
    if unit < train_ratio + val_ratio:
        return "val"
    return "test"


def assign_leakage_safe_splits(
    items: list[FrameItem],
    *,
    train_ratio: float = 0.70,
    val_ratio: float = 0.15,
    max_frame_gap: int = 20,
    boundary_guard: int = 10,
) -> tuple[dict[Path, str], int]:
    """Assign each item to train/val/test without splitting near-consecutive frames across splits.

    Returns `(assignments_by_xml_path, boundary_guard_dropped_count)`.
    """
    by_series: dict[tuple[str, str], list[FrameItem]] = defaultdict(list)
    for item in items:
        by_series[(item.country, item.prefix)].append(item)

    assignments: dict[Path, str] = {}
    guard_dropped = 0

    for (country, prefix), series in sorted(by_series.items()):
        numeric = sorted((i for i in series if i.frame_num is not None), key=lambda x: x.frame_num or 0)
        non_numeric = [i for i in series if i.frame_num is None]

        # Build connected components where consecutive gap <= max_frame_gap
        components: list[list[FrameItem]] = []
        for item in numeric:
            if not components:
                components.append([item])
                continue
            prev_num = components[-1][-1].frame_num
            assert prev_num is not None and item.frame_num is not None
            if item.frame_num - prev_num <= max_frame_gap:
                components[-1].append(item)
            else:
                components.append([item])

        if len(components) >= 5:
            for comp in components:
                comp_key = f"{country}:{prefix}:{comp[0].frame_num}:{comp[-1].frame_num}"
                split = _hash_split(comp_key, train_ratio, val_ratio)
                for item in comp:
                    assignments[item.xml_path] = split
        else:
            # Dense contiguous sequence (or few components): contiguous chronological cut + boundary guard
            ordered = [item for comp in components for item in comp]
            n = len(ordered)
            min_for_3way = max(6, 4 * boundary_guard + 6)
            if n < min_for_3way:
                # Too small to cut safely without risking adjacent leakage: keep intact in one split
                split = _hash_split(f"{country}:{prefix}:small", train_ratio, val_ratio)
                for item in ordered:
                    assignments[item.xml_path] = split
            else:
                cut1 = int(round(n * train_ratio))
                cut2 = int(round(n * (train_ratio + val_ratio)))
                half_guard = max(1, (boundary_guard + 1) // 2)
                for idx, item in enumerate(ordered):
                    if abs(idx - cut1) <= half_guard or abs(idx - cut2) <= half_guard:
                        guard_dropped += 1
                        continue
                    if idx < cut1:
                        assignments[item.xml_path] = "train"
                    elif idx < cut2:
                        assignments[item.xml_path] = "val"
                    else:
                        assignments[item.xml_path] = "test"

        for item in non_numeric:
            assignments[item.xml_path] = _hash_split(f"{country}:{prefix}:{item.xml_path.stem}", train_ratio, val_ratio)

    # Hard post-split leakage invariant: no two numeric frames in the same (country, prefix)
    # belonging to DIFFERENT splits may have frame distance <= min(max_frame_gap, boundary_guard).
    min_sep = min(max_frame_gap, boundary_guard)
    for (country, prefix), series in by_series.items():
        assigned_num = sorted(
            ((i.frame_num, assignments[i.xml_path]) for i in series if i.frame_num is not None and i.xml_path in assignments),
            key=lambda x: x[0] or 0,
        )
        for (f1, s1), (f2, s2) in zip(assigned_num, assigned_num[1:]):
            assert f1 is not None and f2 is not None
            if s1 != s2 and (f2 - f1) <= min_sep:
                raise AssertionError(
                    f"Split leakage detected in ({country}, {prefix}): frame {f1} ({s1}) and frame {f2} ({s2}) within {min_sep}"
                )

    return assignments, guard_dropped


def parse_voc_xml(xml_path: Path, image_path: Path, country: str) -> dict | None:
    tree = ET.parse(xml_path)
    root = tree.getroot()
    size = root.find("size")
    if size is None:
        return None
    width = int(float(size.findtext("width", "0")))
    height = int(float(size.findtext("height", "0")))
    if width <= 0 or height <= 0:
        return None

    boxes = []
    ignored_labels: list[str] = []
    invalid_boxes = 0
    for obj in root.findall("object"):
        raw_name = (obj.findtext("name") or "").strip()
        if raw_name not in LABEL_MAP:
            if raw_name:
                ignored_labels.append(raw_name)
            continue
        bnd = obj.find("bndbox")
        if bnd is None:
            invalid_boxes += 1
            continue
        xmin = max(0.0, min(float(width), float(bnd.findtext("xmin", "0"))))
        ymin = max(0.0, min(float(height), float(bnd.findtext("ymin", "0"))))
        xmax = max(0.0, min(float(width), float(bnd.findtext("xmax", "0"))))
        ymax = max(0.0, min(float(height), float(bnd.findtext("ymax", "0"))))
        bw = xmax - xmin
        bh = ymax - ymin
        if bw < 2.0 or bh < 2.0:
            invalid_boxes += 1
            continue
        cat_id, mapped_name = LABEL_MAP[raw_name]
        boxes.append(
            {
                "category_id": cat_id,
                "mapped_name": mapped_name,
                "source_label": raw_name,
                "bbox": [round(xmin, 2), round(ymin, 2), round(bw, 2), round(bh, 2)],
                "area": round(bw * bh, 2),
            }
        )

    return {
        "country": country,
        "image_path": image_path,
        "width": width,
        "height": height,
        "boxes": boxes,
        "ignored_labels": ignored_labels,
        "invalid_boxes": invalid_boxes,
    }


def discover_rdd2022_items(rdd_root: Path) -> list[FrameItem]:
    """Find labelled XML + image pairs under standard RDD2022 `<Country>/train/annotations/xmls/`."""
    items: list[FrameItem] = []
    for xml_path in sorted(rdd_root.rglob("*.xml")):
        parts = xml_path.parts
        if "annotations" not in parts:
            continue
        ann_idx = parts.index("annotations")
        country = parts[ann_idx - 2] if ann_idx >= 2 else "unknown"
        split_root = Path(*parts[:ann_idx])
        img_dir = split_root / "images"
        img_path = None
        for ext in (".jpg", ".jpeg", ".png"):
            candidate = img_dir / f"{xml_path.stem}{ext}"
            if candidate.is_file():
                img_path = candidate
                break
        if img_path is not None:
            prefix, frame_num = split_stem(xml_path.stem)
            items.append(FrameItem(country=country, prefix=prefix, frame_num=frame_num, xml_path=xml_path, image_path=img_path))
    return items


def _materialize_image(src: Path, dest: Path, *, copy_images: bool) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() or dest.is_symlink():
        dest.unlink()
    if copy_images:
        shutil.copy2(src, dest)
    else:
        os.symlink(src.resolve(), dest)


def _load_extra_train_coco(
    coco_path: Path,
    images_root: Path,
) -> list[dict]:
    """Load and validate an external COCO dataset (e.g., labelled Dhaka training frames) for train only."""
    payload = json.loads(coco_path.read_text(encoding="utf-8"))
    name_to_cat = {"road_crack": 0, "pothole": 1}
    cat_id_map: dict[int, tuple[int, str]] = {}
    for cat in payload.get("categories", []):
        cname = str(cat.get("name", "")).strip()
        if cname in name_to_cat:
            cat_id_map[int(cat["id"])] = (name_to_cat[cname], cname)

    anns_by_img: dict[int, list[dict]] = defaultdict(list)
    for ann in payload.get("annotations", []):
        mapped = cat_id_map.get(int(ann["category_id"]))
        if mapped is None:
            continue
        anns_by_img[int(ann["image_id"])].append({"mapped": mapped, "bbox": ann["bbox"]})

    loaded: list[dict] = []
    for img_meta in payload.get("images", []):
        rel_name = str(img_meta["file_name"])
        img_path = images_root / rel_name
        if not img_path.is_file():
            raise FileNotFoundError(f"Missing extra training image: {img_path}")
        width = int(img_meta["width"])
        height = int(img_meta["height"])
        if width <= 0 or height <= 0:
            continue
        boxes: list[dict] = []
        for raw_ann in anns_by_img.get(int(img_meta["id"]), []):
            x, y, bw, bh = [float(v) for v in raw_ann["bbox"]]
            xmin = max(0.0, min(float(width), x))
            ymin = max(0.0, min(float(height), y))
            xmax = max(0.0, min(float(width), x + bw))
            ymax = max(0.0, min(float(height), y + bh))
            clamped_w = xmax - xmin
            clamped_h = ymax - ymin
            if clamped_w < 2.0 or clamped_h < 2.0:
                continue
            cat_id, mapped_name = raw_ann["mapped"]
            boxes.append(
                {
                    "category_id": cat_id,
                    "mapped_name": mapped_name,
                    "source_label": f"extra_{mapped_name}",
                    "bbox": [round(xmin, 2), round(ymin, 2), round(clamped_w, 2), round(clamped_h, 2)],
                    "area": round(clamped_w * clamped_h, 2),
                }
            )
        loaded.append(
            {
                "country": "Dhaka_train",
                "image_path": img_path,
                "flat_name": f"extra__{Path(rel_name).name}",
                "width": width,
                "height": height,
                "boxes": boxes,
            }
        )
    return loaded


def prepare_rdd2022(
    rdd_root: Path,
    out_dir: Path,
    train_ratio: float = 0.70,
    val_ratio: float = 0.15,
    *,
    max_frame_gap: int = 20,
    boundary_guard: int = 10,
    copy_images: bool = False,
    pothole_oversample: int = 1,
    extra_train_coco: Path | None = None,
    extra_train_images: Path | None = None,
) -> dict:
    if pothole_oversample < 1:
        raise ValueError("pothole_oversample must be >= 1")
    if (extra_train_coco is None) != (extra_train_images is None):
        raise ValueError("extra_train_coco and extra_train_images must both be provided together")

    items = discover_rdd2022_items(rdd_root)
    if not items:
        raise FileNotFoundError(f"No labelled RDD2022 XML+image pairs found under {rdd_root}")

    assignments, guard_dropped = assign_leakage_safe_splits(
        items,
        train_ratio=train_ratio,
        val_ratio=val_ratio,
        max_frame_gap=max_frame_gap,
        boundary_guard=boundary_guard,
    )

    splits: dict[str, dict] = {
        name: {"info": {"description": f"RDD2022 ({MAPPING_VERSION}) {name}"}, "categories": CATEGORIES, "images": [], "annotations": []}
        for name in ("train", "val", "test")
    }
    stats = {
        "mapping_version": MAPPING_VERSION,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "dataset_licence": "To be confirmed: the official figshare record (10.6084/m9.figshare.21431547) states no licence",
        "split_rule": (
            f"gap-based connected components (max_frame_gap={max_frame_gap}) or contiguous chronological split "
            f"with boundary_guard={boundary_guard} per (country, prefix); "
            f"train={train_ratio:.2f}, val={val_ratio:.2f}, test={1 - train_ratio - val_ratio:.2f}"
        ),
        "image_layout": SPLIT_IMAGE_DIRS,
        "image_materialization": "copy" if copy_images else "symlink",
        "boundary_guard_dropped": guard_dropped,
        "countries": Counter(),
        "source_labels": Counter(),
        "ignored_labels": Counter(),
        "invalid_boxes_dropped": 0,
        "split_images": Counter(),
        "split_boxes": defaultdict(Counter),
    }

    img_id = 1
    ann_id = 1
    train_pothole_candidates: list[dict] = []

    def append_sample(
        split_name: str,
        *,
        image_path: Path,
        flat_name: str,
        source_rel_path: str,
        width: int,
        height: int,
        country: str,
        frame_num: int | None,
        boxes: list[dict],
        count_in_base: bool,
    ) -> None:
        nonlocal img_id, ann_id
        dest_img = out_dir / SPLIT_IMAGE_DIRS[split_name] / flat_name
        _materialize_image(image_path, dest_img, copy_images=copy_images)

        splits[split_name]["images"].append(
            {
                "id": img_id,
                "file_name": flat_name,
                "source_rel_path": source_rel_path,
                "width": width,
                "height": height,
                "country": country,
                "frame_num": frame_num,
            }
        )
        if count_in_base:
            stats["countries"][country] += 1
            stats["split_images"][split_name] += 1

        for box in boxes:
            splits[split_name]["annotations"].append(
                {
                    "id": ann_id,
                    "image_id": img_id,
                    "category_id": box["category_id"],
                    "source_label": box["source_label"],
                    "bbox": box["bbox"],
                    "area": box["area"],
                    "iscrowd": 0,
                }
            )
            if count_in_base:
                stats["source_labels"][box["source_label"]] += 1
                stats["split_boxes"][split_name][box["mapped_name"]] += 1
            ann_id += 1
        img_id += 1

    for item in items:
        split_name = assignments.get(item.xml_path)
        if split_name is None:
            continue
        parsed = parse_voc_xml(item.xml_path, item.image_path, item.country)
        if parsed is None:
            continue
        stats["invalid_boxes_dropped"] += parsed["invalid_boxes"]
        for lbl in parsed["ignored_labels"]:
            stats["ignored_labels"][lbl] += 1

        flat_name = f"{item.country}__{item.image_path.name}"
        append_sample(
            split_name,
            image_path=item.image_path,
            flat_name=flat_name,
            source_rel_path=str(item.image_path.relative_to(rdd_root)),
            width=parsed["width"],
            height=parsed["height"],
            country=item.country,
            frame_num=item.frame_num,
            boxes=parsed["boxes"],
            count_in_base=True,
        )
        if split_name == "train" and pothole_oversample > 1 and any(b["category_id"] == 1 for b in parsed["boxes"]):
            train_pothole_candidates.append(
                {
                    "image_path": item.image_path,
                    "flat_name": flat_name,
                    "source_rel_path": str(item.image_path.relative_to(rdd_root)),
                    "width": parsed["width"],
                    "height": parsed["height"],
                    "country": item.country,
                    "frame_num": item.frame_num,
                    "boxes": parsed["boxes"],
                }
            )

    extra_train_count = 0
    if extra_train_coco is not None and extra_train_images is not None:
        used_names = {img["file_name"] for img in splits["train"]["images"]}
        for idx, extra in enumerate(_load_extra_train_coco(extra_train_coco, extra_train_images), start=1):
            fname = extra["flat_name"]
            if fname in used_names:
                fname = f"extra_{idx}__{Path(fname).name}"
            used_names.add(fname)
            append_sample(
                "train",
                image_path=extra["image_path"],
                flat_name=fname,
                source_rel_path=extra["image_path"].name,
                width=extra["width"],
                height=extra["height"],
                country=extra["country"],
                frame_num=None,
                boxes=extra["boxes"],
                count_in_base=False,
            )
            extra_train_count += 1
            if pothole_oversample > 1 and any(b["category_id"] == 1 for b in extra["boxes"]):
                train_pothole_candidates.append(
                    {
                        "image_path": extra["image_path"],
                        "flat_name": fname,
                        "source_rel_path": extra["image_path"].name,
                        "width": extra["width"],
                        "height": extra["height"],
                        "country": extra["country"],
                        "frame_num": None,
                        "boxes": extra["boxes"],
                    }
                )

    oversampled_images = 0
    if pothole_oversample > 1:
        for copy_idx in range(1, pothole_oversample):
            for cand in train_pothole_candidates:
                append_sample(
                    "train",
                    image_path=cand["image_path"],
                    flat_name=f"os{copy_idx}__{cand['flat_name']}",
                    source_rel_path=cand["source_rel_path"],
                    width=cand["width"],
                    height=cand["height"],
                    country=cand["country"],
                    frame_num=cand["frame_num"],
                    boxes=cand["boxes"],
                    count_in_base=False,
                )
                oversampled_images += 1

    ann_dir = out_dir / "annotations"
    ann_dir.mkdir(parents=True, exist_ok=True)
    for split_name, payload in splits.items():
        (out_dir / SPLIT_IMAGE_DIRS[split_name]).mkdir(parents=True, exist_ok=True)
        (ann_dir / f"instances_{split_name}.json").write_text(json.dumps(payload), encoding="utf-8")

    manifest = {
        **stats,
        "countries": dict(stats["countries"]),
        "source_labels": dict(stats["source_labels"]),
        "ignored_labels": dict(stats["ignored_labels"]),
        "split_images": dict(stats["split_images"]),
        "split_boxes": {k: dict(v) for k, v in stats["split_boxes"].items()},
    }
    if pothole_oversample > 1 or extra_train_count > 0:
        effective_boxes = Counter()
        id_to_name = {0: "road_crack", 1: "pothole"}
        for ann in splits["train"]["annotations"]:
            effective_boxes[id_to_name[ann["category_id"]]] += 1
        manifest["train_sampling"] = {
            "pothole_oversample": pothole_oversample,
            "oversampled_images_added": oversampled_images,
            "extra_train_images_added": extra_train_count,
            "train_effective_images": len(splits["train"]["images"]),
            "train_effective_boxes": dict(effective_boxes),
        }
    (out_dir / "split_manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


def main() -> None:
    parser = argparse.ArgumentParser(description="Prepare validated, leakage-safe RDD2022 COCO splits for YOLOX-Nano.")
    parser.add_argument("--rdd-root", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--train-ratio", type=float, default=0.70)
    parser.add_argument("--val-ratio", type=float, default=0.15)
    parser.add_argument("--max-frame-gap", type=int, default=20)
    parser.add_argument("--boundary-guard", type=int, default=10)
    parser.add_argument("--copy-images", action="store_true", help="Copy images instead of creating symlinks.")
    parser.add_argument("--pothole-oversample", type=int, default=1, help="Repeat pothole-containing train images N times (default 1 = off).")
    parser.add_argument("--extra-train-coco", type=Path, default=None, help="Optional labelled Dhaka COCO JSON added to train split only.")
    parser.add_argument("--extra-train-images", type=Path, default=None, help="Images root for --extra-train-coco.")
    args = parser.parse_args()

    manifest = prepare_rdd2022(
        args.rdd_root,
        args.out_dir,
        args.train_ratio,
        args.val_ratio,
        max_frame_gap=args.max_frame_gap,
        boundary_guard=args.boundary_guard,
        copy_images=args.copy_images,
        pothole_oversample=args.pothole_oversample,
        extra_train_coco=args.extra_train_coco,
        extra_train_images=args.extra_train_images,
    )
    print(json.dumps(manifest, indent=2))


if __name__ == "__main__":
    main()
