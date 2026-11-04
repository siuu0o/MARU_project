from fastapi import FastAPI

app = FastAPI(title="MARU API")

@app.get("/")
def root():
    return {"message": "MARU Backend Running"}

@app.get("/api/health")
def health_check():
    return {"status": "ok"}
