'use strict';
const $=s=>document.querySelector(s),E=(t,p={},...c)=>{const e=Object.assign(document.createElement(t),p);e.append(...c);return e};
const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]],sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],mul=(a,s)=>[a[0]*s,a[1]*s,a[2]*s],dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],crs=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],nrm=a=>mul(a,1/Math.hypot(...a)),mulv=(M,a)=>M.map(r=>dot(r,a));
const SHAPES=['circle','square','triangle','diamond'],PAL=['#34d399','#f472b6','#fb923c','#a78bfa','#2dd4bf','#f87171'];
const DEF=()=>[{k:'SOZ',by:'color',shape:'circle',col:'#ef4444',size:'normal',on:true},{k:'IZ',by:'color',shape:'circle',col:'#3b82f6',size:'normal',on:true},{k:'Language',by:'shape',shape:'square',col:'#8fd0ff',size:'normal',on:true},{k:'Motor',by:'shape',shape:'triangle',col:'#ffd43b',size:'normal',on:true}];
/* properties saved before v.2.4.3 had both a shape and a colour: the old defaults become the new ones, other properties keep their shape if it is not a circle, otherwise their colour. Earlier size properties become colour properties with that size */
const OLD={SOZ:'square#ef4444',IZ:'triangle#a855f7',Language:'circle#8fd0ff',Motor:'circle#ffd43b'};
function fixP(q){if(q.txt||q.by=='shape'||q.by=='color'){if(!q.txt&&!(q.size in SZ))q.size='normal';return q}
 const d=OLD[q.k]==q.shape+q.col&&DEF().find(o=>o.k==q.k);if(d)Object.assign(q,{by:d.by,shape:d.shape,col:d.col});else q.by=q.by!='size'&&q.shape!='circle'?'shape':'color';
 if(!(q.size in SZ))q.size='normal';return q}
const S={name:'',vol:null,pts:[],flip:[1,1,1],rad:true,sel:-1,cur:[0,0,0],hide:new Set(),open:new Set(),ready:false,surf:{},view:'3d',rot:[-.68,.48,0],zoom:1,lbl:true,cs:1,sl:false,slOn:[true,true,true],tkr:false,src:null,zt:{k:1,o:[0,0,0]},za:{k:1,o:[0,0,0]},ao:[0,0,0],
 props:DEF(),
 /* v3: FreeSurfer surfaces (mesh.lh, mesh.rh), shown with sf, per side sfH, opacity sfA, colour sfC. Values (numbers per contact in p.f): vals = settings, mode = what the markers show, vc / vs = value shown by colour / size */
 mesh:{},sf:false,sfH:{lh:true,rh:true},sfA:.4,sfC:'#d9d2c5',vals:[],mode:'props',vc:'',vs:''};
