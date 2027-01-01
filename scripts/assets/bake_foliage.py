"""Bakes public/assets/foliage/foliage_atlas.webp (4x3 cells) from scanned CC0 trees.
Row 0: fir tiers seen from above (bottom -> top). Row 1: fir side A, fir side B, pine side, broadleaf cluster A.
Row 2: broadleaf cluster B, olive cluster A, olive cluster B, olive cluster C.
Run with the headless-GL harness (gl.py: Playwright + three.js) next to it."""
import sys, io, os
sys.path.insert(0, os.environ.get('GL_HARNESS', '/home/claude/tools'))
from gl import *
import numpy as np
from PIL import Image
from scipy import ndimage as nd
js = '''async()=>{const T=await import('three');const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js');
const S=512,r=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});r.setSize(S,S);r.setClearColor(0,0);const L=new GLTFLoader();const base='/work/src3d/';
const load=async(id,node)=>{const g=await L.loadAsync(base+id+'/1k/'+id+'_1k.gltf');let o=node?g.scene.getObjectByName(node):g.scene;o.position.set(0,0,0);o.updateMatrixWorld(true);
 o.traverse(m=>{if(m.isMesh){const a=m.material;m.material=new T.MeshLambertMaterial({map:a.map,side:T.DoubleSide});m.material.userData.n=a.name;}});return o};
const shot=(o,cam)=>{const s=new T.Scene();s.add(o);s.add(new T.HemisphereLight(0xffffff,0x8a9080,2.6));const d=new T.DirectionalLight(0xfff4e0,1.5);d.position.copy(cam.position).add(new T.Vector3(-1,2,.5));s.add(d);r.render(s,cam);const u=r.domElement.toDataURL('image/png');s.remove(o);return u};
const out=[];
{const o=await load('fir_sapling','fir_sapling_a');const b=new T.Box3().setFromObject(o);const c=b.getCenter(new T.Vector3());const h=b.max.y-b.min.y;const R=Math.max(b.max.x,-b.min.x,b.max.z,-b.min.z);console.log('fir',h,R);
 const bands=[[.10,.36],[.34,.58],[.56,.78],[.76,1.0]];const rad=[1,.86,.62,.38];
 for(let i=0;i<4;i++){const q=R*rad[i]*1.02;const top=b.min.y+h*bands[i][1],bot=b.min.y+h*bands[i][0];const cam=new T.OrthographicCamera(-q,q,q,-q,.001,top-bot);cam.position.set(0,top,0);cam.up.set(0,0,-1);cam.lookAt(0,0,0);cam.updateMatrixWorld();out.push(shot(o,cam));}
 for(const a of [0,1.2]){const q=h/2*1.02;const cam=new T.OrthographicCamera(-q,q,q,-q,.01,10);cam.position.set(Math.sin(a)*4,b.min.y+h/2,Math.cos(a)*4);cam.lookAt(0,b.min.y+h/2,0);out.push(shot(o,cam));}}
{const o=await load('pine_sapling_small','pine_sapling_small_a');const b=new T.Box3().setFromObject(o);const h=b.max.y-b.min.y;const q=h/2*1.02;const cam=new T.OrthographicCamera(-q,q,q,-q,.01,10);cam.position.set(0,b.min.y+h/2,4);cam.lookAt(0,b.min.y+h/2,0);out.push(shot(o,cam));}
const cluster=(o,c,R,a)=>{o.traverse(m=>{if(m.isMesh&&!/leaves/i.test(m.material.userData.n||'')&&m.material.userData.n)m.visible=false});const cam=new T.OrthographicCamera(-R,R,R,-R,.001,R*2);const v=new T.Vector3(Math.sin(a),.35,Math.cos(a)).normalize();cam.position.copy(c).addScaledVector(v,R);cam.lookAt(c);
 const u=shot(o,cam);return u};
{const o=await load('tree_small_02');const b=new T.Box3().setFromObject(o);console.log('broad',b.min.toArray(),b.max.toArray());const z=b.max.y-b.min.y;
 out.push(cluster(o,new T.Vector3((b.min.x+b.max.x)/2,b.min.y+z*.80,(b.min.z+b.max.z)/2),.85,.5));out.push(cluster(o,new T.Vector3((b.min.x+b.max.x)/2+.3,b.min.y+z*.68,(b.min.z+b.max.z)/2+.2),.85,2.2));}
{const o=await load('island_tree_02');const b=new T.Box3().setFromObject(o);console.log('olive',b.min.toArray(),b.max.toArray());const z=b.max.y-b.min.y;
 out.push(cluster(o,new T.Vector3((b.min.x+b.max.x)/2,b.min.y+z*.74,(b.min.z+b.max.z)/2),.62,.3));out.push(cluster(o,new T.Vector3((b.min.x+b.max.x)/2-.5,b.min.y+z*.72,(b.min.z+b.max.z)/2+.3),.62,1.9));out.push(cluster(o,new T.Vector3((b.min.x+b.max.x)/2+.5,b.min.y+z*.72,(b.min.z+b.max.z)/2-.3),.62,3.4));}
return out}'''
def over(a, b):  # premultiplied-style 'over' on float RGBA
    al = a[..., 3:] + b[..., 3:] * (1 - a[..., 3:]); rgb = (a[..., :3] * a[..., 3:] + b[..., :3] * b[..., 3:] * (1 - a[..., 3:])) / np.maximum(al, 1e-4)
    return np.dstack([rgb, al])
