"""EC2 smoke for ADR-0005/0006 on the real server (loopback API, real private S3, real worker).
Creates one private verification exhibition. Prints booleans/IDs only (no cookies, tokens, signed URLs)."""
import json, secrets, time
import httpx
from run_live_3d_placement_smoke import Probe, ROOT

p = Probe("http://127.0.0.1:8000"); r = {"checks": {}}
sfx = secrets.token_hex(5)
p.request("POST", "/api/auth/register", 201, {"email": f"p2-{sfx}@example.com", "password": secrets.token_urlsafe(24), "name": "P2 B verification"})
p.client.headers["Cookie"] = "; ".join(f"{k}={v}" for k, v in p.client.cookies.items())
h = {"X-CSRF-Token": p.request("GET", "/api/auth/csrf")["csrfToken"]}
p.headers = h
ex = p.request("POST", "/api/exhibitions", 201, {"title": f"P2 서버 검증 {sfx}", "description": "B", "widthM": 12, "depthM": 8}, h)
p.exhibition = ex["id"]; r["exhibitionId"] = ex["id"]

def upload(purpose, name, mime, data):
    t = p.request("POST", "/api/assets/uploads", 201, {"exhibitionId": ex["id"], "purpose": purpose, "filename": name, "mimeType": mime, "sizeBytes": len(data)}, h)
    with httpx.Client(timeout=30, trust_env=False) as s3:
        assert s3.put(t["uploadUrl"], content=data, headers=t["requiredHeaders"]).status_code == 200
    p.request("POST", f"/api/assets/{t['assetId']}/complete", 200, {"sizeBytes": len(data)}, h)
    return t["assetId"]

# chat
m1 = p.request("POST", f"/api/exhibitions/{ex['id']}/chat/messages", 201, {"body": "실서버 채팅 확인"}, h)
lst = p.request("GET", f"/api/exhibitions/{ex['id']}/chat/messages")
r["checks"]["chat"] = lst["items"][0]["id"] == m1["id"] and not lst["hasMore"]
# review + painting with real PNG on S3
png = upload("artwork", "p2.png", "image/png", (ROOT / "fixtures/artwork_sample.png").read_bytes())
art = p.request("POST", f"/api/exhibitions/{ex['id']}/artworks", 201, {"title": "P2 회화", "kind": "painting", "assetId": png}, h)
rej = p.request("POST", f"/api/exhibitions/{ex['id']}/artworks/{art['id']}/review", 200, {"decision": "rejected", "note": "검증용 반려"}, h)
p.request("POST", f"/api/exhibitions/{ex['id']}/artworks/{art['id']}/review", 422, {"decision": "rejected"}, h, code="REVIEW_NOTE_REQUIRED")
ok = p.request("POST", f"/api/exhibitions/{ex['id']}/artworks/{art['id']}/review", 200, {"decision": "approved"}, h)
r["checks"]["review"] = art["reviewStatus"] == "approved" and rej["reviewStatus"] == "rejected" and ok["reviewNote"] is None
# video: minimal ISO-BMFF ftyp + payload through real S3 and complete signature check
mp4 = (24).to_bytes(4, "big") + b"ftypisom" + b"\x00\x00\x02\x00isomiso2" + b"\x00" * 2000
vid = upload("artwork", "p2.mp4", "video/mp4", mp4)
video = p.request("POST", f"/api/exhibitions/{ex['id']}/artworks", 201, {"title": "P2 영상", "kind": "video", "assetId": vid}, h)
r["checks"]["videoRealS3"] = video["kind"] == "video" and video["assetStatus"] == "ready"
# lighting
L = {"ambientIntensity": 0.9, "directional": {"color": "#ffd9a0", "intensity": 3.2, "xM": 2, "yM": 8, "zM": 5}}
g0 = p.request("GET", f"/api/layouts/{ex['layoutId']}/lighting")
s1 = p.request("PUT", f"/api/layouts/{ex['layoutId']}/lighting", 200, {"expectedVersion": 0, "lighting": L}, h)
p.request("PUT", f"/api/layouts/{ex['layoutId']}/lighting", 409, {"expectedVersion": 0, "lighting": L}, h, code="VERSION_CONFLICT")
r["checks"]["lighting"] = g0["version"] == 0 and s1["version"] == 1 and p.request("GET", f"/api/layouts/{ex['layoutId']}/scene")["lighting"] == L
# placements via real WS lock, B layout, small real simulation, PDF with runId
draft = dict(mode="wall", wallId=f"{ex['id']}-north", offsetM=3, centerYM=1.5, side=1, widthM=1, heightM=.8, depthM=.03, rotationDeg=0)
p.save(ex["layoutId"], art["id"], draft, 0)
b = p.request("POST", f"/api/layouts/{ex['layoutId']}/duplicate", 201, {"name": "P2 B"}, h)
r["checks"]["lightingCopiedOnDuplicate"] = p.request("GET", f"/api/layouts/{b['id']}/lighting")["lighting"] == L
p.save(b["id"], art["id"], {**draft, "offsetM": 6}, 1)
run = p.request("POST", "/api/simulations/compare", 202, dict(exhibitionId=ex["id"], layoutIds=[ex["layoutId"], b["id"]], visitorCount=5,
                repetitions=1, minStaySec=5, maxStaySec=10, arrivalsPerHour=600, seed=7, cellSizeM=.5), h)["runId"]
for _ in range(120):
    st = p.request("GET", f"/api/simulations/{run}")
    if st["status"] in ("completed", "failed"): break
    time.sleep(.5)
r["checks"]["simulationEngine"] = st["status"] == "completed"
res = p.request("GET", f"/api/simulations/{run}/results"); r["engineVersion"] = res["engineVersion"]
pdf = p.client.get(f"/api/layouts/{b['id']}/report.pdf", params={"runId": run})
r["checks"]["pdfWithRun"] = pdf.status_code == 200 and pdf.content[:4] == b"%PDF" and pdf.headers["content-type"] == "application/pdf"
r["pdfBytes"] = len(pdf.content)
r["httpExchanges"] = len(p.exchanges); r["allContractValidated"] = all(e["contractValidated"] for e in p.exchanges)
r["pass"] = all(r["checks"].values()) and r["allContractValidated"]
print(json.dumps(r, ensure_ascii=False, indent=1))
