#!/usr/bin/env python3
"""Unit tests for Lampiran G DOCX builder and verifier."""

import json
import os
import shutil
import struct
import tempfile
import unittest
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

# Module under test (imported in setUp / tests to verify existence)
try:
    from build_docx import build_docx
    from verify_docx import verify_docx, VerificationError
except ImportError:
    build_docx = None
    verify_docx = None
    VerificationError = Exception


def create_minimal_png(width: int, height: int) -> bytes:
    """Create minimal valid grayscale PNG bytes using Python stdlib."""
    import zlib
    signature = b'\x89PNG\r\n\x1a\n'
    # 8-bit grayscale, color type 0
    ihdr_data = struct.pack('>IIBBBBB', width, height, 8, 0, 0, 0, 0)
    ihdr_crc = zlib.crc32(b'IHDR' + ihdr_data) & 0xffffffff
    ihdr_chunk = struct.pack('>I', 13) + b'IHDR' + ihdr_data + struct.pack('>I', ihdr_crc)

    # raw scanlines: filter byte 0 + width pixels
    raw_scanlines = b''.join(b'\x00' + (b'\xaa' * width) for _ in range(height))
    idat_payload = zlib.compress(raw_scanlines)
    idat_crc = zlib.crc32(b'IDAT' + idat_payload) & 0xffffffff
    idat_chunk = struct.pack('>I', len(idat_payload)) + b'IDAT' + idat_payload + struct.pack('>I', idat_crc)

    iend_crc = zlib.crc32(b'IEND') & 0xffffffff
    iend_chunk = struct.pack('>I', 0) + b'IEND' + struct.pack('>I', iend_crc)

    return signature + ihdr_chunk + idat_chunk + iend_chunk


