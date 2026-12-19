from PIL import Image,ImageDraw,ImageFont
from pathlib import Path
import json
import trimesh
P=Path(__file__).parent
p2=lambda x,z:{'xM':x,'zM':z}
def wall(id,x1,z1,x2,z2,sign,boundary=True):
 return {'id':id,'p1':p2(x1,z1),'p2':p2(x2,z2),'heightM':3.0,'thicknessM':0.12,'isBoundary':boundary,'frontSign':sign}
walls=[
 wall('wall-north',0,0,12,0,1),
 wall('wall-south',0,8,12,8,-1),
 wall('wall-west',0,0,0,8,-1),
 wall('wall-east',12,0,12,8,1),
 wall('wall-inner',6,1.5,6,6,1,False),
]
door={'id':'door-1','wallId':'wall-south','offsetM':5.4,'widthM':1.2,'heightM':2.2,'role':'both'}
ex={'id':'ex-1','ownerId':'user-1','title':'MARU 검증 전시','description':'합성 평면도 및 2D·3D 계약 검증용','visibility':'private','widthM':12,'depthM':8,'geometryVersion':1,'version':1,'finalLayoutId':None}
geom={'exhibitionId':'ex-1','geometryVersion':1,'widthM':12,'depthM':8,'walls':walls,'doors':[door]}
arts=[{'id':'art-1','exhibitionId':'ex-1','title':'테스트 벽면 회화','kind':'painting','assetId':'asset-png','assetStatus':'ready'}, {'id':'art-2','exhibitionId':'ex-1','title':'테스트 조각','kind':'sculpture','assetId':'asset-glb','assetStatus':'ready'}]
base={'widthM':1.2,'heightM':.8,'depthM':.03,'rotationDeg':0,'version':1}
pa={'id':'placement-a-1','layoutId':'lay-A','artworkId':'art-1','mode':'wall','wallId':'wall-north','offsetM':2.2,'centerYM':1.55,'side':1,**base}
pb={'id':'placement-a-2','layoutId':'lay-A','artworkId':'art-2','mode':'floor','xM':3,'zM':4,'widthM':.8,'heightM':1.3,'depthM':.8,'rotationDeg':45,'version':1}
scene={'exhibition':ex,'geometry':geom,'layout':{'id':'lay-A','exhibitionId':'ex-1','name':'A안','version':3},'artworks':arts,'placements':[pa,pb],'issuedAt':'2026-11-11T12:00:00Z'}
sceneB=json.loads(json.dumps(scene));sceneB['layout']={'id':'lay-B','exhibitionId':'ex-1','name':'B안','version':3};sceneB['placements'][0].update(id='placement-b-1',layoutId='lay-B',offsetM=3.4);sceneB['placements'][1].update(id='placement-b-2',layoutId='lay-B',xM=9,zM=4,rotationDeg=90)
for name, data in [('scene.json',scene),('scene_B.json',sceneB)]:
 (P/name).write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
simreq={'exhibitionId':'ex-1','layoutIds':['lay-A','lay-B'],'visitorCount':100,'repetitions':10,'minStaySec':30,'maxStaySec':70,'arrivalsPerHour':60,'seed':42,'cellSizeM':.5}
(P/'simulation_request.json').write_text(json.dumps(simreq,ensure_ascii=False,indent=2)+'\n')
img=Image.new('RGB',(1200,800),'#ffffff');d=ImageDraw.Draw(img)
# stylized raster floorplan with interior orthogonal partitions and door gap bottom
black='#222222'; thick=15
for xy in [(70,70,1130,70),(70,70,70,730),(1130,70,1130,730)]:d.line(xy, fill=black,width=thick)
d.line((70,730,575,730),fill=black,width=thick)
d.line((690,730,1130,730),fill=black,width=thick)
d.line((620,170,620,610),fill=black,width=14)
d.line((620,400,910,400),fill=black,width=12)
d.arc((575,615,690,730),180,270,fill='#999999',width=3)
img.save(P/'floorplan_orthogonal.png')
art=Image.new('RGB',(720,480),'#e6d9c8');d=ImageDraw.Draw(art)
d.rectangle((36,36,684,444),fill='#243e52')
d.ellipse((192,70,504,382), fill='#e1af70')
d.polygon([(35,420),(295,175),(510,380),(690,120),(690,445)],fill='#9da7a0')
art.save(P/'artwork_sample.png')
mesh=trimesh.creation.box(extents=[1,1.5,1]);mesh.visual.vertex_colors=[[115,157,182,255]]*len(mesh.vertices)
(P/'sculpture_sample.glb').write_bytes(trimesh.Scene(mesh).export(file_type='glb'))
print('fixtures created',[(p.name,p.stat().st_size) for p in P.iterdir()])
