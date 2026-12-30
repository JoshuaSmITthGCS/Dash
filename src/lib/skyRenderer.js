/**
 * The living sky, drawn on the graphics card. `hour` (0 to 24) sets the light, `mood`
 * (-1 storm to 1 clear) sets the weather, and `ridges` are 0..1 price shapes that become
 * the land, nearest first. See skyMood.js for how a trading day turns into a mood.
 */
const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'
const FRAG = `precision highp float;
uniform vec2 res; uniform float t, hour, mood, land, aside; uniform vec3 ground; uniform sampler2D ridge;
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
 return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<6;i++){s+=a*ns(p);p=mat2(1.6,1.2,-1.2,1.6)*p+7.3;a*=.5;}return s;}
float shape(float x,float row){return texture2D(ridge,vec2(clamp(x,.004,.996),(row+.5)/4.)).r;}
void main(){
 vec2 uv=gl_FragCoord.xy/res; float asp=res.x/res.y;
 float storm=clamp(-mood,0.,1.), clear=clamp(mood,0.,1.);
 float alt=sin((hour-6.)/12.*3.14159);               // sun height, -1..1
 float day=smoothstep(-.12,.42,alt), night=1.-smoothstep(-.3,.02,alt);
 float gold=exp(-pow((alt-.06)/.2,2.));              // sunrise and sunset
 float hz=land;                                       // where land meets sky
 float y=clamp((uv.y-hz)/(1.-hz),0.,1.);
 vec3 top=mix(vec3(.012,.022,.065),vec3(.07,.25,.60),day);
 vec3 mid=mix(vec3(.035,.06,.14),vec3(.30,.55,.84),day);
 vec3 low=mix(vec3(.07,.10,.19),vec3(.74,.86,.93),day);
 bool morning=hour<12.;
 top=mix(top,morning?vec3(.15,.20,.42):vec3(.13,.11,.32),gold*.75);
 mid=mix(mid,morning?vec3(.70,.55,.66):vec3(.72,.34,.42),gold*.85);
 low=mix(low,morning?vec3(1.,.77,.58):vec3(1.,.56,.24),gold*.95);
 vec3 c=mix(low,mid,smoothstep(0.,.38,y)); c=mix(c,top,smoothstep(.28,1.,y));
 // light source: the sun by day, the moon by night
 float f=clamp((hour-6.)/12.,0.,1.); bool isSun=alt>-.12;
 float nf=fract((hour-18.)/12.);
 vec2 sp=isSun?vec2(mix(.12,.88,f),hz+max(alt,-.12)*(1.-hz)*.74+.02):vec2(mix(.6,.92,nf),hz+(.32+.42*sin(nf*3.14))*(1.-hz));
 sp.x=mix(sp.x,.56+.34*sp.x,aside);                   // clear of the heading on short skies
 if(asp<.8){sp.y=min(sp.y,.60);sp.x=mix(sp.x,.8,.5);}
 vec2 d=(uv-sp)*vec2(asp,1.); float r=length(d);
 vec3 sunc=mix(vec3(1.,.50,.18),vec3(1.,.96,.86),smoothstep(0.,.5,alt));
 // clouds on a plane overhead, so they flatten toward the horizon
 float per=1./(y*1.15+.16);
 vec2 cp=vec2((uv.x-.5)*asp*per*1.05,per*1.7)+vec2(t*(.006+.018*storm),t*.004);
 vec2 w=vec2(fbm(cp*.7),fbm(cp*.7+9.1));
 float den=fbm(cp*1.05+w*.9);
 float cover=mix(.44,.60,smoothstep(0.,.8,clear)); cover=mix(cover,.16,smoothstep(0.,.75,storm));
 float cl=smoothstep(cover,cover+mix(.24,.42,storm),den);
 vec2 toL=normalize(vec2(sp.x-uv.x,.25*(sp.y-uv.y))+1e-4);
 float den2=fbm((cp+toL*vec2(.22,-.18))*1.05+w*.9);
 float lit=clamp(.55+(den-den2)*3.2,0.,1.);
 vec3 bright=mix(vec3(.20,.24,.36),vec3(1.,.99,.97),day); bright=mix(bright,vec3(1.,.70,.50),gold*.85);
 vec3 shade=mix(vec3(.045,.06,.12),vec3(.56,.65,.78),day); shade=mix(shade,vec3(.42,.27,.42),gold*.8);
 vec3 stB=mix(vec3(.19,.22,.31),vec3(.50,.54,.60),day), stS=mix(vec3(.05,.065,.11),vec3(.17,.20,.26),day);
 bright=mix(bright,stB,storm*.92); shade=mix(shade,stS,storm);
 c=mix(c,mix(mix(stS,stB,.75),stS*1.15,smoothstep(.1,.9,y)),smoothstep(0.,.8,storm)*.92);
 // stars and Milky Way
 if(night>0.){vec2 g=gl_FragCoord.xy/res.y*170.;vec2 id=floor(g);float s=h21(id);
  float tw=.65+.35*sin(t*1.6+s*90.);vec2 o=fract(g)-.5-.5*(vec2(h21(id+3.),h21(id+7.))-.5);
  float st=step(.955,s)*smoothstep(.17,.0,length(o))*tw*(.35+1.3*fract(s*91.));
  float mw=exp(-pow((uv.y-.45-.5*uv.x+.0)*3.4,2.))*fbm(uv*vec2(asp,1.)*4.)*.20;
  c+=(st+mw*vec3(.55,.62,.95))*night*(1.-storm)*smoothstep(0.,.18,y);}
 float vis=1.-.98*smoothstep(0.,.65,storm);
 if(isSun){c+=sunc*(exp(-r*5.5)*.42+exp(-r*19.)*.65)*vis; c=mix(c,sunc*1.12,smoothstep(.034,.031,r)*vis);}
 else {c+=vec3(.55,.66,.95)*(exp(-r*7.)*.22)*vis; vec2 q=d*32.; float m=smoothstep(.031,.029,r);
  float cr=.80+.32*fbm(q*1.3+3.); c=mix(c,vec3(.93,.94,.90)*cr,m*vis);}
 vec3 cc=mix(shade,bright,lit); cc+=sunc*exp(-r*4.5)*.30*(isSun?1.:.12)*vis*(1.-cl*.5);
 c=mix(c,cc,cl*smoothstep(0.,.10,y)*mix(.93,.98,storm));
 // aurora on the best nights
 if(night>0.&&clear>.55){float b=fbm(vec2(uv.x*3.+t*.03,t*.05));float yy=y-.30-.28*b;
  float a=exp(-yy*5.)*step(0.,yy)*smoothstep(0.,.05,yy)*(.55+.45*ns(vec2(uv.x*46.+b*9.,t*.35)));
  c+=mix(vec3(.10,.95,.55),vec3(.45,.30,.95),clamp(yy*2.6,0.,1.))*a*.62*(clear-.55)*2.2*night*(1.-cl*.6);}
 // lightning
 float k=floor(t*.35),fl=step(.62,h21(vec2(k,2.)))*exp(-fract(t*.35)*11.)*smoothstep(.55,.95,storm);
 c+=vec3(.65,.72,.95)*fl*(.25+.7*cl)*exp(-abs(uv.x-h21(vec2(k,5.)))*2.);
 // land: four ridges, near one is the portfolio
 vec3 haze=mix(low,mix(stS,stB,.55),storm*.85);
 bool pale=dot(ground,vec3(1.))>1.5; if(pale)haze*=vec3(.42,.52,.58);
 for(int i=3;i>=0;i--){float fi=float(i);
  float base=hz-.055+fi*.026, amp=.055+.035*(3.-fi)*.55;
  float hgt=base+(shape(uv.x,fi)-.32)*amp*1.55+ (fi>0.?(fbm(vec2(uv.x*asp*(9.+fi*5.),fi*5.))-.5)*.016:0.);
  vec3 near=mix(vec3(.012,.020,.032),vec3(.055,.115,.12),day); near=mix(near,vec3(.10,.055,.085),gold*.6); near=mix(near,near*.55+.012,storm);
  if(pale)near=ground; else near=mix(near,ground,smoothstep(hz*.8,0.,uv.y));
  vec3 lc=mix(near,haze,pale?(fi>0.?.55+fi*.12:0.):fi*.235*(.85+.15*day));
  float dpt=clamp((hgt-uv.y)/.25,0.,1.); if(i>0)lc*=1.-.25*dpt*(1.-fi*.3);
  float e=smoothstep(-.8/res.y,.8/res.y,hgt-uv.y);
  c=mix(c,lc,e);
  if(i==0){float ln=smoothstep(2.6/res.y,.6/res.y,abs(hgt-uv.y)); c=mix(c,mix(sunc,vec3(.86,.92,1.),max(night,storm)),ln*.95);}
 }
 // rain
 if(storm>.3){float a=0.;for(int i=0;i<3;i++){float s=float(i);vec2 q=vec2(uv.x*asp+uv.y*.10,uv.y)*vec2(55.+s*34.,2.4+s*.9);q.y+=t*(4.6+s*1.5);
  float col=h21(vec2(floor(q.x),s));q.y+=col*9.;a+=step(.72,h21(vec2(floor(q.x),floor(q.y)+s*7.)))*smoothstep(.5,.1,abs(fract(q.x)-.5)*2.6)*smoothstep(0.,.5,fract(q.y))*smoothstep(1.,.75,fract(q.y));}
  c+=vec3(.65,.74,.88)*a*.13*(storm-.3)*1.4*(.45+.55*day);}
 c+=(h21(gl_FragCoord.xy+fract(t))-.5)/200.;
 gl_FragColor=vec4(c,1.);
}`