try{const c=JSON.parse(localStorage.getItem('ieegrev.cfg2'));if(c){S.props=c.props;S.rad=c.rad;if(c.cs>=.5&&c.cs<=3)S.cs=c.cs;if(c.sfA>=.1&&c.sfA<=1)S.sfA=c.sfA;if(/^#[0-9a-f]{6}$/i.test(c.sfC||''))S.sfC=c.sfC}}catch{}
const cfg=()=>{try{localStorage.setItem('ieegrev.cfg2',JSON.stringify({props:S.props,rad:S.rad,cs:S.cs,sfA:S.sfA,sfC:S.sfC}))}catch{}persist()};
let pt;const persist=()=>{if(!S.ready)return;clearTimeout(pt);pt=setTimeout(async()=>{try{if(!S.pts.length&&!svol()&&!meshes().length)await kv('readwrite',o=>o.delete('current'));else{const u=await pack();await kv('readwrite',o=>o.put(u,'current'))}}catch{}},800)};
const tick=()=>new Promise(r=>setTimeout(r,0));
async function prog(m,p){$('#load').hidden=false;$('#pm').textContent=m;const g=$('#pg');p==null?g.removeAttribute('value'):g.value=p;await tick()}
const done=()=>{$('#load').hidden=true};
const note=(t,bad)=>$('#msg').append(E('div',{textContent:t,className:bad?'bad':''}));
const pipe=async(u,s)=>new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(s)).arrayBuffer());
const gunzip=u=>pipe(u,new DecompressionStream('gzip')),gzip=u=>pipe(u,new CompressionStream('gzip'));

/* ---------- NIfTI-1: parse + de-identify (no file names are ever read) ---------- */
function inv3(A){const [[a,b,c],[d,e,f],[g,h,i]]=A.map(r=>r.slice(0,3)),D=a*(e*i-f*h)-b*(d*i-f*g)+c*(d*h-e*g);
 return [[e*i-f*h,c*h-b*i,b*f-c*e],[f*g-d*i,a*i-c*g,c*d-a*f],[d*h-e*g,b*g-a*h,a*e-b*d]].map(r=>r.map(x=>x/D))}
function parseNii(u){
 const dv=new DataView(u.buffer,u.byteOffset,u.byteLength);
 if(dv.getInt32(0,true)!==348)throw Error('Only little-endian NIfTI-1 and FreeSurfer MGZ are supported. Convert DICOM or NIfTI-2 first.');
 const g=o=>dv.getInt16(o,true),f=o=>dv.getFloat32(o,true),dims=[g(42),g(44),g(46)],n=dims[0]*dims[1]*dims[2],off=Math.round(f(108));
 const T={2:[Uint8Array,1],4:[Int16Array,2],8:[Int32Array,4],16:[Float32Array,4],64:[Float64Array,8],512:[Uint16Array,2]}[g(70)];
 if(!T)throw Error('Unsupported NIfTI data type.');
 const raw=u.slice(off,off+n*T[1]);if(raw.length<n*T[1])throw Error('Truncated NIfTI file.');
 const hdr=u.slice(0,348);
 hdr.fill(0,4,32);hdr.fill(0,148,252);hdr.fill(0,328,344);const hw=new DataView(hdr.buffer);hw.setFloat32(108,352,true);if(g(40)>3){hw.setInt16(40,3,true);for(const o of[48,50,52,54])hw.setInt16(o,1,true)} /* only the first frame is kept; db_name, descrip, aux_file, intent_name cleared; extensions dropped */
 const clean=new Uint8Array(352+raw.length);clean.set(hdr);clean.set(raw,352);const data=new T[0](clean.buffer,352,n); /* a view into the saved copy, so defacing changes both */
 let A;
 if(g(254)>0)A=[280,296,312].map(o=>[0,4,8,12].map(k=>f(o+k)));
 else if(g(252)>0){const b=f(256),c=f(260),d=f(264),a=Math.sqrt(Math.max(0,1-b*b-c*c-d*d)),q=f(76)<0?-1:1,sx=f(80),sy=f(84),sz=f(88)*q;
  A=[[a*a+b*b-c*c-d*d,2*(b*c-a*d),2*(b*d+a*c)],[2*(b*c+a*d),a*a+c*c-b*b-d*d,2*(c*d-a*b)],[2*(b*d-a*c),2*(c*d+a*b),a*a+d*d-b*b-c*c]].map((r,i)=>[r[0]*sx,r[1]*sy,r[2]*sz,f(268+4*i)])}
 else A=[[f(80),0,0,0],[0,f(84),0,0],[0,0,f(88),0]];
 const sl=f(112)||1,ic=f(116),sm=[],st=Math.max(1,data.length/40000|0);
 for(let i=0;i<data.length;i+=st)sm.push(data[i]*sl+ic);sm.sort((a,b)=>a-b);
 let lo=sm[sm.length*.02|0],hi=sm[sm.length*.995|0];if(!(hi>lo))hi=lo+1;
 return{dims,data,A,I:inv3(A),t:[A[0][3],A[1][3],A[2][3]],sl,ic,raw:clean,min:sm[0],max:sm[sm.length-1],wl:[lo,hi]}}
/* FreeSurfer MGH (unzipped MGZ, big-endian) to a clean NIfTI-1. Only the first frame and the scanner-RAS matrix are kept; the footer (command lines, paths) is dropped */
const isMgh=u=>u.length>284&&u[0]==0&&u[1]==0&&u[2]==0&&u[3]==1;
function mgh2nii(u){const dv=new DataView(u.buffer,u.byteOffset,u.byteLength),i4=o=>dv.getInt32(o),f=o=>dv.getFloat32(o),dims=[i4(4),i4(8),i4(12)],n=dims[0]*dims[1]*dims[2];
 const T={0:[2,1],1:[8,4],3:[16,4],4:[4,2],10:[512,2]}[i4(20)];if(!T)throw Error('Unsupported MGZ data type.');
 const[dt,b]=T;if(dims.some(d=>d<1||d>32767)||u.length<284+n*b)throw Error('Truncated or invalid MGZ file.');
 const ok=dv.getInt16(28)>0,sp=ok?[f(30),f(34),f(38)]:[1,1,1],D=ok?[0,1,2].map(r=>[0,1,2].map(c=>f(42+4*(3*c+r)))):[[-1,0,0],[0,0,1],[0,-1,0]],P=ok?[f(78),f(82),f(86)]:[0,0,0],
  M=D.map((r,i)=>{const q=r.map((v,c)=>v*sp[c]);return[...q,P[i]-dot(q,dims)/2]});
 const o=new Uint8Array(352+n*b),w=new DataView(o.buffer);w.setInt32(0,348,true);[3,...dims,1,1,1,1].forEach((v,i)=>w.setInt16(40+2*i,v,true));w.setInt16(70,dt,true);w.setInt16(72,8*b,true);
 [1,...sp].forEach((v,i)=>w.setFloat32(76+4*i,v,true));w.setFloat32(108,352,true);w.setFloat32(112,1,true);o[123]=2;w.setInt16(254,1,true);M.forEach((r,i)=>r.forEach((v,k)=>w.setFloat32(280+16*i+4*k,v,true)));o.set([110,43,49],344);
 if(b==1)o.set(u.subarray(284,284+n),352);else for(let i=0,e=n*b;i<e;i+=b)for(let k=0;k<b;k++)o[352+i+k]=u[284+i+b-1-k];
 return o}
const cen=V=>[0,1,2].map(r=>V.A[r][3]+V.A[r][0]*V.dims[0]/2+V.A[r][1]*V.dims[1]/2+V.A[r][2]*V.dims[2]/2);
function vs(V,x,y,z){const[nx,ny,nz]=V.dims;if(x<0||y<0||z<0||x>nx-1||y>ny-1||z>nz-1)return NaN;
 const i=x|0,j=y|0,k=z|0,fx=x-i,fy=y-j,fz=z-k,i1=Math.min(i+1,nx-1),j1=Math.min(j+1,ny-1),k1=Math.min(k+1,nz-1),D=V.data,s=(a,b,c)=>D[a+nx*(b+ny*c)];
 return(((s(i,j,k)*(1-fx)+s(i1,j,k)*fx)*(1-fy)+(s(i,j1,k)*(1-fx)+s(i1,j1,k)*fx)*fy)*(1-fz)+((s(i,j,k1)*(1-fx)+s(i1,j,k1)*fx)*(1-fy)+(s(i,j1,k1)*(1-fx)+s(i1,j1,k1)*fx)*fy)*fz)*V.sl+V.ic}

/* ---------- POM: keep only contact labels and XYZ ---------- */
function parsePom(t){t=t.replace(/\r/g,'');
 const B=n=>{const m=t.match(new RegExp(n+' START_LIST[^\\n]*\\n([\\s\\S]*?)\\n'+n+' END_LIST'));return m?m[1].split('\n').map(s=>s.trim()).filter(Boolean):[]};
 const L=B('LOCATION_LIST'),R=B('REMARK_LIST');if(!L.length||L.length!==R.length)throw Error('Unexpected contact file structure.');
 return L.map((l,k)=>{const[x,y,z]=l.split(/\s+/).map(Number),n=R[k],m=n.match(/^(.*?)(\d+)$/);return{n,e:m?m[1]:n,i:m?+m[2]:k+1,p0:[x,y,z],p:[x,y,z],v:{}}})}

/* ---------- state helpers ---------- */
const eles=()=>[...new Set(S.pts.map(p=>p.e))],vis=()=>S.pts.filter(p=>!S.hide.has(p.e));
const ctr=()=>{if(S.vol)return cen(S.vol);if(S.pts.length)return mul(S.pts.reduce((s,p)=>add(s,p.p),[0,0,0]),1/S.pts.length);const M=meshes();if(!M.length)return[0,0,0];
 const b=mbox(M);return b.map(([l,h])=>(l+h)/2)};
/* ---------- surfaces: display coordinates ----------
   Surfaces are in FreeSurfer surface coordinates (tkrRAS). They are moved to the contacts' frame: scanner RAS with the c_ras stored in the surface file,
   or else with the loaded FreeSurfer-conformed T1. They stay in tkrRAS when the contacts are in tkrRAS and no T1 is loaded, or when neither is available (m.lost) */
const meshes=()=>['lh','rh'].map(h=>S.mesh[h]).filter(Boolean);
function mxf(m){if(m.real||S.tkr&&!S.vol)return[1,0,0,0,1,0,0,0,1,0,0,0];
 if(m.cras)return[1,0,0,0,1,0,0,0,1,...m.cras];
 if(S.vol&&conformed(S.vol)){const o=tkr2ras(S.vol,[0,0,0]),e=[[1,0,0],[0,1,0],[0,0,1]].map(v=>sub(tkr2ras(S.vol,v),o));return[...e[0],...e[1],...e[2],...o]}
 return null}
function mdisp(m){const T=mxf(m),key=String(T);m.lost=!T;if(m.d&&m.dk===key)return m;const t=T||[1,0,0,0,1,0,0,0,1,0,0,0],v=m.v,d=new Float32Array(v.length),b=[[1e9,-1e9],[1e9,-1e9],[1e9,-1e9]];
 for(let i=0;i<v.length;i+=3){const x=v[i],y=v[i+1],z=v[i+2];for(let a=0;a<3;a++){const q=t[a]*x+t[3+a]*y+t[6+a]*z+t[9+a];d[i+a]=q;if(q<b[a][0])b[a][0]=q;if(q>b[a][1])b[a][1]=q}}
 m.d=d;m.dk=key;m.bb=b;return m}
const mbox=M=>[0,1,2].map(a=>[Math.min(...M.map(m=>mdisp(m).bb[a][0])),Math.max(...M.map(m=>mdisp(m).bb[a][1]))]);
const shown=()=>S.sf?meshes().filter(m=>S.sfH[m.hemi]):[];
function axis(e){const P=S.pts.filter(p=>p.e===e).sort((a,b)=>a.i-b.i);if(P.length<2)return null;
 const m=mul(P.reduce((s,p)=>add(s,p.p),[0,0,0]),1/P.length),span=sub(P[P.length-1].p,P[0].p);if(!Math.hypot(...span))return null;
 let d=nrm(span);for(let k=0;k<20;k++){let n=[0,0,0];for(const p of P){const q=sub(p.p,m);n=add(n,mul(q,dot(q,d)))}if(!Math.hypot(...n))break;d=nrm(n)}
 if(dot(d,span)<0)d=mul(d,-1);
 return{P,m,d,dev:Math.max(...P.map(p=>{const q=sub(p.p,m);return Math.hypot(...sub(q,mul(d,dot(q,d))))}))}}
const classify=()=>{S.surf={};for(const e of eles()){const a=axis(e);S.surf[e]=!!a&&a.P.length>=3&&a.dev>3}};
/* FreeSurfer surface (tkrRAS) to scanner RAS: invert the fixed tkr vox2ras of the conformed volume, then apply the volume's own matrix */
const vsz=V=>[0,1,2].map(i=>Math.hypot(V.A[0][i],V.A[1][i],V.A[2][i]));
function tkr2ras(V,p){const[a,b,c]=vsz(V),[nx,ny,nz]=V.dims;return add(mulv(V.A,[nx/2-p[0]/a,ny/2-p[2]/b,nz/2+p[1]/c]),V.t)}
const conformed=V=>{const s=vsz(V);return V.dims.every(n=>n==V.dims[0])&&s.every(v=>Math.abs(v-s[0])<1e-3)&&[[0,0,-1],[2,1,-1],[1,2,1]].every(([r,c,g])=>V.A[r][c]*g/s[c]>.7)};
const applyFlip=()=>S.pts.forEach(p=>{p.p=p.p0.map((v,i)=>v*S.flip[i]);if(S.tkr&&S.vol)p.p=tkr2ras(S.vol,p.p)});
function setPts(P){S.pts=P;zoom0();applyFlip();classify();S.sel=-1;S.hide.clear();S.open.clear();S.cur=ctr()}
function setVol(V){S.vol=V;S.sl=true;zoom0();const lo=$('#lo'),hi=$('#hi');for(const r of[lo,hi]){r.min=V.min;r.max=V.max;r.step=(V.max-V.min)/300||1}lo.value=V.wl[0];hi.value=V.wl[1];applyFlip();S.cur=S.pts[S.sel]?[...S.pts[S.sel].p]:ctr()}

/* ---------- drawing ---------- */
function pth(x,X,Y,r,s){x.beginPath();if(s=='square')x.rect(X-r,Y-r,2*r,2*r);else if(s=='triangle'){x.moveTo(X,Y-r*1.2);x.lineTo(X+r*1.1,Y+r*.8);x.lineTo(X-r*1.1,Y+r*.8);x.closePath()}else if(s=='diamond'){x.moveTo(X,Y-r*1.3);x.lineTo(X+r*1.3,Y);x.lineTo(X,Y+r*1.3);x.lineTo(X-r*1.3,Y);x.closePath()}else x.arc(X,Y,r,0,7)}
/* a property marks a contact by its shape (q.by=='shape') or by its colour. The first ticked shape property sets the shape, all ticked colour properties fill the marker (grey if none), the first ticked property with a size other than normal sets the size */
const SZ={normal:1,large:1.5,small:.7};
/* marker radius in mm, the same in every view, so markers grow and shrink with zoom like the anatomy (at least 2 px, so they stay visible in whole-head views) */
/* marker radius in mm at 1x: 2 mm across, the length of a common sEEG contact */
const RMM=1;
/* edge width as a share of the marker's diameter: EDGE for the white edge, EDGES for the green edge of the selected contact and for hollow rings.
   The edge is drawn inside the marker, so the marker keeps its size in mm. m: smallest width in px */
const EDGE=.1,EDGES=.15;
function edge(x,X,Y,r,s,col='#fff',f=EDGE,m=0){const w=Math.min(r,Math.max(m,f*2*r));pth(x,X,Y,r-w/2,s);x.lineWidth=w;x.strokeStyle=col;x.stroke()}
/* sw: 0, or for the selected contact the smallest width of its green edge in px, so that it can be found in whole-head views */
function mk(x,X,Y,r,p,a=1,sw=0){if(S.mode=='vals')return mkV(x,X,Y,r,p,a,sw);const on=S.props.filter(q=>q.on&&!q.txt&&p.v[q.k]===1),sh=on.filter(q=>q.by=='shape'&&q.shape!='circle'),sz=on.find(q=>SZ[q.size]&&q.size!='normal'),co=on.filter(q=>q.by!='shape'),s0=sh[0]?sh[0].shape:'circle';
 if(sz)r*=SZ[sz.size]||1;
 x.globalAlpha=a;pth(x,X,Y,r,s0);
 if(co.length){x.save();x.clip();co.forEach((q,i)=>{x.fillStyle=q.col;x.fillRect(X-r*1.4+i*2.8*r/co.length,Y-r*1.4,2.8*r/co.length+1,2.8*r)});x.restore();pth(x,X,Y,r,s0)}
 else{x.fillStyle='#8b95a5';x.fill()}
 if(sw)edge(x,X,Y,r,s0,'#22c55e',EDGES,sw);else edge(x,X,Y,r,s0);
 if(sh[1]){pth(x,X+r,Y-r,r*.55,sh[1].shape);x.fillStyle='#8b95a5';x.fill();edge(x,X+r,Y-r,r*.55,sh[1].shape)}x.globalAlpha=1;return r}
/* ---------- values ----------
   q: {k name, cm colour map, rev reversed, auto range, lo, hi}. Range: lowest to highest value, or as typed; a diverging map is centred at 0 (-m to m).
   Size: 0.5 to 2 times the marker, linear over the range. A contact without the colour value is a hollow grey ring; without the size value, the smallest size */
const CMC={},CM=n=>{if(!CMC[n]){const c=CMAPS.find(o=>o[0]==n)||CMAPS[0];CMC[n]={n:c[0],d:!!c[1],s:c[2].match(/.{6}/g).map(h=>[0,2,4].map(i=>parseInt(h.substr(i,2),16)))}}return CMC[n]};
const vq=k=>S.vals.find(q=>q.k==k),vOf=(q,p)=>q&&p.f&&p.f[q.k]!=null&&isFinite(p.f[q.k])?p.f[q.k]:null,vAll=q=>S.pts.map(p=>vOf(q,p)).filter(v=>v!=null),vNeg=q=>vAll(q).some(v=>v<0);
function vr(q){const d=CM(q.cm).d;let lo=q.lo,hi=q.hi;if(q.auto){const A=vAll(q);lo=A.length?Math.min(...A):0;hi=A.length?Math.max(...A):1}
 if(d){const m=Math.max(Math.abs(lo),Math.abs(hi))||1;return[-m,m]}return[lo,hi]}
const vt=(q,v,R=vr(q))=>v==null?null:R[1]>R[0]?Math.max(0,Math.min(1,(v-R[0])/(R[1]-R[0]))):.5;
function vcol(q,t){const s=CM(q.cm).s;if(q.rev)t=1-t;const f=t*(s.length-1),i=Math.min(s.length-2,Math.floor(f)),g=f-i;return'rgb('+[0,1,2].map(c=>Math.round(s[i][c]*(1-g)+s[i+1][c]*g)).join()+')'}
function mkV(x,X,Y,r,p,a,sw){const c=vq(S.vc),z=vq(S.vs);if(z){const t=vt(z,vOf(z,p));r*=t==null?.5:.5+1.5*t}
 const v=c?vOf(c,p):null,hol=c&&v==null;x.globalAlpha=a;pth(x,X,Y,r,'circle');if(!hol){x.fillStyle=c?vcol(c,vt(c,v)):'#8b95a5';x.fill()}
 if(sw)edge(x,X,Y,r,'circle','#22c55e',EDGES,sw);else if(hol)edge(x,X,Y,r,'circle','#8b95a5',EDGES);else edge(x,X,Y,r,'circle');x.globalAlpha=1;return r}
/* lab: label in the top-left corner. Markers, ring and letters scale with the canvas (the page uses 320 px) */
function plane(cv,c,u,v,fov,cross,lr,lab){
 const N=cv.width,x=cv.getContext('2d'),s=fov/N,V=S.vol,k=N/320;
 if(V){const p0=mulv(V.I,sub(c,V.t)),du=mulv(V.I,u),dv=mulv(V.I,v),im=x.createImageData(N,N),[lo,hi]=V.wl;
  for(let py=0;py<N;py++)for(let px=0;px<N;px++){const a=(px-N/2)*s,b=(N/2-py)*s,t=vs(V,p0[0]+du[0]*a+dv[0]*b,p0[1]+du[1]*a+dv[1]*b,p0[2]+du[2]*a+dv[2]*b),q=isNaN(t)?0:Math.max(0,Math.min(255,(t-lo)/(hi-lo)*255)),o=4*(py*N+px);im.data[o]=im.data[o+1]=im.data[o+2]=q;im.data[o+3]=255}
  x.putImageData(im,0,0)}else{x.fillStyle='#000';x.fillRect(0,0,N,N)}
 cv._g={c,u,v,s,N,markers:[]};const n=crs(u,v);
 if(cross){const d=sub(S.cur,c),X=N/2+dot(d,u)/s,Y=N/2-dot(d,v)/s;x.strokeStyle='rgba(127,178,255,.8)';x.lineWidth=1;x.beginPath();x.moveTo(X,0);x.lineTo(X,N);x.moveTo(0,Y);x.lineTo(N,Y);x.stroke()}
 const sp=S.pts[S.sel];
 for(const p of vis()){const d=sub(p.p,c),z=Math.abs(dot(d,n)),a=z<=1.5?1:z<=6?.3:0;if(!a)continue;const X=N/2+dot(d,u)/s,Y=N/2-dot(d,v)/s,r=Math.max(2*k,RMM*S.cs/s);
  const radius=mk(x,X,Y,r,p,a,p===sp&&a==1?k:0);
  if(cross)cv._g.markers.push({p,X,Y,z,radius})}
 x.save();x.fillStyle='#fff';x.font='bold '+Math.max(14,14*k)+'px system-ui';x.shadowColor='#000';x.shadowBlur=4;
 if(lr){x.fillText(S.rad?'R':'L',6*k,N/2);x.fillText(S.rad?'L':'R',N-16*k,N/2)}
 if(lab)x.fillText(lab,6*k,Math.max(18,18*k));x.restore()}
/* zoom of the T1 planes (S.zt) and the along-electrode view (S.za): k = factor, o = shift of the view centre in mm. S.ao = slice shifts of the along-electrode planes in mm */
const zc=(c,u,v,z)=>add(c,add(mul(u,dot(z.o,u)),mul(v,dot(z.o,v))));
const zoom0=()=>{S.zt={k:1,o:[0,0,0]};S.za={k:1,o:[0,0,0]};S.ao=[0,0,0]};
/* after selecting a contact: back to its own slices, and centred on it when zoomed in */
function zsel(p){S.ao=[0,0,0];const a=axis(p.e);S.zt.o=S.zt.k>1?sub(p.p,ctr()):[0,0,0];S.za.o=S.za.k>1&&a?mul(a.d,dot(sub(p.p,a.m),a.d)):[0,0,0]}
/* T1 planes: axes [u, v, normal] of axial, coronal, sagittal, and the field of view of the whole T1 */
const t1ax=()=>{const ru=S.rad?-1:1;return[[[ru,0,0],[0,1,0],[0,0,1]],[[ru,0,0],[0,0,1],[0,1,0]],[[0,-1,0],[0,0,1],[1,0,0]]]};
const t1fov=V=>V?Math.max(...[0,1,2].map(i=>V.dims[i]*Math.hypot(V.A[0][i],V.A[1][i],V.A[2][i]))):200;
const planeNames=['Axial','Coronal','Sagittal'];
function dT(){const C=ctr(),fov=t1fov(S.vol);
 t1ax().forEach(([u,v,n],i)=>plane($('#t'+i),zc(add(C,mul(n,dot(sub(S.cur,C),n))),u,v,S.zt),u,v,fov/S.zt.k,1,i<2,planeNames[i]))}
// The close-ups use the same world coordinates, orientation and framing as the slides.
function closeups(){
 const p=S.pts[S.sel];
 $('#slices').hidden=!S.vol||!p||S.hide.has(p.e);
 if($('#slices').hidden)return;
 const fov=S.zt.k>1?t1fov(S.vol)/S.zt.k:60;
 t1ax().forEach(([u,v],i)=>plane($('#s'+i),S.cur,u,v,fov,1,i<2,planeNames[i]))
}
/* C: the three canvases, L: their labels (both given only by the PowerPoint export) */
function dA(C=['a0','a1','a2'].map(i=>$('#'+i)),L=[]){const p=S.pts[S.sel],m=$('#amsg');
 const a=p&&axis(p.e);
 if(!L.length)$('#vax .g').hidden=!a||S.surf[p.e];
 if(!p){m.textContent='Select a contact first (table, 3D or T1 view).';return}
 if(!a||S.surf[p.e]){m.textContent=p.e+' is a subdural electrode or has no axis: this view is not available.';return}
 m.textContent=p.n+' on '+p.e+'. Maximum deviation from the fitted axis: '+a.dev.toFixed(1)+' mm'+(a.dev>1.5?' (bent electrode?)':'')+(S.ao.some(Boolean)?'. Slices moved by '+S.ao.join(', ')+' mm; select the contact again to go back':'');
 const t=Math.abs(a.d[2])<.9?[0,0,1]:[1,0,0],b=nrm(sub(t,mul(a.d,dot(t,a.d)))),c=crs(a.d,b),len=Math.hypot(...sub(a.P[a.P.length-1].p,a.P[0].p)),fov=Math.max(len+30,60);
 [[a.m,a.d,b,fov],[a.m,a.d,c,fov],[p.p,b,c,60]].forEach(([o,u,v,f],i)=>{const z=i<2?S.za:{...S.za,o:sub(S.za.o,mul(a.d,dot(S.za.o,a.d)))};plane(C[i],zc(add(o,mul(crs(u,v),S.ao[i])),u,v,z),u,v,f/S.za.k,0,0,L[i])});return a}
/* T1 slices in the 3D view. Axis index = world axis the slice is perpendicular to: 0 sagittal, 1 coronal, 2 axial */
const OTH=[[1,2],[0,2],[0,1]];
function box(V){if(V._b)return V._b;const P=[0,1,2,3,4,5,6,7].map(c=>add(mulv(V.A,V.dims.map((n,i)=>c>>i&1?n-1:0)),V.t));
 return V._b=[0,1,2].map(i=>[Math.min(...P.map(p=>p[i])),Math.max(...P.map(p=>p[i]))])}
function slc(V,ax){const C=V._s||(V._s=[]),key=[S.cur[ax],...V.wl].join();if(C[ax]&&C[ax].key==key)return C[ax];
 const[a,b]=OTH[ax],B=box(V),st=Math.max(.5,Math.min(1,...[0,1,2].map(i=>Math.hypot(V.A[0][i],V.A[1][i],V.A[2][i])))),w=Math.max(1,Math.ceil((B[a][1]-B[a][0])/st)),h=Math.max(1,Math.ceil((B[b][1]-B[b][0])/st)),
  cv=C[ax]?C[ax].cv:E('canvas');cv.width=w;cv.height=h;const x=cv.getContext('2d'),im=x.createImageData(w,h),[lo,hi]=V.wl,p=[0,0,0],e=i=>V.I.map(r=>r[i]*st),da=e(a),db=e(b);
 p[ax]=S.cur[ax];p[a]=B[a][0]+st/2;p[b]=B[b][0]+st/2;const o=mulv(V.I,sub(p,V.t));
 for(let j=0,k=0;j<h;j++)for(let i=0;i<w;i++,k+=4){const t=vs(V,o[0]+da[0]*i+db[0]*j,o[1]+da[1]*i+db[1]*j,o[2]+da[2]*i+db[2]*j);if(isNaN(t))continue;im.data[k]=im.data[k+1]=im.data[k+2]=(t-lo)/(hi-lo)*255;im.data[k+3]=255}
 /* air: dark pixels connected to the slice border become transparent, so it does not cover the other slices; dark areas inside the head stay */
 const q=[],seen=new Uint8Array(w*h),air=k=>{if(seen[k]||im.data[4*k+3]&&im.data[4*k]>=30)return;seen[k]=1;im.data[4*k+3]=0;q.push(k)};
 for(let i=0;i<w;i++){air(i);air((h-1)*w+i)}for(let j=0;j<h;j++){air(j*w);air(j*w+w-1)}
 while(q.length){const k=q.pop(),i=k%w;if(i)air(k-1);if(i<w-1)air(k+1);if(k>=w)air(k-w);if(k<w*(h-1))air(k+w)}
 x.putImageData(im,0,0);return C[ax]={key,cv,st,im}}
/* each slice is cut where the other visible slices cross it; pieces are drawn back to front. n = direction toward the viewer */
function dSl(x,V,n,r,u,k,pj){const B=box(V),Q=[];
 for(const ax of[0,1,2]){if(!S.slOn[ax])continue;const T=slc(V,ax),[a,b]=OTH[ax],
  cut=(i,N)=>{const c=(S.cur[i]-B[i][0])/T.st;return!S.slOn[i]?[[0,N,0]]:c<=0?[[0,N,1]]:c>=N?[[0,N,-1]]:[[0,c,-1],[c,N,1]]};
  for(const[a0,a1,sa]of cut(a,T.cv.width))for(const[b0,b1,sb]of cut(b,T.cv.height))Q.push({ax,a,b,T,a0,a1,b0,b1,z:sa*n[a]+sb*n[b]})}
 Q.sort((p,q)=>p.z-q.z);
 for(const{ax,a,b,T,a0,a1,b0,b1}of Q){const p=[0,0,0],s=T.st*k;p[ax]=S.cur[ax];p[a]=B[a][0];p[b]=B[b][0];const o=pj(p),
   X=Math.max(0,a0-.5),Y=Math.max(0,b0-.5),w=Math.min(T.cv.width,a1+.5)-X,h=Math.min(T.cv.height,b1+.5)-Y; /* half-pixel overlap hides the seams */
  x.setTransform(r[a]*s,-u[a]*s,r[b]*s,-u[b]*s,o.X,o.Y);x.drawImage(T.cv,X,Y,w,h,X,Y,w,h)}
 x.setTransform(1,0,0,1,0,0)}
/* does a visible slice lie between p and the viewer? Within 1.5 mm counts as on the slice */
const behind=(V,p,n)=>[0,1,2].some(a=>{const g=S.cur[a]-p[a],t=g/n[a];if(!S.slOn[a]||Math.abs(g)<=1.5||!(t>0&&t<1e4))return false;
 const T=slc(V,a),B=box(V),q=add(p,mul(n,t)),[i,j]=OTH[a].map(o=>Math.floor((q[o]-B[o][0])/T.st));return i>=0&&j>=0&&i<T.im.width&&j<T.im.height&&T.im.data[4*(j*T.im.width+i)+3]>0});
function slUi(){const V=S.vol,on=!!V&&S.sl;$('#sl').disabled=!V;$('#sl').checked=on;$('#slp').hidden=!on;if(!on)return;const B=box(V);
 document.querySelectorAll('.sr').forEach(e=>{const i=+e.dataset.x;e.min=Math.ceil(B[i][0]);e.max=Math.floor(B[i][1]);e.value=S.cur[i]});
 document.querySelectorAll('.sv').forEach(e=>e.textContent=S.cur[+e.dataset.x].toFixed(1)+' mm')}
/* the 3D view. The surface is drawn only on the page (cv is the page canvas), never in the exports */
function d3(cv=$('#c3d'),lab){const x=cv.getContext('2d'),W=cv.width,H=cv.height,V=S.sl&&S.vol,ks=Math.min(W,H)/560,SM=cv===$('#c3d')?shown():[];x.fillStyle='#0a0e14';x.fillRect(0,0,W,H);S._pj=[];
 const[h,t]=S.rot,ch=Math.cos(h),sh=Math.sin(h),ct=Math.cos(t),st=Math.sin(t),d=[ct*ch,ct*sh,-st],u0=[st*ch,st*sh,ct],r0=crs(d,u0),ro=S.rot[2]||0,co=Math.cos(ro),si=Math.sin(ro),r=add(mul(r0,co),mul(u0,si)),u=add(mul(r0,-si),mul(u0,co));
 const ori=()=>{for(const[l,v]of[['R',[1,0,0]],['L',[-1,0,0]],['A',[0,1,0]],['P',[0,-1,0]],['S',[0,0,1]],['I',[0,0,-1]]]){const X=58+dot(v,r)*36,Y=H-58-dot(v,u)*36;x.globalAlpha=dot(v,d)<0?1:.4;x.strokeStyle='#4a586c';x.lineWidth=1.5;x.beginPath();x.moveTo(58,H-58);x.lineTo(X,Y);x.stroke();x.fillStyle='#cbd5e1';x.font='bold 13px system-ui';x.fillText(l,X-4,Y+4)}x.globalAlpha=1};
 const top=V||SM.length;if(!top)ori();if(!S.pts.length&&!top)return;
 const C=ctr(),n=mul(d,-1),MB=SM.length?mbox(SM):null,R=Math.max(...S.pts.map(p=>Math.hypot(...sub(p.p,C))),...(V?box(V).map(b=>(b[1]-b[0])/2):[]),...(MB?[0,1,2].map(a=>Math.max(Math.abs(MB[a][0]-C[a]),Math.abs(MB[a][1]-C[a]))):[]))||1,
  k=S.zoom*Math.min(W,H)/(2.2*R),pj=p=>{const q=sub(p,C);return{X:W/2+dot(q,r)*k,Y:H/2-dot(q,u)*k,z:-dot(q,d)}};
 /* with a surface, the T1 slices and the surface are drawn together with WebGL, so that each hides what is behind it */
 let G=null;
 if(SM.length){const sl=[];if(V){const B=box(V);for(const ax of[0,1,2]){if(!S.slOn[ax])continue;const T=slc(V,ax),[a,b]=OTH[ax],a1=B[a][0]+T.cv.width*T.st,b1=B[b][0]+T.cv.height*T.st,
    c=(pa,pb)=>{const p=[0,0,0];p[ax]=S.cur[ax];p[a]=pa;p[b]=pb;return p};sl.push({ax,T,P:[[...c(B[a][0],B[b][0]),0,0],[...c(a1,B[b][0]),1,0],[...c(B[a][0],b1),0,1],[...c(a1,b1),1,1]]})}}
  const hx=S.sfC.match(/\w\w/g).map(c=>parseInt(c,16)/255);
  let er='it needs WebGL 2, which this browser does not offer here';try{G=glDraw({W,H,C,r,u,n,k,zr:2*R+20,meshes:SM.map(m=>({m,col:hx})),a:S.sfA,sl,depth:S.pts.length>0})}catch(e){G=null;er=e.message}
  if(G)x.drawImage(G.cv,0,0);else{S.sf=false;note('The brain surface could not be drawn: '+er+'.',1)}}
 if(V&&!G)dSl(x,V,n,r,u,k,pj);
 /* faded: behind a visible T1 slice, or more than 2 mm behind the surface */
 const fa=G&&G.at?Math.max(.25,1-S.sfA):1,fade=(p,q)=>{let a=V&&behind(V,p,n)?.3:1;if(fa<1&&G.at(q.X,q.Y)-dot(sub(p,C),n)>2)a=Math.min(a,fa);return a};
 x.strokeStyle=top?'#8fa3bf':'#4a586c';x.lineWidth=1.5;
 for(const e of eles()){if(S.hide.has(e)||S.surf[e])continue;const P=S.pts.filter(p=>p.e==e).sort((a,b)=>a.i-b.i);if(P.length<2)continue;const p0=P[0].p,D=sub(P[P.length-1].p,p0),a=pj(p0),b=pj(P[P.length-1].p),N=top?40:1;
  for(let i=0;i<N;i++){const f=i/N,g=(i+1)/N,m=(f+g)/2;x.globalAlpha=top?fade(add(p0,mul(D,m)),{X:a.X+(b.X-a.X)*m,Y:a.Y+(b.Y-a.Y)*m}):1;x.beginPath();x.moveTo(a.X+(b.X-a.X)*f,a.Y+(b.Y-a.Y)*f);x.lineTo(a.X+(b.X-a.X)*g,a.Y+(b.Y-a.Y)*g);x.stroke()}x.globalAlpha=1;
  if(S.lbl&&(lab||S.pts[S.sel]?.e!==e)){
   x.save();x.font='bold '+Math.round(13*ks)+'px system-ui';x.lineWidth=3;x.strokeStyle='#10151d';
   x.strokeText(e,b.X+6,b.Y);x.fillStyle='#e8ecf2';x.fillText(e,b.X+6,b.Y);x.restore()}}
 const L=S.pts.map((p,i)=>({i,...pj(p.p)})).filter(q=>!S.hide.has(S.pts[q.i].e)).sort((a,b)=>a.z-b.z);S._pj=L;
 const rm=Math.max(2*ks,RMM*S.cs*k);
 for(const q of L){q.radius=mk(x,q.X,q.Y,rm,S.pts[q.i],top?fade(S.pts[q.i].p,q):1,q.i==S.sel?ks:0)}
 const selected=L.find(q=>q.i===S.sel);
 if(!lab&&selected)contactLabel(x,selected,S.pts[S.sel].n);
 if(top)ori();if(lab){x.fillStyle='#fff';x.font='bold '+14*ks+'px system-ui';x.fillText(lab,8*ks,20*ks)}}
// Offset the selected name so it never covers the contact. This guide is screen-only.
function contactLabel(x,{X,Y,radius},name){
 const {width:w,height:h}=x.canvas;
 if(X<0||X>w||Y<0||Y>h)return;
 x.save();
 x.font='600 18px system-ui';
 const r=radius+6,bw=Math.min(w/3,x.measureText(name).width+22);
 const left=X>w/2,dx=left?-1:1,dy=Y<h/2?1:-1;
 const bx=X+dx*(r+34)-(left?bw:0),by=Y+dy*(r+34);
 x.lineWidth=2;x.strokeStyle='#102b23';
 x.beginPath();x.arc(X,Y,r,0,2*Math.PI);x.stroke();
 x.strokeStyle='#68efaf';x.beginPath();x.arc(X,Y,r+2,0,2*Math.PI);x.stroke();
 if(S.lbl){
  x.beginPath();x.moveTo(X+dx*(r+2)*.707,Y+dy*(r+2)*.707);x.lineTo(X+dx*(r+35),by);x.stroke();
  x.fillStyle='#102b23';x.beginPath();x.roundRect(bx,by-16,bw,32,7);x.fill();x.stroke();
  x.fillStyle='#baffdd';x.fillText(name,bx+11,by+6,bw-22)
 }
 x.restore()
}
function sfUi(){const M=meshes(),on=S.sf&&M.length>0;$('#sf').disabled=!M.length;$('#sf').checked=on;$('#sfp').hidden=!on;
 for(const h of['lh','rh']){const c=$('#sf_'+h);c.disabled=!S.mesh[h];c.checked=!!S.mesh[h]&&S.sfH[h]}
 $('#sfa').value=S.sfA;$('#sfv').value=Math.round(S.sfA*100)+'%';$('#sfc').value=S.sfC}
function draw(){
 slUi();sfUi();contactUi();$('#wl').hidden=!S.vol;
 $('#tools3d').hidden=S.view!='3d';
 $('#settings').hidden=$('#tools3d').hidden&&!S.vol;
 ['3d','t1','ax'].forEach(v=>$('#v'+v).hidden=v!=S.view);
 document.querySelectorAll('[data-v]').forEach(b=>b.classList.toggle('on',b.dataset.v==S.view));
 if(S.view=='3d'){d3();closeups()}else if(S.view=='t1')dT();else dA()
}

/* ---------- panels ---------- */
function focusContact(i){
 S.sel=i;
 const p=S.pts[i];
 if(p){S.cur=[...p.p];S.open.add(p.e);zsel(p)}
}
function selp(i){focusContact(i);renderTbl();draw()}
const sortedElectrodes=()=>eles().sort((a,b)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:'base'}));
const contactsOf=e=>S.pts.map((p,i)=>[p,i]).filter(([p])=>p.e===e).sort((a,b)=>a[0].i-b[0].i);
function contactList(){
 const options=[E('option',{value:'-1',textContent:'Select contact',disabled:true})];
 for(const e of sortedElectrodes())for(const [p,i] of contactsOf(e)){
  options.push(E('option',{value:String(i),textContent:p.n+(S.hide.has(e)?' (hidden)':'')}))
 }
 $('#contact').replaceChildren(...options);
 $('#contacts').hidden=!S.pts.length;
 const count=(n,label)=>n+' '+label+(n===1?'':'s');
 $('#counts').textContent=S.pts.length?count(eles().length,'electrode')+' · '+count(S.pts.length,'contact'):'';
}
function contactUi(){
 const p=S.pts[S.sel],select=$('#contact');
 select.value=String(S.sel);
 const neighbor=d=>S.pts[select.options[select.selectedIndex+d]?.value];
 $('#prev').disabled=!p||neighbor(-1)?.e!==p.e;
 $('#next').disabled=!p||neighbor(1)?.e!==p.e;
 const moved=p&&S.cur.some((v,i)=>v!==p.p[i]);
 $('#position').textContent=p?(moved?'Crosshair   ':'')+S.cur.map((v,i)=>'XYZ'[i]+' '+v.toFixed(1)).join('   ')+' mm':'';
 $('#refocus').hidden=!p||(!moved&&!(S.view=='ax'&&S.ao.some(Boolean)))
}
/* ticking remembers an earlier "no" (p.w), so that unticking goes back to what was there before: "no" or blank */
function setYes(p,k,on){const w=p.w||(p.w={});if(on){if(p.v[k]===0)w[k]=0;p.v[k]=1}else{if(w[k]===0)p.v[k]=0;else delete p.v[k];delete w[k]}}
/* free-text cell (properties with txt:true). Clicking into it also selects the contact; Enter goes to the next open row */
function txCell(p,i,q,n){const e=E('input',{className:'tx',value:p.v[q.k]||'',title:q.k,onclick:ev=>ev.stopPropagation(),
 oninput:()=>{const s=e.value.trim();if(s)p.v[q.k]=s;else delete p.v[q.k];persist()},
 onfocus:()=>{if(S.sel==i)return;S.sel=i;S.cur=[...p.p];zsel(p);document.querySelectorAll('#tbl tr.sel').forEach(r=>r.classList.remove('sel'));e.closest('tr').classList.add('sel');draw()},
 onkeydown:ev=>{if(ev.key!='Enter')return;const L=[...document.querySelectorAll('#tbl .tx')].filter(o=>o.dataset.n==n),o=L[L.indexOf(e)+1];if(o)o.focus()}});e.dataset.n=n;return e}
