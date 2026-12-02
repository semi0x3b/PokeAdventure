import sys,base64,re
for line in open(sys.argv[1]):
    m=re.match(r'QA_IMAGE (\S+) (\S+)',line)
    if m: open(m.group(1)+'.jpg','wb').write(base64.b64decode(m.group(2))); print(m.group(1))
