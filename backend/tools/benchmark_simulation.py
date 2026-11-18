"""Local AT-15 evidence; does not create resources or claim EC2 performance."""
import json
import platform
from pathlib import Path
from time import perf_counter
from app.simulation.engine import run_comparison, ENGINE_VERSION, build_grid
root=Path(__file__).resolve().parents[2]
a=json.loads((root/'fixtures/scene.json').read_text());b=json.loads((root/'fixtures/scene_B.json').read_text())
snapshot={k:a[k] for k in ['exhibition','geometry','artworks']}
snapshot['layouts']=[{'layoutId':s['layout']['id'],'version':s['layout']['version'],'placements':s['placements']} for s in [a,b]]
params={'visitorCount':100,'repetitions':10,'minStaySec':30,'maxStaySec':70,'arrivalsPerHour':60,'seed':42,'cellSizeM':0.5}
start=perf_counter(); result=run_comparison(snapshot,params);elapsed=perf_counter()-start
for layout in snapshot['layouts']:
    blocked,_,_=build_grid(snapshot,layout,params['cellSizeM'])
    assert result[layout['layoutId']]['metrics']['completedVisitors']==100
    for repeat in result[layout['layoutId']]['paths']['repeatPaths']:
        for path in repeat['samplePaths']:
            assert all(not blocked[tuple(cell)] for cell in path['cells'])
print(json.dumps({'engineVersion':ENGINE_VERSION,'platform':platform.platform(),'python':platform.python_version(),
                  'params':params,'elapsedSec':round(elapsed,3),'layouts':{k:v['metrics'] for k,v in result.items()}},indent=2))
