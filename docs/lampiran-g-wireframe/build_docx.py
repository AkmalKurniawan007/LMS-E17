#!/usr/bin/env python3
"""Lampiran G DOCX Builder.

Constructs an academic-standard DOCX document from a wireframe manifest
and referenced grayscale PNG wireframe images using pure Python standard library.
"""

import json
import os
import re
import struct
import sys
import xml.sax.saxutils as saxutils
import zipfile
from pathlib import Path
from typing import Any, Dict, List, Tuple


# Dimensions & Formatting Constants
TWIP_A4_WIDTH = 11906   # 210mm in twips
TWIP_A4_HEIGHT = 16838  # 297mm in twips
TWIP_MARGIN_TOP = 2268  # 4cm in twips
TWIP_MARGIN_LEFT = 2268 # 4cm in twips
TWIP_MARGIN_BOTTOM = 1701 # 3cm in twips
TWIP_MARGIN_RIGHT = 1701  # 3cm in twips

# EMU constants (1 twip = 635 EMU)
# Usable width: 11906 - (2268 + 1701) = 7937 twips = 5,039,995 EMU ≈ 5,040,000 EMU
MAX_IMAGE_WIDTH_EMU = 5040000
MAX_IMAGE_HEIGHT_EMU = 4500000

FONT_NAME = "Times New Roman"
BODY_FONT_SIZE_PT = 12       # 24 half-points
CAPTION_FONT_SIZE_PT = 11    # 22 half-points
TITLE_FONT_SIZE_PT = 16      # 32 half-points
HEADING_FONT_SIZE_PT = 14    # 28 half-points
SUBHEADING_FONT_SIZE_PT = 12 # 24 half-points


def escape_xml(text: Any) -> str:
    """Escape XML special characters and remove invalid XML 1.0 control codes."""
    if text is None:
        return ""
    s = str(text)
    # XML 1.0 valid chars: #x9 | #xA | #xD | [#x20-#xD7FF] | [#xE000-#xFFFD]
    s = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", s)
    return saxutils.escape(s, entities={'"': "&quot;", "'": "&apos;"})


def read_png_dimensions(data: bytes, filename: str = "PNG") -> Tuple[int, int]:
    """Parse width and height from PNG IHDR chunk."""
    if len(data) < 24 or data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"Invalid PNG signature in {filename}")
    if data[12:16] != b"IHDR":
        raise ValueError(f"Missing IHDR chunk in {filename}")
    width, height = struct.unpack(">II", data[16:24])
    if width <= 0 or height <= 0:
        raise ValueError(f"Invalid dimensions {width}x{height} in {filename}")
    return width, height


def calculate_image_emu(width_px: int, height_px: int) -> Tuple[int, int]:
    """Scale image to fit within page constraints while preserving exact aspect ratio."""
    ar = width_px / height_px
    target_w = MAX_IMAGE_WIDTH_EMU
    target_h = int(round(MAX_IMAGE_WIDTH_EMU / ar))
    if target_h > MAX_IMAGE_HEIGHT_EMU:
        target_h = MAX_IMAGE_HEIGHT_EMU
        target_w = int(round(MAX_IMAGE_HEIGHT_EMU * ar))
    return target_w, target_h


def validate_safe_filename(filename: str) -> None:
    """Validate that filename is a safe local basename with .png extension."""
    if not filename or not isinstance(filename, str):
        raise ValueError("Filename must be a non-empty string")
    if os.path.basename(filename) != filename or "/" in filename or "\\" in filename:
        raise ValueError(f"Filename must be a bare basename without path separators: {filename}")
    if filename.startswith(".") or ".." in filename:
        raise ValueError(f"Filename contains illegal traversal characters: {filename}")
    if not filename.lower().endswith(".png"):
        raise ValueError(f"Filename must have .png extension: {filename}")


