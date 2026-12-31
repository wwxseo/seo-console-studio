"""Convert DB-IP City Lite CSV.gz (CC BY 4.0, https://db-ip.com) into a local range index."""
import csv, gzip, hashlib, json, socket, sys

def key(s):
    if ':' in s:
        return '6'+socket.inet_pton(socket.AF_INET6,s).hex()
    return '4'+socket.inet_pton(socket.AF_INET,s).hex()

def encode(obj):
    return json.dumps(obj,separators=(',',':'),ensure_ascii=False).encode()

size=524288
with gzip.open(sys.argv[1],'rt',encoding='utf8',newline='') as data,open(sys.argv[2],'xb') as out:
    out.write(bytes(size))
    index=[]
    rows=[]
    prev=''
    def flush():
        block=gzip.compress(encode(rows),compresslevel=4,mtime=0)
        index.append([rows[0][0],out.tell(),len(block)])
        out.write(block)
        rows.clear()
    for start,end,_,code,region,city,*rest in csv.reader(data):
        if not city or code=='ZZ' or len(city)>80: continue
        lo,hi=key(start),key(end)
        if lo<=prev or hi<lo: raise ValueError('Unsorted or overlapping IP ranges')
        prev=hi
        rows.append([lo,hi,code,city])
        if len(rows)==2048: flush()
    if rows: flush()
    header=encode(['DBIP1',index])
    if len(header)>size or not index: raise ValueError('Invalid index size')
    print(out.tell(),len(index),len(header))
    out.seek(0)
    out.write(header.ljust(size))
with open(sys.argv[2],'rb') as f:
    print(hashlib.file_digest(f,'sha256').hexdigest())