function renderTbl(){const VM=S.mode=='vals',on=VM?[]:S.props.filter(q=>q.on),nc=(VM?S.vals.length:on.length)+1,T=$('#tbl'),rows=[E('tr',{},E('th',{textContent:'Contact'}),...(VM?S.vals.map(q=>E('th',{textContent:q.k,title:'Value (read-only)'})):[]),...on.map(q=>{const n=S.props.indexOf(q),nm=nmBox(q);return E('th',{ondragover:e=>e.preventDefault(),ondrop:()=>mv(S.drag,n)},grip(n),nm)}))];
 for(const e of sortedElectrodes()){const open=S.open.has(e),P=contactsOf(e),
  tg=E('button',{textContent:open?'▾':'▸',className:'tri',title:open?'Close':'Open',onclick:()=>{open?S.open.delete(e):S.open.add(e);renderTbl()}}),
  ty=E('select',{title:'Electrode type',onchange:()=>{S.surf[e]=ty.value=='subdural';draw();persist()}},E('option',{value:'depth',textContent:'Depth',selected:!S.surf[e]}),E('option',{value:'subdural',textContent:'Subdural',selected:!!S.surf[e]})),
  sh=E('input',{type:'checkbox',checked:!S.hide.has(e),title:'Show in views',onchange:()=>{sh.checked?S.hide.delete(e):S.hide.add(e);contactList();draw();persist()}});
  rows.push(E('tr',{className:'eh'},E('td',{colSpan:nc},E('div',{className:'row'},tg,E('b',{textContent:e+' ('+P.length+')'}),ty,E('label',{},sh,' show in views')))));
  if(open)for(const[p,i]of P)rows.push(E('tr',{className:i==S.sel?'sel':'',onclick:()=>selp(i)},E('td',{textContent:p.n}),...(VM?S.vals.map(q=>E('td',{textContent:fmt(vOf(q,p))})):[]),...on.map(q=>{if(q.txt)return E('td',{},txCell(p,i,q,S.props.indexOf(q)));const c=E('input',{type:'checkbox',checked:p.v[q.k]===1,title:q.k,onclick:ev=>ev.stopPropagation(),onchange:()=>{setYes(p,q.k,c.checked);draw();persist()}});return E('td',{},c)})))}
 T.replaceChildren(...rows);$('#ea').textContent=S.open.size<eles().length?'Show all contacts':'Collapse all electrodes';
 const r=T.querySelector('tr.sel');
 if(r){
  const sc=T.parentElement,b=sc.getBoundingClientRect(),row=r.getBoundingClientRect(),top=b.top+T.rows[0].offsetHeight;
  if(row.top<top)sc.scrollTop+=row.top-top;
  else if(row.bottom>b.top+sc.clientHeight)sc.scrollTop+=row.bottom-b.top-sc.clientHeight
 }}
