from fastapi import FastAPI

from gymvol.api import health

app = FastAPI(title="Gym Vol Tracker API", version="0.0.0")
app.include_router(health.router)
