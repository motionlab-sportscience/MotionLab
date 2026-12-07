import {timeline,nearest,estimate} from './sync.js';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {plugInGait,readViconCSV,readTheiaCSV,createTheiaProfile} from './motion-data.js';
const $=id=>document.getElementById(id);
let time=0, playing=false,last=null, lo=0,hi=0, syncing=false;
const sphere=new THREE.SphereGeometry(12,12,8);
const panels=[0,1].map(i=>{
 const host=$('view'+i), scene=new THREE.Scene();scene.background=new THREE.Color(0xf7f9fc);
 const camera=new THREE.PerspectiveCamera(45,1,1,1000000);camera.up.set(0,0,1);
 const renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,2));host.appendChild(renderer.domElement);
 const controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=false;
 const grid=new THREE.GridHelper(4000,20,0x9caabd,0xdce3eb);grid.rotation.x=Math.PI/2;scene.add(grid,new THREE.AxesHelper(500));
 const group=new THREE.Group();scene.add(group);
 const p={i,scene,camera,renderer,controls,group,center:new THREE.Vector3(0,0,900),data:null,markers:new Map(),lines:[],color:i?0x168bd2:0x718096,token:0};
 controls.target.copy(p.center);camera.position.copy(p.center).add(new THREE.Vector3(3000,3000,600));controls.update();
 new ResizeObserver(()=>{const w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;renderer.setSize(w,h);camera.aspect=w/h;camera.updateProjectionMatrix();}).observe(host);
 return p;
});
const overlayHost=$('overlayView');
const overlayScene=new THREE.Scene();overlayScene.background=new THREE.Color(0xf7f9fc);
const overlayCamera=new THREE.PerspectiveCamera(45,1,1,1000000);overlayCamera.up.set(0,0,1);
const overlayRenderer=new THREE.WebGLRenderer({antialias:true});overlayRenderer.setPixelRatio(Math.min(devicePixelRatio,2));overlayHost.appendChild(overlayRenderer.domElement);
const overlayControls=new OrbitControls(overlayCamera,overlayRenderer.domElement);
const overlayGrid=new THREE.GridHelper(4000,20,0x9caabd,0xdce3eb);overlayGrid.rotation.x=Math.PI/2;overlayScene.add(overlayGrid,new THREE.AxesHelper(500));
overlayControls.target.set(0,0,900);overlayCamera.position.set(3000,3000,1500);overlayControls.update();
function resizeOverlay(){const w=overlayHost.clientWidth,h=overlayHost.clientHeight;if(!w||!h)return;overlayRenderer.setSize(w,h);overlayCamera.aspect=w/h;overlayCamera.updateProjectionMatrix();}
new ResizeObserver(resizeOverlay).observe(overlayHost);
function number(id){const n=Number($(id).value);return Number.isFinite(n)?n:0;}
function appearance(){const overlay=$('mode').value==='overlay';overlayHost.hidden=!overlay;for(const p of panels){$('view'+p.i).hidden=overlay;(overlay?overlayScene:p.scene).add(p.group);p.group.visible=$('visible'+p.i).checked;const alpha=p.i?number('opacity')/100:1;for(const obj of p.group.children){obj.material.opacity=alpha;obj.material.transparent=alpha<1;obj.material.depthWrite=alpha===1;obj.material.needsUpdate=true;} }$('opacityValue').textContent=number('opacity')+' %';const g=panels[1].group;g.position.set(number('dx'),number('dy'),number('dz'));g.rotation.z=number('rz')*Math.PI/180;resizeOverlay();}
function fitOverlay(){const box=new THREE.Box3();for(const p of panels){if(!p.data)continue;p.group.updateMatrix();for(const f of p.data.frames)for(const v of Object.values(f.positions))box.expandByPoint(v.clone().applyMatrix4(p.group.matrix));}if(box.isEmpty())return;const center=box.getCenter(new THREE.Vector3()),extent=Math.max(500,box.getSize(new THREE.Vector3()).length());overlayControls.target.copy(center);overlayCamera.position.copy(center).add(new THREE.Vector3(extent,extent,extent*.25));overlayControls.update();}
for(const id of ['mode','visible0','visible1','opacity','dx','dy','dz','rz'])$(id).addEventListener('input',appearance);
$('transformReset').onclick=()=>{for(const id of ['dx','dy','dz','rz'])$(id).value=0;appearance();};
function offset(){const n=Number($('offset').value);return Number.isFinite(n)?n:0;}
function duration(p){return p.times.at(-1);}
function range(){const a=panels[0],b=panels[1],d=offset();lo=a.data?0:-d;hi=a.data?duration(a):b.data?duration(b)-d:0;if(b.data){lo=Math.max(lo,-d);hi=Math.min(hi,duration(b)-d);}if(!a.data&&!b.data)lo=hi=0;const ok=hi>=lo;$('play').disabled=!ok||!a.data||!b.data;$('time').disabled=!ok;$('time').min=lo;$('time').max=Math.max(lo,hi);time=ok?Math.max(lo,Math.min(hi,time)):lo;draw();}
function draw(){ $('time').value=time;$('clock').textContent=hi<lo?'Kein zeitlicher Überlappungsbereich':`Vergleichszeit ${time.toFixed(3)} s · Bereich ${lo.toFixed(3)} bis ${hi.toFixed(3)} s`;
 for(const p of panels){if(!p.data)continue;const t=time+(p.i?offset():0),idx=nearest(p.times,t),f=idx>=0&&Math.abs(p.times[idx]-t)<=1.5/p.data.frequency?p.data.frames[idx]:null,pos=f?.positions||{};for(const [n,m] of p.markers){m.visible=!!pos[n];if(m.visible)m.position.copy(pos[n]);}for(const {a,b,line} of p.lines){line.visible=!!(pos[a]&&pos[b]);if(line.visible){const at=line.geometry.attributes.position;at.setXYZ(0,...pos[a].toArray());at.setXYZ(1,...pos[b].toArray());at.needsUpdate=true;}}$('status'+p.i).textContent=f?`${t.toFixed(3)} s · Frame ${f.number} · ${Object.keys(pos).length}/${p.data.markerNames.length} Punkte`:'Ausserhalb der Aufnahme';}}