function mv(a,b){if(a==null||a==b||b<0||b>=S.props.length)return;S.props.splice(b,0,S.props.splice(a,1)[0]);cfg();ui()}
const RES=/^(name|contact|electrode|x|y|z)$/i; /* column names with a fixed meaning */
function ren(q,inp){const k=inp.value.replace(/[,\n]/g,' ').trim();if(!k||k==q.k){inp.value=q.k;return}
 if(RES.test(k)){note(k+' is reserved for the contact columns. Choose another name.',1);inp.value=q.k;return}
 if(S.props.some(o=>o!==q&&o.k.toLowerCase()==k.toLowerCase())){note('A property named '+k+' already exists.',1);inp.value=q.k;return}
 S.pts.forEach(p=>{for(const o of[p.v,p.w||{}])if(q.k in o){o[k]=o[q.k];delete o[q.k]}});q.k=k;cfg();ui()}
function nmBox(q){const nm=E('input',{value:q.k,className:'nm',title:'Click to rename',size:Math.max(3,q.k.length),oninput:()=>{nm.size=Math.max(3,nm.value.length)},onchange:()=>ren(q,nm)});return nm}
const grip=n=>E('span',{className:'grip',textContent:'⠿',title:'Drag to reorder',draggable:true,ondragstart:()=>{S.drag=n}});
const fmt=v=>v==null?'':String(+(+v).toPrecision(4));
function renderVals(){const B=$('#props');
 if(!S.vals.length)return B.replaceChildren(E('div',{className:'vk',textContent:'No values loaded. Load a table (.csv or .xlsx) with a Name column and columns of numbers, for example IED rate or HFA strength. Columns with numbers other than 0 and 1 become values.'}));
 const opts=v=>[E('option',{value:'',textContent:'None',selected:!v}),...S.vals.map(q=>E('option',{value:q.k,textContent:q.k,selected:v==q.k}))],
  cs=E('select',{title:'Value shown by the marker colour',onchange:()=>{S.vc=cs.value;ui()}},...opts(S.vc)),ss=E('select',{title:'Value shown by the marker size',onchange:()=>{S.vs=ss.value;ui()}},...opts(S.vs)),
  c=vq(S.vc),z=vq(S.vs),out=[E('div',{className:'row'},'Colour by',cs,'Size by',ss)];
 const rng=q=>{const d=CM(q.cm).d,R=vr(q),au=E('input',{type:'checkbox',checked:q.auto,onchange:()=>{if(!au.checked)[q.lo,q.hi]=vr(q);q.auto=au.checked;ui()}}),
   num=(v,f,t)=>E('input',{type:'number',step:'any',className:'vn',value:fmt(v),disabled:q.auto,title:t,onchange:e=>{const x=+e.target.value;if(e.target.value===''||!isFinite(x))return ui();f(x);ui()}});
  return E('div',{className:'row'},E('span',{className:'vk',textContent:q.k+' range'}),E('label',{},au,' auto'),...(d?['±',num(R[1],x=>{q.hi=Math.abs(x);q.lo=-q.hi},'Limit on both sides of 0')]:
   ['from',num(R[0],x=>{q.lo=x},'Lowest value: the low end of the colour map and the smallest marker'),'to',num(R[1],x=>{q.hi=x},'Highest value: the high end of the colour map and the largest marker')]))};
 if(c){const neg=vNeg(c),g=E('div',{className:'cm'},...CMAPS.filter(m=>!m[1]||neg).map(([n,d])=>{const cv=E('canvas',{width:88,height:10}),x=cv.getContext('2d'),q={cm:n,rev:c.rev};
   for(let i=0;i<88;i++){x.fillStyle=vcol(q,i/87);x.fillRect(i,0,1,10)}return E('button',{className:c.cm==n?'on':'',title:n+(d?' (diverging, centred at 0)':''),onclick:()=>{c.cm=n;ui()}},cv,n)}));
  const rv=E('input',{type:'checkbox',checked:!!c.rev,onchange:()=>{c.rev=rv.checked;ui()}});
  out.push(E('div',{className:'vk',textContent:'Colour map'+(neg?'. '+c.k+' has values below 0, so the diverging maps (vik, roma, berlin) are offered too; they are centred at 0':'')}),g,E('div',{className:'row'},E('label',{},rv,' Reverse')),rng(c),bar(c))}
 if(z){if(z!==c)out.push(rng(z));out.push(sbar(z))}
 out.push(E('div',{className:'vk',textContent:'Loaded values'}),...S.vals.map((q,n)=>{const A=vAll(q);return E('div',{className:'row'},E('b',{textContent:q.k}),E('span',{className:'vk',textContent:A.length+' contacts'+(A.length?', '+fmt(Math.min(...A))+' to '+fmt(Math.max(...A)):'')}),
  E('button',{textContent:'✕',title:'Remove this value',onclick:()=>{if(!confirm('Remove the value "'+q.k+'" from all contacts?'))return;S.pts.forEach(p=>{if(p.f)delete p.f[q.k]});S.vals.splice(n,1);if(S.vc==q.k)S.vc='';if(S.vs==q.k)S.vs='';ui()}}))}),
  E('div',{className:'vk',textContent:'Contacts without the colour value are hollow grey rings; without the size value they are drawn at the smallest size.'}));
 B.replaceChildren(...out)}
