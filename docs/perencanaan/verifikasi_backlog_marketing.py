#!/usr/bin/env python3
"""Verifikasi XLSX backlog tanpa paket pihak ketiga; tidak mengubah artefak."""
from datetime import date, timedelta
from pathlib import Path
import posixpath
import sys
import xml.etree.ElementTree as ET
from zipfile import ZipFile

FILE = Path(__file__).with_name('Backlog_Web_Marketing_2026-11-17.xlsx')
NS = {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
P = 'http://schemas.openxmlformats.org/package/2006/relationships'
# Kontrak independen dari generator: ID, prioritas, hari mulai/target, dependensi, status.
EXPECTED = '''B01|P0|1|3|-|Dikerjakan
B02|P0|3|3|B01|Terblokir
B03|P0|3|4|B01,B02|Belum dimulai
B04|P0|3|4|B01,B02|Terblokir
B05|P0|4|5|B04|Belum dimulai
B06|P0|5|5|B04,B05|Terblokir
B07|P0|5|6|B06|Terblokir
B08|P0|6|6|B07|Menunggu pengguna
B09|P0|6|7|B08,B03|Belum dimulai
B10|P1|1|5|-|Perlu verifikasi
B11|P1|7|8|B10|Belum dimulai
B12|P1|7|9|B04,B08|Belum dimulai
B13|P1|5|7|B10|Perlu verifikasi
B14|P1|8|10|B13|Menunggu izin
B15|P1|10|11|B11,B14|Belum dimulai
B16|P1|6|8|B10|Perlu verifikasi
B17|P1|9|11|B16|Menunggu izin
B18|P1|11|12|B09,B15|Menunggu izin
B19|P1|12|13|B18|Belum dimulai
B20|P2|7|8|B05|Belum dimulai
B21|P2|8|9|B20|Belum dimulai
B22|P1|13|14|B17,B19,B21|Belum dimulai
B23|P1|14|14|B12,B22|Menunggu pengguna
B24|P1|14|15|B23|Belum dimulai
B25|P1|15|15|B24|Menunggu izin
B26|P1|15|15|B25|Menunggu izin'''


def calendar():
    days = []
    current = date(2026, 11, 17)
    while len(days) < 15:
        if current.weekday() < 5:
            days.append(current)
        current += timedelta(days=1)
    assert len(set(days)) == 15 and days[-1] == date(2026, 12, 7)
    assert all(d.weekday() < 5 for d in days)
    # Daftar eksplisit menghindari kesalahan kalender yang sama dengan generator.
    assert [d.isoformat() for d in days] == [
        '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-23',
        '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-30',
        '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07']
    return days


def cells(sheet):
    result = {}
    for cell in sheet.findall('.//s:sheetData/s:row/s:c', NS):
        if cell.get('t') == 'inlineStr':
            value = ''.join(cell.itertext())
        else:
            value = cell.findtext('s:v', '', NS)
        result[cell.attrib['r']] = (value, cell)
    return result


def verify(path):
    days = calendar()
    print('PASS kalender independen: 15 Senin–Jumat, 17 Nov–7 Des 2026')
    assert path.is_file(), f'Workbook belum ada: {path}'
    with ZipFile(path) as z:
        assert z.testzip() is None, 'ZIP rusak'
        names = z.namelist()
        assert len(names) == len(set(names))
        assert '[Content_Types].xml' in names and '_rels/.rels' in names
        assert not any('vba' in n.lower() or 'externallink' in n.lower() for n in names)
        xml = {n: ET.fromstring(z.read(n)) for n in names if n.endswith(('.xml', '.rels'))}
        for name, root in xml.items():
            if name.endswith('.rels'):
                base = '' if name == '_rels/.rels' else name.split('/_rels/')[0]
                for rel in root:
                    assert rel.get('TargetMode') != 'External', 'Relasi eksternal'
                    target = rel.attrib['Target']
                    resolved = target.lstrip('/') if target.startswith('/') else posixpath.normpath(posixpath.join(base, target))
                    assert resolved in names, (name, resolved)
        book = xml['xl/workbook.xml']
        sheets = book.find('s:sheets', NS)
        assert [s.attrib['name'] for s in sheets] == ['Ringkasan', 'Backlog', 'Timeline15hari', 'Catatan']
        rels = {e.attrib['Id']: e.attrib['Target'] for e in xml['xl/_rels/workbook.xml.rels']}
        sheet_xml = {}
        for s in sheets:
            sheet_xml[s.attrib['name']] = xml[posixpath.normpath(posixpath.join('xl', rels[s.attrib[f'{{{R}}}id']]))]
        styles = xml['xl/styles.xml']
        xfs = styles.find('s:cellXfs', NS)
        formats = {int(e.attrib['numFmtId']): e.attrib['formatCode'] for e in styles.find('s:numFmts', NS)}
        for name, sheet in sheet_xml.items():
            assert sheet.find('s:sheetData/s:row', NS) is not None, name
            assert sheet.find('s:autoFilter', NS) is not None, name
            assert sheet.find('s:sheetViews/s:sheetView/s:pane', NS).get('state') == 'frozen', name
            assert sheet.find('s:cols', NS) is not None, name
            for _, c in cells(sheet).values():
                idx = int(c.get('s', '0'))
                assert idx < len(xfs), 'Style hilang'
                assert xfs[idx].find('s:alignment', NS).get('wrapText') == '1'
        print('PASS integritas ZIP/XML, relasi OOXML, empat sheet, format/filter/freeze/wrap')
        backlog = sheet_xml['Backlog']
        data = cells(backlog)
        rows = backlog.findall('s:sheetData/s:row', NS)[1:]
        assert len(rows) == 26
        expected = [line.split('|') for line in EXPECTED.splitlines()]
        expected.sort(key=lambda e: e[1])  # stable: urutan logis di setiap prioritas
        ids = [data[f'A{i}'][0] for i in range(2, 28)]
        assert ids == [e[0] for e in expected] and len(set(ids)) == 26
        for i, e in enumerate(expected, 2):
            ident, priority, start, end, deps, status = e
            assert data[f'B{i}'][0] == str(i - 1)
            for col, value in [('C', priority), ('F', status), ('J', deps), ('L', start), ('M', end)]:
                assert data[f'{col}{i}'][0] == value, (ident, col)
            for col, day in [('N', start), ('O', end)]:
                val, cell = data[f'{col}{i}']
                assert cell.get('t') != 'inlineStr'
                assert int(val) == (days[int(day) - 1] - date(1899, 12, 30)).days
                assert formats[int(xfs[int(cell.attrib['s'])].attrib['numFmtId'])] == 'dd mmm yyyy'
            for col in ['D', 'E', 'G', 'H', 'I', 'K', 'P', 'Q']:
                assert data[f'{col}{i}'][0].strip(), (ident, col)
            for dep in deps.split(','):
                assert dep == '-' or dep in ids
                assert dep != ident
            assert 'selesai' not in status.lower()
        graph = {e[0]: [] if e[4] == '-' else e[4].split(',') for e in expected}
        def visit(node, stack):
            assert node not in stack, 'Siklus dependensi'
            for dep in graph[node]:
                visit(dep, stack + [node])
        for node in graph:
            visit(node, [])
        validation = backlog.find('s:dataValidations/s:dataValidation', NS)
        assert validation.get('sqref') == 'F2:F27' and validation.get('type') == 'list'
        for e in expected:
            assert e[5] in validation.findtext('s:formula1', '', NS)
        timeline = cells(sheet_xml['Timeline15hari'])
        for index, day in enumerate(days, 3):
            col = chr(64 + index)
            assert int(timeline[f'{col}1'][0]) == (day - date(1899, 12, 30)).days
        for i, e in enumerate(expected, 2):
            assert timeline[f'A{i}'][0] == e[0]
            for day in range(1, 16):
                text = timeline[f'{chr(66 + day)}{i}'][0]
                assert (text != '—') == (int(e[2]) <= day <= int(e[3]))
        print('PASS 26 ID, urutan P0/P1/P2, status, dependensi tanpa siklus, tanggal numerik, timeline, dropdown')
        by_id = {data[f'A{i}'][0]: i for i in range(2, 28)}
        for ident in ['B14', 'B17', 'B18', 'B25', 'B26']:
            i = by_id[ident]
            assert data[f'F{i}'][0] == 'Menunggu izin'
            assert 'izin' in data[f'P{i}'][0].lower()
        assert 'baru' in data[f'P{by_id["B18"]}'][0].lower()
        assert 'aktivasi' in data[f'P{by_id["B25"]}'][0].lower()
        assert 'blokir' in data[f'Q{by_id["B26"]}'][0].lower()
        notes = ' '.join(v for v, _ in cells(sheet_xml['Catatan']).values())
        for phrase in ['SUDAH SELESAI', '86', '18', '104', '312/312', '311/312', '4 Minor',
                       'bukan progres terukur', 'satu penulis kode', 'bukan izin', '7 Desember 2026',
                       'C/final-source-independent-review1.md',
                       'docs/audit/2026-11-16-midtrans-sandbox-schema-installation.md']:
            assert phrase in notes, phrase
        summary = cells(sheet_xml['Ringkasan'])
        assert summary['B2'][0] == '26'
        assert summary['B3'][0] == '9' and summary['B4'][0] == '15' and summary['B5'][0] == '2'
        assert summary['B14'][0] == '0', 'Belum ada tugas selesai pada baseline'
        assert all(summary[f'B{i}'][1].find('s:f', NS) is not None for i in [2, 3, 4, 5, 8, 9, 10, 11, 12, 13, 14])
        assert 'Selesai' in validation.findtext('s:formula1', '', NS), 'Dropdown harus mendukung progres mendatang'
        print('PASS gate izin, baseline selesai bukan TODO, ketidakpastian, ringkasan hitungan/formula')
    print(f'PASS SELURUH PEMERIKSAAN: {path.name} (bukan uji GUI Excel)')


if __name__ == '__main__':
    try:
        if sys.argv[1:] == ['--calendar-only']:
            calendar()
            print('PASS kalender independen: 15 Senin–Jumat, 17 Nov–7 Des 2026')
        else:
            assert len(sys.argv) <= 2, 'Pemakaian: verifikasi_backlog_marketing.py [path.xlsx | --calendar-only]'
            verify(Path(sys.argv[1]) if len(sys.argv) == 2 else FILE)
    except (AssertionError, OSError, ValueError, KeyError, ET.ParseError) as error:
        print(f'FAIL: {error}', file=sys.stderr)
        sys.exit(1)
