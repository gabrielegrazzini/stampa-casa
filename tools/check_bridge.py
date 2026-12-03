#!/usr/bin/env python3
"""Shared LAN API checks, without sending printable document data."""
import json,sys
from pathlib import Path
from urllib.request import Request,urlopen
from urllib.error import HTTPError
if len(sys.argv) not in [2,3]:raise SystemExit('Uso: python3 tools/check_bridge.py http://IP_ESP32 [ORIGINE]')
base=sys.argv[1];origin=sys.argv[2] if len(sys.argv)==3 else 'https://gabrielegrazzini.github.io';results=[]
def check(name,path,status,method='GET',headers=None,data=None):
 h={'Origin':origin};h.update(headers or {})
 req=Request(base+path,method=method,headers=h,data=(b'' if data is None else data) if method=='POST' else None)
 try:r=urlopen(req,timeout=10)
 except HTTPError as e:r=e
 with r:body=r.read();actual=r.status;fields=dict(r.headers)
 assert actual==status,f'{name}: HTTP {actual}, expected {status}; {body[:200]}'
 results.append({'test':name,'status':actual});return (json.loads(body) if body else {}),fields
health,h=check('shared health','/health',200);assert health['mode']=='shared-lan';assert h['Access-Control-Allow-Origin']==origin
check('foreign origin blocked','/health',403,headers={'Origin':'https://example.invalid'})
_,h=check('binary preflight','/jobs/chunk',204,'OPTIONS',{'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,content-type,x-offset,x-job-id'})
assert 'x-offset' in h['Access-Control-Allow-Headers'].lower()
s,_=check('automatic session','/session',200,'POST');auth={'Authorization':'Bearer '+s['token']}
check('no session cannot start','/jobs/start',401,'POST')
check('size limited','/jobs/start',400,'POST',{**auth,'X-Bytes':'999999999','X-Pages':'1'})
j,_=check('reserve streaming job','/jobs/start',200,'POST',{**auth,'X-Bytes':'100','X-Pages':'1'})
jh={**auth,'X-Job-Id':j['id']}
check('second job cannot interleave','/jobs/start',409,'POST',{**auth,'X-Bytes':'100','X-Pages':'1'})
check('wrong block order rejected','/jobs/chunk',409,'POST',{**jh,'X-Offset':'8','Content-Type':'application/octet-stream'},b'abcdefgh')
check('incomplete job cannot commit','/jobs/finish',409,'POST',jh)
check('release job without raster data','/jobs/abort',200,'POST',jh)
t,_=check('toner status','/toner',200);assert t['percent'] is None or 0<=t['percent']<=100
root=Path(__file__).resolve().parents[1];(root/'evidence').mkdir(exist_ok=True)
(root/'evidence/bridge-checks.json').write_text(json.dumps(results,indent=2)+'\n')
print(f'PASS: {len(results)} API checks; no printable raster data sent. Toner: {t["percent"]}%.')
