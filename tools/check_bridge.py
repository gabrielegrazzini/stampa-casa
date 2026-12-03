#!/usr/bin/env python3
"""Checks the bridge without sending a printable job. Python stdlib only."""
import json, sys
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError
if len(sys.argv) != 2:
    raise SystemExit('Uso: python3 tools/check_bridge.py http://IP_ESP32')
base = sys.argv[1]
origin = 'https://gabrielegrazzini.github.io'
results=[]
def check(name, path, status, method='GET', headers=None):
    req=Request(base+path,method=method,headers=headers or {},data=b'' if method=='POST' else None)
    try: r=urlopen(req, timeout=8)
    except HTTPError as e: r=e
    with r:
        body=r.read(); actual=r.status; fields=dict(r.headers)
    assert actual==status, f'{name}: HTTP {actual}, expected {status}'
    results.append({'test':name,'status':actual})
    return body, fields
body,_=check('local health','/health',200)
assert json.loads(body)['version']=='prova-02'
_,h=check('allowed origin','/health',200,headers={'Origin':origin})
assert h.get('Access-Control-Allow-Origin')==origin
_,h=check('blocked origin','/health',403,headers={'Origin':'https://example.invalid'})
assert 'Access-Control-Allow-Origin' not in h
_,h=check('preflight','/test-print',204,method='OPTIONS',headers={
 'Origin':origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,x-request-id'})
assert h.get('Access-Control-Allow-Origin')==origin
assert 'authorization' in h.get('Access-Control-Allow-Headers','').lower()
check('missing pairing code','/test-print',401,method='POST',headers={'Origin':origin})
check('foreign origin cannot print','/test-print',403,method='POST',headers={'Origin':'https://example.invalid'})
check('origin required for printing','/test-print',403,method='POST')
root=Path(__file__).resolve().parents[1]; (root/'evidence').mkdir(exist_ok=True)
(root/'evidence/bridge-checks.json').write_text(json.dumps(results,indent=2)+'\n')
print(f'PASS: {len(results)} checks; no printable request sent.')
