// Reproducible, vector-based motion design and original synthesized audio.
const fs = require('node:fs');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const puppeteer = require('puppeteer');
const out = path.resolve(__dirname, '../exports/firstseries-intro');
fs.mkdirSync(out, {recursive:true});
const rate=48000, duration=5, samples=rate*duration;
const pcm=Buffer.alloc(samples*4);
let seed=71, low=0;
for(let i=0;i<samples;i++) {
  const t=i/rate; let l=0,r=0;
  for(const [start,freq,gain] of [[.32,130.8128,.19],[1.08,261.6256,.12],[1.29,391.9954,.10],[1.52,523.2511,.09]]) {
    const u=t-start;
    if(u>=0) {
      const env=(1-Math.exp(-u*65))*Math.exp(-u*1.65);
      l+=gain*env*(Math.sin(2*Math.PI*freq*u)+.22*Math.sin(2*Math.PI*freq*2*u)*Math.exp(-u*3));
      r+=gain*env*(Math.sin(2*Math.PI*freq*u+.025)+.22*Math.sin(2*Math.PI*freq*2*u)*Math.exp(-u*3));
    }
  }
  seed=(1664525*seed+1013904223)>>>0;
  low=.94*low+.06*(seed/2147483648-1);
  const air=.09*Math.exp(-Math.pow((t-1.05)/.32,2))*low;
  const fade=Math.min(1,Math.max(0,(4.7-t)/.65));
  pcm.writeInt16LE(Math.round(Math.tanh((l+air)*fade)*29000),i*4);
  pcm.writeInt16LE(Math.round(Math.tanh((r+air)*fade)*29000),i*4+2);
}
const header=Buffer.alloc(44); header.write('RIFF');header.writeUInt32LE(36+pcm.length,4);header.write('WAVEfmt ',8);header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(2,22);header.writeUInt32LE(rate,24);header.writeUInt32LE(rate*4,28);header.writeUInt16LE(4,32);header.writeUInt16LE(16,34);header.write('data',36);header.writeUInt32LE(pcm.length,40);
fs.writeFileSync(path.join(out,'signature.wav'),Buffer.concat([header,pcm]));
async function main(){
const browser=await puppeteer.launch({headless:true});
try {
const page=await browser.newPage();await page.setViewport({width:1920,height:1080,deviceScaleFactor:1});
await page.setContent('<html><body style="margin:0;background:black"><canvas width="1920" height="1080"></canvas></body></html>');
await page.evaluate(()=>{
const c=document.querySelector('canvas').getContext('2d');
const ease=x=>{x=Math.max(0,Math.min(1,x));return x*x*x*(x*(x*6-15)+10)};
window.draw=t=>{
c.fillStyle='#000';c.fillRect(0,0,1920,1080);
const fade=ease(t/.28)*(1-ease((t-4.15)/.7));c.globalAlpha=fade;
c.fillStyle='#0b1016';c.fillRect(0,0,1920,1080);
const g=c.createRadialGradient(960,530,20,960,530,700);g.addColorStop(0,'#14232d');g.addColorStop(1,'#0b1016');c.fillStyle=g;c.fillRect(0,0,1920,1080);
const move=ease((t-.85)/1.05),appear=ease((t-.18)/.65);
const scale=1.55*(.88+.12*appear);const ix=960-96.1-332*move,iy=540-96.1;
c.save();c.translate(ix,iy+14*(1-appear));c.scale(scale,scale);c.globalAlpha=fade*appear;
c.fillStyle='#36d6eb';c.beginPath();c.roundRect(0,0,124,124,30);c.fill();
c.fillStyle='#08151b';c.fill(new Path2D('M32 25h58v17H53v15h31v17H53v24H32z'));c.fill(new Path2D('M90 52l28 17-28 17z'));
c.restore();
const reveal=ease((t-1.03)/1.03);c.save();c.beginPath();c.rect(ix+220,420,700*reveal,240);c.clip();c.globalAlpha=fade*reveal;c.font='800 111.6px Arial';c.letterSpacing='-4.65px';c.fillStyle='#f4f6f8';c.fillText('First',ix+229.4,578.75);c.fillStyle='#36d6eb';c.fillText('Series',ix+472.75,578.75);c.restore();
c.globalAlpha=1;
};});
const ff=spawn('ffmpeg',['-y','-loglevel','error','-f','image2pipe','-framerate','30','-vcodec','png','-i','pipe:0','-i',path.join(out,'signature.wav'),'-c:v','libx264','-preset','medium','-crf','17','-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-af','afade=t=out:st=4.15:d=0.6','-movflags','+faststart','-t','5',path.join(out,'FirstSeries-intro-1080p.mp4')],{stdio:['pipe','inherit','inherit']});
const done=once(ff,'close');
for(let f=0;f<150;f++){
await page.evaluate(t=>window.draw(t),f/30);
const png=await page.screenshot({type:'png'});
if(f===90)fs.writeFileSync(path.join(out,'apercu.png'),png);
if(!ff.stdin.write(png))await once(ff.stdin,'drain');
if(f%30===0)console.log(`Rendered ${f}/150`);
}
ff.stdin.end();const [code]=await done;if(code!==0)throw Error('ffmpeg failed '+code);
console.log(path.join(out,'FirstSeries-intro-1080p.mp4'));
}finally{await browser.close();}}
if(!process.argv.includes('--audio-only'))main().catch(e=>{console.error(e);process.exit(1)});