def validate_manifest(manifest: Dict[str, Any]) -> None:
    """Validate top-level manifest structure and screen uniqueness."""
    required_keys = ["schema_version", "metadata", "groups", "inventory_features", "screens"]
    for k in required_keys:
        if k not in manifest:
            raise ValueError(f"Manifest missing required top-level key: {k}")

    screens = manifest.get("screens", [])
    if not isinstance(screens, list) or len(screens) == 0:
        raise ValueError("Manifest must contain at least one screen")

    seen_ids = set()
    seen_fig_nums = set()
    seen_filenames = set()

    for i, s in enumerate(screens):
        sid = s.get("id")
        fnum = s.get("figure_number")
        fn = s.get("filename")

        if not sid:
            raise ValueError(f"Screen at index {i} missing 'id'")
        if sid in seen_ids:
            raise ValueError(f"Duplicate screen id: {sid}")
        seen_ids.add(sid)

        if fnum is None or not isinstance(fnum, int) or fnum <= 0:
            raise ValueError(f"Screen {sid} has invalid figure_number: {fnum}")
        if fnum in seen_fig_nums:
            raise ValueError(f"Duplicate figure_number: {fnum}")
        seen_fig_nums.add(fnum)

        validate_safe_filename(fn)
        if fn in seen_filenames:
            raise ValueError(f"Duplicate filename: {fn}")
        seen_filenames.add(fn)


def build_content_types_xml(num_screens: int) -> str:
    """Generate [Content_Types].xml package part."""
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n'
        '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n'
        '  <Default Extension="xml" ContentType="application/xml"/>\n'
        '  <Default Extension="png" ContentType="image/png"/>\n'
        '  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>\n'
        '  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>\n'
        '</Types>'
    )


def build_package_rels_xml() -> str:
    """Generate root _rels/.rels package part."""
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
        '  <Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="word/document.xml"/>\n'
        '</Relationships>'
    )


def build_document_rels_xml(screens: List[Dict[str, Any]]) -> str:
    """Generate word/_rels/document.xml.rels with internal image targets."""
    lines = [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
        '  <Relationship Id="rIdStyles" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" '
        'Target="styles.xml"/>'
    ]
    for idx, screen in enumerate(screens, start=1):
        rel_id = f"rIdImg{idx}"
        target = f"media/{screen['filename']}"
        lines.append(
            f'  <Relationship Id="{rel_id}" '
            f'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" '
            f'Target="{target}"/>'
        )
    lines.append('</Relationships>')
    return "\n".join(lines)


def build_styles_xml() -> str:
    """Generate word/styles.xml with Times New Roman defaults and Caption style."""
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">\n'
        '  <w:docDefaults>\n'
        '    <w:rPrDefault>\n'
        '      <w:rPr>\n'
        f'        <w:rFonts w:ascii="{FONT_NAME}" w:hAnsi="{FONT_NAME}" w:cs="{FONT_NAME}"/>\n'
        f'        <w:sz w:val="{BODY_FONT_SIZE_PT * 2}"/>\n'
        f'        <w:szCs w:val="{BODY_FONT_SIZE_PT * 2}"/>\n'
        '        <w:lang w:val="id-ID"/>\n'
        '      </w:rPr>\n'
        '    </w:rPrDefault>\n'
        '  </w:docDefaults>\n'
        '  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">\n'
        '    <w:name w:val="Normal"/>\n'
        '    <w:qFormat/>\n'
        '    <w:rPr>\n'
        f'      <w:rFonts w:ascii="{FONT_NAME}" w:hAnsi="{FONT_NAME}" w:cs="{FONT_NAME}"/>\n'
        f'      <w:sz w:val="{BODY_FONT_SIZE_PT * 2}"/>\n'
        f'      <w:szCs w:val="{BODY_FONT_SIZE_PT * 2}"/>\n'
        '    </w:rPr>\n'
        '  </w:style>\n'
        '  <w:style w:type="paragraph" w:styleId="Heading1">\n'
        '    <w:name w:val="heading 1"/>\n'
        '    <w:basedOn w:val="Normal"/>\n'
        '    <w:qFormat/>\n'
        '    <w:pPr>\n'
        '      <w:keepNext/>\n'
        '      <w:spacing w:before="240" w:after="120"/>\n'
        '    </w:pPr>\n'
        '    <w:rPr>\n'
        f'      <w:rFonts w:ascii="{FONT_NAME}" w:hAnsi="{FONT_NAME}" w:cs="{FONT_NAME}"/>\n'
        '      <w:b/>\n'
        f'      <w:sz w:val="{TITLE_FONT_SIZE_PT * 2}"/>\n'
        f'      <w:szCs w:val="{TITLE_FONT_SIZE_PT * 2}"/>\n'
        '    </w:rPr>\n'
        '  </w:style>\n'
        '  <w:style w:type="paragraph" w:styleId="Heading2">\n'
        '    <w:name w:val="heading 2"/>\n'
        '    <w:basedOn w:val="Normal"/>\n'
        '    <w:qFormat/>\n'
        '    <w:pPr>\n'
        '      <w:keepNext/>\n'
        '      <w:spacing w:before="180" w:after="80"/>\n'
        '    </w:pPr>\n'
        '    <w:rPr>\n'
        f'      <w:rFonts w:ascii="{FONT_NAME}" w:hAnsi="{FONT_NAME}" w:cs="{FONT_NAME}"/>\n'
        '      <w:b/>\n'
        f'      <w:sz w:val="{HEADING_FONT_SIZE_PT * 2}"/>\n'
        f'      <w:szCs w:val="{HEADING_FONT_SIZE_PT * 2}"/>\n'
        '    </w:rPr>\n'
        '  </w:style>\n'
        '  <w:style w:type="paragraph" w:styleId="Caption">\n'
        '    <w:name w:val="caption"/>\n'
        '    <w:basedOn w:val="Normal"/>\n'
        '    <w:qFormat/>\n'
        '    <w:pPr>\n'
        '      <w:keepNext/>\n'
        '      <w:jc w:val="center"/>\n'
        '      <w:spacing w:before="80" w:after="140"/>\n'
        '    </w:pPr>\n'
        '    <w:rPr>\n'
        f'      <w:rFonts w:ascii="{FONT_NAME}" w:hAnsi="{FONT_NAME}" w:cs="{FONT_NAME}"/>\n'
        '      <w:b/>\n'
        '      <w:i/>\n'
        f'      <w:sz w:val="{CAPTION_FONT_SIZE_PT * 2}"/>\n'
        f'      <w:szCs w:val="{CAPTION_FONT_SIZE_PT * 2}"/>\n'
        '    </w:rPr>\n'
        '  </w:style>\n'
        '</w:styles>'
    )


