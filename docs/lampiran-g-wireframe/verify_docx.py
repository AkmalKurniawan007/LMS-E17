#!/usr/bin/env python3
"""Lampiran G DOCX Verifier.

Inspects actual DOCX ZIP structure, OOXML parts, relationships, drawings,
aspect ratios, captions, styles, margins, and manifest consistency.
"""

import argparse
import json
import os
import re
import struct
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


class VerificationError(Exception):
    """Raised when DOCX verification fails."""
    pass


# XML Namespaces
NS = {
    "w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
    "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
    "wp": "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing",
    "a": "http://schemas.openxmlformats.org/drawingml/2006/main",
    "pic": "http://schemas.openxmlformats.org/drawingml/2006/picture",
    "pkg_rels": "http://schemas.openxmlformats.org/package/2006/relationships",
    "ct": "http://schemas.openxmlformats.org/package/2006/content-types"
}


def parse_png_dimensions(data: bytes, filename: str = "PNG") -> Tuple[int, int]:
    """Parse width and height from PNG IHDR chunk."""
    if len(data) < 24 or data[:8] != b"\x89PNG\r\n\x1a\n":
        raise VerificationError(f"Invalid PNG header signature in {filename}")
    if data[12:16] != b"IHDR":
        raise VerificationError(f"First PNG chunk is not IHDR in {filename}")
    width, height = struct.unpack(">II", data[16:24])
    if width <= 0 or height <= 0:
        raise VerificationError(f"Invalid image dimensions {width}x{height} in {filename}")
    return width, height


def get_paragraph_text(p_elem: ET.Element) -> str:
    """Concatenate all w:t text within a paragraph."""
    texts = []
    for t in p_elem.findall(".//w:t", NS):
        if t.text:
            texts.append(t.text)
    return "".join(texts)