const ROWS = 4
const COLUMNS = 256

// Drawn until this device has seen the published report once. Plain hills, not a price history.
const PLAIN_LAND = Array.from({ length: 96 }, (_, index) => 0.45 + 0.26 * Math.sin(index / 13) + 0.12 * Math.sin(index / 5 + 2) + 0.05 * Math.sin(index / 2.1))

/** Four rows of COLUMNS bytes: one resampled shape per ridge, repeating when there are fewer. */
export function ridgePixels(ridges) {
  const pixels = new Uint8Array(COLUMNS * ROWS)
  for (let row = 0; row < ROWS; row += 1) {
    const shape = ridges.length ? ridges[row % ridges.length] : PLAIN_LAND
    for (let column = 0; column < COLUMNS; column += 1) {
      const at = column / (COLUMNS - 1) * (shape.length - 1)
      const low = Math.floor(at)
      pixels[row * COLUMNS + column] = 255 * (shape[low] + ((shape[low + 1] ?? shape[low]) - shape[low]) * (at - low))
    }
  }
  return pixels
}

/** Height of the nearest ridge at `x` (0..1) as a share of the canvas. Mirrors the shader, so labels can stand on the land. */
export function ridgeHeight(shape, x, land = 0.3) {
  const at = Math.max(0, Math.min(1, x)) * (shape.length - 1)
  const low = Math.floor(at)
  const value = shape[low] + ((shape[low + 1] ?? shape[low]) - shape[low]) * (at - low)
  return land - 0.055 + (value - 0.32) * (0.055 + 0.035 * 3 * 0.55) * 1.55
}

