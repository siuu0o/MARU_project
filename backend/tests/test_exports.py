import csv
import io
from uuid import uuid4
from app.models import Artwork, Asset, Exhibition, Layout, Placement
from test_api import test_client, register, create_exhibition


def test_populated_ab_exports_preserve_final_layout_and_coordinates(test_client):
    client,factory=test_client;csrf=register(client,'export@example.com','Owner');ex=create_exhibition(client,csrf)
    b_id=str(uuid4()); wall_art,floor_art,asset1,asset2=[str(uuid4()) for _ in range(4)]
    title='작품, "제목"\n둘째 줄'
    with factory() as db:
        db.add(Layout(id=b_id,exhibition_id=ex['id'],name='B',version=7))
        for asset,name,mime in [(asset1,'image.png','image/png'),(asset2,'model.glb','model/gltf-binary')]:
            db.add(Asset(id=asset,exhibition_id=ex['id'],object_key=f'private/{asset}',filename=name,mime_type=mime,size_bytes=32,purpose='artwork',status='ready'))
        db.add(Artwork(id=wall_art,exhibition_id=ex['id'],title=title,kind='painting',asset_id=asset1))
        db.add(Artwork(id=floor_art,exhibition_id=ex['id'],title='조각',kind='sculpture',asset_id=asset2))
        for layout,offset,x in [(ex['layoutId'],2,4),(b_id,6,7)]:
            db.add(Placement(id=str(uuid4()),layout_id=layout,artwork_id=wall_art,mode='wall',wall_id=f"{ex['id']}-north",offset_m=offset,center_y_m=1.55,side=1,width_m=1.2,height_m=0.8,depth_m=0.03,rotation_deg=5,version=2))
            db.add(Placement(id=str(uuid4()),layout_id=layout,artwork_id=floor_art,mode='floor',x_m=x,z_m=4,width_m=0.8,height_m=1.3,depth_m=0.8,rotation_deg=45,version=3))
        db.commit()
    for layout,offset,x in [(ex['layoutId'],2,4),(b_id,6,7)]:
        csv_response=client.get(f'/api/layouts/{layout}/export.csv');assert csv_response.status_code==200
        assert csv_response.content.startswith(b'\xef\xbb\xbf');assert 'attachment' in csv_response.headers['content-disposition']
        rows={r['artworkId']:r for r in csv.DictReader(io.StringIO(csv_response.content.decode('utf-8-sig')))}
        assert len(rows)==2 and rows[wall_art]['title']==title
        assert float(rows[wall_art]['offsetM'])==offset and rows[wall_art]['xM']==''
        assert float(rows[floor_art]['xM'])==x and rows[floor_art]['wallId']==''
        assert all(r['layoutId']==layout for r in rows.values())
        summary=client.get(f'/api/layouts/{layout}/summary.json').json();assert summary['layoutId']==layout
        arts={a['artworkId']:a for a in summary['artworks']}
        assert arts[wall_art]['placement']['offsetM']==offset and arts[wall_art]['title']==title
        assert arts[floor_art]['placement']['xM']==x
    with factory() as db:
        e=db.get(Exhibition,ex['id']);assert e.final_layout_id is None and e.version==1   # ADR-0016: exports decide nothing