/* colour bar and size key of the legend */
function bar(q){const cv=E('canvas',{width:340,height:44,className:'vbar'}),x=cv.getContext('2d'),R=vr(q);for(let i=0;i<320;i++){x.fillStyle=vcol(q,i/319);x.fillRect(10+i,4,1,16)}
 x.fillStyle='#cbd5e1';x.font='12px system-ui';x.textBaseline='top';[[0,'left'],[.5,'center'],[1,'right']].forEach(([t,a])=>{x.textAlign=a;x.fillText(fmt(R[0]+(R[1]-R[0])*t),10+320*t,24)});return cv}
function sbar(q){const cv=E('canvas',{width:340,height:72,className:'vbar'}),x=cv.getContext('2d'),R=vr(q);x.font='12px system-ui';x.fillStyle='#cbd5e1';x.textBaseline='top';x.fillText('Size: '+q.k,10,2);x.textAlign='center';
 [0,.5,1].forEach((t,j)=>{const X=40+j*130,r=6*(.5+1.5*t);pth(x,X,36,r,'circle');x.fillStyle='#8b95a5';x.fill();edge(x,X,36,r,'circle');x.fillStyle='#cbd5e1';x.fillText(fmt(R[0]+(R[1]-R[0])*t),X,54)});return cv}
function renderProps(){if(S.mode=='vals')return renderVals();$('#props').replaceChildren(...S.props.map((q,n)=>{const cb=E('input',{type:'checkbox',checked:q.on,title:'Show',onchange:()=>{q.on=cb.checked;cfg();ui()}}),
 opt=(L,v)=>L.map(o=>E('option',{value:o,textContent:o,selected:v==o})),bs=q.by=='shape',
 by=E('select',{title:'Mark by shape or by colour',onchange:()=>{q.by=by.value;cfg();ui()}},E('option',{value:'color',textContent:'Colour',selected:!bs}),E('option',{value:'shape',textContent:'Shape',selected:bs})),
 s=bs?E('select',{title:'Shape',onchange:()=>{q.shape=s.value;cfg();draw()}},...opt(SHAPES,q.shape)):E('input',{type:'color',title:'Colour',value:q.col,oninput:()=>{q.col=s.value;cfg();draw()}}),
 c=E('select',{title:'Size',onchange:()=>{q.size=c.value;cfg();draw()}},...Object.keys(SZ).map(o=>E('option',{value:o,textContent:o[0].toUpperCase()+o.slice(1),selected:(q.size||'normal')==o}))),nm=nmBox(q);
 return E('div',{className:'row',ondragover:e=>e.preventDefault(),ondrop:()=>mv(S.drag,n)},grip(n),cb,nm,...(q.txt?[E('span',{className:'tt',textContent:'text'})]:[by,s,c]),E('button',{textContent:'✕',title:'Remove property',onclick:()=>{if(!confirm('Remove the property "'+q.k+'" and its values for all contacts?'))return;S.pts.forEach(p=>{delete p.v[q.k];if(p.w)delete p.w[q.k]});S.props.splice(n,1);cfg();ui()}}))}))}
function check(){const w=[],V=S.vol;if(S.pts.length){const cx=V?cen(V)[0]:0,bad=[];
 for(const e of eles()){const s=e.charAt(0).toUpperCase();if(s!='L'&&s!='R')continue;const P=S.pts.filter(p=>p.e==e);if(P.filter(p=>(p.p[0]-cx)*(s=='L'?1:-1)>0).length>P.length/2)bad.push(e)}
 if(bad.length)w.push('Left/right mismatch between electrode letter and x position: '+bad.join(', ')+'. Try the flip toggles.');
 if(S.src=='pom')w.push('These contacts come from a .pom, which Curry normally writes in its own head frame (PAN), not in T1 space, so they can sit too high and tilted. Also load the spreadsheet (.csv) of the same contacts exported from Curry: it replaces the coordinates and keeps your properties.');
 if(S.tkr&&!V)w.push('Contacts are set to FreeSurfer surface coordinates (tkrRAS), but no T1 is loaded, so they are not converted yet.');
 if(S.tkr&&V&&!conformed(V))w.push('The tkrRAS conversion needs the FreeSurfer-conformed volume (T1.mgz, orig.mgz or brainmask.mgz). The loaded T1 does not look like one, so contacts may be misplaced.');
 if(V&&V.face)w.push('This T1 was loaded without defacing: the face is visible. It is for viewing only and is left out of session files and browser storage. Do not share screenshots.');
 if(V&&V.def){const N=S.pts.map(p=>[p.n,defNear(V.def,p.p)]),L=k=>N.filter(q=>q[1]==k).map(q=>q[0]),a=L(2),b=L(1);
  if(a.length)w.push(a.length+' contact(s) lie in the region removed by defacing, so the T1 is blank there: '+a.join(', ')+'. Check the coordinates. To see the T1 there, use "Load the next T1 without defacing" under Display.');
  if(b.length)w.push(b.length+' contact(s) lie within '+DEF_NEAR+' mm of the region removed by defacing: '+b.join(', ')+'. Check that no brain was removed there.')}
 if(V){const o=S.pts.filter(p=>mulv(V.I,sub(p.p,V.t)).some((c,i)=>c<0||c>V.dims[i]-1)).length;if(o)w.push(o+' contact(s) fall outside the T1 volume.')}}
 const M=meshes();if(M.length){const lo=M.filter(m=>mdisp(m).lost);
  if(lo.length&&(S.pts.length||S.vol))w.push('The brain surface could not be moved to the T1 coordinates: its file has no c_ras and no FreeSurfer-conformed T1 (T1.mgz, orig.mgz or brainmask.mgz) is loaded. It is shown in FreeSurfer surface coordinates (tkrRAS) and may be shifted against the contacts.');
  if(S.pts.length){const B=mbox(M),o=S.pts.filter(p=>p.p.some((c,a)=>c<B[a][0]-15||c>B[a][1]+15)).length;if(o>S.pts.length/2)w.push(o+' of '+S.pts.length+' contacts lie more than 15 mm outside the brain surface. Check that the surface and the contacts belong to the same patient, and the tkrRAS box under Display.')}}
 $('#warn').replaceChildren(...w.map(t=>E('div',{textContent:'⚠ '+t})))}
const HL=/^__EMPTY(_\d+)?$/; /* SheetJS's name for a column without a header. Empty ones left over from earlier imports are removed */
function ui(){S.props=S.props.filter(q=>!HL.test(q.k)||S.pts.some(p=>p.v[q.k]!==undefined)).map(fixP);$('#sn').value=S.name;$('#rad').checked=S.rad;$('#tkr').checked=S.tkr;document.querySelectorAll('.fl').forEach((c,i)=>c.checked=S.flip[i]<0);const VM=S.mode=='vals';document.querySelectorAll('[data-m]').forEach(b=>b.classList.toggle('on',b.dataset.m==S.mode));$('#psum').textContent=VM?'Values and legend':'Properties and legend';$('#padd').hidden=VM;
 const empty=!S.vol&&!S.pts.length&&!meshes().length;
 $('main').classList.toggle('empty',empty);
 $('#files').hidden=empty;
 if(empty)panel('files',true);
 $('#bp').disabled=$('#bn').disabled=!svol()||!S.pts.length;
 contactList();renderProps();renderTbl();check();draw();persist()}

/* ---------- import ---------- */
function kind(u){if(isSurf(u))return'srf';if(u[0]==31&&u[1]==139||isMgh(u))return'nii';if(u.length>348&&u[344]==110&&u[345]==43&&u[346]==49)return'nii';
 if(u[0]==80&&u[1]==75){try{if(fflate.unzipSync(u,{filter:f=>f.name=='manifest.json'})['manifest.json'])return'ses'}catch{}return'tbl'}
 return new TextDecoder().decode(u.subarray(0,1e6)).includes('LOCATION_LIST')?'pom':'tbl'}
/* the columns of a table that are not names or coordinates. key = contact name of a row, drop = columns to leave out */
function impProps(R,cols,key,drop){
 const by=new Map(S.pts.map(p=>[p.n.toUpperCase(),p])),un=[],hit=new Map(),named=R.filter(key);
 for(const r of named){const p=by.get(key(r).toUpperCase());p?hit.set(p,r):un.push(key(r))}
 /* yes/no columns become tick boxes, other columns free text. A property that already holds ticks, or a tick-box property that gets any yes/no, stays a tick box */
 const yn=s=>/^(y|yes|1|true)$/i.test(s)?1:/^(n|no|0|false)$/i.test(s)?0:undefined,txt=[],cell=(r,c)=>String(r[c]).trim(),vn=[];
 /* numbers: NaN, NA and n/a count as missing. A column of numbers that are not all 0 or 1 becomes a value (shown by colour or size in Values mode) */
 const NUM=/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/,NA=/^(nan|na|n\/a)$/i;
 for(const c of cols){const k=c.replace(/\s*[,\n]\s*/g,' ').trim();if(drop(c)||RES.test(k))continue;
  const F=named.map(r=>cell(r,c)).filter(Boolean),b=F.filter(s=>yn(s)!==undefined).length;
  if(!k||HL.test(k)){S.props=S.props.filter(q=>q.k!==k);S.pts.forEach(p=>{delete p.v[k];if(p.w)delete p.w[k]});if(F.length)note('A column without a header was skipped ('+F.length+' value(s)). Give it a header to load it.',1);continue}
  if(!F.length)continue; /* empty column: skipped, existing values stay */
  let q=S.props.find(q=>q.k.toLowerCase()==k.toLowerCase());
  const G=F.filter(s=>!NA.test(s));
  if(G.length&&G.every(s=>NUM.test(s))&&G.some(s=>+s!==0&&+s!==1)&&!(q&&S.pts.some(p=>p.v[q.k]!==undefined))){
   if(q)S.props=S.props.filter(o=>o!==q);let w=S.vals.find(o=>o.k.toLowerCase()==k.toLowerCase());
   if(!w)S.vals.push(w={k,cm:'viridis',rev:false,auto:true,lo:0,hi:1});
   S.pts.forEach(p=>{if(p.f)delete p.f[w.k]});for(const[p,r]of hit){const s=cell(r,c);if(NUM.test(s))(p.f||(p.f={}))[w.k]=+s}
   if(CM(w.cm).d&&!vNeg(w))w.cm='viridis'; /* diverging maps only for values below 0 */
   vn.push(w.k);continue}
  if(!q){S.props.push(q={k,shape:'circle',col:PAL[S.props.length%PAL.length],on:true,txt:b<F.length});if(q.txt&&b)note(k+' has other values besides yes/no, so it was read as free text.')}
  else if(!q.txt&&!b&&!S.pts.some(p=>p.v[q.k]!==undefined))q.txt=true;
  for(const[p,r]of hit){const s=cell(r,c);if(p.w)delete p.w[q.k];if(!q.txt)p.v[q.k]=yn(s);else if(s)p.v[q.k]=s;else delete p.v[q.k]}
  if(!q.txt&&b<F.length)note(k+' has tick boxes: '+(F.length-b)+' value(s) that are not yes/no were left blank.',1);
  if(q.txt){const V=S.pts.filter(p=>p.v[q.k]);if(V.length&&V.every(p=>yn(p.v[q.k])!==undefined)){V.forEach(p=>{p.v[q.k]=yn(p.v[q.k])});q.txt=false}}
  if(q.txt)txt.push(q.k)}
 if(vn.length){if(!S.vals.some(q=>q.k==S.vc))S.vc=vn[0];S.mode='vals';note('Read as values: '+vn.join(', ')+'. The markers now show values (switch with Properties / Values above the views); choose the colour map and size in the legend on the right.')}
 if(txt.length)note('Read as free text: '+txt.join(', ')+'. Make sure these columns do not contain patient identifiers: they are saved and exported.');
 cfg();note('Property table: '+hit.size+' contacts matched; '+(S.pts.length-hit.size)+' contacts without a row.');
 if(un.length)note(un.length+' table rows matched no contact: '+un.slice(0,12).join(', ')+(un.length>12?', …':''),1)}
/* Curry spreadsheet export (Label, x [mm], y [mm], z [mm], nx, ny, nz, Strength): normals and strength are dropped, any other column is read like in a property table. Unlike the POM (PAN frame), these are image coordinates.
   Contacts that are already loaded get the new coordinates and keep their properties */
function readXYZ(r,cols,k){
 const xyz=cols.map(c=>String(r[c]).trim());
 if(xyz.some(v=>!v||!Number.isFinite(Number(v))))throw Error('Row '+(r.__rowNum__+1||k+2)+' needs numeric X, Y and Z coordinates. The coordinate table was not loaded.');
 return xyz.map(Number)
}
function impCurry(R,cols,cl,cs){
 const old=new Map(S.pts.map(p=>[p.n.toUpperCase(),p])),P=[],seen=new Set();
 R.forEach((r,k)=>{const n=String(r[cl]).trim();if(!n)return;const p0=readXYZ(r,cs,k),u=n.toUpperCase(),o=old.get(u),m=n.match(/^(.*?)(\d+)$/);
  if(seen.has(u))throw Error('The Curry spreadsheet lists '+n+' more than once. Nothing was changed.');
  seen.add(u);P.push({n:o?o.n:n,e:o?o.e:m?m[1]:n,i:o?o.i:m?+m[2]:k+1,p0,p:[...p0],v:o?o.v:{},w:o?o.w:undefined,f:o?o.f:undefined})});
 if(!P.length)throw Error('No rows with a label and numeric x, y and z in the Curry spreadsheet.');
 const miss=S.pts.filter(p=>!seen.has(p.n.toUpperCase())).map(p=>p.n);
 if(miss.length)throw Error(miss.length+' loaded contacts are not in the Curry spreadsheet ('+miss.slice(0,12).join(', ')+(miss.length>12?', …':'')+'). Nothing was changed. If it belongs to another patient, use Unload data first.');
 const had=S.pts.length,sf=S.surf,fl=S.flip.some(f=>f<0);S.flip=[1,1,1];S.src='curry';setPts(P);if(had)S.surf={...S.surf,...sf};
 note(P.length+' contacts on '+eles().length+' electrodes: coordinates read from the Curry spreadsheet'+(had?', properties kept.':'.')+(fl?' The flip boxes were reset.':''));
 const drop=c=>c===cl||cs.includes(c)||/^(n[xyz]|strength( *\[.*\])?)$/i.test(c.trim());if(cols.some(c=>!drop(c)))impProps(R,cols,r=>String(r[cl]).trim(),drop)}
