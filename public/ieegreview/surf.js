'use strict';
/* ---------- FreeSurfer surfaces (lh.pial, rh.pial): reading and drawing with WebGL ----------
   Only the vertices, the triangles, the c_ras of the volume the surface was made from and the "real RAS" flag are kept.
   The "created by <user> on <date>" line and the footer (file name, command lines) are dropped. */
const isSurf=u=>u.length>16&&u[0]==255&&u[1]==255&&u[2]==254;
function parseSurf(u){const dv=new DataView(u.buffer,u.byteOffset,u.byteLength);let o=3;
 while(o<Math.min(u.length-1,2000)&&!(u[o]==10&&u[o+1]==10))o++;
 if(o>=Math.min(u.length-1,2000))throw Error('Unexpected FreeSurfer surface header.');
 o+=2;const nv=dv.getInt32(o),nf=dv.getInt32(o+4);o+=8;
 if(!(nv>3&&nv<5e6&&nf>0&&nf<1e7)||u.length<o+12*nv+12*nf)throw Error('Truncated or invalid FreeSurfer surface file.');
 const v=new Float32Array(3*nv),f=new Uint32Array(3*nf);
 for(let i=0;i<3*nv;i++,o+=4)v[i]=dv.getFloat32(o);
 for(let i=0;i<3*nf;i++,o+=4){const k=dv.getInt32(o);if(k<0||k>=nv)throw Error('Invalid triangle in the FreeSurfer surface file.');f[i]=k}
 let real=0,cras=null;
 if(u.length>=o+8&&dv.getInt32(o)==2){real=dv.getInt32(o+4);o+=8}
 const t=new TextDecoder('latin1').decode(u.subarray(o,Math.min(u.length,o+4096))),m=t.match(/cras\s*=\s*(\S+)\s+(\S+)\s+(\S+)/);
 if(m&&/valid\s*=\s*1/.test(t)){const c=m.slice(1,4).map(Number);if(c.every(isFinite))cras=c}
 let sx=0;for(let i=0;i<3*nv;i+=3)sx+=v[i];
 /* a sphere (?h.sphere, ?h.sphere.reg) has every vertex about 100 mm from the centre */
 const c=[0,1,2].map(a=>{let s=0;for(let i=a;i<3*nv;i+=3)s+=v[i];return s/nv});let r1=0,r2=0;
 for(let i=0;i<3*nv;i+=3){const r=Math.hypot(v[i]-c[0],v[i+1]-c[1],v[i+2]-c[2]);r1+=r;r2+=r*r}r1/=nv;
 const sphere=Math.sqrt(Math.max(0,r2/nv-r1*r1))<.03*r1;
 return{v,f,nv,nf,cras,real:!!real,hemi:sx/nv<0?'lh':'rh',sphere}}
/* compact copy for sessions: nv, nf, flags, c_ras, then vertices and triangles (little-endian) */
function packSurf(m){const b=new ArrayBuffer(32+12*m.nv+12*m.nf),d=new DataView(b);d.setUint32(0,m.nv,true);d.setUint32(4,m.nf,true);d.setUint32(8,(m.real?1:0)|(m.cras?2:0),true);
 (m.cras||[0,0,0]).forEach((c,i)=>d.setFloat32(12+4*i,c,true));new Float32Array(b,32,3*m.nv).set(m.v);new Uint32Array(b,32+12*m.nv,3*m.nf).set(m.f);return new Uint8Array(b)}
function unpackSurf(u){const b=u.slice().buffer,d=new DataView(b),nv=d.getUint32(0,true),nf=d.getUint32(4,true),fl=d.getUint32(8,true);
 if(b.byteLength<32+12*nv+12*nf)throw Error('The surface in this session is damaged.');
 const v=new Float32Array(b,32,3*nv),f=new Uint32Array(b,32+12*nv,3*nf);let sx=0;for(let i=0;i<3*nv;i+=3)sx+=v[i];
 return{v,f,nv,nf,real:!!(fl&1),cras:fl&2?[0,1,2].map(i=>d.getFloat32(12+4*i,true)):null,hemi:sx/nv<0?'lh':'rh'}}

/* ---------- WebGL layer of the 3D view ----------
   One offscreen canvas. The T1 slices (when shown) are drawn as opaque textured planes, then the surfaces: a depth pass, then the
   front-most layer blended at the chosen opacity. A second pass writes the depth of the surfaces into a buffer that is read back,
   so contacts and shafts behind the surface can be faded. Camera (orthographic, as the 2D view): screen X = W/2 + (p-C).r*k, Y = H/2 - (p-C).u*k */