def verify_docx(
    docx_path: Any,
    manifest_path: Optional[Any] = None,
    final_mode: bool = False
) -> Dict[str, Any]:
    """Verify DOCX structural validity, OOXML parts, styling, and metadata consistency."""
    docx_p = Path(docx_path).resolve()
    if not docx_p.exists():
        raise VerificationError(f"Target DOCX file does not exist: {docx_p}")

    # 1. Valid ZIP archive and CRC integrity check
    try:
        zf = zipfile.ZipFile(docx_p, "r")
    except zipfile.BadZipFile as e:
        raise VerificationError(f"Corrupt or invalid ZIP archive: {e}")

    with zf:
        bad_crc = zf.testzip()
        if bad_crc is not None:
            raise VerificationError(f"ZIP CRC checksum failed on entry: {bad_crc}")

        namelist = set(zf.namelist())

        # 2. Required OOXML parts
        required_parts = [
            "[Content_Types].xml",
            "_rels/.rels",
            "word/document.xml",
            "word/_rels/document.xml.rels",
            "word/styles.xml"
        ]
        for rp in required_parts:
            if rp not in namelist:
                raise VerificationError(f"Missing required OOXML package part: {rp}")

        # 3. [Content_Types].xml verification
        try:
            ct_root = ET.fromstring(zf.read("[Content_Types].xml"))
        except ET.ParseError as e:
            raise VerificationError(f"Malformed XML in [Content_Types].xml: {e}")

        defaults = {
            d.attrib.get("Extension", "").lower(): d.attrib.get("ContentType", "")
            for d in ct_root.findall("ct:Default", NS)
        }
        overrides = {
            o.attrib.get("PartName", ""): o.attrib.get("ContentType", "")
            for o in ct_root.findall("ct:Override", NS)
        }

        if defaults.get("png") != "image/png":
            raise VerificationError("Content type for png extension is missing or not image/png")
        if "/word/document.xml" not in overrides:
            raise VerificationError("Missing ContentType override for /word/document.xml")
        if "/word/styles.xml" not in overrides:
            raise VerificationError("Missing ContentType override for /word/styles.xml")

        # 4. Relationships verification in word/_rels/document.xml.rels
        try:
            rels_root = ET.fromstring(zf.read("word/_rels/document.xml.rels"))
        except ET.ParseError as e:
            raise VerificationError(f"Malformed XML in word/_rels/document.xml.rels: {e}")

        rels_map: Dict[str, Dict[str, str]] = {}
        for rel in rels_root.findall("pkg_rels:Relationship", NS):
            rid = rel.attrib.get("Id", "")
            target = rel.attrib.get("Target", "")
            rtype = rel.attrib.get("Type", "")
            target_mode = rel.attrib.get("TargetMode", "")

            # Strict prohibition of external relationships
            if target_mode.lower() == "external":
                raise VerificationError(
                    f"External relationship detected for rel {rid} (Target={target}). "
                    "All targets must be strictly internal."
                )

            rels_map[rid] = {"Target": target, "Type": rtype}

        # 5. Media parts presence and non-zero bytes
        image_rels = {
            rid: rinfo["Target"]
            for rid, rinfo in rels_map.items()
            if "image" in rinfo.get("Type", "")
        }

        media_files: Dict[str, bytes] = {}
        for rid, target in image_rels.items():
            # Target is usually "media/image.png" relative to word/
            norm_target = target if target.startswith("word/") else f"word/{target}"
            if norm_target not in namelist:
                raise VerificationError(f"Media relationship {rid} points to missing zip entry: {norm_target}")
            data = zf.read(norm_target)
            if len(data) == 0:
                raise VerificationError(f"Media entry {norm_target} is empty (0 bytes)")
            media_files[rid] = data

        # 6. Styles verification in word/styles.xml
        try:
            styles_root = ET.fromstring(zf.read("word/styles.xml"))
        except ET.ParseError as e:
            raise VerificationError(f"Malformed XML in word/styles.xml: {e}")

        # Check font enforcement: Times New Roman must be specified, and no prohibited fonts
        font_elems = styles_root.findall(".//w:rFonts", NS)
        if not font_elems:
            raise VerificationError("No w:rFonts specification found in word/styles.xml")

        for fe in font_elems:
            for attr in ("w:ascii", "w:hAnsi", "w:cs"):
                val = fe.attrib.get(f"{{{NS['w']}}}{attr.split(':')[-1]}")
                if val and val != "Times New Roman":
                    raise VerificationError(f"Non-compliant font '{val}' found. Expected 'Times New Roman'.")

        # Caption style verification
        caption_style = None
        for st in styles_root.findall("w:style", NS):
            sid = st.attrib.get(f"{{{NS['w']}}}styleId", "")
            if sid.lower() == "caption":
                caption_style = st
                break

        if caption_style is None:
            raise VerificationError("Missing 'Caption' paragraph style in word/styles.xml")

        # Check caption font size is 11pt (sz = 22)
        caption_sz = caption_style.find(".//w:sz", NS)
        if caption_sz is not None:
            sz_val = caption_sz.attrib.get(f"{{{NS['w']}}}val")
            if sz_val != "22":
                raise VerificationError(f"Caption style font size must be 22 half-points (11pt), got '{sz_val}'")

        # 7. Document structure and page geometry in word/document.xml
        try:
            doc_root = ET.fromstring(zf.read("word/document.xml"))
        except ET.ParseError as e:
            raise VerificationError(f"Malformed XML in word/document.xml: {e}")

        # Page geometry: A4 portrait (11906 x 16838 twips) & Academic Margins
        sect_prs = doc_root.findall(".//w:sectPr", NS)
        if not sect_prs:
            raise VerificationError("Missing w:sectPr section properties in word/document.xml")

        for sect in sect_prs:
            pg_sz = sect.find("w:pgSz", NS)
            if pg_sz is not None:
                w_str = pg_sz.attrib.get(f"{{{NS['w']}}}w")
                h_str = pg_sz.attrib.get(f"{{{NS['w']}}}h")
                if w_str and h_str:
                    w_val = int(w_str)
                    h_val = int(h_str)
                    if not (11890 <= w_val <= 11920 and 16820 <= h_val <= 16850):
                        raise VerificationError(f"Invalid page geometry {w_val}x{h_val} twips. Expected A4 portrait.")

            pg_mar = sect.find("w:pgMar", NS)
            if pg_mar is not None:
                top_m = int(pg_mar.attrib.get(f"{{{NS['w']}}}top", 0))
                left_m = int(pg_mar.attrib.get(f"{{{NS['w']}}}left", 0))
                bottom_m = int(pg_mar.attrib.get(f"{{{NS['w']}}}bottom", 0))
                right_m = int(pg_mar.attrib.get(f"{{{NS['w']}}}right", 0))

                if abs(top_m - 2268) > 20 or abs(left_m - 2268) > 20:
                    raise VerificationError(
                        f"Top/Left margin ({top_m}/{left_m} twips) must be ~2268 twips (4cm)."
                    )
                if abs(bottom_m - 1701) > 20 or abs(right_m - 1701) > 20:
                    raise VerificationError(
                        f"Bottom/Right margin ({bottom_m}/{right_m} twips) must be ~1701 twips (3cm)."
                    )

        # 8. Drawing elements and aspect ratio check
        drawings = doc_root.findall(".//w:drawing", NS)
        if not drawings:
            raise VerificationError("No drawings found in word/document.xml")

        for d_idx, drawing in enumerate(drawings):
            extent = drawing.find(".//wp:extent", NS)
            if extent is None:
                raise VerificationError(f"Drawing #{d_idx} missing wp:extent")

            cx = int(extent.attrib.get("cx", 0))
            cy = int(extent.attrib.get("cy", 0))
            if cx <= 0 or cy <= 0:
                raise VerificationError(f"Invalid drawing extent dimensions cx={cx}, cy={cy}")

            if cx > 5040000:
                raise VerificationError(f"Drawing cx={cx} exceeds maximum usable width (5040000 EMU)")

            blip = drawing.find(".//a:blip", NS)
            if blip is None:
                raise VerificationError(f"Drawing #{d_idx} missing a:blip element")

            r_embed = blip.attrib.get(f"{{{NS['r']}}}embed")
            if not r_embed or r_embed not in image_rels:
                raise VerificationError(f"Drawing references non-existent image relationship ID: {r_embed}")

            # Verify aspect ratio matches the embedded PNG IHDR
            img_bytes = media_files[r_embed]
            png_w, png_h = parse_png_dimensions(img_bytes, r_embed)
            expected_ar = png_w / png_h
            drawing_ar = cx / cy
            # Check ratio tolerance within 2%
            if abs(drawing_ar - expected_ar) / expected_ar > 0.02:
                raise VerificationError(
                    f"Drawing extent aspect ratio mismatch for {r_embed}: "
                    f"drawing={drawing_ar:.4f}, png={expected_ar:.4f}"
                )

        # 9. Captions verification
        caption_paragraphs = []
        for p in doc_root.findall(".//w:p", NS):
            p_style = p.find(".//w:pStyle", NS)
            if p_style is not None:
                sval = p_style.attrib.get(f"{{{NS['w']}}}val", "")
                if sval.lower() == "caption":
                    text = get_paragraph_text(p).strip()
                    caption_paragraphs.append((p, text))

        if not caption_paragraphs:
            raise VerificationError("No Caption paragraphs found in word/document.xml")

        # Verify captions are sequentially numbered 1..N
        for i, (_, ctext) in enumerate(caption_paragraphs, start=1):
            expected_prefix = f"Gambar G.{i}."
            if not ctext.startswith(expected_prefix):
                raise VerificationError(
                    f"Caption #{i} does not match expected prefix '{expected_prefix}': '{ctext}'"
                )

        num_screens = len(caption_paragraphs)
        if len(drawings) != num_screens:
            raise VerificationError(
                f"Mismatch between drawing count ({len(drawings)}) and caption count ({num_screens})"
            )

        # Document full text for keyword scanning
        all_doc_text = "".join(doc_root.itertext())

        # 10. Manifest consistency checks
        manifest = None
        if manifest_path:
            mp = Path(manifest_path).resolve()
            if not mp.exists():
                raise VerificationError(f"Referenced manifest file does not exist: {mp}")
            manifest = json.loads(mp.read_text(encoding="utf-8"))

        ai_screen_count = 0
        existing_screen_count = 0

        if manifest:
            screens = manifest.get("screens", [])
            if len(screens) != num_screens:
                raise VerificationError(
                    f"Document caption count ({num_screens}) does not match manifest screens count ({len(screens)})"
                )

            png_dir = mp.parent / "png"

            for s in screens:
                sid = s.get("id", "")
                stitle = s.get("title", "")
                sactor = s.get("actor", "")
                dkind = s.get("design_kind", "")
                sstatus = s.get("source_status", "")
                fnum = s.get("figure_number", 0)
                fn = s.get("filename", "")

                if sid not in all_doc_text:
                    raise VerificationError(f"Screen ID '{sid}' not found in document text")
                if sactor not in all_doc_text:
                    raise VerificationError(f"Actor '{sactor}' for screen {sid} not found in document text")

                if dkind == "ai_proposal":
                    ai_screen_count += 1
                else:
                    existing_screen_count += 1

                # Check byte match against source PNG if available
                src_png_path = png_dir / fn
                if src_png_path.exists():
                    src_bytes = src_png_path.read_bytes()
                    # Find matching image in media_files
                    matching_media = any(src_bytes == mbytes for mbytes in media_files.values())
                    if not matching_media:
                        raise VerificationError(
                            f"Embedded media bytes do not match source PNG file for screen {sid} ({fn})"
                        )

            # Check literal AI banner presence
            ai_literal = "USULAN \u2014 BELUM DIIMPLEMENTASIKAN"
            ai_occurrences = all_doc_text.count(ai_literal)
            # Must appear in frontmatter legend + on every AI proposal screen
            if ai_screen_count > 0:
                expected_min = ai_screen_count + 1
                if ai_occurrences < expected_min:
                    raise VerificationError(
                        f"Literal '{ai_literal}' found {ai_occurrences} times; "
                        f"expected at least {expected_min} (1 legend + {ai_screen_count} AI screens)."
                    )

        # 11. Final production mode checks
        if final_mode:
            EXPECTED_FINAL_SCREENS = 71
            EXPECTED_FINAL_GROUPS = 17
            EXPECTED_FINAL_FEATURES = 64
            EXPECTED_FINAL_AI = 13
            EXPECTED_FINAL_EXISTING = 58

            if num_screens != EXPECTED_FINAL_SCREENS:
                raise VerificationError(
                    f"Final mode expects {EXPECTED_FINAL_SCREENS} screens, but found {num_screens}."
                )

            if manifest:
                m_groups = len(manifest.get("groups", []))
                m_feats = len(manifest.get("inventory_features", []))
                if m_groups != EXPECTED_FINAL_GROUPS:
                    raise VerificationError(
                        f"Final mode expects {EXPECTED_FINAL_GROUPS} groups, but manifest has {m_groups}."
                    )
                if m_feats != EXPECTED_FINAL_FEATURES:
                    raise VerificationError(
                        f"Final mode expects {EXPECTED_FINAL_FEATURES} features, but manifest has {m_feats}."
                    )
                if ai_screen_count != EXPECTED_FINAL_AI:
                    raise VerificationError(
                        f"Final mode expects {EXPECTED_FINAL_AI} AI screens, but found {ai_screen_count}."
                    )
                if existing_screen_count != EXPECTED_FINAL_EXISTING:
                    raise VerificationError(
                        f"Final mode expects {EXPECTED_FINAL_EXISTING} existing screens, but found {existing_screen_count}."
                    )

        return {
            "valid": True,
            "docx_path": str(docx_p),
            "screen_count": num_screens,
            "drawing_count": len(drawings),
            "media_count": len(media_files),
            "ai_count": ai_screen_count,
            "existing_count": existing_screen_count,
            "media_files": list(image_rels.values())
        }