/* csv text: read as UTF-8 when valid, otherwise as Windows-1254 (Western and Turkish letters, and the µ of Curry), and keep cells as typed (no dates or formulas made from text). xlsx, xls and UTF-16 go to SheetJS as they are */
function rdTbl(u){if(!(u[0]==80&&u[1]==75||u[0]==0xD0&&u[1]==0xCF||u[0]==0xFF&&u[1]==0xFE||u[0]==0xFE&&u[1]==0xFF)){let t;try{t=new TextDecoder('utf-8',{fatal:true}).decode(u)}catch{t=new TextDecoder('windows-1254').decode(u)}return XLSX.read(t,{type:'string',raw:true})}
 return XLSX.read(u,{type:'array'})}
function impTbl(buf){
 const wb=rdTbl(buf),R=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:''});if(!R.length)throw Error('The table is empty.');
 const cols=Object.keys(R[0]),fc=n=>cols.find(c=>c.trim().toLowerCase()==n),cq=['label','x [mm]','y [mm]','z [mm]'].map(fc);if(cq.every(Boolean))return impCurry(R,cols,cq[0],cq.slice(1));
 const cx=fc('x'),cy=fc('y'),cz=fc('z'),ce=fc('electrode'),cc=fc('contact');
 const nk=fc('name')||(!(ce&&cc)&&(fc('label')||cc)),key=r=>String(nk?r[nk]:ce&&cc?r[ce]+''+r[cc]:r[cols[0]]).trim();
 if(!S.pts.length){
  if(!(cx&&cy&&cz))throw Error('Load the contacts (.pom) first, or use a table with X, Y and Z columns.');
  if(!nk&&!(ce&&cc))throw Error('Use a Name, Label or Contact column (for example LFAM1), or separate Electrode and Contact columns.');
  const P=[],seen=new Set();
  R.forEach((r,k)=>{
   const n=key(r);
   if(!n&&!Object.values(r).some(v=>String(v).trim()))return;
   if(!n||!nk&&(!String(r[ce]).trim()||!String(r[cc]).trim()))throw Error('Missing contact name on row '+(r.__rowNum__+1||k+2)+'. The coordinate table was not loaded.');
   if(seen.has(n.toUpperCase()))throw Error('Duplicate contact name '+n+'. The coordinate table was not loaded.');
   seen.add(n.toUpperCase());
   const p0=readXYZ(r,[cx,cy,cz],k),m=n.match(/^(.*?)(\d+)$/);
   P.push({n,e:m?m[1]:n,i:m?+m[2]:k+1,p0,p:[...p0],v:{}})
  });
  if(!P.length)throw Error('No rows with a name and numeric X, Y and Z.');
  S.src=null;setPts(P);note(P.length+' contacts on '+eles().length+' electrodes read from the table coordinates.')}
 else if(cx&&cy&&cz)note('The table has X, Y, Z columns, but contacts are already loaded, so only the properties were matched by name. Use Unload data first to take coordinates from the table.');
 const drop=c=>c===(nk||(ce&&cc?cc:cols[0]));
 if(cols.some(c=>!drop(c)&&!RES.test(c.trim())))impProps(R,cols,key,drop)}
/* fail closed: a T1 whose face could not be removed is not shown or stored. The other files still load */
async function noFace(V){try{await deface(V);return true}catch(e){S.vol=null;note('The T1 was not loaded, because its face could not be removed: '+e.message+'. To view it anyway, tick "Load the next T1 without defacing" under Display and load the T1 file again.',1);return false}}
/* a table that gives contact coordinates (Curry spreadsheet, or X, Y, Z columns) is loaded before the other tables */
function coordTbl(u){try{const wb=rdTbl(u),h=(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1})[0]||[]).map(c=>String(c).trim().toLowerCase());return h.includes('x [mm]')||['x','y','z'].every(c=>h.includes(c))}catch{return false}}
/* files are loaded in this order, whatever the order they were chosen in: session, T1, contacts, surfaces, other tables */
const RANK={ses:0,nii:1,pom:2,ctb:3,srf:4,tbl:5};
async function ingest(files){try{$('#msg').replaceChildren();const F=[];
 for(const f of files){await prog('Reading file…');const b=new Uint8Array(await f.arrayBuffer());let k=kind(b);if(k=='tbl'&&files.length>1&&coordTbl(b))k='ctb';F.push({b,k})}
 if(F.filter(f=>f.k=='nii').length>1)throw Error('Load one T1 MRI with its named contact coordinates. Align CT scans in your localization software first.');
 F.sort((a,b)=>RANK[a.k]-RANK[b.k]);
 for(const{b,k}of F){
  if(k=='nii'){await prog('Removing identifying header fields…');const r=b[0]==31&&b[1]==139?await gunzip(b):b,V=parseNii(isMgh(r)?mgh2nii(r):r);
   if($('#raw').checked){$('#raw').checked=false;V.face=true;setVol(V);note('T1 loaded for viewing only. Header scrubbed, face NOT removed.',1)}
   else if(await noFace(V)){setVol(V);note('T1 loaded. Header scrubbed and face removed. Check the T1 planes before sharing anything.')}}
  else if(k=='ses')await loadSes(b);
  else if(k=='srf'){await prog('Reading the brain surface…');const m=parseSurf(b);
   if(m.sphere){note('A spherical FreeSurfer surface (for example sphere or sphere.reg) was not loaded: its coordinates do not match the brain. Load lh.pial and rh.pial.',1);continue}
   const had=!!S.mesh[m.hemi];S.mesh[m.hemi]=m;S.sf=true;S.sfH[m.hemi]=true;
   note((m.hemi=='lh'?'Left':'Right')+' brain surface loaded ('+m.nv.toLocaleString()+' points)'+(had?', replacing the one loaded before':'')+'. Only its geometry was kept.')}
  else if(k=='pom'&&S.src=='curry'&&S.pts.length)note('The .pom was ignored: the contacts already have coordinates from a Curry spreadsheet. For another patient, use Unload data first.');
  else if(k=='pom'){await prog('Reading contacts…');const P=parsePom(new TextDecoder().decode(b));S.src='pom';setPts(P);note(S.pts.length+' contacts on '+eles().length+' electrodes.')}
  else{await prog('Importing table…');impTbl(b)}}
 if(S.vol&&S.pts.length){
  // Start on the first visible contact in table order, preserving a restored selection.
  if(S.sel<0){
   const first=sortedElectrodes().find(e=>!S.hide.has(e));
   if(first!==undefined)focusContact(contactsOf(first)[0][1])
  }else S.open.add(S.pts[S.sel].e);
  panel('files',false)
 }}
 catch(e){note(e.message,1)}finally{done();ui()}}

/* ---------- session, export, cache ---------- */
const csv=()=>'name,'+S.props.filter(q=>!q.txt).map(q=>q.k).join(',')+'\n'+S.pts.map(p=>p.n+','+S.props.filter(q=>!q.txt).map(q=>p.v[q.k]===undefined?'':p.v[q.k]).join(',')).join('\n');
/* the T1 that may be saved: never one whose face is still there */
const svol=()=>S.vol&&S.vol.def&&!S.vol.face?S.vol:null;
async function pack(){const V=svol(),M=meshes();if(!S.pts.length&&!V&&!M.length)throw Error('Nothing to save yet.');const en=fflate.strToU8,F={'manifest.json':en(JSON.stringify({v:2,name:S.name,deface:V?{M:V.def,ver:1}:undefined,flip:S.flip,tkr:S.tkr,src:S.src,rad:S.rad,props:S.props,sel:S.sel,wl:V&&V.wl,hide:[...S.hide],surf:S.surf,text:S.props.filter(q=>q.txt).map(q=>[q.k,S.pts.map(p=>p.v[q.k]||'')]),mesh:M.map(m=>m.hemi),sf:S.sf,sfH:S.sfH,vals:S.vals,mode:S.mode,vc:S.vc,vs:S.vs,fv:S.vals.map(q=>[q.k,S.pts.map(p=>p.f&&p.f[q.k]!=null?p.f[q.k]:null)]),was:S.pts.some(p=>p.w&&Object.keys(p.w).length)?S.pts.map(p=>p.w||null):undefined})),
 'contacts.csv':en('name,x,y,z\n'+S.pts.map(p=>[p.n,...p.p0].join(',')).join('\n')),'properties.csv':en(csv())};
 if(V)F['t1.nii.gz']=[V.gz||(V.gz=await gzip(V.raw)),{level:0}];for(const m of M)F['surf_'+m.hemi+'.bin.gz']=[m.gz||(m.gz=await gzip(packSurf(m))),{level:0}];return fflate.zipSync(F)}
async function loadSes(u){await prog('Loading session…');const z=fflate.unzipSync(u),de=fflate.strFromU8,M=JSON.parse(de(z['manifest.json'])),L=de(z['contacts.csv']).trim().split('\n').slice(1),Pr=de(z['properties.csv']).trim().split('\n'),ks=Pr[0].split(',').slice(1);
 S.name=typeof M.name=='string'?M.name:'';S.vol=null;S.mig=false;S.props=M.props;S.flip=M.flip;S.tkr=!!M.tkr;S.src=M.src||null;S.rad=M.rad;
 setPts(L.map((l,k)=>{const[n,x,y,w]=l.split(','),m=n.match(/^(.*?)(\d+)$/),v={};Pr[k+1].split(',').slice(1).forEach((s,j)=>{if(s!=='')v[ks[j]]=+s});return{n,e:m?m[1]:n,i:m?+m[2]:k+1,p0:[+x,+y,+w],p:[0,0,0],v}}));
 for(const[k,L]of M.text||[])L.forEach((s,i)=>{if(s&&S.pts[i])S.pts[i].v[k]=s});
 (M.was||[]).forEach((w,i)=>{if(w&&S.pts[i])S.pts[i].w=w});S.hide=new Set(M.hide||[]);S.surf=M.surf||S.surf;
 S.vals=Array.isArray(M.vals)?M.vals:[];for(const[k,L]of M.fv||[])L.forEach((v,i)=>{if(v!=null&&S.pts[i])(S.pts[i].f||(S.pts[i].f={}))[k]=+v});
 const vk=k=>S.vals.some(q=>q.k==k)?k:'';S.vc=vk(M.vc);S.vs=vk(M.vs);S.mode=M.mode=='vals'?'vals':'props';
 S.mesh={};for(const h of M.mesh||[]){const g=z['surf_'+h+'.bin.gz'];if(!g)continue;await prog('Loading the brain surface…');const m=unpackSurf(await gunzip(g));m.gz=g;S.mesh[m.hemi]=m}
 S.sf=meshes().length>0&&M.sf!==false;if(M.sfH)S.sfH={lh:M.sfH.lh!==false,rh:M.sfH.rh!==false};
 if(z['t1.nii.gz']){await prog('Loading T1…');const V=parseNii(await gunzip(z['t1.nii.gz']));if(M.wl)V.wl=M.wl;
  if(M.deface){V.def=M.deface.M;V.gz=z['t1.nii.gz'];await defTpl().catch(()=>note('The defacing template could not be loaded, so contacts are not checked against the removed region.',1));setVol(V)}
  else if(await noFace(V)){setVol(V);S.mig=true;note('This session was saved before version 2 with the face in the T1. The face has now been removed here. A session file on your disk is unchanged: export it again and delete the old one.')}}
 else S.mig=!(M.v>=2);
 S.sel=M.sel??-1;if(S.pts[S.sel])S.cur=[...S.pts[S.sel].p];else S.sel=-1;note('Session loaded.')}
