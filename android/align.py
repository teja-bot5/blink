import zipfile, struct, zlib, sys
src=zipfile.ZipFile(sys.argv[1]); out=open(sys.argv[2],'wb'); cd=[]
for info in src.infolist():
    data=src.read(info.filename)
    method=0 if (info.filename=='resources.arsc' or info.compress_type==0) else 8
    if method==8: c=zlib.compressobj(9,zlib.DEFLATED,-15); comp=c.compress(data)+c.flush()
    else: comp=data
    name=info.filename.encode(); crc=zlib.crc32(data)&0xffffffff; off=out.tell()
    extra=b'\x00'*((4-((off+30+len(name))%4))%4) if method==0 else b''
    out.write(struct.pack('<IHHHHHIIIHH',0x04034b50,20,0,method,0,0x21,crc,len(comp),len(data),len(name),len(extra))+name+extra+comp)
    cd.append((name,method,crc,len(comp),len(data),off))
cdo=out.tell()
for name,method,crc,cs,us,off in cd: out.write(struct.pack('<IHHHHHHIIIHHHHHII',0x02014b50,20,20,0,method,0,0x21,crc,cs,us,len(name),0,0,0,0,0,off)+name)
cde=out.tell(); out.write(struct.pack('<IHHHHIIH',0x06054b50,0,0,len(cd),len(cd),cde-cdo,cdo,0)); out.close()
