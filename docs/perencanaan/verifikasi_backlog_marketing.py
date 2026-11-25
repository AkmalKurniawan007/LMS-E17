#!/usr/bin/env python3
"""Verifikasi XLSX backlog 19 Nov 2026 (checklist + status otomatis) tanpa paket pihak ketiga.

Tidak mengubah artefak. Logika rekomputasi di sini ditulis ulang dari kontrak brief
(COUNTIF terhadap kolom "Selesai?"), bukan diimpor dari generator, sehingga cached
value dalam workbook benar-benar diuji silang.
"""
from datetime import date, timedelta
from pathlib import Path
import posixpath
import sys
import xml.etree.ElementTree as ET
from zipfile import ZipFile

FILE = Path(__file__).with_name('Backlog_Web_Marketing_2026-11-19.xlsx')
NS = {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
SHEETS = ['Ringkasan', 'Backlog', 'Checklist', 'Timeline15hari', 'Catatan']
Q = '{' + NS['s'] + '}'
# Urutan anak elemen menurut ECMA-376; Excel melakukan repair bila urutan ini dilanggar.
ORDER_WORKSHEET = ['sheetPr', 'dimension', 'sheetViews', 'sheetFormatPr', 'cols', 'sheetData', 'sheetCalcPr',
                   'sheetProtection', 'protectedRanges', 'scenarios', 'autoFilter', 'sortState', 'dataConsolidate',
                   'customSheetViews', 'mergeCells', 'phoneticPr', 'conditionalFormatting', 'dataValidations',
                   'hyperlinks', 'printOptions', 'pageMargins', 'pageSetup', 'headerFooter', 'rowBreaks',
                   'colBreaks', 'customProperties', 'cellWatches', 'ignoredErrors', 'smartTags', 'drawing',
                   'legacyDrawing', 'legacyDrawingHF', 'picture', 'oleObjects', 'controls', 'webPublishItems',
                   'tableParts', 'extLst']
ORDER_STYLES = ['numFmts', 'fonts', 'fills', 'borders', 'cellStyleXfs', 'cellXfs', 'cellStyles', 'dxfs',
                'tableStyles', 'colors', 'extLst']
ORDER_WORKBOOK = ['fileVersion', 'fileSharing', 'workbookPr', 'workbookProtection', 'bookViews', 'sheets',
                  'functionGroups', 'externalReferences', 'definedNames', 'calcPr', 'oleSize', 'customWorkbookViews',
                  'pivotCaches', 'smartTagPr', 'smartTagTypes', 'webPublishing', 'fileRecoveryPr',
                  'webPublishObjects', 'extLst']
ORDER_DXF = ['font', 'numFmt', 'fill', 'alignment', 'border', 'protection', 'extLst']
ORDER_CFRULE = ['formula', 'colorScale', 'dataBar', 'iconSet', 'extLst']

def assert_order(root, order, where, skipped=('extLst',)):
    """Gagal bila anak elemen di luar urutan schema (elemen di luar daftar ditolak)."""
    seen = [e.tag.split('}')[-1] for e in root]
    unknown = [t for t in seen if t not in order]
    assert not unknown, (where, 'elemen tak dikenal', unknown)
    idx = [order.index(t) for t in seen if t not in skipped]
    assert idx == sorted(idx), (where, 'urutan anak melanggar schema', seen)
MAX_ROW = 2000  # jangkauan formula/dropdown harus melebar agar item tambahan pengguna terhitung
STATUSES = ['Belum dimulai', 'Dikerjakan', 'Terblokir', 'Menunggu pengguna', 'Menunggu izin',
            'Perlu verifikasi', 'Selesai']
# Kontrak independen dari generator: ID, prioritas, hari mulai/target, dependensi, status manual.
EXPECTED = '''B01|P0|1|3|-|Dikerjakan
B02|P0|3|3|B01|Terblokir
B03|P0|3|4|B01,B02|Belum dimulai
B04|P0|3|4|B01,B02|Terblokir
B05|P0|4|5|B04|Belum dimulai
B06|P0|5|5|B04,B05|Terblokir
B07|P0|5|6|B06|Terblokir
B08|P0|6|6|B07|Belum dimulai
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
# Status manual baru: B01-B10 selesai penuh (semua item Ya) pada 19 Nov 2026.
MANUAL_DONE = {'B%02d' % n for n in range(1, 10)}
# Item parsial yang dinyatakan selesai menurut bukti brief 2026-11-19.
PARTIAL_DONE = {
    'B12': ('daftar akun', 'halaman program', 'periksa login', 'buyer checkout'),
    'B18': ('jalur sukses',),
    'B23': ('checkout', 'midtrans'),
}
ITEM_PREFIX_PAYMENT = ('checkout', 'snap', 'pembayaran', 'bayar', 'aktivasi', 'settlement', 'bundle')

def calendar():
    days = []
    current = date(2026, 11, 17)
    while len(days) < 15:
        if current.weekday() < 5:
            days.append(current)
        current += timedelta(days=1)
    assert len(set(days)) == 15 and days[-1] == date(2026, 12, 7)
    assert all(d.weekday() < 5 for d in days)
    assert [d.isoformat() for d in days] == [
        '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-23',
        '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-30',
        '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07']
    return days

def expected_done(ident, item_text):
    """Status Ya/Belum yang diharapkan, diturunkan dari bukti brief (bukan dari file)."""
    if ident in MANUAL_DONE:
        return 'Ya'
    if any(needle in item_text.lower() for needle in PARTIAL_DONE.get(ident, ())):
        return 'Ya'
    return 'Belum'

def recompute(done_map, total_map, manual_map):
    """Model formula: progres = COUNTIF(ID)/COUNTIF(ID); status otomatis sesuai urutan IF."""
    progress, status = {}, {}
    for ident, total in total_map.items():
        done = done_map.get(ident, 0)
        progress[ident] = round(done / total * 100, 2) if total else 0
        if progress[ident] == 100:
            status[ident] = 'Selesai'
        elif progress[ident] > 0:
            status[ident] = 'Dikerjakan'
        else:
            status[ident] = manual_map[ident]
    return progress, status

def cells(sheet):
    result = {}
    for cell in sheet.findall('.//s:sheetData/s:row/s:c', NS):
        if cell.get('t') == 'inlineStr':
            value = ''.join(cell.itertext())
        else:
            value = cell.findtext('s:v', '', NS)
        result[cell.attrib['r']] = (value, cell)
    return result

def colnum(ref):
    letters = ''.join(ch for ch in ref if ch.isalpha())
    total = 0
    for ch in letters:
        total = total * 26 + (ord(ch) - 64)
    return total

def formulas(sheet):
    return {c.attrib['r']: ''.join(c.find('s:f', NS).itertext())
            for c in sheet.findall('.//s:sheetData/s:row/s:c', NS) if c.find('s:f', NS) is not None}

def verify(path):
    days = calendar()
    print('PASS kalender independen: 15 Senin–Jumat, 17 Nov–7 Des 2026')
    assert path.is_file(), f'Workbook belum ada: {path}'
    expected = [line.split('|') for line in EXPECTED.splitlines()]
    expected.sort(key=lambda e: e[1])
    manual = {e[0]: e[5] for e in expected}
    with ZipFile(path) as z:
        assert z.testzip() is None, 'ZIP rusak'
        names = z.namelist()
        assert len(names) == len(set(names))
        assert '[Content_Types].xml' in names and '_rels/.rels' in names
        assert not any('vba' in n.lower() or 'externallink' in n.lower() for n in names), 'macro/external link'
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
        assert [s.attrib['name'] for s in sheets] == SHEETS, [s.attrib['name'] for s in sheets]
        rels = {e.attrib['Id']: e.attrib['Target'] for e in xml['xl/_rels/workbook.xml.rels']}
        sheet_xml = {}
        for s in sheets:
            sheet_xml[s.attrib['name']] = xml[posixpath.normpath(posixpath.join('xl', rels[s.attrib[f'{{{R}}}id']]))]
        assert_order(book, ORDER_WORKBOOK, 'xl/workbook.xml')
        styles = xml['xl/styles.xml']
        assert_order(styles, ORDER_STYLES, 'xl/styles.xml')
        for dxf in styles.findall('s:dxfs/s:dxf', NS):
            assert_order(dxf, ORDER_DXF, 'xl/styles.xml dxf')
        assert styles.find('s:dxfs', NS) is not None, 'dxfs wajib ada (CF memakai dxfId)'
        xfs = styles.find('s:cellXfs', NS)
        formats = {int(e.attrib['numFmtId']): e.attrib['formatCode'] for e in styles.find('s:numFmts', NS)}
        calc = book.find('s:calcPr', NS)
        assert calc.get('fullCalcOnLoad') == '1', 'fullCalcOnLoad hilang'
        for name, sheet in sheet_xml.items():
            assert sheet.find('s:sheetData/s:row', NS) is not None, name
            assert sheet.find('s:autoFilter', NS) is not None, name
            assert sheet.find('s:sheetViews/s:sheetView/s:pane', NS).get('state') == 'frozen', name
            assert sheet.find('s:cols', NS) is not None, name
            assert_order(sheet, ORDER_WORKSHEET, name)
            rules = list(sheet.iter(f'{Q}cfRule'))
            for rule in rules:
                assert_order(rule, ORDER_CFRULE, f'{name} cfRule')
            priorities = [int(rule.get('priority')) for rule in rules]
            assert len(priorities) == len(set(priorities)), (name, 'priority cfRule duplikat', priorities)
            assert priorities == sorted(priorities), (name, 'priority cfRule tidak naik', priorities)
            for rule in rules:
                assert int(rule.get('dxfId')) < len(styles.findall('s:dxfs/s:dxf', NS)), (name, 'dxfId di luar dxfs')
            for validation in sheet.findall('.//s:dataValidation', NS):
                assert len(validation.get('errorTitle', '')) <= 32, 'errorTitle > 32 karakter'
                assert len(validation.get('promptTitle', '')) <= 32, 'promptTitle > 32 karakter'
                assert len(validation.get('error', '')) <= 255, 'error > 255 karakter'
                assert len(validation.get('prompt', '')) <= 255, 'prompt > 255 karakter'
                formula1 = validation.findtext('s:formula1', '', NS)
                assert len(formula1) <= 255, 'formula1 > 255 karakter'
            for c in sheet.findall('.//s:sheetData/s:row/s:c', NS):
                f = c.find('s:f', NS)
                is_node = c.find('s:is', NS)
                v = c.find('s:v', NS)
                t = c.get('t', 'n')
                assert not (f is not None and is_node is not None), (name, c.get('r'), 'sel punya <f> dan <is>')
                if f is None:
                    continue
                assert v is not None, (name, c.get('r'), 'sel formula tanpa cached <v>')
                text = v.text or ''
                if t == 'str':
                    assert text != '', (name, c.get('r'), 't="str" tanpa teks')
                elif t == 'b':
                    assert text in ('0', '1'), (name, c.get('r'), 't="b" harus 0/1', text)
                elif t == 'e':
                    assert text.startswith('#'), (name, c.get('r'), 't="e" harus #ERROR', text)
                else:
                    assert t == 'n', (name, c.get('r'), 't tidak dikenal', t)
                    assert '%' not in text and ',' not in text, (name, c.get('r'), 'angka tidak valid', text)
                    float(text), (name, c.get('r'), 'cached bukan angka', text)
            for _, c in cells(sheet).values():
                idx = int(c.get('s', '0'))
                assert idx < len(xfs), 'Style hilang'
                assert xfs[idx].find('s:alignment', NS).get('wrapText') == '1'
        print('PASS integritas ZIP/XML, relasi, urutan sheet, freeze/filter/wrap, fullCalcOnLoad')

        # ---- Checklist ----
        checklist = sheet_xml['Checklist']
        cdata = cells(checklist)
        cheaders = [cdata[f'{chr(64 + i)}1'][0] for i in range(1, 7)]
        assert cheaders == ['ID tugas', 'No', 'Item yang harus selesai', 'Selesai?', 'Tanggal selesai',
                            'Catatan / bukti'], cheaders
        max_row = max(int(''.join(ch for ch in ref if ch.isdigit())) for ref in cdata)
        item_rows = [r for r in range(2, max_row + 1) if f'A{r}' in cdata]
        items = [(cdata[f'A{r}'][0], r, cdata[f'C{r}'][0], cdata[f'D{r}'][0]) for r in item_rows]
        assert items, 'Checklist kosong'
        total_map, done_map = {}, {}
        for ident, _, _, done in items:
            total_map[ident] = total_map.get(ident, 0) + 1
            done_map[ident] = done_map.get(ident, 0) + (done == 'Ya')
        assert set(total_map) == {e[0] for e in expected}, 'ID checklist tidak cocok dengan Backlog'
        for ident, total in total_map.items():
            assert total >= 2, (ident, total)
        for ident, r, text, done in items:
            assert done == expected_done(ident, text), (ident, text, done)
            assert text.strip(), (ident, r)
            assert len(text) < 300, (ident, r, 'item terlalu panjang')
            # Nomor urut per ID.
        seen = {}
        for ident, r, _, _ in items:
            seen[ident] = seen.get(ident, 0) + 1
            assert cdata[f'B{r}'][0] == str(seen[ident]), (ident, r)
        # Tanpa item kosong (baris harus berurutan tanpa lubang).
        assert item_rows == list(range(2, 2 + len(item_rows))), 'Ada baris kosong dalam Checklist'
        # Dropdown Ya/Belum + format kondisional.
        cdv = checklist.find('s:dataValidations/s:dataValidation', NS)
        assert cdv is not None and cdv.get('type') == 'list', 'Dropdown Selesai? hilang'
        assert cdv.findtext('s:formula1', '', NS) == '"Ya,Belum"', cdv.findtext('s:formula1', '', NS)
        last = 1 + len(items)
        assert cdv.get('sqref') == f'D2:D{MAX_ROW}', cdv.get('sqref')
        ccf = checklist.findall('s:conditionalFormatting', NS)
        ccf_rules = [n for node in ccf for n in node]
        assert any('"Ya"' in n.findtext('s:formula', '', NS) and n.get('dxfId') is not None
                   for n in ccf_rules), 'CF Ya hilang'
        assert any('"Belum"' in (n.findtext('s:formula', '', NS)) for n in ccf_rules), 'CF Belum hilang'
        assert any(node.get('sqref') == f'D2:D{MAX_ROW}' for node in ccf), 'CF Selesai? tidak melebar ke baris 2000'
        print(f'PASS Checklist: {len(items)} item, {len(total_map)} ID, >=2 item/ID, dropdown Ya/Belum, CF')

        # ---- Backlog ----
        backlog = sheet_xml['Backlog']
        data = cells(backlog)
        headers = [data[f'{chr(64 + i)}1'][0] for i in range(1, 21)]
        assert headers == ['ID', 'Urutan', 'Prioritas', 'Kategori', 'Pekerjaan', 'Status manual', 'Konteks / bukti',
                           'Langkah', 'Hasil penerimaan', 'Dependensi', 'PIC usulan', 'Hari mulai', 'Hari target',
                           'Tanggal mulai', 'Deadline usulan', 'Izin / prasyarat', 'Risiko', 'Progres %',
                           'Status otomatis', 'Jumlah item'], headers
        ids = [data[f'A{i}'][0] for i in range(2, 28)]
        assert ids == [e[0] for e in expected] and len(set(ids)) == 26
        progress, status = recompute(done_map, total_map, manual)
        for i, e in enumerate(expected, 2):
            ident, priority, start, end, deps, manual_status = e
            assert data[f'B{i}'][0] == str(i - 1)
            for col, value in [('C', priority), ('F', manual_status), ('J', deps), ('L', start), ('M', end)]:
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
            # Progres % + Status otomatis: cached value harus sama dengan rekomputasi Python.
            pval, pcell = data[f'R{i}']
            assert pcell.find('s:f', NS) is not None, (ident, 'Progres tanpa formula')
            assert abs(float(pval) - progress[ident] / 100) < 5e-5, (ident, pval, progress[ident])
            assert formats[int(xfs[int(pcell.attrib['s'])].attrib['numFmtId'])] == '0%', ident
            sval, scell = data[f'S{i}']
            assert scell.find('s:f', NS) is not None, (ident, 'Status otomatis tanpa formula')
            assert sval == status[ident], (ident, sval, status[ident])
            assert data[f'T{i}'][0] == str(total_map[ident]), (ident, data[f'T{i}'][0], total_map[ident])
            assert f'T{i}' in formulas(backlog), (ident, 'Jumlah item harus formula COUNTIF')
            assert f'COUNTIF(Checklist!$A$2:$A${MAX_ROW},"{ident}")' == formulas(backlog)[f'T{i}'], (
                ident, formulas(backlog)[f'T{i}'])
            # Formula harus konkret: rujukan baris sendiri, tanpa placeholder.
            assert f'R{i}' in formulas(backlog)[f'S{i}'] and f'F{i}' in formulas(backlog)[f'S{i}'], ident
        graph = {e[0]: [] if e[4] == '-' else e[4].split(',') for e in expected}
        def visit(node, stack):
            assert node not in stack, 'Siklus dependensi'
            for dep in graph[node]:
                visit(dep, stack + [node])
        for node in graph:
            visit(node, [])
        for ref, text in formulas(backlog).items():
            assert '{' not in text and '}' not in text, (ref, 'placeholder dalam formula')
            if 'Checklist!' in text:
                assert 'Checklist!$A$2:$A$2000' in text, (ref, 'kolom ID tidak melebar', text)
                if ref.startswith('T'):
                    assert '$D$' not in text, (ref, 'Jumlah item tidak boleh menyaring kolom D', text)
                else:
                    assert 'Checklist!$D$2:$D$2000' in text, (ref, 'kolom Selesai? tidak melebar', text)
        validation = backlog.find('s:dataValidations/s:dataValidation', NS)
        assert validation.get('sqref') == 'F2:F27' and validation.get('type') == 'list'
        for value in STATUSES:
            assert value in validation.findtext('s:formula1', '', NS), value
        bcf = backlog.findall('s:conditionalFormatting', NS)
        bcf_rules = [n for node in bcf for n in node]
        assert len(bcf_rules) >= 6, len(bcf_rules)
        for word in ['Selesai', 'Dikerjakan', 'Perlu verifikasi', 'Terblokir']:
            assert any(word in n.findtext('s:formula', '', NS) for n in bcf_rules), word
        print('PASS Backlog: 20 kolom, cap cached Progres %/Status otomatis, dropdown status manual, CF status')

        # ---- Ringkasan ----
        summary = sheet_xml['Ringkasan']
        sdata = cells(summary)
        sf = formulas(summary)
        assert any('Backlog!S' in f for f in sf.values()), 'Ringkasan tidak memakai kolom Status otomatis (Backlog!S)'
        for ref, text in sf.items():
            if 'Checklist!' in text:
                assert '2000' in text, (ref, 'jangkauan Checklist Ringkasan tidak melebar', text)
        counts = {s: 0 for s in STATUSES}
        for value in status.values():
            counts[value] += 1
        labels = {sdata[f'A{r}'][0]: r for r in range(1, 60) if f'A{r}' in sdata}
        expect = {
            'Total pekerjaan backlog ini': '26',
            'P0 — prioritas utama': '9',
            'P1 — mutu, alur utama, gate rilis': '15',
            'P2 — tooling mirror': '2',
        }
        for label, value in expect.items():
            assert label in labels, label
            row = labels[label]
            assert sdata[f'B{row}'][0] == value, (label, sdata[f'B{row}'][0], value)
            assert f'B{row}' in sf, (label, 'tanpa formula')
        for s in STATUSES:
            assert s in labels, s
            assert sdata[f'B{labels[s]}'][0] == str(counts[s]), (s, sdata[f'B{labels[s]}'][0], counts[s])
        total_items = len(items)
        done_items = sum(done_map.values())
        tasks_done = sum(1 for v in status.values() if v == 'Selesai')
        prio_total, prio_done = {}, {}
        for e in expected:
            prio_total[e[1]] = prio_total.get(e[1], 0) + total_map[e[0]]
            prio_done[e[1]] = prio_done.get(e[1], 0) + done_map.get(e[0], 0)
        extra = {
            'Total item checklist': (str(total_items), None),
            'Item selesai': (str(done_items), None),
            'Progres keseluruhan (item)': (None, done_items / total_items),
            'Tugas selesai (Status otomatis = Selesai)': (str(tasks_done), None),
            'Persentase tugas selesai': (None, tasks_done / 26),
            'Progres P0 (item)': (None, prio_done.get('P0', 0) / prio_total['P0']),
            'Progres P1 (item)': (None, prio_done.get('P1', 0) / prio_total['P1']),
            'Progres P2 (item)': (None, prio_done.get('P2', 0) / prio_total['P2']),
        }
        for label, (text, ratio) in extra.items():
            assert label in labels, label
            row = labels[label]
            value = sdata[f'B{row}'][0]
            if text is not None:
                assert value == text, (label, value, text)
            else:
                assert abs(float(value) - ratio) < 1e-3, (label, value, ratio)
            assert f'B{row}' in sf, (label, 'tanpa formula')
        note_rows = [sdata[f'A{r}'][0] for r in range(1, 60) if f'A{r}' in sdata]
        joined = ' '.join(v for v, _ in sdata.values())
        assert 'Isi kolom Selesai? di sheet Checklist' in joined
        assert 'sampai baris 2000' in joined, 'Catatan harus menyebut batas baris 2000'
        assert 'bukan persentase website' in joined or 'bukan progres terukur' in joined
        print(f'PASS Ringkasan: total {total_items} item, {done_items} selesai, '
              f'{round(done_items / total_items * 100)}% progres, {tasks_done} tugas Selesai')

        # ---- Timeline + Catatan ----
        timeline = cells(sheet_xml['Timeline15hari'])
        for index, day in enumerate(days, 3):
            assert int(timeline[f'{chr(64 + index)}1'][0]) == (day - date(1899, 12, 30)).days
        for i, e in enumerate(expected, 2):
            assert timeline[f'A{i}'][0] == e[0]
            for day in range(1, 16):
                text = timeline[f'{chr(66 + day)}{i}'][0]
                assert (text != '—') == (int(e[2]) <= day <= int(e[3])), (e[0], day)
        notes_sheet = sheet_xml['Catatan']
        notes = ' '.join(v for v, _ in cells(notes_sheet).values())
        for phrase in ['Pembaruan 19 Nov 2026', 'SUDAH SELESAI', '312/312', '311/312', '4 Minor',
                       'bukan izin', '7 Desember 2026', 'Checklist']:
            assert phrase in notes, phrase
        print('PASS Timeline 15 hari konsisten, Catatan memuat Pembaruan 19 Nov 2026')

    # ---- Uji "otomatis": ubah satu item, hitung ulang dengan logika formula yang sama ----
    zero_progress = [i for i in total_map if done_map.get(i, 0) == 0 and i != 'B10']
    assert zero_progress, 'Harus ada tugas tanpa item selesai untuk menguji fallback Status manual'
    fallback = zero_progress[0]
    assert status[fallback] == manual[fallback], (fallback, status[fallback], manual[fallback])
    assert status['B10'] != 'Selesai'
    flip_ident = 'B10'
    done2 = dict(done_map)
    done2[flip_ident] = 1  # satu item B10 ditandai Ya
    prog2, stat2 = recompute(done2, total_map, manual)
    assert prog2[flip_ident] > 0 and stat2[flip_ident] == 'Dikerjakan', (prog2[flip_ident], stat2[flip_ident])
    assert stat2[fallback] == manual[fallback], 'Status manual harus dipakai saat progres 0'
    assert stat2['B23'] == 'Dikerjakan' and done2['B23'] > 0
    done3 = dict(total_map)
    prog3, stat3 = recompute(done3, total_map, manual)
    assert all(v == 100 for v in prog3.values()) and all(v == 'Selesai' for v in stat3.values())
    print(f'PASS simulasi otomatis: centang 1 item {flip_ident} → Dikerjakan {prog2[flip_ident]}%; '
          'semua item → Selesai 100% (bukan kalkulasi ulang Excel asli)')
    print(f'PASS SELURUH PEMERIKSAAN: {path.name}')

if __name__ == '__main__':
    try:
        if sys.argv[1:] == ['--calendar-only']:
            calendar()
            print('PASS kalender independen: 15 Senin–Jumat, 17 Nov–7 Des 2026')
        else:
            assert len(sys.argv) <= 2, 'Pemakaian: verifikasi_backlog_marketing.py [path.xlsx | --calendar-only]'
            verify(Path(sys.argv[1]) if len(sys.argv) == 2 else FILE)
    except (AssertionError, OSError, ValueError, KeyError, IndexError, ET.ParseError) as error:
        print(f'FAIL: {error}', file=sys.stderr)
        sys.exit(1)