const GL={};
function glInit(){if(GL.gl&&!GL.gl.isContextLost())return GL.gl;
 const cv=GL.cv||(GL.cv=document.createElement('canvas'));cv.width=cv.height=1;
 const gl=cv.getContext('webgl2',{antialias:true,preserveDrawingBuffer:true,premultipliedAlpha:true});if(!gl)return null;
 const sh=(t,s)=>{const o=gl.createShader(t);gl.shaderSource(o,'#version 300 es\nprecision highp float;\n'+s);gl.compileShader(o);if(!gl.getShaderParameter(o,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(o));return o},
  pr=(v,f)=>{const p=gl.createProgram();gl.attachShader(p,sh(gl.VERTEX_SHADER,v));gl.attachShader(p,sh(gl.FRAGMENT_SHADER,f));gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));return p};
 const VS='uniform mat4 M;layout(location=0)in vec3 P;layout(location=1)in vec3 N;out vec3 n;void main(){n=N;gl_Position=M*vec4(P,1.);}';
 GL.surf=pr(VS,'uniform vec3 L,V,col;uniform float a;in vec3 n;out vec4 o;void main(){vec3 m=normalize(n);float d=abs(dot(m,L)),s=pow(abs(dot(m,normalize(L+V))),24.);vec3 c=col*(.38+.62*d)+.18*s;o=vec4(c*a,a);}');
 GL.dep=pr(VS,'in vec3 n;out vec4 o;void main(){float z=gl_FragCoord.z*16777215.;o=vec4(floor(z/65536.)/255.,mod(floor(z/256.),256.)/255.,mod(z,256.)/255.,1.);}');
 GL.tex=pr('uniform mat4 M;layout(location=0)in vec3 P;layout(location=1)in vec2 T;out vec2 t;void main(){t=T;gl_Position=M*vec4(P,1.);}',
  'uniform sampler2D S;in vec2 t;out vec4 o;void main(){vec4 c=texture(S,t);if(c.a<.5)discard;o=vec4(c.rgb,1.);}');
 GL.qb=gl.createBuffer();GL.tx=[0,1,2].map(()=>gl.createTexture());GL.tk=[];GL.fb=null;GL.gl=gl;GL.mesh=new WeakMap();
 cv.addEventListener('webglcontextlost',e=>e.preventDefault());return gl}
/* vertex buffer of a mesh in display coordinates (m.d) with smooth normals; rebuilt when m.d changes */
function glMesh(gl,m){let g=GL.mesh.get(m);if(g&&g.d===m.d)return g;
 const d=m.d,f=m.f,N=new Float32Array(d.length);
 for(let i=0;i<f.length;i+=3){const a=3*f[i],b=3*f[i+1],c=3*f[i+2],ux=d[b]-d[a],uy=d[b+1]-d[a+1],uz=d[b+2]-d[a+2],vx=d[c]-d[a],vy=d[c+1]-d[a+1],vz=d[c+2]-d[a+2],
  nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;for(const k of[a,b,c]){N[k]+=nx;N[k+1]+=ny;N[k+2]+=nz}}
 const B=new Float32Array(2*d.length);for(let i=0,j=0;i<d.length;i+=3,j+=6){B[j]=d[i];B[j+1]=d[i+1];B[j+2]=d[i+2];B[j+3]=N[i];B[j+4]=N[i+1];B[j+5]=N[i+2]}
 if(!g){g={vb:gl.createBuffer(),ib:gl.createBuffer()};gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,g.ib);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,f,gl.STATIC_DRAW)}
 gl.bindBuffer(gl.ARRAY_BUFFER,g.vb);gl.bufferData(gl.ARRAY_BUFFER,B,gl.STATIC_DRAW);g.d=d;g.n=f.length;GL.mesh.set(m,g);return g}
/* o: {W,H,C,r,u,n,k,zr, meshes:[{m,col:[r,g,b]}], a: opacity, sl:[{key,cv,P:[4 corners]}], depth:bool}
   Returns the canvas and, with depth, a function giving the height of the front surface toward the viewer at a screen point (mm along n from C, or -Infinity) */
