from PIL import Image, ImageDraw
import math

S=2048; k=S/512
def sc(v): return v*k
def box(x0,y0,x1,y1): return [sc(x0),sc(y0),sc(x1),sc(y1)]
def pts(p): return [(sc(x),sc(y)) for x,y in p]

def draw(maskable=False):
    img=Image.new('RGB',(S,S),(31,92,153))
    d=ImageDraw.Draw(img,'RGBA')
    # sky gradient
    for y in range(S):
        t=y/S
        r=int(46+(24-46)*t); g=int(122+(84-122)*t); b=int(184+(140-184)*t)
        d.line([(0,y),(S,y)],fill=(r,g,b))
    # content transform for maskable safe zone
    # draw on layer then scale/paste
    layer=Image.new('RGBA',(S,S),(0,0,0,0)); d=ImageDraw.Draw(layer)
    # sun
    d.ellipse(box(356,52,460,156),fill=(255,201,77,255))
    # distant hill
    d.ellipse(box(-160,330,330,560),fill=(74,154,92,255))
    d.ellipse(box(250,350,700,580),fill=(58,138,82,255))
    # pine tree left
    d.rectangle(box(66,300,86,392),fill=(110,72,40,255))
    for (y0,y1,w) in [(190,300,58),(240,345,72),(290,392,86)]:
        d.polygon(pts([(76,y0),(76-w,y1),(76+w,y1)]),fill=(34,110,66,255))
    # house walls
    d.rectangle(box(140,238,392,424),fill=(255,248,236,255))
    # chimney
    d.rectangle(box(330,128,372,205),fill=(176,84,58,255))
    d.rectangle(box(322,116,380,140),fill=(140,62,42,255))
    d.polygon(pts([(140,252),(266,150),(392,252)]),fill=(255,248,236,255))
    # roof (thick)
    d.polygon(pts([(104,252),(266,112),(428,252),(392,252),(266,150),(140,252)]),fill=(193,80,46,255))
    # windows
    for x in (168,318):
        d.rounded_rectangle(box(x,282,x+48,330),radius=sc(8),fill=(255,209,102,255),outline=(31,92,153,255),width=int(sc(7)))
    # door arch
    d.rounded_rectangle(box(234,318,300,424),radius=sc(30),fill=(24,84,110,255))
    d.rectangle(box(234,368,300,424),fill=(24,84,110,255))
    d.ellipse(box(284,372,296,384),fill=(255,201,77,255))
    # sea band + wave crest
    sea=[(0,452)]
    for x in range(0,513,16):
        sea.append((x,452+10*math.sin(x/512*math.pi*2.2)))
    sea+= [(512,512),(0,512)]
    d.polygon(pts(sea),fill=(46,139,154,255))
    wave=[(x,452+10*math.sin(x/512*math.pi*2.2)) for x in range(0,513,8)]
    d.line(pts(wave),fill=(255,255,255,255),width=int(sc(13)),joint='curve')
    if maskable:
        small=layer.resize((int(S*0.8),int(S*0.8)),Image.LANCZOS)
        img.paste(small,(int(S*0.1),int(S*0.08)),small)
    else:
        img.paste(layer,(0,0),layer)
    return img

base=draw(False); mask=draw(True)
base.resize((512,512),Image.LANCZOS).save('public/icon-512.png')
base.resize((192,192),Image.LANCZOS).save('public/icon-192.png')
mask.resize((512,512),Image.LANCZOS).save('public/icon-maskable-512.png')
# preview: 192, 48, 32 enlarged nearest
prev=Image.new('RGB',(760,300),(240,240,240))
prev.paste(base.resize((256,256),Image.LANCZOS),(10,20))
for i,sz in enumerate((96,64,48,32)):
    im=base.resize((sz,sz),Image.LANCZOS).resize((sz*2,sz*2),Image.NEAREST)
    prev.paste(im,(300+i*115,20))
prev.save('/tmp/icon-preview.png')
print('ok')
