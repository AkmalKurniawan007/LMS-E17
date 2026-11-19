#!/usr/bin/env python3
"""Updates paragraph 3023 in Proposal_LMS_E17_revisi (2).docx to reflect hybrid UI approach.
"""

import zipfile
import xml.etree.ElementTree as ET
import shutil
from pathlib import Path

docx_path = Path("docs/Proposal_LMS_E17_revisi (2).docx")
backup_path = Path("docs/Proposal_LMS_E17_revisi (2).docx.pre_hybrid.bak")
shutil.copy2(docx_path, backup_path)
print(f"Created pre-hybrid backup at: {backup_path}")

with zipfile.ZipFile(docx_path, "r") as z_in:
    all_files = {name: z_in.read(name) for name in z_in.namelist()}

w_ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
ET.register_namespace("w", w_ns)
ET.register_namespace("wp", "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing")
ET.register_namespace("a", "http://schemas.openxmlformats.org/drawingml/2006/main")
ET.register_namespace("pic", "http://schemas.openxmlformats.org/drawingml/2006/picture")
ET.register_namespace("r", "http://schemas.openxmlformats.org/officeDocument/2006/relationships")

doc_tree = ET.fromstring(all_files["word/document.xml"])
body = doc_tree.find(f"{{{w_ns}}}body")
paragraphs = list(body.iter(f"{{{w_ns}}}p"))

target_p = None
for idx, p in enumerate(paragraphs):
    texts = "".join([t.text for t in p.iter(f"{{{w_ns}}}t") if t.text])
    if "Wireframe adalah rancangan teks dan kontrol, bukan tangkapan layar" in texts:
        target_p = p
        print(f"Found target paragraph at index {idx}")
        break

if target_p is not None:
    # Update text inside runs
    new_text = (
        "Lampiran G menyajikan dokumentasi antarmuka pengguna LMS E17 Course menggunakan pendekatan hibrid: "
        "tangkapan layar antarmuka aplikasi berjalan (UI/UX) untuk fitur yang telah selesai diimplementasikan pada proyek, "
        "serta rancangan wireframe teks dan kontrol untuk fitur yang masih dalam tahap usulan penelitian (khususnya "
        "Asisten Pembelajaran dan Asisten Administrasi berbasis RAG) maupun tampilan mock. Seluruh data pada tampilan berupa "
        "teks dan nilai placeholder seperti [Nama Peserta], [Judul Kelas], atau [Nominal], tanpa menggunakan data identitas "
        "nyata, tanda tangan, maupun nomor rekening asli."
    )
    
    # Keep paragraph properties, clear existing runs
    pPr = target_p.find(f"{{{w_ns}}}pPr")
    for child in list(target_p):
        if child.tag != f"{{{w_ns}}}pPr":
            target_p.remove(child)
            
    # Add new run with text
    r = ET.Element(f"{{{w_ns}}}r")
    rPr = ET.Element(f"{{{w_ns}}}rPr")
    rFonts = ET.Element(f"{{{w_ns}}}rFonts", {
        f"{{{w_ns}}}ascii": "Times New Roman",
        f"{{{w_ns}}}hAnsi": "Times New Roman",
        f"{{{w_ns}}}cs": "Times New Roman"
    })
    rPr.append(rFonts)
    r.append(rPr)
    t = ET.Element(f"{{{w_ns}}}t")
    t.text = new_text
    r.append(t)
    target_p.append(r)
    print("Replaced text with hybrid narrative successfully!")

all_files["word/document.xml"] = ET.tostring(doc_tree, encoding="utf-8", xml_declaration=True)

temp_out = "docs/Proposal_LMS_E17_revisi (2).docx.tmp"
with zipfile.ZipFile(temp_out, "w", compression=zipfile.ZIP_DEFLATED) as z_out:
    for name, data in all_files.items():
        z_out.writestr(name, data)

shutil.move(temp_out, docx_path)
print(f"Updated {docx_path} successfully!")
