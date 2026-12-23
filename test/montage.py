import sys;from PIL import Image
o,h,*f=sys.argv[1:];I=[Image.open(x).convert('RGB') for x in f];h=int(h);I=[i.resize((int(i.width*h/i.height),h)) for i in I];m=Image.new('RGB',(sum(i.width+6 for i in I),h),'white');x=0
for i in I:m.paste(i,(x,0));x+=i.width+6
m.save(o)