def p_run(text: str, bold: bool = False, italic: bool = False, sz_pt: int = BODY_FONT_SIZE_PT,
          align: str = None, keep_next: bool = False, space_after: int = 80) -> str:
    """Generate a single paragraph with text."""
    p_pr = []
    if align:
        p_pr.append(f'<w:jc w:val="{align}"/>')
    if keep_next:
        p_pr.append('<w:keepNext/>')
    if space_after != 0:
        p_pr.append(f'<w:spacing w:after="{space_after}"/>')

    p_pr_xml = f"<w:pPr>{''.join(p_pr)}</w:pPr>" if p_pr else ""

    r_pr = []
    if bold:
        r_pr.append('<w:b/>')
    if italic:
        r_pr.append('<w:i/>')
    if sz_pt != BODY_FONT_SIZE_PT:
        r_pr.append(f'<w:sz w:val="{sz_pt * 2}"/><w:szCs w:val="{sz_pt * 2}"/>')

    r_pr_xml = f"<w:rPr>{''.join(r_pr)}</w:rPr>" if r_pr else ""
    return f"<w:p>{p_pr_xml}<w:r>{r_pr_xml}<w:t xml:space=\"preserve\">{escape_xml(text)}</w:t></w:r></w:p>"


def p_heading(text: str, level: int = 1, align: str = "left") -> str:
    """Generate heading paragraph."""
    style_id = f"Heading{level}"
    align_xml = f'<w:jc w:val="{align}"/>' if align else ""
    return (
        f'<w:p><w:pPr><w:pStyle w:val="{style_id}"/>{align_xml}<w:keepNext/></w:pPr>'
        f'<w:r><w:t>{escape_xml(text)}</w:t></w:r></w:p>'
    )


def p_page_break() -> str:
    """Generate explicit page break paragraph."""
    return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'