def main() -> None:
    """CLI entrypoint for DOCX verifier."""
    parser = argparse.ArgumentParser(description="Verify Lampiran G DOCX artifact.")
    parser.add_argument("docx", nargs="?", default=None, help="Path to DOCX file")
    parser.add_argument("--manifest", "-m", default=None, help="Path to manifest JSON")
    parser.add_argument("--final", action="store_true", help="Enforce final 71-screen production constraints")

    args = parser.parse_args()
    artifact_dir = Path(__file__).resolve().parent

    target_docx = args.docx or str(artifact_dir / "LAMPIRAN_G_DESAIN_ANTARMUKA_PENGGUNA.docx")
    target_manifest = args.manifest or str(artifact_dir / "manifest.json")

    print(f"Verifying DOCX: {target_docx}")
    if target_manifest:
        print(f"Against manifest: {target_manifest}")
    if args.final:
        print("Final mode: ENFORCED (71 screens, 17 groups, 64 features, 13 AI)")

    try:
        report = verify_docx(target_docx, manifest_path=target_manifest, final_mode=args.final)
        print("\n=== VERIFICATION SUCCESSFUL ===")
        print(f"Screens verified : {report['screen_count']}")
        print(f"Drawings verified: {report['drawing_count']}")
        print(f"Media embedded   : {report['media_count']}")
        print(f"AI proposals     : {report['ai_count']}")
        print(f"Existing screens : {report['existing_count']}")
        print("All structural, margin, typography, relationship, and status checks PASSED.")
        sys.exit(0)
    except VerificationError as e:
        print(f"\n=== VERIFICATION FAILED ===\nError: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