const left=()=>S.vol&&S.vol.face?' The T1 was left out, because its face was not removed.':'';
const idb=()=>new Promise((ok,no)=>{const r=indexedDB.open('ieegrev',1);r.onupgradeneeded=()=>r.result.createObjectStore('s');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
const kv=async(m,f)=>{const d=await idb();return new Promise((ok,no)=>{const t=d.transaction('s',m),q=f(t.objectStore('s'));t.oncomplete=()=>{d.close();ok(q.result)};t.onerror=()=>no(t.error)})};
const lsGet=()=>JSON.parse(localStorage.getItem('ieegrev.ses')||'[]');
function sesList(){$('#ses').replaceChildren(...lsGet().map(s=>E('div',{className:'row'},E('span',{textContent:'Session '+s.id+(s.name?': '+s.name:'')+' ('+s.at+')'+(s.d?'':' – saved before version 2, the face may still be in it: load it once to remove the face, or delete it')}),
 E('button',{textContent:'Load',onclick:async()=>{try{S.mig=false;await ingest([new Blob([await kv('readonly',o=>o.get(s.id))])]);
  if(!s.d&&S.mig){const u=await pack();await kv('readwrite',o=>o.put(u,s.id));localStorage.setItem('ieegrev.ses',JSON.stringify(lsGet().map(q=>q.id==s.id?{...q,d:1}:q)));sesList();note('The saved browser session was replaced by the defaced one.')}}catch(e){note(e.message,1)}}}),
 E('button',{textContent:'Delete',onclick:async()=>{if(!confirm('Delete this saved session from the browser?'))return;await kv('readwrite',o=>o.delete(s.id));localStorage.setItem('ieegrev.ses',JSON.stringify(lsGet().filter(q=>q.id!=s.id)));sesList()}}))))}
/* download name: the session name with characters that are not allowed in file names replaced, or the generic name */
const fname=(end,gen)=>{const n=S.name.trim().replace(/[\s\\/:*?"<>|\x00-\x1f]+/g,'_').replace(/^\.+/,'');return n?n+end:gen};
function dl(blob,name){const a=E('a',{href:URL.createObjectURL(blob),download:name});a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1e4)}
const rows=b=>S.pts.map(p=>{const r={Name:p.n,Electrode:p.e,Contact:p.i,X:p.p[0],Y:p.p[1],Z:p.p[2]};S.props.forEach(q=>r[q.k]=b?'':q.txt?p.v[q.k]||'':p.v[q.k]===1?'yes':p.v[q.k]===0?'no':'');S.vals.forEach(q=>{const v=vOf(q,p);r[q.k]=b||v==null?'':v});return r});
function xl(b){if(!S.pts.length)return note('Load contacts first.',1);const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rows(b)),'Contacts');XLSX.writeFile(wb,b?fname('_unlabeled_coordinates.xlsx','iEEGrev_unlabeled_coordinates.xlsx'):fname('.xlsx','iEEGrev.xlsx'))}
/* ---------- PowerPoint of the contacts on the T1 ----------
   Legend, then per electrode its deepest and most superficial contact, then per contact, then the along-electrode view of each depth electrode.
   The page state is changed while rendering and restored afterwards. All electrodes are included, also hidden ones */
const PX=600,PB={color:'FFFFFF'},PT={color:'182430',fontFace:'Arial'};
function pcv(){const c=E('canvas');c.width=c.height=PX;return c}
const pjpg=c=>c.toDataURL('image/jpeg',.9);
/* a slide drawn on a canvas for the PNG export (150 px per slide inch), with the PptxGenJS calls the deck code uses.
   Text is top-aligned with PowerPoint's default insets (0.1 in left, 0.05 in top) and wrapped at the box width. Tables are skipped. */
const PI=150;
class CSlide{constructor(){const c=this.cv=E('canvas');c.width=Math.round(13.333*PI);c.height=7.5*PI;const x=this.x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height)}
 addImage(o){this.x.drawImage(o.cv,o.x*PI,o.y*PI,o.w*PI,o.h*PI)}
 addText(t,o){const x=this.x,f=o.fontSize*PI/72,W=(o.w-.2)*PI,L=[];x.font=(o.bold?'bold ':'')+f+'px '+(o.fontFace||'Arial');x.fillStyle='#'+(o.color||'000000');x.textBaseline='top';
  String(t).split('\n').forEach(s=>{let l='';for(const w of s.split(' ')){const m=l?l+' '+w:w;if(l&&x.measureText(m).width>W){L.push(l);l=w}else l=m}L.push(l)});
  L.forEach((l,j)=>x.fillText(l,(o.x+.1)*PI,(o.y+.05)*PI+j*f*1.2))}
 addTable(){}}
/* PNG slides draw from canvases. PowerPoint can also reuse a previously encoded JPEG. */
const pImg=(sl,c,o,png)=>sl instanceof CSlide?sl.addImage({cv:c,...o}):sl.addImage({data:typeof c=='string'?c:png?c.toDataURL('image/png'):pjpg(c),...o});
/* axial, coronal, sagittal close-ups and the 3D view from above, from the side of the electrode, as canvases. fov: frame width in mm */
function pPics(i,fov){const p=S.pts[i],cx=cen(S.vol)[0],P=S.pts.filter(q=>q.e==p.e),lt=P.reduce((s,q)=>s+q.p[0],0)/P.length<cx;
 S.sel=i;S.cur=[...p.p];const out=t1ax().map(([u,v],j)=>{const c=pcv();plane(c,p.p,u,v,fov,0,j<2,planeNames[j]);return c});
 S.rot=[lt?-Math.PI/4:-3*Math.PI/4,Math.PI/4,0];const c=pcv();d3(c,'3D, from '+(lt?'left':'right')+' anterior superior');out.push(c);return out}
/* 2x2 grid of square pictures (axial, coronal / sagittal, 3D) with the top-left corner at x, y (inches) */
const pGrid=(sl,P,x,y,w=3.05,g=.1)=>P.forEach((c,j)=>pImg(sl,c,{x:x+(j%2)*(w+g),y:y+(j>>1)*(w+g),w,h:w}));
const pTitle=(sl,t)=>sl.addText(t,{...PT,x:.3,y:.15,w:12.7,h:.7,fontSize:24,bold:true});
function pLegend(sl){pTitle(sl,'Legend');
 const L=[...S.props.filter(q=>q.on&&!q.txt).map(q=>[q.k+(q.size&&q.size!='normal'?' ('+q.size+')':''),{v:{[q.k]:1}}]),['No property ticked',{v:{}}]];
 L.forEach(([t,p],j)=>{const c=E('canvas');c.width=c.height=96;const x=c.getContext('2d');mk(x,48,48,22,p);const X=.5+(j>=11?6.5:0),Y=1.1+(j%11)*.56;
  pImg(sl,c,{x:X,y:Y,w:.5,h:.5},1);sl.addText(t,{...PT,x:X+.65,y:Y,w:5.6,h:.5,fontSize:16})});
 sl.addText('A contact takes the shape of its first shape property and is filled with the colours of all its colour properties (grey if none). Its size comes from the first property with a size.',{...PT,x:.5,y:6.85,w:12.3,h:.45,fontSize:11,color:'647480'})}
/* one slide: electrodes in rows, contact numbers in columns, the Location text in each cell; black where the electrode has no contact with that number */
function pLoc(sl,q,E2){const mx=Math.max(...E2.flatMap(P=>P.map(([p])=>p.i))),N=[...Array(mx)].map((_,j)=>j+1);pTitle(sl,'Contact locations');
 const W=12.73,fw=[.45,1.05,.95],cw=(W-2.45)/mx,rh=Math.min(.5,6.3/(E2.length+1)),fs=Math.max(5,Math.min(11,rh*26,cw*15)),
  hd={fill:{color:'B4C6E7'},bold:true},row=j=>({fill:{color:j%2?'FFFFFF':'DCE6F4'}}),
  R=[['#','Electrode','#channels',...N.map(String)].map(t=>({text:t,options:hd})),
   ...E2.map((P,j)=>{const m=new Map(P.map(([p])=>[p.i,p]));return[{text:String(j+1),options:row(j)},{text:P[0][0].e,options:{...row(j),bold:true}},{text:String(P.length),options:row(j)},
    ...N.map(n=>m.has(n)?{text:String(m.get(n).v[q.k]??''),options:row(j)}:{text:'',options:{fill:{color:'000000'}}})]})];
 sl.addTable(R,{x:.3,y:.95,w:W,colW:[...fw,...N.map(()=>cw)],rowH:rh,fontSize:fs,fontFace:'Arial',color:'182430',align:'center',valign:'middle',margin:.02,border:{type:'solid',pt:.5,color:'8EA9DB'},autoPage:false})}
/* the T1 planes slides, written through out.addSlide(): PptxGenJS for the deck, or the PNG writer (out.png set), which gets
   no locations table. Each slide carries a file name (sl.fn) for the PNG export. Returns the number of electrodes. */
async function t1Deck(out,what){const V=svol();
 if(!V)throw Error('This T1 is view only. Reload it with defacing enabled to export images.');
 const keep={ready:S.ready,mode:S.mode,sel:S.sel,cur:[...S.cur],rot:[...S.rot],hide:S.hide,zt:{k:S.zt.k,o:[...S.zt.o]},za:{k:S.za.k,o:[...S.za.o]},ao:[...S.ao]};
 /* Postpone autosave while rendering uses temporary selections and display settings. */
 clearTimeout(pt);
 try{S.ready=false;S.hide=new Set();S.mode='props';
  const fov=S.zt.k>1?t1fov(V)/S.zt.k:60,E2=eles().map(contactsOf),
   D=E2.filter(P=>{const a=axis(P[0][0].e);return a&&!S.surf[P[0][0].e]}),tot=E2.length+S.pts.length+D.length;let n=0,k=0;
  const step=async t=>{await prog('Making the '+what+': '+t+'…',n++/tot)},
   z=(j,d)=>String(j).padStart(d,'0'),fs=s=>String(s).trim().replace(/[\\/:*?"<>|\s]+/g,'_'),
   add=f=>{const sl=out.addSlide();sl.background=PB;sl.fn=f;return sl};
  pLegend(add('00_legend.png'));const lq=S.props.find(q=>/^location$/i.test(q.k.trim())),loc=p=>lq&&String(p.v[lq.k]??'').trim();if(lq&&!out.png)pLoc(add(''),lq,E2);
  /* Each endpoint appears again on its own slide. Keep only the PowerPoint JPEGs for reuse. */
  const endpoints=new Map();
  function endpoint(sl,[p,i],x){
   let pics=pPics(i,fov);
   if(!out.png){pics=pics.map(pjpg);endpoints.set(i,pics)}
   sl.addText(p.n,{...PT,x,y:.56,w:6.2,h:.38,fontSize:15,bold:true});
   pGrid(sl,pics,x,1)}
  for(const P of E2){const e=P[0][0].e;await step(e);const sl=add('electrodes/'+z(++k,2)+'_'+fs(e)+'.png');
   sl.addText(e,{...PT,x:.3,y:.04,w:12.7,h:.5,fontSize:22,bold:true});
   if(P.length==1)endpoint(sl,P[0],(13.333-6.2)/2);
   else{endpoint(sl,P[0],.3);endpoint(sl,P[P.length-1],6.95)}}
  k=0;for(const P of E2)for(const[p,i]of P){await step(p.n);const sl=add('contacts/'+z(++k,3)+'_'+fs(p.n)+'.png');pTitle(sl,p.n+(loc(p)?': '+loc(p):''));pGrid(sl,endpoints.get(i)||pPics(i,fov),3.4,1);
   const t=S.props.filter(q=>q.on&&!q.txt&&p.v[q.k]!==undefined).map(q=>q.k+': '+(p.v[q.k]===1?'yes':'no'));
   if(t.length)sl.addText(t.join('\n'),{...PT,x:9.95,y:1,w:3.1,h:6.2,fontSize:14,valign:'top'})}
  k=0;for(const P of D){const[p,i]=P[0];await step(p.e+' along the electrode');S.sel=i;S.cur=[...p.p];zsel(p);const C=[0,1,2].map(pcv),a=dA(C,['Along the axis','Along the axis, at 90°','Across, at '+p.n]),sl=add('along/'+z(++k,2)+'_'+fs(p.e)+'.png');pTitle(sl,p.e+': T1 planes along the electrode shaft');
   C.forEach((c,j)=>pImg(sl,c,{x:.3+j*4.3,y:1.2,w:4.1,h:4.1}));}
  return E2.length}
 finally{Object.assign(S,keep);persist();draw()}}
async function pptT1(){if(!S.vol||!S.pts.length)return note('Load a T1 and contacts first.',1);
 if(typeof PptxGenJS!='function')return note('The PowerPoint library could not be loaded. Reload the page while online.',1);
 const pp=new PptxGenJS();pp.layout='LAYOUT_WIDE';pp.title='iEEGreview contacts';const ne=await t1Deck(pp,'PowerPoint');
 await prog('Writing the PowerPoint…');dl(await pp.write({outputType:'blob'}),fname('_T1.pptx','iEEGrev_T1.pptx'));note('PowerPoint exported: '+ne+' electrodes, '+S.pts.length+' contacts.')}
/* ZIP without compression (PNG is already compressed): local headers, central directory, end record; UTF-8 names */
const CRCT=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
const crc32=d=>{let c=~0;for(let i=0;i<d.length;i++)c=CRCT[(c^d[i])&255]^(c>>>8);return~c>>>0};
function zipStore(F){const P=[],C=[],te=new TextEncoder(),t=new Date(),dt=t.getHours()<<11|t.getMinutes()<<5|t.getSeconds()>>1,dd=(t.getFullYear()-1980)<<9|(t.getMonth()+1)<<5|t.getDate();let o=0;
 for(const f of F){const nm=te.encode(f.name),d=f.data,cr=crc32(d),h=new DataView(new ArrayBuffer(30)),c=new DataView(new ArrayBuffer(46));
  [[0,0x04034b50,4],[4,20],[6,0x800],[10,dt],[12,dd],[14,cr,4],[18,d.length,4],[22,d.length,4],[26,nm.length]].forEach(([i,v,s])=>s?h.setUint32(i,v,1):h.setUint16(i,v,1));
  [[0,0x02014b50,4],[4,20],[6,20],[8,0x800],[12,dt],[14,dd],[16,cr,4],[20,d.length,4],[24,d.length,4],[28,nm.length],[42,o,4]].forEach(([i,v,s])=>s?c.setUint32(i,v,1):c.setUint16(i,v,1));
  P.push(h,nm,d);C.push(c,nm);o+=30+nm.length+d.length}
 const e=new DataView(new ArrayBuffer(22)),cs=C.reduce((s,b)=>s+b.byteLength,0);
 [[0,0x06054b50,4],[8,F.length],[10,F.length],[12,cs,4],[16,o,4]].forEach(([i,v,s])=>s?e.setUint32(i,v,1):e.setUint16(i,v,1));
 return new Blob([...P,...C,e],{type:'application/zip'})}
/* the same slides as PNG pictures in a zip; each slide is encoded as soon as the next one starts, to keep memory low */
async function pngT1(){if(!S.vol||!S.pts.length)return note('Load a T1 and contacts first.',1);
 const F=[],Q=[];let last=null;
 const flush=()=>{if(!last)return;const s=last;last=null;Q.push(new Promise(r=>s.cv.toBlob(r,'image/png')).then(async b=>F.push({name:s.fn,data:new Uint8Array(await b.arrayBuffer())})))};
 const ne=await t1Deck({png:1,addSlide(){flush();return last=new CSlide()}},'PNG pictures');flush();
 await prog('Writing the zip…');await Promise.all(Q);F.sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0);
 dl(zipStore(F),fname('_T1_png.zip','iEEGrev_T1_png.zip'));note('PNG pictures exported: '+F.length+' pictures, '+ne+' electrodes, '+S.pts.length+' contacts.')}
async function guard(f){try{await f()}catch(e){note(e.message,1)}finally{done()}}

/* ---------- events ---------- */
function panel(id,open){
 const b=$('#'+id),target=$('#'+b.getAttribute('aria-controls'));
 target.hidden=!open;b.setAttribute('aria-expanded',String(open))
}
for(const id of ['files','settings'])$('#'+id).onclick=()=>panel(id,$('#'+id).getAttribute('aria-expanded')!='true');
$('#fi').onchange=e=>{ingest([...e.target.files]);e.target.value=''};
const dz=$('#drop');dz.ondragover=e=>e.preventDefault();dz.ondrop=e=>{e.preventDefault();ingest([...e.dataTransfer.files])};
document.querySelectorAll('.fl').forEach((c,i)=>c.onchange=()=>{S.flip[i]=c.checked?-1:1;applyFlip();focusContact(S.sel);ui()});
$('#tkr').onchange=e=>{S.tkr=e.target.checked;applyFlip();focusContact(S.sel);ui()};
$('#rad').onchange=e=>{S.rad=e.target.checked;cfg();draw()};$('#lbl').onchange=e=>{S.lbl=e.target.checked;draw()};
const csSet=(v,init)=>{S.cs=Math.round(v*10)/10;$('#cs').value=S.cs;$('#csv').value=S.cs.toFixed(1)+'×';if(!init){cfg();draw()}};csSet(S.cs,1);
$('#cs').oninput=e=>csSet(+e.target.value);$('#cs').ondblclick=$('#csd').onclick=()=>csSet(1);
$('#sl').onchange=e=>{S.sl=e.target.checked;draw()};
$('#sf').onchange=e=>{S.sf=e.target.checked;draw();persist()};
for(const h of['lh','rh'])$('#sf_'+h).onchange=e=>{S.sfH[h]=e.target.checked;draw();persist()};
$('#sfa').oninput=e=>{S.sfA=+e.target.value;cfg();draw()};$('#sfc').oninput=e=>{S.sfC=e.target.value;cfg();draw()};
$('#sfd').onclick=()=>{S.sfA=.4;S.sfC='#d9d2c5';cfg();draw()};
document.querySelectorAll('.so').forEach(c=>{c.checked=true;c.onchange=()=>{S.slOn[+c.dataset.x]=c.checked;draw()}});
document.querySelectorAll('.sr').forEach(r=>r.oninput=()=>{S.cur[+r.dataset.x]=+r.value;draw()});
$('#lo').oninput=$('#hi').oninput=()=>{if(S.vol){S.vol.wl=[+$('#lo').value,+$('#hi').value];if(S.vol.wl[1]<=S.vol.wl[0])S.vol.wl[1]=S.vol.wl[0]+1;draw()}};
document.querySelectorAll('[data-v]').forEach(b=>b.onclick=()=>{S.view=b.dataset.v;draw()});
document.querySelectorAll('[data-m]').forEach(b=>b.onclick=()=>{S.mode=b.dataset.m;ui()});
$('#contact').onchange=e=>selp(+e.target.value);
$('#refocus').onclick=()=>selp(S.sel);
const step=d=>{const s=$('#contact');selp(+s.options[s.selectedIndex+d].value)};
$('#prev').onclick=()=>step(-1);$('#next').onclick=()=>step(1);
/* Ctrl (or Cmd) + scroll: zoom, keeping the point under the pointer in place. Returns false for a plain scroll. lo = smallest factor: the along-electrode view starts as a close-up, so it can also zoom out to the whole head */
function zwheel(e,cv,z,lo=1){e.preventDefault();if(!(e.ctrlKey||e.metaKey)||!cv._g)return!!(e.ctrlKey||e.metaKey);
 const g=cv._g,r=cv.getBoundingClientRect(),dy=e.deltaY*(e.deltaMode?33:1),k=Math.max(lo,Math.min(12,z.k*Math.exp(-Math.max(-60,Math.min(60,dy))*.003))),w=add(mul(g.u,((e.clientX-r.left)/r.width-.5)*g.N*g.s),mul(g.v,(.5-(e.clientY-r.top)/r.height)*g.N*g.s));
 z.o=k>lo?add(z.o,mul(w,1-z.k/k)):[0,0,0];z.k=k;draw();return true}
['a0','a1','a2'].forEach((id,i)=>{const cv=$('#'+id);cv.onwheel=e=>{const p=S.pts[S.sel];if(zwheel(e,cv,S.za,.2)||!p||!e.deltaY||S.surf[p.e]||!axis(p.e))return;S.ao[i]+=e.deltaY>0?-1:1;draw()}});
for(const id of['t0','t1','t2','s0','s1','s2']){const cv=$('#'+id);
 cv.onclick=e=>{
  const r=cv.getBoundingClientRect(),g=cv._g,px=(e.clientX-r.left)*g.N/r.width,py=(e.clientY-r.top)*g.N/r.height;
  // Only hit-test markers drawn on this slice. Prefer the nearest slice for overlapping dots.
  let best,dist=Infinity;
  if(!e.shiftKey)for(const m of g.markers){
   const d=Math.hypot(px-m.X,py-m.Y);
   if(d<=Math.max(m.radius,5*g.N/r.width)&&(d<dist||d===dist&&m.z<best.z)){best=m;dist=d}
  }
  if(best)return selp(S.pts.indexOf(best.p));
  S.cur=add(add(g.c,mul(g.u,(px-g.N/2)*g.s)),mul(g.v,(g.N/2-py)*g.s));draw()
 };
 if(id.startsWith('s'))continue;
 cv.onwheel=e=>{if(zwheel(e,cv,S.zt)||!e.deltaY)return;S.cur=add(S.cur,mul(crs(cv._g.u,cv._g.v),e.deltaY>0?-1:1));draw()}}
{const c=$('#c3d');let d=null;
 c.onpointerdown=e=>{d={x:e.clientX,y:e.clientY,m:0};c.setPointerCapture(e.pointerId)};
 c.onpointermove=e=>{if(!d)return;const dx=e.clientX-d.x,dy=e.clientY-d.y;d.m+=Math.abs(dx)+Math.abs(dy);if(e.shiftKey)S.rot[2]=(S.rot[2]||0)+dx*.01;else{S.rot[0]-=dx*.01;S.rot[1]=Math.max(-1.5708,Math.min(1.5708,S.rot[1]+dy*.01))}d.x=e.clientX;d.y=e.clientY;draw()};
 c.onpointerup=e=>{if(d&&d.m<4){const r=c.getBoundingClientRect(),X=(e.clientX-r.left)*c.width/r.width,Y=(e.clientY-r.top)*c.height/r.height;let b=-1,bd=14;for(const q of S._pj||[]){const t=Math.hypot(q.X-X,q.Y-Y);if(t<bd){bd=t;b=q.i}}if(b>=0)selp(b)}d=null};
 c.onwheel=e=>{e.preventDefault();S.zoom*=e.deltaY>0?.9:1.1;draw()}}
$('#ea').onclick=()=>{S.open.size<eles().length?eles().forEach(e=>S.open.add(e)):S.open.clear();renderTbl()};
const addP=txt=>{const k=$('#np').value.replace(/[,\n]/g,' ').trim();if(!k)return $('#np').focus();if(RES.test(k))return note(k+' is reserved for the contact columns. Choose another name.',1);if(S.props.some(q=>q.k.toLowerCase()==k.toLowerCase()))return note('A property named '+k+' already exists.',1);S.props.push({k,shape:'circle',col:PAL[S.props.length%PAL.length],on:true,txt});$('#np').value='';cfg();ui()};
$('#ap').onclick=()=>addP(false);$('#at').onclick=()=>addP(true);
function rot3(a,b,c){const[h,t0,r0]=[S.rot[0],S.rot[1],S.rot[2]||0],w=(v,o)=>v-Math.round((v-o)/(2*Math.PI))*2*Math.PI,h1=w(a,h),t1=Math.max(-1.5708,Math.min(1.5708,b)),r1=c==null?r0:w(c,r0),T0=performance.now();
 const f=T=>{const k=Math.min(1,(T-T0)/250),e=k*(2-k);S.rot=[h+(h1-h)*e,t0+(t1-t0)*e,r0+(r1-r0)*e];if(S.view=='3d')d3();if(k<1)requestAnimationFrame(f)};requestAnimationFrame(f)}
$('#rl').onclick=()=>rot3(S.rot[0]+Math.PI/6,S.rot[1]);$('#rr').onclick=()=>rot3(S.rot[0]-Math.PI/6,S.rot[1]);
$('#kl').onclick=()=>rot3(S.rot[0],S.rot[1],(S.rot[2]||0)-Math.PI/6);$('#kr').onclick=()=>rot3(S.rot[0],S.rot[1],(S.rot[2]||0)+Math.PI/6);
$('#tu').onclick=()=>rot3(S.rot[0],S.rot[1]+.26);$('#td').onclick=()=>rot3(S.rot[0],S.rot[1]-.26);
{const PV={left:[0,0],right:[Math.PI,0],front:[-Math.PI/2,0],back:[Math.PI/2,0],top:[Math.PI/2,Math.PI/2],bottom:[-Math.PI/2,-Math.PI/2]};$('#pv').onchange=e=>{const v=PV[e.target.value];if(v)rot3(v[0],v[1],0);e.target.value=''}}
$('#sn').oninput=e=>{S.name=e.target.value;persist()};
$('#bs').onclick=()=>guard(async()=>{await prog('Packing session…');dl(new Blob([await pack()]),fname('.ieegrev','session.ieegrev'));if(left())note(left().trim(),1)});
$('#bb').onclick=()=>guard(async()=>{await prog('Saving in browser…');const name=S.name.trim(),u=await pack(),L=lsGet(),id=L.reduce((m,s)=>Math.max(m,s.id),0)+1;await kv('readwrite',o=>o.put(u,id));L.push({id,d:1,name,at:new Date().toISOString().slice(0,16).replace('T',' ')});localStorage.setItem('ieegrev.ses',JSON.stringify(L));sesList();note('Saved in this browser as Session '+id+(name?': '+name:'')+'.'+left())});
$('#bx').onclick=()=>xl(0);$('#bp').onclick=()=>guard(pptT1);$('#bn').onclick=()=>guard(pngT1);$('#bt').onclick=()=>xl(1);
const unload=()=>{zoom0();S.name='';S.vol=null;S.mesh={};S.sf=false;S.vals=[];S.mode='props';S.vc=S.vs='';S.tkr=false;S.src=null;S.pts=[];S.sel=-1;S.hide.clear();S.open.clear();$('#msg').replaceChildren();panel('files',true)};
$('#br').onclick=()=>{if(!confirm('Unload the T1, contacts and session name from this page and remove the automatic working copy kept in this browser? Sessions you saved yourself are not affected.'))return;unload();ui()};
$('#bc').onclick=()=>guard(async()=>{if(!confirm('Clear cache? This deletes everything stored in this browser (the working copy, saved sessions, custom properties and display settings) and unloads the page.'))return;
 clearTimeout(pt);await new Promise(r=>{const q=indexedDB.deleteDatabase('ieegrev');q.onsuccess=q.onerror=q.onblocked=r});localStorage.clear();
 S.props=DEF();S.rad=true;S.flip=[1,1,1];document.querySelector('main').style.removeProperty('--aw');unload();sesList();ui();note('Cache cleared.')});
{const r=$('#rs'),M=document.querySelector('main');let d=0,w=0;try{const w0=localStorage.getItem('ieegrev.aw');if(w0)M.style.setProperty('--aw',w0+'px')}catch{}
 r.onpointerdown=e=>{d=1;r.setPointerCapture(e.pointerId)};r.onpointermove=e=>{if(d){w=Math.round(Math.max(280,Math.min(innerWidth-360,innerWidth-e.clientX-16)));M.style.setProperty('--aw',w+'px')}};r.onpointerup=()=>{d=0;if(w)try{localStorage.setItem('ieegrev.aw',w)}catch{}}}
sesList();ui();
(async()=>{try{const u=await kv('readonly',o=>o.get('current'));if(u){await ingest([new Blob([u])]);const keep=[...$('#msg').children].filter(e=>e.className=='bad'||S.mig);$('#msg').replaceChildren(...keep);note('Restored your last working session from this browser.')}}catch{}S.ready=true;done();persist()})();