def p_drawing(rel_id: str, doc_id: int, image_name: str, cx: int, cy: int) -> str:
    """Generate inline DrawingML image paragraph."""
    esc_name = escape_xml(image_name)
    return (
        '<w:p>\n'
        '  <w:pPr>\n'
        '    <w:jc w:val="center"/>\n'
        '    <w:keepNext/>\n'
        '    <w:spacing w:before="60" w:after="60"/>\n'
        '  </w:pPr>\n'
        '  <w:r>\n'
        '    <w:drawing>\n'
        '      <wp:inline distT="0" distB="0" distL="0" distR="0">\n'
        f'        <wp:extent cx="{cx}" cy="{cy}"/>\n'
        '        <wp:effectExtent l="0" t="0" r="0" b="0"/>\n'
        f'        <wp:docPr id="{doc_id}" name="{esc_name}"/>\n'
        '        <wp:cNvGraphicFramePr>\n'
        '          <a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/>\n'
        '        </wp:cNvGraphicFramePr>\n'
        '        <a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">\n'
        '          <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">\n'
        '            <pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">\n'
        '              <pic:nvPicPr>\n'
        f'                <pic:cNvPr id="{doc_id}" name="{esc_name}"/>\n'
        '                <pic:cNvPicPr/>\n'
        '              </pic:nvPicPr>\n'
        '              <pic:blipFill>\n'
        f'                <a:blip r:embed="{rel_id}"/>\n'
        '                <a:stretch>\n'
        '                  <a:fillRect/>\n'
        '                </a:stretch>\n'
        '              </pic:blipFill>\n'
        '              <pic:spPr>\n'
        '                <a:xfrm>\n'
        '                  <a:off x="0" y="0"/>\n'
        f'                  <a:ext cx="{cx}" cy="{cy}"/>\n'
        '                </a:xfrm>\n'
        '                <a:prstGeom prst="rect">\n'
        '                  <a:avLst/>\n'
        '                </a:prstGeom>\n'
        '              </pic:spPr>\n'
        '            </pic:pic>\n'
        '          </a:graphicData>\n'
        '        </a:graphic>\n'
        '      </wp:inline>\n'
        '    </w:drawing>\n'
        '  </w:r>\n'
        '</w:p>'
    )


def p_caption(figure_number: int, title: str) -> str:
    """Generate standard figure caption paragraph."""
    caption_text = f"Gambar G.{figure_number}. {title}"
    return (
        '<w:p>\n'
        '  <w:pPr>\n'
        '    <w:pStyle w:val="Caption"/>\n'
        '    <w:jc w:val="center"/>\n'
        '    <w:keepNext/>\n'
        '    <w:spacing w:before="60" w:after="140"/>\n'
        '  </w:pPr>\n'
        '  <w:r>\n'
        '    <w:rPr>\n'
        f'      <w:sz w:val="{CAPTION_FONT_SIZE_PT * 2}"/>\n'
        f'      <w:szCs w:val="{CAPTION_FONT_SIZE_PT * 2}"/>\n'
        '      <w:b/>\n'
        '      <w:i/>\n'
        '    </w:rPr>\n'
        f'    <w:t xml:space="preserve">{escape_xml(caption_text)}</w:t>\n'
        '  </w:r>\n'
        '</w:p>'
    )


def p_metadata_row(label: str, value: str, is_highlight: bool = False) -> str:
    """Format a metadata key-value row."""
    label_esc = escape_xml(label)
    val_esc = escape_xml(value)
    highlight_xml = '<w:color w:val="C00000"/><w:b/>' if is_highlight else ""
    return (
        '<w:p><w:pPr><w:spacing w:after="40"/></w:pPr>'
        f'<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">{label_esc}: </w:t></w:r>'
        f'<w:r><w:rPr>{highlight_xml}</w:rPr><w:t xml:space="preserve">{val_esc}</w:t></w:r>'
        '</w:p>'
    )


