#!/usr/bin/env python3
"""Independent decoding with the system CUPS library. Does not print."""
import ctypes as C
import ctypes.util
import os
from generate_fixture import ROOT, W, H, row
lib = C.CDLL(ctypes.util.find_library('cups'))
lib.cupsRasterOpen.argtypes = [C.c_int,C.c_int]; lib.cupsRasterOpen.restype = C.c_void_p
lib.cupsRasterReadHeader2.argtypes = [C.c_void_p,C.c_void_p]; lib.cupsRasterReadHeader2.restype = C.c_uint
lib.cupsRasterReadPixels.argtypes = [C.c_void_p,C.c_void_p,C.c_uint]; lib.cupsRasterReadPixels.restype = C.c_uint
lib.cupsRasterClose.argtypes = [C.c_void_p]
fd = os.open(ROOT/'evidence/test-page.urf', os.O_RDONLY)
r = lib.cupsRasterOpen(fd, 0)
assert r, 'Cannot open URF'
header = C.create_string_buffer(4096)
assert lib.cupsRasterReadHeader2(r,header), 'Invalid URF header'
buf = C.create_string_buffer(W)
for y in range(H):
    assert lib.cupsRasterReadPixels(r,buf,W) == W, f'Truncated row {y}'
    assert buf.raw == row(y), f'Wrong pixels in row {y}'
assert not lib.cupsRasterReadHeader2(r,header), 'Unexpected second page'
lib.cupsRasterClose(r); os.close(fd)
print(f'PASS: CUPS decoded one page and all {W} x {H} grayscale pixels match.')
