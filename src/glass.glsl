// The surface is a smooth union of a flattened forearm, palm volumes and
// three tapered bones per finger. Coordinates are local to the hand.
varying vec2 plane;
uniform vec4 joints[20];
uniform float lights[5];
uniform float side;
uniform float lift;
uniform float pixel;

float blend(float a,float b,float k) {
  float h=max(k-abs(a-b),0.)/k;
  return min(a,b)-h*h*k*.25;
}
float bone(vec3 p,vec4 a,vec4 b){
  vec3 d=b.xyz-a.xyz;
  float t=clamp(dot(p-a.xyz,d)/max(dot(d,d),.0001),0.,1.);
  return length(p-a.xyz-d*t)-mix(a.w,b.w,t);
}
float oval(vec3 p,vec3 r){
  float a=length(p/r),b=length(p/(r*r));
  return a*(a-1.)/max(b,.0001);
}
float hand(vec3 p){
  vec3 arm=p;
  arm.z*=1.34;
  float d=bone(arm,vec4(1.13,-1.65,.53,.94),vec4(.39,1.48,.81,.81));
  vec3 q=p-vec3(.17,2.46,.83);
  q.x+=.175*q.y;
  d=blend(d,oval(q,vec3(1.32,1.47,.61)),.32);
  d=blend(d,oval(p-vec3(.20,3.14,.99),vec3(1.43,.815,.51)),.37);
  d=blend(d,oval(p-vec3(-.62,2.58,.66),vec3(.69,1.04,.55)),.25);
  for(int f=0;f<5;f++){
    int i=f*4;
    vec4 a=joints[i],b=joints[i+1],c=joints[i+2],e=joints[i+3];
    float digit=blend(bone(p,a,b),bone(p,b,c),.105);
    digit=blend(digit,bone(p,c,e),.073);
    d=blend(d,digit,f==0?.28:.20);
  }
  return d;
}
vec3 normalAt(vec3 p){
  vec2 e=vec2(.009,0.);
  return normalize(vec3(hand(p+e.xyy)-hand(p-e.xyy),hand(p+e.yxy)-hand(p-e.yxy),hand(p+e.yyx)-hand(p-e.yyx)));
}
float band(float v,float w){return exp(-v*v/(w*w));}
void main(){
  vec3 p=vec3(plane.x*side,plane.y-lift,2.7);
  // Orthographic rays terminate just behind the fingertips.
  float nearest=8.;
  for(int i=0;i<38;i++){
    float d=hand(p);
    nearest=min(nearest,d);
    if(d<.003||p.z<-.6)break;
    p.z-=max(.002,d*.88);
  }
  if(nearest>pixel*1.5)discard;
  float alpha=1.-smoothstep(.003,pixel*1.5,nearest);
  vec3 n=normalAt(p);
  n.x*=side;
  float edge=pow(1.-abs(n.z),1.65);
  vec3 r=reflect(vec3(0.,0.,-1.),n);
  // Long studio strip reflections across curved glass.
  float variation=.08*sin(2.2*p.x+1.75*p.y)+.04*sin(p.y*6.+p.x);
  float strip=band(r.x+.86-.13*r.y+variation,.15)*.50+band(r.x-.89+.12*r.y,.22)*.51;
  float fine=band(r.x+.74-.13*r.y+variation,.024)*.61+band(r.x-.79-variation,.021)*.54;
  float top=band(r.y-.89,.16)*.47+band(r.y-.99,.04)*.58;
  float glint=pow(max(0.,dot(n,normalize(vec3(-.29,.56,.78)))),45.);
  float seam=band(n.z-.31,.09)*.45;
  float spec=strip*.55+fine*.43+top*.66+glint*.52+seam;
  // Champagne glass: a lightly smoked core, honey reflections and ivory rim.
  vec3 color=vec3(.215,.112,.048)+vec3(.35,.234,.122)*(.45+.55*n.x);
  color+=vec3(.99,.68,.32)*strip+vec3(1.,.946,.80)*(fine*.62+top*.86+glint*.64+seam);
  color=mix(color,vec3(.995,.924,.775),min(1.,edge*1.8));
  float a=.365+.61*edge+.45*spec;
  float arc=band(p.y-1.37-.14*sin(p.x*3.2)-.18*p.x,.045);
  float gold=arc*band(p.x-.38,.61)+.44*band(p.y-1.4,.26)*band(p.x-.22,.7);
  color+=vec3(.55,.32,.12)*gold;
  color+=vec3(.36,.235,.11)*band(p.x-.28+.24*p.y,.12)*band(p.y-1.05,1.05);
  // Fine recessed tendons under the transparent back of the hand.
  float tendon=0.;
  for(int i=1;i<5;i++){
    vec3 root=joints[i*4].xyz;
    float t=clamp((p.y-.98)/(root.y-.98),0.,1.);
    float lane=mix(.48+float(i-2)*.13,root.x,t*t*.25+.75*t);
    tendon+=band(p.x-lane,.019)*smoothstep(.82,1.8,p.y)*(1.-smoothstep(2.7,3.55,p.y));
  }
  color+=vec3(.30,.21,.12)*tendon;
  float heat=0.;
  for(int f=0;f<5;f++){
    vec3 tip=joints[f*4+3].xyz;
    float glow=length((p.xy-tip.xy)*vec2(1.,.65));
    heat+=lights[f]*(.96*band(glow,.41)+.30*band(glow,.84));
  }
  color+=vec3(.92,.42,.155)*heat;
  a+=.28*heat;
  gl_FragColor=vec4(clamp(color,0.,.998),min(.99,a)*alpha);
}