def thicken(im, angles, shade=.82, flip=False, scale=1.0):
    acc = im; base = Image.fromarray((im * 255).astype(np.uint8), 'RGBA')
    for k, ang in enumerate(angles):
        b = base.transpose(Image.FLIP_LEFT_RIGHT) if (flip and k % 2 == 0) else base
        r = np.asarray(b.rotate(ang, Image.BICUBIC), np.float32) / 255; r = r.copy(); r[..., :3] *= shade ** (k + 1); acc = over(acc, r)
    return acc
C = 256; atlas = np.zeros((3 * C, 4 * C, 4), np.float32)
for i, d in enumerate(run(js, w=600, h=600)):
    im = np.asarray(Image.open(io.BytesIO(base64.b64decode(d.split(',')[1]))).convert('RGBA'), np.float32) / 255
    if i < 4: im = thicken(im, [38, 77, 115, 160, 205, 250], .9)
    elif i < 7: im = thicken(im, [0, 3, -3], .86, flip=True)
    else: im = thicken(im, [55, 110, 170, 230, 290], .88)
    rgb, a = im[..., :3], im[..., 3]
    if i >= 7:  # leafy clusters: feather to an irregular round clump so the crop square never shows
        y, x = np.mgrid[-1:1:512j, -1:1:512j]; ang = np.arctan2(y, x); rr = np.hypot(x, y)
        edge = .82 + .07 * np.sin(ang * 5 + i) + .05 * np.sin(ang * 11 + 2 * i); a = a * (rr < edge)
    idx = nd.distance_transform_edt(a < .5, return_distances=False, return_indices=True); rgb = rgb[idx[0], idx[1]]  # dilate colour under alpha
    cell = Image.fromarray((np.dstack([rgb, a]) * 255).astype(np.uint8)).resize((C - 8, C - 8), Image.LANCZOS)
    r, c = divmod(i, 4); atlas[r * C + 4:r * C + C - 4, c * C + 4:c * C + C - 4] = np.asarray(cell, np.float32) / 255
    print(i, 'coverage %.2f' % (a > .5).mean(), 'mean', (rgb[a > .5].mean(0) * 255).astype(int) if (a > .5).any() else None)
os.makedirs(sys.argv[1], exist_ok=True)
im = Image.fromarray((atlas * 255).astype(np.uint8), 'RGBA'); im.save(f'{sys.argv[1]}/foliage_atlas.webp', quality=88, method=6, exact=True)
bg = Image.new('RGB', im.size, (150, 170, 190)); bg.paste(im, mask=im.split()[3]); bg.save('/tmp/atlas.png')