/** How far a label `width` (0..1) wide must rise from the ground at `x` to clear the land beside it. */
export function ridgeClearance(shape, x, width, land = 0.3) {
  const here = ridgeHeight(shape, x, land)
  return Math.max(...Array.from({ length: 9 }, (_, step) => ridgeHeight(shape, x + width * step / 8, land))) - here
}

function compile(gl, type, source) {
  const shader = gl.createShader(type)
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  return shader
}

/** Returns { draw, resize, dispose }, or null where WebGL is missing so the caller can fall back. */
export function createSky(canvas, ridges, { land = 0.3, ground = [0.05, 0.1, 0.11], aside = false } = {}) {
  const gl = canvas.getContext?.('webgl', { antialias: false })
  if (!gl) return null
  const program = gl.createProgram()
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERT))
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAG))
  gl.bindAttribLocation(program, 0, 'p')
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  const at = Object.fromEntries(['res', 't', 'hour', 'mood', 'land', 'ground', 'aside'].map((name) => [name, gl.getUniformLocation(program, name)]))
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, COLUMNS, ROWS, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, ridgePixels(ridges))
  for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, name, gl.LINEAR)
  for (const name of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, name, gl.CLAMP_TO_EDGE)

  return {
    resize(width, height) {
      canvas.width = Math.max(1, Math.round(width))
      canvas.height = Math.max(1, Math.round(height))
      gl.viewport(0, 0, canvas.width, canvas.height)
    },
    draw({ hour, mood, time }) {
      gl.uniform2f(at.res, canvas.width, canvas.height)
      gl.uniform1f(at.t, time)
      gl.uniform1f(at.hour, hour)
      gl.uniform1f(at.mood, mood)
      gl.uniform1f(at.land, land)
      gl.uniform3fv(at.ground, ground)
      gl.uniform1f(at.aside, aside ? 1 : 0)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    dispose() {
      gl.deleteTexture(texture)
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    },
  }
}
