import zlib, struct
def colors(data):
  # Playwright PNG(8비트 RGB/RGBA, 비인터레이스)의 서로 다른 색 수
  pos=8; w=h=0; ctype=6; idat=b''
  while pos<len(data):
    n=struct.unpack('>I',data[pos:pos+4])[0]; t=data[pos+4:pos+8]; body=data[pos+8:pos+8+n]; pos+=12+n
    if t==b'IHDR': w,h,_,ctype=struct.unpack('>IIBB',body[:10])
    elif t==b'IDAT': idat+=body
  bpp=4 if ctype==6 else 3; raw=zlib.decompress(idat); stride=w*bpp; prev=bytearray(stride); seen=set(); i=0
  for y in range(h):
    f=raw[i]; line=bytearray(raw[i+1:i+1+stride]); i+=1+stride
    for x in range(stride):
      a=line[x-bpp] if x>=bpp else 0; b=prev[x]; c=prev[x-bpp] if x>=bpp else 0
      if f==1: line[x]=(line[x]+a)&255
      elif f==2: line[x]=(line[x]+b)&255
      elif f==3: line[x]=(line[x]+((a+b)>>1))&255
      elif f==4:
        pa=abs(b-c); pb=abs(a-c); pc=abs(a+b-2*c); pr=a if pa<=pb and pa<=pc else (b if pb<=pc else c); line[x]=(line[x]+pr)&255
    for x in range(0,stride,bpp): seen.add(bytes(line[x:x+3]))
    prev=line
  return len(seen)