function glDraw(o){const gl=glInit();if(!gl)return null;const{W,H,C,r,u,n,k,zr}=o,cv=GL.cv;
 if(cv.width!=W||cv.height!=H){cv.width=W;cv.height=H}
 const sx=2*k/W,sy=2*k/H,M=new Float32Array([r[0]*sx,u[0]*sy,-n[0]/zr,0,r[1]*sx,u[1]*sy,-n[1]/zr,0,r[2]*sx,u[2]*sy,-n[2]/zr,0,
  -(r[0]*C[0]+r[1]*C[1]+r[2]*C[2])*sx,-(u[0]*C[0]+u[1]*C[1]+u[2]*C[2])*sy,(n[0]*C[0]+n[1]*C[1]+n[2]*C[2])/zr,1]);
 gl.viewport(0,0,W,H);gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.clearColor(0,0,0,0);gl.clearDepth(1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
 gl.enable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);gl.disable(gl.BLEND);gl.depthMask(true);gl.depthFunc(gl.LESS);
 /* T1 slices */
 if(o.sl&&o.sl.length){gl.useProgram(GL.tex);gl.uniformMatrix4fv(gl.getUniformLocation(GL.tex,'M'),false,M);gl.uniform1i(gl.getUniformLocation(GL.tex,'S'),0);gl.activeTexture(gl.TEXTURE0);
  gl.bindBuffer(gl.ARRAY_BUFFER,GL.qb);gl.disableVertexAttribArray(1);
  for(const s of o.sl){const t=GL.tx[s.ax];gl.bindTexture(gl.TEXTURE_2D,t);
   if(GL.tk[s.ax]!==s.T){GL.tk[s.ax]=s.T;gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,s.T.im);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)}
   gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(s.P.flat()),gl.STREAM_DRAW);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,20,0);gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,2,gl.FLOAT,false,20,12);
   gl.drawArrays(gl.TRIANGLE_STRIP,0,4)}}
 /* surfaces: depth of the front-most layer, then its colour blended over what is behind */
 const bind=g=>{gl.bindBuffer(gl.ARRAY_BUFFER,g.vb);gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,3,gl.FLOAT,false,24,0);gl.enableVertexAttribArray(1);gl.vertexAttribPointer(1,3,gl.FLOAT,false,24,12);gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,g.ib)};
 const G=o.meshes.map(q=>({g:glMesh(gl,q.m),col:q.col}));
 gl.useProgram(GL.surf);const U=s=>gl.getUniformLocation(GL.surf,s);gl.uniformMatrix4fv(U('M'),false,M);
 const L=[n[0]+.35*u[0]-.25*r[0],n[1]+.35*u[1]-.25*r[1],n[2]+.35*u[2]-.25*r[2]],l=Math.hypot(...L);gl.uniform3f(U('L'),L[0]/l,L[1]/l,L[2]/l);gl.uniform3f(U('V'),n[0],n[1],n[2]);gl.uniform1f(U('a'),o.a);
 if(o.a<1){gl.colorMask(false,false,false,false);for(const q of G){bind(q.g);gl.drawElements(gl.TRIANGLES,q.g.n,gl.UNSIGNED_INT,0)}gl.colorMask(true,true,true,true);
  gl.depthFunc(gl.LEQUAL);gl.depthMask(false);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA)}
 for(const q of G){gl.uniform3f(U('col'),...q.col);bind(q.g);gl.drawElements(gl.TRIANGLES,q.g.n,gl.UNSIGNED_INT,0)}
 gl.disable(gl.BLEND);gl.depthMask(true);gl.depthFunc(gl.LESS);
 let at=null;
 if(o.depth&&G.length){if(!GL.fb||GL.fw!=W||GL.fh!=H){if(GL.fb){gl.deleteFramebuffer(GL.fb);gl.deleteRenderbuffer(GL.rc);gl.deleteRenderbuffer(GL.rd)}
   GL.fb=gl.createFramebuffer();GL.rc=gl.createRenderbuffer();GL.rd=gl.createRenderbuffer();GL.fw=W;GL.fh=H;gl.bindFramebuffer(gl.FRAMEBUFFER,GL.fb);
   gl.bindRenderbuffer(gl.RENDERBUFFER,GL.rc);gl.renderbufferStorage(gl.RENDERBUFFER,gl.RGBA8,W,H);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.RENDERBUFFER,GL.rc);
   gl.bindRenderbuffer(gl.RENDERBUFFER,GL.rd);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,W,H);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,GL.rd);GL.px=new Uint8Array(4*W*H)}
  gl.bindFramebuffer(gl.FRAMEBUFFER,GL.fb);gl.clearColor(1,1,1,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.useProgram(GL.dep);gl.uniformMatrix4fv(gl.getUniformLocation(GL.dep,'M'),false,M);
  for(const q of G){bind(q.g);gl.drawElements(gl.TRIANGLES,q.g.n,gl.UNSIGNED_INT,0)}
  gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,GL.px);gl.bindFramebuffer(gl.FRAMEBUFFER,null);const px=GL.px;
  at=(X,Y)=>{X=Math.round(X);Y=Math.round(Y);if(X<0||Y<0||X>=W||Y>=H)return-Infinity;const i=4*((H-1-Y)*W+X),z=(px[i]*65536+px[i+1]*256+px[i+2])/16777215;return z>=1?-Infinity:-(2*z-1)*zr}}
 return{cv,at}}
