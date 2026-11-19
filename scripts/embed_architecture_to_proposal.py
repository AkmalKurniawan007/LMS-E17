#!/usr/bin/env python3
"""Script to safely embed Gambar A.1 and Gambar A.2 into Proposal_LMS_E17_revisi (2).docx.

Maintains complete document XML validity, relationships, and creates a backup first.
"""

import os
import shutil
import struct
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path


def get_png_dimensions(data: bytes):
    if len(data) < 24 or data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("Invalid PNG")
    return struct.unpack(">II", data[16:24])


def calculate_emu(w_px: int, h_px: int, max_w_emu: int = 5040000, max_h_emu: int = 4000000):
    ar = w_px / h_px
    target_w = max_w_emu
    target_h = int(round(max_w_emu / ar))
    if target_h > max_h_emu:
        target_h = max_h_emu
        target_w = int(round(max_h_emu * ar))
    return target_w, target_h


def create_drawing_xml(r_id: str, doc_pr_id: int, name: str, cx: int, cy: int) -> str:
    return (
        f'<w:r xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f'  <w:rPr><w:noProof/></w:rPr>'
        f'  <w:drawing>'
        f'    <wp:inline distT="0" distB="0" distL="0" distR="0" '
        f'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">'
        f'      <wp:extent cx="{cx}" cy="{cy}"/>'
        f'      <wp:effectExtent l="0" t="0" r="0" b="0"/>'
        f'      <wp:docPr id="{doc_pr_id}" name="{name}"/>'
        f'      <wp:cNvGraphicFramePr>'
        f'        <a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/>'
        f'      </wp:cNvGraphicFramePr>'
        f'      <a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
        f'        <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
        f'          <pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">'
        f'            <pic:nvPicPr>'
        f'              <pic:cNvPr id="0" name="{name}"/>'
        f'              <pic:cNvPicPr/>'
        f'            </pic:nvPicPr>'
        f'            <pic:blipFill>'
        f'              <a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="{r_id}"/>'
        f'              <a:stretch><a:fillRect/></a:stretch>'
        f'            </pic:blipFill>'
        f'            <pic:spPr>'
        f'              <a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm>'
        f'              <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>'
        f'            </pic:spPr>'
        f'          </pic:pic>'
        f'        </a:graphicData>'
        f'      </a:graphic>'
        f'    </wp:inline>'
        f'  </w:drawing>'
        f'</w:r>'
    )


