"""Render the vector-style intro with Pillow and FFmpeg; audio from the companion JS."""
from pathlib import Path
import subprocess
import numpy as np
from PIL import Image, ImageDraw, ImageFont

OUT=Path(__file__).resolve().parent.parent/'exports'/'firstseries-intro'
OUT.mkdir(parents=True,exist_ok=True)
W,H=1920,1080
y,x=np.mgrid[:H,:W]
v=np.clip(1-np.sqrt(((x-960)/700)**2+((y-530)/700)**2),0,1)[...,None]
bg=np.uint8(np.array([11,16,22])+v*np.array([9,19,23]))
font=ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf',224)
logo=Image.new('RGBA',(1800,300))
d=ImageDraw.Draw(logo)
def text(s,x,color):
    for ch in s:
        d.text((x,242),ch,font=font,fill=color,anchor='ls')
        x+=d.textlength(ch,font=font)-9.3
text('First',0,'#f4f6f8');text('Series',487,'#36d6eb')
logo=logo.resize((900,150),Image.Resampling.LANCZOS)
icon=Image.new('RGBA',(496,496));d=ImageDraw.Draw(icon)
d.rounded_rectangle((0,0,495,495),radius=120,fill='#36d6eb')
d.polygon([(a*4,b*4) for a,b in [(32,25),(90,25),(90,42),(53,42),(53,57),(84,57),(84,74),(53,74),(53,98),(32,98)]],fill='#08151b')
d.polygon([(360,208),(472,276),(360,344)],fill='#08151b')
def ease(a):
    a=max(0,min(1,a));return a*a*a*(a*(a*6-15)+10)
p=subprocess.Popen(['ffmpeg','-y','-loglevel','error','-f','rawvideo','-pixel_format','rgb24','-video_size','1920x1080','-framerate','30','-i','pipe:0','-i',str(OUT/'signature.wav'),'-c:v','libx264','-preset','medium','-crf','17','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-af','afade=t=out:st=4.15:d=0.6','-movflags','+faststart','-t','5',str(OUT/'FirstSeries-intro-1080p.mp4')],stdin=subprocess.PIPE)
for frame in range(150):
    t=frame/30;appear=ease((t-.18)/.65);move=ease((t-.85)/1.05)
    im=Image.fromarray(bg);ix=round(960-96.1-332*move);iy=round(540-96.1+14*(1-appear))
    sz=round(192.2*(.88+.12*appear));ic=icon.resize((sz,sz),Image.Resampling.LANCZOS)
    ic.putalpha(ic.getchannel('A').point(lambda a:round(a*appear)));im.paste(ic,(ix,iy),ic)
    reveal=ease((t-1.03)/1.03)
    if reveal>0:
        word=logo.crop((0,0,round(700*reveal),150));word.putalpha(word.getchannel('A').point(lambda a:round(a*reveal)))
        im.paste(word,(ix+229,458),word)
    fade=ease(t/.28)*(1-ease((t-4.15)/.7))
    if fade<1:im=Image.blend(Image.new('RGB',(W,H)),im,fade)
    if frame==90:im.save(OUT/'apercu.png')
    p.stdin.write(im.tobytes())
    if frame%30==0:print(f'Rendered {frame}/150',flush=True)
p.stdin.close()
if p.wait():raise RuntimeError('FFmpeg failed')
print(OUT/'FirstSeries-intro-1080p.mp4')