def build_traceability_table(inventory_features: List[Dict[str, Any]], screens: List[Dict[str, Any]]) -> str:
    """Build compact traceability matrix table mapping features to screen IDs."""
    # Build map from feature_id -> list of screen_ids
    feat_map: Dict[str, List[str]] = {}
    for s in screens:
        sid = s.get("id", "")
        fids = s.get("feature_ids", [])
        for fid in fids:
            feat_map.setdefault(fid, []).append(sid)

    rows = []
    # Header row
    rows.append(
        '  <w:tr>\n'
        '    <w:trPr><w:tblHeader/></w:trPr>\n'
        '    <w:tc><w:tcPr><w:tcW w:w="1400" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="EEEEEE"/></w:tcPr>'
        '      <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>ID Fitur</w:t></w:r></w:p></w:tc>\n'
        '    <w:tc><w:tcPr><w:tcW w:w="4200" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="EEEEEE"/></w:tcPr>'
        '      <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Nama Fitur Inventaris</w:t></w:r></w:p></w:tc>\n'
        '    <w:tc><w:tcPr><w:tcW w:w="2337" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="EEEEEE"/></w:tcPr>'
        '      <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Wireframe Mewakili</w:t></w:r></w:p></w:tc>\n'
        '  </w:tr>'
    )

    for feat in inventory_features:
        fid = feat.get("id", "")
        fname = feat.get("name", "")
        mapped_screens = feat_map.get(fid, [])
        screens_str = ", ".join(mapped_screens) if mapped_screens else "—"

        rows.append(
            '  <w:tr>\n'
            f'    <w:tc><w:tcPr><w:tcW w:w="1400" w:type="dxa"/></w:tcPr>'
            f'<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="20"/></w:pPr><w:r><w:t>{escape_xml(fid)}</w:t></w:r></w:p></w:tc>\n'
            f'    <w:tc><w:tcPr><w:tcW w:w="4200" w:type="dxa"/></w:tcPr>'
            f'<w:p><w:pPr><w:spacing w:after="20"/></w:pPr><w:r><w:t>{escape_xml(fname)}</w:t></w:r></w:p></w:tc>\n'
            f'    <w:tc><w:tcPr><w:tcW w:w="2337" w:type="dxa"/></w:tcPr>'
            f'<w:p><w:pPr><w:spacing w:after="20"/></w:pPr><w:r><w:t>{escape_xml(screens_str)}</w:t></w:r></w:p></w:tc>\n'
            '  </w:tr>'
        )

    table_xml = (
        '<w:tbl>\n'
        '  <w:tblPr>\n'
        '    <w:tblW w:w="7937" w:type="dxa"/>\n'
        '    <w:tblBorders>\n'
        '      <w:top w:val="single" w:sz="6" w:space="0" w:color="999999"/>\n'
        '      <w:left w:val="none"/>\n'
        '      <w:bottom w:val="single" w:sz="6" w:space="0" w:color="999999"/>\n'
        '      <w:right w:val="none"/>\n'
        '      <w:insideH w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>\n'
        '      <w:insideV w:val="none"/>\n'
        '    </w:tblBorders>\n'
        '  </w:tblPr>\n'
        + "\n".join(rows) +
        '\n</w:tbl>'
    )
    return table_xml


def build_source_appendix(screens: List[Dict[str, Any]]) -> str:
    """Build compact reference appendix table mapping each screen to sources."""
    rows = []
    # Header row
    rows.append(
        '  <w:tr>\n'
        '    <w:trPr><w:tblHeader/></w:trPr>\n'
        '    <w:tc><w:tcPr><w:tcW w:w="1200" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="EEEEEE"/></w:tcPr>'
        '      <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>ID Layar</w:t></w:r></w:p></w:tc>\n'
        '    <w:tc><w:tcPr><w:tcW w:w="1000" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="EEEEEE"/></w:tcPr>'
        '      <w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Gambar</w:t></w:r></w:p></w:tc>\n'
        '    <w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="EEEEEE"/></w:tcPr>'
        '      <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Judul Wireframe</w:t></w:r></w:p></w:tc>\n'
        '    <w:tc><w:tcPr><w:tcW w:w="3337" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="EEEEEE"/></w:tcPr>'
        '      <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Rujukan Berkas Source / Route</w:t></w:r></w:p></w:tc>\n'
        '  </w:tr>'
    )

    for s in screens:
        sid = s.get("id", "")
        fnum = s.get("figure_number", 0)
        title = s.get("title", "")
        sources = s.get("sources", [])
        src_strs = []
        for src in sources:
            p = src.get("path", "")
            sl = src.get("start_line")
            el = src.get("end_line")
            if sl is not None and el is not None:
                src_strs.append(f"{p}:{sl}-{el}")
            elif sl is not None:
                src_strs.append(f"{p}:{sl}")
            else:
                src_strs.append(p)
        src_text = "\n".join(src_strs) if src_strs else "—"

        rows.append(
            '  <w:tr>\n'
            f'    <w:tc><w:tcPr><w:tcW w:w="1200" w:type="dxa"/></w:tcPr>'
            f'<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="20"/></w:pPr><w:r><w:t>{escape_xml(sid)}</w:t></w:r></w:p></w:tc>\n'
            f'    <w:tc><w:tcPr><w:tcW w:w="1000" w:type="dxa"/></w:tcPr>'
            f'<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:after="20"/></w:pPr><w:r><w:t>G.{fnum}</w:t></w:r></w:p></w:tc>\n'
            f'    <w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/></w:tcPr>'
            f'<w:p><w:pPr><w:spacing w:after="20"/></w:pPr><w:r><w:t>{escape_xml(title)}</w:t></w:r></w:p></w:tc>\n'
            f'    <w:tc><w:tcPr><w:tcW w:w="3337" w:type="dxa"/></w:tcPr>'
            f'<w:p><w:pPr><w:spacing w:after="20"/></w:pPr><w:r><w:t>{escape_xml(src_text)}</w:t></w:r></w:p></w:tc>\n'
            '  </w:tr>'
        )

    return (
        '<w:tbl>\n'
        '  <w:tblPr>\n'
        '    <w:tblW w:w="7937" w:type="dxa"/>\n'
        '    <w:tblBorders>\n'
        '      <w:top w:val="single" w:sz="6" w:space="0" w:color="999999"/>\n'
        '      <w:left w:val="none"/>\n'
        '      <w:bottom w:val="single" w:sz="6" w:space="0" w:color="999999"/>\n'
        '      <w:right w:val="none"/>\n'
        '      <w:insideH w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>\n'
        '      <w:insideV w:val="none"/>\n'
        '    </w:tblBorders>\n'
        '  </w:tblPr>\n'
        + "\n".join(rows) +
        '\n</w:tbl>'
    )


