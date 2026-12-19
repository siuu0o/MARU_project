from copy import deepcopy

from app.simulation.engine import run_comparison


def sample_input():
    walls = [
        {"id": "n", "p1": {"xM": 0, "zM": 0}, "p2": {"xM": 8, "zM": 0}, "thicknessM": 0.1},
        {"id": "e", "p1": {"xM": 8, "zM": 8}, "p2": {"xM": 0, "zM": 8}, "thicknessM": 0.1},
    ]
    return {
        "exhibition": {"id": "e", "widthM": 8, "depthM": 8, "geometryVersion": 1},
        "geometry": {"walls": walls, "doors": [
            {"id": "in", "wallId": "n", "offsetM": 3.5, "widthM": 1, "role": "both"}
        ]},
        "artworks": [{"id": "a1", "kind": "painting"}],
        "layouts": [{"layoutId": "A", "version": 1, "placements": [
            {"artworkId": "a1", "mode": "wall", "wallId": "e", "offsetM": 4, "side": 1,
             "widthM": 1, "heightM": 1, "depthM": 0.03, "rotationDeg": 0}
        ]}, {"layoutId": "B", "version": 1, "placements": [
            {"artworkId": "a1", "mode": "wall", "wallId": "e", "offsetM": 3, "side": 1,
             "widthM": 1, "heightM": 1, "depthM": 0.03, "rotationDeg": 0}
        ]}],
    }


def test_simulation_is_seed_and_layout_order_deterministic():
    snapshot = sample_input()
    params = {"visitorCount": 3, "repetitions": 2, "minStaySec": 10, "maxStaySec": 20,
              "arrivalsPerHour": 60, "seed": 42, "cellSizeM": 0.5}
    first = run_comparison(snapshot, params)
    reversed_snapshot = deepcopy(snapshot)
    reversed_snapshot["layouts"].reverse()
    second = run_comparison(reversed_snapshot, params)
    assert first == second
    assert set(first) == {"A", "B"}
    assert all(result["heatmap"]["counts"] for result in first.values())


def test_repeat_rng_matches_plan_seed_plus_repeat():
    import numpy as np
    from app.simulation.engine import _profile_generator
    for repeat in range(3):
        assert _profile_generator(42,repeat).random(8).tolist()==np.random.default_rng(42+repeat).random(8).tolist()


def test_profiles_drawn_once_from_common_catalog(monkeypatch):
    from app.simulation import engine
    original=engine._make_profiles; calls=[]
    def record(params,ids,repeat):
        result=original(params,ids,repeat);calls.append((repeat,ids,result));return result
    monkeypatch.setattr(engine,'_make_profiles',record)
    snapshot=sample_input();snapshot['layouts'][1]['placements']=[]
    params={'visitorCount':3,'repetitions':2,'minStaySec':10,'maxStaySec':20,'arrivalsPerHour':60,'seed':42,'cellSizeM':0.5}
    engine.run_comparison(snapshot,params)
    assert len(calls)==2
    assert [ids for _,ids,_ in calls]==[['a1'],['a1']]


def test_tick_wait_uses_current_occupancy_and_dwell(monkeypatch):
    import numpy as np
    from app.simulation import engine
    monkeypatch.setattr(engine,'build_grid',lambda *args:(np.zeros((2,3),dtype=bool),3,2))
    monkeypatch.setattr(engine,'_door_cells',lambda *args:[(0,0)])
    monkeypatch.setattr(engine,'_artwork_targets',lambda *args:{'a1':[(0,2)]})
    snapshot=sample_input();params={'visitorCount':2,'repetitions':1,'minStaySec':2,'maxStaySec':30,'arrivalsPerHour':60,'seed':42,'cellSizeM':1.0}
    profile={'speed':1.0,'stay':10.0,'visit_fraction':1.0,'arrival':0.0,'interest':{'a1':1.0}}
    separate=engine._simulate_repeat(snapshot,snapshot['layouts'][0],params,0,profiles=[profile,{**profile,'arrival':100.0}])
    together=engine._simulate_repeat(snapshot,snapshot['layouts'][0],params,0,profiles=[profile,dict(profile)])
    assert separate['metrics']['meanCongestionWaitSec']==0
    assert together['metrics']['meanCongestionWaitSec']>0
    assert together['metrics']['completedVisitors']==2
    assert together['metrics']['meanStaySec_a1']==10
    assert together['metrics']['visitRate_a1']==1
    for path in together['paths']['samplePaths']:
        assert all(abs(a[0]-b[0])+abs(a[1]-b[1])==1 for a,b in zip(path['cells'],path['cells'][1:]))


def test_astar_never_crosses_blocked_cells_or_corners():
    import numpy as np
    from app.simulation.engine import _astar
    blocked=np.array([[False,True,False],[False,True,False],[False,False,False]])
    route=_astar((0,0),[(0,2)],blocked,np.zeros_like(blocked,dtype=int),0.5)
    assert route and all(not blocked[cell] for cell in route)
    assert all(abs(a[0]-b[0])+abs(a[1]-b[1])==1 for a,b in zip(route,route[1:]))


def test_thin_internal_wall_blocks_grid_crossing():
    import numpy as np
    from app.simulation.engine import build_grid, _astar
    snapshot={'exhibition':{'widthM':4,'depthM':4},'geometry':{'walls':[
        {'id':'divider','p1':{'xM':2,'zM':0},'p2':{'xM':2,'zM':4},'thicknessM':0.12}], 'doors':[]}}
    blocked,_,_=build_grid(snapshot,{'placements':[]},0.5)
    assert blocked[:,3:5].all()
    assert not _astar((2,1),[(2,6)],blocked,np.zeros_like(blocked,dtype=int),0.5)


def test_progress_is_monotonic_across_layouts_and_repeats():
    from app.simulation.engine import run_comparison
    params={'visitorCount':3,'repetitions':2,'minStaySec':10,'maxStaySec':20,'arrivalsPerHour':60,'seed':42,'cellSizeM':0.5}
    progress=[]
    run_comparison(sample_input(),params,lambda layout,done,total:progress.append((done,total)))
    assert [done for done,_ in progress]==list(range(1,13))
    assert {total for _,total in progress}=={12}
