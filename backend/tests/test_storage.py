"""AT-19 local subset: fresh migrations and consistent WAL backup, never production DB."""
import os
from pathlib import Path
import sqlite3
import subprocess
import sys

BACKEND=Path(__file__).resolve().parents[1]


def alembic(db_path,*args):
    env={**os.environ,'MARU_DATABASE_URL':f'sqlite:///{db_path}','MARU_S3_BUCKET':''}
    result=subprocess.run([sys.executable,'-m','alembic',*args],cwd=BACKEND,env=env,capture_output=True,text=True,timeout=30)
    assert result.returncode==0,result.stdout+result.stderr
    return result


def test_fresh_migration_backup_restore_and_downgrade(tmp_path):
    db_path=tmp_path/'fresh.db';backup_path=tmp_path/'snapshot.db';restore_path=tmp_path/'restored.db'
    alembic(db_path,'upgrade','head')
    alembic(db_path,'check')
    with sqlite3.connect(db_path) as db:
        assert db.execute('PRAGMA journal_mode').fetchone()[0]=='wal'
        assert db.execute('SELECT version_num FROM alembic_version').fetchone()[0]=='c0a1f2e3d4b5'  # ADR-0010/0011 final-layout requests and reports
        tables={r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        assert {'users','exhibitions','layouts','walls','doors','artworks','assets','placements','members','sessions','edit_locks','simulation_runs','visit_sessions','visit_events'} <= tables
        columns={r[1] for r in db.execute('PRAGMA table_info(sessions)')}
        assert 'csrf_hash' in columns and 'csrf_token' not in columns
        db.execute('PRAGMA foreign_keys=ON')
        db.execute("INSERT INTO users(id,email,name,password_hash,created_at) VALUES ('owner','restore@example.com','Owner','test-only',CURRENT_TIMESTAMP)")
        db.execute("INSERT INTO exhibitions(id,owner_id,title,description,visibility,width_m,depth_m,version,geometry_version,created_at) VALUES ('ex','owner','Restore','','private',12,8,1,1,CURRENT_TIMESTAMP)")
        db.execute("INSERT INTO layouts(id,exhibition_id,name,version,created_at) VALUES ('lay','ex','A',1,CURRENT_TIMESTAMP)")
        db.execute("INSERT INTO walls(id,exhibition_id,x1_m,z1_m,x2_m,z2_m,height_m,thickness_m,is_boundary,front_sign) VALUES ('wall','ex',0,0,12,0,3,0.12,1,1)")
        db.execute("INSERT INTO assets(id,exhibition_id,object_key,filename,mime_type,size_bytes,purpose,status) VALUES ('asset','ex','private/test.png','test.png','image/png',32,'artwork','ready')")
        db.execute("INSERT INTO artworks(id,exhibition_id,title,kind,asset_id) VALUES ('art','ex','Piece','painting','asset')")
        db.execute("INSERT INTO placements(id,layout_id,artwork_id,mode,wall_id,offset_m,center_y_m,side,width_m,height_m,depth_m,rotation_deg,version) VALUES ('p','lay','art','wall','wall',2,1.5,1,1,0.8,0.03,0,1)")
        db.execute("INSERT INTO members(id,exhibition_id,user_id,role) VALUES ('member','ex','owner','edit')")
        db.commit()
        expected={t:db.execute(f'SELECT * FROM {t} ORDER BY 1').fetchall() for t in tables}
        with sqlite3.connect(backup_path) as backup: db.backup(backup)
        # Mutate source after backup; restore must reproduce the consistent snapshot.
        db.execute("UPDATE placements SET offset_m=5 WHERE id='p'");db.commit()
    with sqlite3.connect(backup_path) as backup, sqlite3.connect(restore_path) as restored:
        backup.backup(restored)
        assert restored.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
        assert restored.execute('PRAGMA foreign_key_check').fetchall()==[]
        for table,rows in expected.items(): assert restored.execute(f'SELECT * FROM {table} ORDER BY 1').fetchall()==rows
    alembic(restore_path,'upgrade','head')
    # Destructive downgrade is exercised only on an unrelated empty temporary DB.
    empty=tmp_path/'roundtrip.db';alembic(empty,'upgrade','head');alembic(empty,'downgrade','base');alembic(empty,'upgrade','head')