def build_document_xml(manifest: Dict[str, Any], screen_dimensions: Dict[str, Tuple[int, int]]) -> str:
    """Construct complete word/document.xml content."""
    meta = manifest.get("metadata", {})
    doc_title = meta.get("title", "Lampiran G — Desain Antarmuka Pengguna LMS E17 Course")
    groups = manifest.get("groups", [])
    group_map = {g["id"]: g.get("title", "") for g in groups}
    features = manifest.get("inventory_features", [])
    screens = manifest.get("screens", [])

    body_parts = []

    # --- FRONTMATTER ---
    # Title
    body_parts.append(p_heading(doc_title, level=1, align="center"))
    body_parts.append(p_run("Rancangan Antarmuka Pengguna Berbasis Alur Sistem dan Modul Proyek", italic=True, align="center", space_after=180))

    # Indonesian Introduction & Legend
    body_parts.append(p_heading("1. Pengantar dan Legenda Batasan Perancangan", level=2))
    body_parts.append(p_run(
        "Lampiran ini memuat dokumentasi antarmuka pengguna LMS E17 Course menggunakan pendekatan hibrid: "
        "menyajikan tangkapan layar (screenshot) antarmuka aplikasi berjalan (UI/UX) untuk modul yang telah "
        "selesai diimplementasikan pada proyek, serta rancangan wireframe teks dan kontrol untuk fitur yang "
        "berstatus usulan penelitian Tugas Akhir (khususnya Asisten Pembelajaran dan Asisten Administrasi berbasis RAG) "
        "maupun tampilan mock yang belum terhubung ke backend. Seluruh data pada tampilan berupa teks dan nilai placeholder "
        "seperti [Nama Peserta], [Judul Kelas], atau [Nominal], tanpa menggunakan data identitas nyata, tanda tangan, "
        "maupun nomor rekening asli."
    ))
    body_parts.append(p_run(
        "Untuk memelihara kejujuran teknis, status perancangan disajikan dalam dua tingkat yang tegas:"
    ))
    body_parts.append(p_run(
        "1. Jenis Rancangan: 'Mengacu fitur existing' untuk alur yang telah dipetakan pada repositori kode "
        "sumber aplikasi; atau 'Usulan AI/alur baru' untuk alur asisten cerdas yang dirancang pada proposal.",
        bold=True
    ))
    body_parts.append(p_run(
        "2. Kondisi Source: Mengelompokkan kesiapan source ke dalam empat kategori: 'Source tersedia; runtime belum diverifikasi', "
        "'Sebagian terhubung', 'UI/contoh', atau 'SOURCE-only dengan external gates'. "
        "Ketersediaan berkas kode sumber tidak menyatakan bahwa fungsi runtime telah lulus pengujian menyeluruh."
    ))
    body_parts.append(p_run(
        "PERHATIAN KHUSUS USULAN ASISTEN CERDAS: Seluruh layar pada kelompok Asisten Pembelajaran dan "
        "Asisten Administrasi membawa label literal USULAN — BELUM DIIMPLEMENTASIKAN. Tidak ada klaim bahwa "
        "model bahasa, vector database, atau automated reasoning telah terpasang pada backend produksi.",
        bold=True, space_after=140
    ))

    # Daftar Kelompok
    body_parts.append(p_heading("2. Daftar Kelompok Wireframe", level=2))
    body_parts.append(p_run("Daftar kelompok antarmuka pengguna sesuai spesifikasi rancangan:"))
    for g in groups:
        gid = g.get("id", "")
        gtitle = g.get("title", "")
        body_parts.append(p_run(f"• Kelompok {gid}: {gtitle}", space_after=30))

    # Daftar Gambar (Ordered Figure Index)
    # Using Normal paragraph formatting with G.N prefix to avoid confusing the Caption parser
    body_parts.append(p_heading("3. Daftar Gambar Wireframe", level=2))
    body_parts.append(p_run("Daftar indeks gambar yang disajikan dalam lampiran ini:"))
    for s in screens:
        fnum = s.get("figure_number", 0)
        stitle = s.get("title", "")
        sid = s.get("id", "")
        body_parts.append(p_run(f"G.{fnum}. {stitle} (Layar {sid})", space_after=20))

    # Matriks Ketertelusuran (Traceability Matrix)
    body_parts.append(p_heading("4. Matriks Ketertelusuran Fitur vs Layar", level=2))
    body_parts.append(p_run(
        "Tabel berikut memetakan entri inventaris fitur terhadap wireframe yang merepresentasikannya:"
    ))
    body_parts.append(build_traceability_table(features, screens))

    # --- SCREEN PAGES (One screen per page) ---
    for idx, screen in enumerate(screens, start=1):
        body_parts.append(p_page_break())

        sid = screen.get("id", "")
        gid = screen.get("group_id", "")
        gtitle = group_map.get(gid, "")
        stitle = screen.get("title", "")
        fnum = screen.get("figure_number", idx)
        actor = screen.get("actor", "")
        dkind = screen.get("design_kind", "existing_reference")
        sstatus = screen.get("source_status", "")
        desc = screen.get("description", "")
        controls = screen.get("controls", [])
        notes = screen.get("notes", "")
        sources = screen.get("sources", [])
        fn = screen.get("filename", "")

        # Section Heading
        heading_text = f"Kelompok {gid} — Layar {sid}: {stitle}"
        body_parts.append(p_heading(heading_text, level=2))

        # Inline Drawing
        rel_id = f"rIdImg{idx}"
        cx, cy = screen_dimensions[fn]
        body_parts.append(p_drawing(rel_id=rel_id, doc_id=idx + 100, image_name=fn, cx=cx, cy=cy))

        # Caption
        body_parts.append(p_caption(figure_number=fnum, title=stitle))

        # Metadata specifications
        kind_label = "Usulan AI/alur baru" if dkind == "ai_proposal" else "Mengacu fitur existing"
        disp_mode = screen.get("display_mode", "wireframe")
        disp_label = "Tangkapan Layar UI/UX Riil Aplikasi" if disp_mode == "screenshot" else "Rancangan Wireframe Teks & Kontrol"
        body_parts.append(p_metadata_row("Tipe Visual", disp_label))
        body_parts.append(p_metadata_row("Aktor", actor))
        body_parts.append(p_metadata_row("Jenis Rancangan", kind_label))
        body_parts.append(p_metadata_row("Kondisi Source", sstatus))

        # Literal AI Proposal Badge
        if dkind == "ai_proposal" or "usulan" in sstatus.lower():
            body_parts.append(
                '<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="60" w:after="80"/></w:pPr>'
                '<w:r><w:rPr><w:b/><w:color w:val="C00000"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr>'
                '<w:t>*** USULAN \u2014 BELUM DIIMPLEMENTASIKAN ***</w:t></w:r></w:p>'
            )

        body_parts.append(p_metadata_row("Deskripsi", desc))

        if controls:
            ctrl_str = ", ".join(controls) if isinstance(controls, list) else str(controls)
            body_parts.append(p_metadata_row("Kontrol Utama", ctrl_str))

        if notes:
            body_parts.append(p_metadata_row("Catatan Alur & Batasan", notes))

        if sources:
            src_list = []
            for src in sources:
                p = src.get("path", "")
                sl = src.get("start_line")
                el = src.get("end_line")
                if sl is not None and el is not None:
                    src_list.append(f"{p}:{sl}-{el}")
                elif sl is not None:
                    src_list.append(f"{p}:{sl}")
                else:
                    src_list.append(p)
            body_parts.append(p_metadata_row("Rujukan Source / Route", "; ".join(src_list)))

    # --- APPENDIX (Source code citations) ---
    body_parts.append(p_page_break())
    body_parts.append(p_heading("Lampiran Rujukan Source Kode dan Route Lengkap", level=2))
    body_parts.append(p_run(
        "Daftar lengkap rujukan berkas kode sumber dan batasan baris untuk setiap nomor wireframe:"
    ))
    body_parts.append(build_source_appendix(screens))

    # Section Properties (A4 portrait + Academic Margins)
    sect_pr = (
        '  <w:sectPr>\n'
        f'    <w:pgSz w:w="{TWIP_A4_WIDTH}" w:h="{TWIP_A4_HEIGHT}"/>\n'
        f'    <w:pgMar w:top="{TWIP_MARGIN_TOP}" w:right="{TWIP_MARGIN_RIGHT}" '
        f'w:bottom="{TWIP_MARGIN_BOTTOM}" w:left="{TWIP_MARGIN_LEFT}" '
        'w:header="708" w:footer="708" w:gutter="0"/>\n'
        '  </w:sectPr>\n'
    )

    doc_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"\n'
        '            xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"\n'
        '            xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"\n'
        '            xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"\n'
        '            xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">\n'
        '  <w:body>\n'
        + "\n".join(body_parts) + "\n"
        + sect_pr +
        '  </w:body>\n'
        '</w:document>'
    )
    return doc_xml


