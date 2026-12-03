#!/usr/bin/env python3
"""Independent libcups decoder verifies multi-page JavaScript URF output hashes."""
import ctypes as C,ctypes.util,os,json,hashlib
from pathlib import Path
root=Path(__file__).resolve().parents[1]
meta=json.loads((root/'evidence/render-expected.json').read_text())
lib=C.CDLL(ctypes.util.find_library('cups'))
lib.cupsRasterOpen.argtypes=[C.c_int,C.c_int];lib.cupsRasterOpen.restype=C.c_void_p
lib.cupsRasterReadHeader2.argtypes=[C.c_void_p,C.c_void_p];lib.cupsRasterReadHeader2.restype=C.c_uint
lib.cupsRasterReadPixels.argtypes=[C.c_void_p,C.c_void_p,C.c_uint];lib.cupsRasterReadPixels.restype=C.c_uint
lib.cupsRasterClose.argtypes=[C.c_void_p]
fd=os.open(root/'evidence/documents-both.urf',os.O_RDONLY);r=lib.cupsRasterOpen(fd,0)
head=C.create_string_buffer(4096);row=C.create_string_buffer(meta['width'])
for i,expected in enumerate(meta['hashes']):
 assert lib.cupsRasterReadHeader2(r,head),f'Missing page {i+1}'
 h=hashlib.sha256()
 for y in range(meta['height']):
  assert lib.cupsRasterReadPixels(r,row,meta['width'])==meta['width'],f'Row {y} truncated'
  h.update(row.raw)
 assert h.hexdigest()==expected,f'Wrong pixels in page {i+1}'
assert not lib.cupsRasterReadHeader2(r,head),'Unexpected extra page'
lib.cupsRasterClose(r);os.close(fd)
print(f'PASS: CUPS decoded {len(meta["hashes"])} JavaScript-generated pages; every pixel matches PDF/image reference.')