class TestLampiranGDocx(unittest.TestCase):
    """Test suite for DOCX building, verifying, and negative mutation checks."""

    def setUp(self):
        if build_docx is None or verify_docx is None:
            self.fail("build_docx and verify_docx modules must be importable")

        # Create temporary workspace under docs/lampiran-g-wireframe
        self.base_temp_dir = Path(__file__).resolve().parent / ".test_temp"
        self.base_temp_dir.mkdir(parents=True, exist_ok=True)
        self.test_dir = Path(tempfile.mkdtemp(dir=self.base_temp_dir))
        self.png_dir = self.test_dir / "png"
        self.png_dir.mkdir(parents=True, exist_ok=True)

        # Generate synthetic PNG fixtures
        self.png1_path = self.png_dir / "g01-01-katalog.png"
        self.png1_path.write_bytes(create_minimal_png(1400, 1000))

        self.png2_path = self.png_dir / "g01-02-detail.png"
        self.png2_path.write_bytes(create_minimal_png(1400, 1000))

        self.png3_path = self.png_dir / "g09-01-asisten.png"
        # Non-standard aspect ratio to test dynamic AR calculation
        self.png3_path.write_bytes(create_minimal_png(1400, 1200))

        # Synthetic manifest with Indonesian text and special XML characters
        self.manifest_data = {
            "schema_version": "1.0",
            "metadata": {
                "title": "Lampiran G — Desain Antarmuka Pengguna LMS E17 Course",
                "total_screens": 3,
                "total_groups": 2,
                "total_features": 3,
                "image_format": "PNG",
                "default_dimensions": {"width": 1400, "height": 1000}
            },
            "groups": [
                {"id": "G01", "title": "Katalog dan pendaftaran"},
                {"id": "G09", "title": "Halaman dua asisten"}
            ],
            "inventory_features": [
                {"id": "F01", "name": "Katalog program & filter"},
                {"id": "F02", "name": "Detail program & pendaftaran"},
                {"id": "F64", "name": "Asisten Pembelajaran & Asisten Administrasi"}
            ],
            "screens": [
                {
                    "id": "G01-01",
                    "group_id": "G01",
                    "title": "Katalog Program & Pencarian <Filter & Sort>",
                    "actor": "Pengunjung / Calon Peserta",
                    "design_kind": "existing_reference",
                    "source_status": "Source tersedia; runtime belum diverifikasi",
                    "figure_number": 1,
                    "feature_ids": ["F01"],
                    "feature_names": ["Katalog program & filter"],
                    "sources": [{"path": "src/app/(public)/courses/page.tsx", "start_line": 1, "end_line": 65}],
                    "description": "Layar katalog dengan fitur pencarian & kartu program terakreditasi.",
                    "controls": ["[Cari program]", "[Filter kategori]", "[Pilih batch v]"],
                    "notes": "State pencarian client-side & server fallback.",
                    "filename": "g01-01-katalog.png"
                },
                {
                    "id": "G01-02",
                    "group_id": "G01",
                    "title": "Detail Program & Kurikulum \"Tingkat Mahir\"",
                    "actor": "Pengunjung / Calon Peserta",
                    "design_kind": "existing_reference",
                    "source_status": "Sebagian terhubung",
                    "figure_number": 2,
                    "feature_ids": ["F02"],
                    "feature_names": ["Detail program & pendaftaran"],
                    "sources": [{"path": "src/app/(public)/courses/[id]/page.tsx", "start_line": 10, "end_line": 95}],
                    "description": "Rincian kurikulum modul, silabus, dan opsi pendaftaran langsung.",
                    "controls": ["[Daftar sekarang]", "[Lihat silabus]"],
                    "notes": "Menampilkan harga dan ringkasan batch aktif.",
                    "filename": "g01-02-detail.png"
                },
                {
                    "id": "G09-01",
                    "group_id": "G09",
                    "title": "Pemilih Asisten Pembelajaran & Administrasi (AI)",
                    "actor": "Siswa / Mentor / Admin",
                    "design_kind": "ai_proposal",
                    "source_status": "USULAN — BELUM DIIMPLEMENTASIKAN",
                    "figure_number": 3,
                    "feature_ids": ["F64"],
                    "feature_names": ["Asisten Pembelajaran & Asisten Administrasi"],
                    "sources": [{"path": "docs/superpowers/specs/ai-assistant.md", "start_line": 1, "end_line": 40}],
                    "description": "Antarmuka pemilih mode asisten AI dengan validasi hak akses dan konteks peran pengguna.",
                    "controls": ["[Pilih Asisten Belajar]", "[Pilih Asisten Admin]", "[Pelajari Batasan]"],
                    "notes": "Seluruh fitur AI bersifat usulan perancangan tanpa backend runtime terpasang.",
                    "filename": "g09-01-asisten.png"
                }
            ]
        }
        self.manifest_path = self.test_dir / "manifest.json"
        self.manifest_path.write_text(json.dumps(self.manifest_data, indent=2), encoding="utf-8")
        self.output_docx = self.test_dir / "test_output.docx"

    def tearDown(self):
        if self.base_temp_dir.exists():
            shutil.rmtree(self.base_temp_dir, ignore_errors=True)

    def test_01_build_and_verify_synthetic_success(self):
        """Build DOCX from synthetic manifest and verify successfully."""
        build_docx(self.manifest_path, self.output_docx)
        self.assertTrue(self.output_docx.exists())
        self.assertGreater(self.output_docx.stat().st_size, 1000)

        # Run verifier in fixture mode
        report = verify_docx(self.output_docx, self.manifest_path, final_mode=False)
        self.assertTrue(report["valid"])
        self.assertEqual(report["screen_count"], 3)
        self.assertEqual(report["ai_count"], 1)
        self.assertEqual(len(report["media_files"]), 3)

    def test_02_negative_missing_image_in_zip(self):
        """Verifier must detect missing media file in ZIP package."""
        build_docx(self.manifest_path, self.output_docx)
        mutated_docx = self.test_dir / "mutated_missing_img.docx"

        # Re-pack without one media image
        with zipfile.ZipFile(self.output_docx, "r") as zin:
            with zipfile.ZipFile(mutated_docx, "w") as zout:
                for item in zin.infolist():
                    if item.filename.endswith("g01-01-katalog.png") or "image1" in item.filename:
                        continue  # drop image
                    zout.writestr(item, zin.read(item.filename))

        with self.assertRaises(VerificationError) as ctx:
            verify_docx(mutated_docx, self.manifest_path, final_mode=False)
        self.assertIn("media", str(ctx.exception).lower())

    def test_03_negative_missing_relationship(self):
        """Verifier must reject drawing referencing non-existent relationship ID."""
        build_docx(self.manifest_path, self.output_docx)
        mutated_docx = self.test_dir / "mutated_missing_rel.docx"

        with zipfile.ZipFile(self.output_docx, "r") as zin:
            with zipfile.ZipFile(mutated_docx, "w") as zout:
                for item in zin.infolist():
                    content = zin.read(item.filename)
                    if item.filename == "word/_rels/document.xml.rels":
                        # Strip all image relationships
                        root = ET.fromstring(content)
                        # Remove nodes with Type image
                        for child in list(root):
                            if "image" in child.attrib.get("Type", ""):
                                root.remove(child)
                        content = ET.tostring(root, encoding="utf-8")
                    zout.writestr(item, content)

        with self.assertRaises(VerificationError) as ctx:
            verify_docx(mutated_docx, self.manifest_path, final_mode=False)
        self.assertTrue(
            "relationship" in str(ctx.exception).lower() or "drawing" in str(ctx.exception).lower()
        )

    def test_04_negative_external_relationship_rejected(self):
        """Verifier must reject any external relationship target."""
        build_docx(self.manifest_path, self.output_docx)
        mutated_docx = self.test_dir / "mutated_ext_rel.docx"

        with zipfile.ZipFile(self.output_docx, "r") as zin:
            with zipfile.ZipFile(mutated_docx, "w") as zout:
                for item in zin.infolist():
                    content = zin.read(item.filename)
                    if item.filename == "word/_rels/document.xml.rels":
                        root = ET.fromstring(content)
                        # Add external target
                        ET.SubElement(root, "{http://schemas.openxmlformats.org/package/2006/relationships}Relationship", {
                            "Id": "rIdEvil",
                            "Type": "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image",
                            "Target": "http://example.com/malicious.png",
                            "TargetMode": "External"
                        })
                        content = ET.tostring(root, encoding="utf-8")
                    zout.writestr(item, content)

        with self.assertRaises(VerificationError) as ctx:
            verify_docx(mutated_docx, self.manifest_path, final_mode=False)
        self.assertIn("external", str(ctx.exception).lower())

    def test_05_negative_caption_tampered_or_missing(self):
        """Verifier must reject documents with invalid or modified captions."""
        build_docx(self.manifest_path, self.output_docx)
        mutated_docx = self.test_dir / "mutated_caption.docx"

        with zipfile.ZipFile(self.output_docx, "r") as zin:
            with zipfile.ZipFile(mutated_docx, "w") as zout:
                for item in zin.infolist():
                    content = zin.read(item.filename)
                    if item.filename == "word/document.xml":
                        # Corrupt caption text G.1 -> G.99
                        content = content.replace(b"Gambar G.1.", b"Gambar G.99.")
                    zout.writestr(item, content)

        with self.assertRaises(VerificationError) as ctx:
            verify_docx(mutated_docx, self.manifest_path, final_mode=False)
        self.assertIn("caption", str(ctx.exception).lower())

    def test_06_negative_missing_ai_status_literal(self):
        """Verifier must enforce literal 'USULAN \u2014 BELUM DIIMPLEMENTASIKAN' on AI screens."""
        build_docx(self.manifest_path, self.output_docx)
        mutated_docx = self.test_dir / "mutated_ai_status.docx"

        with zipfile.ZipFile(self.output_docx, "r") as zin:
            with zipfile.ZipFile(mutated_docx, "w") as zout:
                for item in zin.infolist():
                    content = zin.read(item.filename)
                    if item.filename == "word/document.xml":
                        # Replace AI proposal banner with ordinary text
                        content = content.replace(
                            "USULAN \u2014 BELUM DIIMPLEMENTASIKAN".encode("utf-8"),
                            b"Fitur Normal"
                        )
                    zout.writestr(item, content)

        with self.assertRaises(VerificationError) as ctx:
            verify_docx(mutated_docx, self.manifest_path, final_mode=False)
        self.assertIn("usulan \u2014 belum diimplementasikan".lower(), str(ctx.exception).lower())

    def test_07_negative_malformed_xml(self):
        """Verifier must detect malformed XML in document parts."""
        build_docx(self.manifest_path, self.output_docx)
        mutated_docx = self.test_dir / "mutated_malformed_xml.docx"

        with zipfile.ZipFile(self.output_docx, "r") as zin:
            with zipfile.ZipFile(mutated_docx, "w") as zout:
                for item in zin.infolist():
                    content = zin.read(item.filename)
                    if item.filename == "word/document.xml":
                        content = b"<w:document><unclosed>"
                    zout.writestr(item, content)

        with self.assertRaises(VerificationError) as ctx:
            verify_docx(mutated_docx, self.manifest_path, final_mode=False)
        self.assertTrue("xml" in str(ctx.exception).lower() or "malformed" in str(ctx.exception).lower())

    def test_08_negative_wrong_margins_or_page_size(self):
        """Verifier must enforce A4 dimensions and specified academic margins."""
        build_docx(self.manifest_path, self.output_docx)
        mutated_docx = self.test_dir / "mutated_margins.docx"

        with zipfile.ZipFile(self.output_docx, "r") as zin:
            with zipfile.ZipFile(mutated_docx, "w") as zout:
                for item in zin.infolist():
                    content = zin.read(item.filename)
                    if item.filename == "word/document.xml":
                        # Tamper top margin from 2268 to 500
                        content = content.replace(b'w:top="2268"', b'w:top="500"')
                    zout.writestr(item, content)

        with self.assertRaises(VerificationError) as ctx:
            verify_docx(mutated_docx, self.manifest_path, final_mode=False)
        self.assertTrue("margin" in str(ctx.exception).lower() or "geometry" in str(ctx.exception).lower())

    def test_09_negative_wrong_font_style(self):
        """Verifier must enforce Times New Roman font in styles.xml."""
        build_docx(self.manifest_path, self.output_docx)
        mutated_docx = self.test_dir / "mutated_font.docx"

        with zipfile.ZipFile(self.output_docx, "r") as zin:
            with zipfile.ZipFile(mutated_docx, "w") as zout:
                for item in zin.infolist():
                    content = zin.read(item.filename)
                    if item.filename == "word/styles.xml":
                        content = content.replace(b"Times New Roman", b"Comic Sans MS")
                    zout.writestr(item, content)

        with self.assertRaises(VerificationError) as ctx:
            verify_docx(mutated_docx, self.manifest_path, final_mode=False)
        self.assertTrue("font" in str(ctx.exception).lower() or "times new roman" in str(ctx.exception).lower())

    def test_10_negative_drawing_aspect_ratio_mismatch(self):
        """Verifier must check that drawing extent aspect ratio matches PNG IHDR."""
        build_docx(self.manifest_path, self.output_docx)
        mutated_docx = self.test_dir / "mutated_ar.docx"

        with zipfile.ZipFile(self.output_docx, "r") as zin:
            with zipfile.ZipFile(mutated_docx, "w") as zout:
                for item in zin.infolist():
                    content = zin.read(item.filename)
                    if item.filename == "word/document.xml":
                        # Distort first extent cx to extreme value
                        root = ET.fromstring(content)
                        ns = {"wp": "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"}
                        extents = root.findall(".//wp:extent", ns)
                        if extents:
                            extents[0].set("cx", "1000000")  # severely distorted
                        content = ET.tostring(root, encoding="utf-8")
                    zout.writestr(item, content)

        with self.assertRaises(VerificationError) as ctx:
            verify_docx(mutated_docx, self.manifest_path, final_mode=False)
        self.assertTrue("aspect" in str(ctx.exception).lower() or "dimension" in str(ctx.exception).lower())

    def test_11_builder_rejects_unsafe_filename_traversal(self):
        """Builder must reject filenames with path traversal attempts."""
        unsafe_manifest_data = dict(self.manifest_data)
        unsafe_manifest_data["screens"] = [
            dict(self.manifest_data["screens"][0], filename="../../etc/passwd.png")
        ]
        unsafe_manifest_path = self.test_dir / "unsafe_manifest.json"
        unsafe_manifest_path.write_text(json.dumps(unsafe_manifest_data), encoding="utf-8")

        with self.assertRaises((ValueError, SecurityError if "SecurityError" in globals() else ValueError)):
            build_docx(unsafe_manifest_path, self.output_docx)

    def test_12_builder_rejects_missing_png(self):
        """Builder must fail gracefully if a referenced PNG is missing."""
        missing_manifest_data = dict(self.manifest_data)
        missing_manifest_data["screens"] = [
            dict(self.manifest_data["screens"][0], filename="nonexistent.png")
        ]
        missing_manifest_path = self.test_dir / "missing_manifest.json"
        missing_manifest_path.write_text(json.dumps(missing_manifest_data), encoding="utf-8")

        with self.assertRaises(FileNotFoundError):
            build_docx(missing_manifest_path, self.output_docx)

    def test_13_builder_rejects_duplicate_figure_numbers(self):
        """Builder must reject duplicate figure numbers across screens."""
        dup_manifest_data = dict(self.manifest_data)
        s0 = dict(self.manifest_data["screens"][0])
        s1 = dict(self.manifest_data["screens"][1], figure_number=1)  # duplicate 1
        dup_manifest_data["screens"] = [s0, s1]
        dup_manifest_path = self.test_dir / "dup_manifest.json"
        dup_manifest_path.write_text(json.dumps(dup_manifest_data), encoding="utf-8")

        with self.assertRaises(ValueError):
            build_docx(dup_manifest_path, self.output_docx)

    def test_13b_builder_rejects_duplicate_screen_ids(self):
        """Builder must reject duplicate screen IDs across screens."""
        dup_manifest_data = dict(self.manifest_data)
        s0 = dict(self.manifest_data["screens"][0])
        s1 = dict(self.manifest_data["screens"][1], id="G01-01")  # duplicate ID
        dup_manifest_data["screens"] = [s0, s1]
        dup_manifest_path = self.test_dir / "dup_id_manifest.json"
        dup_manifest_path.write_text(json.dumps(dup_manifest_data), encoding="utf-8")

        with self.assertRaises(ValueError):
            build_docx(dup_manifest_path, self.output_docx)

    def test_13c_builder_rejects_corrupted_png(self):
        """Builder must reject non-PNG or corrupt PNG files."""
        corrupt_path = self.png_dir / "corrupt.png"
        corrupt_path.write_bytes(b"NOT_A_PNG_FILE_HEADER")
        corrupt_manifest_data = dict(self.manifest_data)
        corrupt_manifest_data["screens"] = [
            dict(self.manifest_data["screens"][0], filename="corrupt.png")
        ]
        corrupt_manifest_path = self.test_dir / "corrupt_manifest.json"
        corrupt_manifest_path.write_text(json.dumps(corrupt_manifest_data), encoding="utf-8")

        with self.assertRaises(ValueError):
            build_docx(corrupt_manifest_path, self.output_docx)

    def test_14_special_characters_escaping(self):
        """XML characters (<>&"') must be properly escaped and decoded intact."""
        build_docx(self.manifest_path, self.output_docx)
        with zipfile.ZipFile(self.output_docx, "r") as z:
            doc_xml = z.read("word/document.xml")
            # Parse XML without parser error
            root = ET.fromstring(doc_xml)
            all_text = "".join(root.itertext())
            # Verify unescaped characters are preserved in text model
            self.assertIn("Katalog Program & Pencarian <Filter & Sort>", all_text)
            self.assertIn("Detail Program & Kurikulum \"Tingkat Mahir\"", all_text)

    def test_15_final_mode_expects_actual_counts(self):
        """CLI final mode must reject synthetic doc because it has only 3 screens instead of 71."""
        build_docx(self.manifest_path, self.output_docx)
        with self.assertRaises(VerificationError) as ctx:
            verify_docx(self.output_docx, self.manifest_path, final_mode=True)
        self.assertIn("71", str(ctx.exception))


if __name__ == "__main__":
    unittest.main()