def embed_architecture_images(docx_path: str, img_a1_path: str, img_a2_path: str, out_docx_path: str):
    docx_file = Path(docx_path)
    if not docx_file.exists():
        raise FileNotFoundError(f"DOCX not found: {docx_path}")

    # Read image files
    img_a1_bytes = Path(img_a1_path).read_bytes()
    img_a2_bytes = Path(img_a2_path).read_bytes()

    w1, h1 = get_png_dimensions(img_a1_bytes)
    w2, h2 = get_png_dimensions(img_a2_bytes)

    cx1, cy1 = calculate_emu(w1, h1, max_w_emu=5040000, max_h_emu=3800000)
    cx2, cy2 = calculate_emu(w2, h2, max_w_emu=5040000, max_h_emu=3800000)

    print(f"Gambar A.1 dimensions: {w1}x{h1} px -> {cx1}x{cy1} EMU")
    print(f"Gambar A.2 dimensions: {w2}x{h2} px -> {cx2}x{cy2} EMU")

    # Read existing docx into memory
    with zipfile.ZipFile(docx_file, "r") as z_in:
        all_files = {name: z_in.read(name) for name in z_in.namelist()}

    # 1. Update word/_rels/document.xml.rels
    rels_xml_data = all_files["word/_rels/document.xml.rels"]
    # Parse rels
    rels_tree = ET.fromstring(rels_xml_data)
    
    # Find existing IDs to avoid collision
    existing_r_ids = set()
    for rel in rels_tree:
        r_id = rel.attrib.get("Id", "")
        existing_r_ids.add(r_id)

    # Determine unique rIds
    r_id_a1 = "rIdImgA1Arch"
    r_id_a2 = "rIdImgA2Arch"
    counter = 1
    while r_id_a1 in existing_r_ids:
        r_id_a1 = f"rIdImgA1Arch_{counter}"
        counter += 1
    while r_id_a2 in existing_r_ids:
        r_id_a2 = f"rIdImgA2Arch_{counter}"
        counter += 1

    # Add media targets
    media_a1_name = "media/gambar_a1_arsitektur_lms_lengkap.png"
    media_a2_name = "media/gambar_a2_arsitektur_dua_asisten.png"

    rel_ns = "http://schemas.openxmlformats.org/package/2006/relationships"
    image_type = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image"

    rel1_el = ET.Element(f"{{{rel_ns}}}Relationship", {
        "Id": r_id_a1,
        "Type": image_type,
        "Target": media_a1_name
    })
    rel2_el = ET.Element(f"{{{rel_ns}}}Relationship", {
        "Id": r_id_a2,
        "Type": image_type,
        "Target": media_a2_name
    })

    rels_tree.append(rel1_el)
    rels_tree.append(rel2_el)

    all_files["word/_rels/document.xml.rels"] = ET.tostring(rels_tree, encoding="utf-8", xml_declaration=True)
    all_files[f"word/{media_a1_name}"] = img_a1_bytes
    all_files[f"word/{media_a2_name}"] = img_a2_bytes

    # 2. Update word/document.xml
    doc_xml_data = all_files["word/document.xml"]
    
    # Register namespaces to preserve prefix formatting
    w_ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
    ET.register_namespace("w", w_ns)
    ET.register_namespace("wp", "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing")
    ET.register_namespace("a", "http://schemas.openxmlformats.org/drawingml/2006/main")
    ET.register_namespace("pic", "http://schemas.openxmlformats.org/drawingml/2006/picture")
    ET.register_namespace("r", "http://schemas.openxmlformats.org/officeDocument/2006/relationships")

    doc_tree = ET.fromstring(doc_xml_data)
    body = doc_tree.find(f"{{{w_ns}}}body")

    paragraphs = list(body.iter(f"{{{w_ns}}}p"))
    
    # Find paragraphs for Gambar A.1 and Gambar A.2 in Lampiran A (index > 200 to skip DAFTAR GAMBAR)
    target_idx_a1 = -1
    target_idx_a2 = -1

    for idx, p in enumerate(paragraphs):
        if idx < 200:
            continue
        texts = "".join([t.text for t in p.iter(f"{{{w_ns}}}t") if t.text]).strip()
        if texts == "Gambar A.1 Arsitektur LMS Lengkap":
            target_idx_a1 = idx
        elif texts == "Gambar A.2 Arsitektur Dua Asisten dan Batas Akses":
            target_idx_a2 = idx

    print(f"Target paragraph for Gambar A.1 found at index: {target_idx_a1}")
    print(f"Target paragraph for Gambar A.2 found at index: {target_idx_a2}")

    if target_idx_a1 == -1 or target_idx_a2 == -1:
        raise ValueError("Could not find Gambar A.1 or Gambar A.2 captions in document.xml")

    # We want to insert the drawing into the paragraph preceding the caption (idx - 1)
    p_img_a1 = paragraphs[target_idx_a1 - 1]
    p_img_a2 = paragraphs[target_idx_a2 - 1]

    # Center alignment for image paragraph
    pPr_a1 = p_img_a1.find(f"{{{w_ns}}}pPr")
    if pPr_a1 is None:
        pPr_a1 = ET.Element(f"{{{w_ns}}}pPr")
        p_img_a1.insert(0, pPr_a1)
    jc_a1 = pPr_a1.find(f"{{{w_ns}}}jc")
    if jc_a1 is None:
        jc_a1 = ET.Element(f"{{{w_ns}}}jc", {f"{{{w_ns}}}val": "center"})
        pPr_a1.append(jc_a1)
    else:
        jc_a1.attrib[f"{{{w_ns}}}val"] = "center"

    pPr_a2 = p_img_a2.find(f"{{{w_ns}}}pPr")
    if pPr_a2 is None:
        pPr_a2 = ET.Element(f"{{{w_ns}}}pPr")
        p_img_a2.insert(0, pPr_a2)
    jc_a2 = pPr_a2.find(f"{{{w_ns}}}jc")
    if jc_a2 is None:
        jc_a2 = ET.Element(f"{{{w_ns}}}jc", {f"{{{w_ns}}}val": "center"})
        pPr_a2.append(jc_a2)
    else:
        jc_a2.attrib[f"{{{w_ns}}}val"] = "center"

    # Create run with drawing
    drawing1_xml = create_drawing_xml(r_id_a1, 1001, "Gambar A.1 Arsitektur LMS Lengkap", cx1, cy1)
    drawing2_xml = create_drawing_xml(r_id_a2, 1002, "Gambar A.2 Arsitektur Dua Asisten dan Batas Akses", cx2, cy2)

    r_el_a1 = ET.fromstring(drawing1_xml)
    r_el_a2 = ET.fromstring(drawing2_xml)

    # Clear existing runs in p_img_a1 and p_img_a2
    for child in list(p_img_a1):
        if child.tag != f"{{{w_ns}}}pPr":
            p_img_a1.remove(child)
    for child in list(p_img_a2):
        if child.tag != f"{{{w_ns}}}pPr":
            p_img_a2.remove(child)

    p_img_a1.append(r_el_a1)
    p_img_a2.append(r_el_a2)

    all_files["word/document.xml"] = ET.tostring(doc_tree, encoding="utf-8", xml_declaration=True)

    # 3. Write new DOCX
    temp_out = out_docx_path + ".tmp"
    with zipfile.ZipFile(temp_out, "w", compression=zipfile.ZIP_DEFLATED) as z_out:
        for name, data in all_files.items():
            z_out.writestr(name, data)

    shutil.move(temp_out, out_docx_path)
    print(f"Successfully wrote updated DOCX with embedded architecture diagrams to: {out_docx_path}")


if __name__ == "__main__":
    docx_in = "docs/Proposal_LMS_E17_revisi (2).docx"
    img1 = "docs/gambar_a1_arsitektur_lms_lengkap.png"
    img2 = "docs/gambar_a2_arsitektur_dua_asisten.png"
    
    # Save a backup of the original first
    backup_file = "docs/Proposal_LMS_E17_revisi (2).docx.bak"
    if not os.path.exists(backup_file):
        shutil.copy2(docx_in, backup_file)
        print(f"Created backup at: {backup_file}")
    
    embed_architecture_images(docx_in, img1, img2, docx_in)