def build_docx(manifest_path: Any, output_path: Any) -> None:
    """Build DOCX from manifest file and sibling png/ images."""
    manifest_p = Path(manifest_path).resolve()
    output_p = Path(output_path).resolve()

    if not manifest_p.exists():
        raise FileNotFoundError(f"Manifest file not found: {manifest_p}")

    manifest_dir = manifest_p.parent
    png_dir = (manifest_dir / "png").resolve()

    manifest_text = manifest_p.read_text(encoding="utf-8")
    manifest = json.loads(manifest_text)
    validate_manifest(manifest)

    screens = manifest["screens"]
    screen_dimensions: Dict[str, Tuple[int, int]] = {}
    png_data_map: Dict[str, bytes] = {}

    for s in screens:
        fn = s["filename"]
        validate_safe_filename(fn)
        img_path = (png_dir / fn).resolve()

        # Strict containment check against directory traversal
        try:
            img_path.relative_to(png_dir)
        except ValueError:
            raise ValueError(f"Image path escapes PNG directory: {fn}")

        if not img_path.exists():
            raise FileNotFoundError(f"Referenced PNG image not found: {img_path}")

        png_bytes = img_path.read_bytes()
        width, height = read_png_dimensions(png_bytes, fn)
        cx, cy = calculate_image_emu(width, height)
        screen_dimensions[fn] = (cx, cy)
        png_data_map[fn] = png_bytes

    # Generate XML components
    content_types_xml = build_content_types_xml(len(screens))
    package_rels_xml = build_package_rels_xml()
    document_rels_xml = build_document_rels_xml(screens)
    styles_xml = build_styles_xml()
    document_xml = build_document_xml(manifest, screen_dimensions)

    # Ensure parent output directory exists
    output_p.parent.mkdir(parents=True, exist_ok=True)

    # Package into ZIP archive
    with zipfile.ZipFile(output_p, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types_xml)
        zf.writestr("_rels/.rels", package_rels_xml)
        zf.writestr("word/_rels/document.xml.rels", document_rels_xml)
        zf.writestr("word/styles.xml", styles_xml)
        zf.writestr("word/document.xml", document_xml)

        for fn, pbytes in png_data_map.items():
            zf.writestr(f"word/media/{fn}", pbytes)


def main() -> None:
    """CLI entrypoint for DOCX builder."""
    artifact_dir = Path(__file__).resolve().parent
    default_manifest = artifact_dir / "manifest.json"
    default_output = artifact_dir / "LAMPIRAN_G_DESAIN_ANTARMUKA_PENGGUNA.docx"

    manifest_arg = sys.argv[1] if len(sys.argv) > 1 else str(default_manifest)
    output_arg = sys.argv[2] if len(sys.argv) > 2 else str(default_output)

    print(f"Building Lampiran G DOCX from {manifest_arg} to {output_arg}...")
    build_docx(manifest_arg, output_arg)
    print(f"Successfully generated {output_arg}")


if __name__ == "__main__":
    main()