function resetCameras(){let extent=500;for(const p of panels){if(p.data){const box=new THREE.Box3();for(const f of p.data.frames)for(const v of Object.values(f.positions))box.expandByPoint(v);if(!box.isEmpty()){box.getCenter(p.center);const s=box.getSize(new THREE.Vector3());extent=Math.max(extent,s.x,s.y,s.z);}}}syncing=true;for(const p of panels){p.controls.target.copy(p.center);p.camera.position.copy(p.center).add(new THREE.Vector3(extent*1.5,extent*1.5,extent*.3));p.controls.update();}syncing=false;}
for(const p of panels){p.controls.addEventListener('change',()=>{if(syncing||!$('sync').checked)return;syncing=true;const q=panels[1-p.i],delta=p.controls.target.clone().sub(p.center);q.controls.target.copy(q.center).add(delta);q.camera.position.copy(q.controls.target).add(p.camera.position.clone().sub(p.controls.target));q.controls.update();syncing=false;});
 $('file'+p.i).addEventListener('change',async e=>{const file=e.target.files[0];if(!file)return;const token=++p.token;playing=false;last=null;try{const text=await file.text();if(token!==p.token)return;const data=p.i?readTheiaCSV(text):readViconCSV(text);const profile=p.i?createTheiaProfile(data.markerNames):plugInGait;for(const obj of p.group.children){if(obj.isLine)obj.geometry.dispose();obj.material.dispose();}p.group.clear();p.markers.clear();p.lines=[];p.data=data;p.times=timeline(data);for(const n of data.markerNames){const m=new THREE.Mesh(sphere,new THREE.MeshBasicMaterial({color:p.color}));p.group.add(m);p.markers.set(n,m);}for(const [a,b] of profile.connections){if(!p.markers.has(a)||!p.markers.has(b))continue;const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(6),3));const line=new THREE.Line(g,new THREE.LineBasicMaterial({color:p.color}));line.frustumCulled=false;p.group.add(line);p.lines.push({a,b,line});}$('info'+p.i).textContent=`${file.name} · ${data.frames.length} Frames · ${data.frequency} Hz`;appearance();resetCameras();fitOverlay();range();if(panels.every(q=>q.data))autoSync();}catch(err){$('info'+p.i).textContent='Fehler: '+err.message+(p.data?' (vorherige Datei bleibt aktiv)':'');}});}
$('play').onclick=()=>{if(time>=hi)time=lo;playing=true;last=null;};$('pause').onclick=()=>{playing=false;last=null;};$('reset').onclick=()=>{playing=false;time=lo;draw();};$('cameraReset').onclick=()=>{resetCameras();fitOverlay();};$('offset').oninput=()=>{playing=false;range();};$('time').oninput=()=>{playing=false;time=Number($('time').value);draw();};for(const [id,dir] of [['prev',-1],['next',1]])$(id).onclick=()=>{playing=false;time=Math.max(lo,Math.min(hi,time+dir/(panels[0].data?.frequency||panels[1].data?.frequency||200)));draw();};
function animate(now){requestAnimationFrame(animate);if(playing){if(last!==null){time=Math.min(hi,time+(now-last)/1000*Number($('speed').value));draw();if(time>=hi)playing=false;}last=now;}if($('mode').value==='overlay')overlayRenderer.render(overlayScene,overlayCamera);else for(const p of panels)p.renderer.render(p.scene,p.camera);}appearance();range();requestAnimationFrame(animate);

function autoSync(){playing=false;last=null;const a=panels[0].data,b=panels[1].data;if(!a||!b)return;const result=estimate(a,b);if(!result){$('syncResult').textContent='Keine zuverlässige Übereinstimmung gefunden.';return;}$('offset').value=result.offset;range();time=lo;draw();$('syncResult').textContent=`Vorschlag: ${result.offset.toFixed(3)} s · Korrelation ${result.score.toFixed(2)}. ${result.ambiguous?'Mehrdeutig (z. B. periodischer Gang): bitte kontrollieren.':'Bitte anhand der Bewegung kontrollieren.'}`;}
$('autoSync').onclick=autoSync;
document.addEventListener('visibilitychange',()=>{last=null;});
